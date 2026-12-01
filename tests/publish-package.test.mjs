import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'vitest';
import { publishPackage } from '../scripts/publish-package.ts';

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));

test('publishing stops before building when the root version is already on npm', async () => {
  const calls = [];
  await assert.rejects(
    publishPackage((command, args) => {
      calls.push([command, ...args]);
      return JSON.stringify(['0.0.0-stage', version]);
    }),
    (error) => {
      assert.equal(
        error.message,
        `@joy-ride/game@${version} is already published. Update the root package.json version first.`,
      );
      return true;
    },
  );
  assert.deepEqual(calls, [
    ['npm', 'view', '@joy-ride/game', 'versions', '--json', '--prefer-online'],
  ]);
});

test('publishing stops when npm cannot verify the version', async () => {
  const calls = [];
  await assert.rejects(
    publishPackage((command, args) => {
      calls.push([command, ...args]);
      throw new Error('Registry unavailable');
    }),
    /Could not verify published versions/,
  );
  assert.equal(calls.length, 1);
});

test('a new version builds and checks before npm publish', async () => {
  const calls = [];
  await publishPackage((command, args) => {
    calls.push([command, ...args]);
    return JSON.stringify(['0.0.0-stage']);
  });
  assert.deepEqual(calls, [
    ['npm', 'view', '@joy-ride/game', 'versions', '--json', '--prefer-online'],
    ['pnpm', 'run', 'build:package'],
    ['pnpm', 'run', 'check:package'],
    ['npm', 'publish', './packages/embed/dist', '--access', 'public'],
  ]);
});

test('a failed package check prevents npm publish', async () => {
  const calls = [];
  await assert.rejects(
    publishPackage((command, args) => {
      calls.push([command, ...args]);
      if (command === 'npm' && args[0] === 'view') return JSON.stringify([]);
      if (command === 'pnpm' && args[1] === 'check:package') {
        throw new Error('Package check failed');
      }
    }),
    /Package check failed/,
  );
  assert.deepEqual(calls.at(-1), ['pnpm', 'run', 'check:package']);
});

test('a confirmed registry E404 permits the first release of a package name', async () => {
  const calls = [];
  await publishPackage((command, args) => {
    calls.push([command, ...args]);
    if (command === 'npm' && args[0] === 'view')
      throw Object.assign(new Error('npm view exited with status 1'), {
        stdout: JSON.stringify({ error: { code: 'E404', summary: 'Package not found' } }),
      });
  });
  assert.deepEqual(calls, [
    ['npm', 'view', '@joy-ride/game', 'versions', '--json', '--prefer-online'],
    ['pnpm', 'run', 'build:package'],
    ['pnpm', 'run', 'check:package'],
    ['npm', 'publish', './packages/embed/dist', '--access', 'public'],
  ]);
});

test('unstructured not-found messages and other registry errors never permit publishing', async () => {
  for (const error of [
    new Error('E404 connection proxy failed'),
    Object.assign(new Error('Authentication failed'), {
      stdout: JSON.stringify({ error: { code: 'E401' } }),
    }),
    Object.assign(new Error('Registry unavailable'), { stdout: '<html>Bad gateway</html>' }),
  ]) {
    const calls = [];
    await assert.rejects(
      publishPackage((command, args) => {
        calls.push([command, ...args]);
        throw error;
      }),
      /Could not verify published versions/,
    );
    assert.equal(calls.length, 1);
  }
});

test('malformed registry version metadata stops before building', async () => {
  const calls = [];
  await assert.rejects(
    publishPackage((command, args) => {
      calls.push([command, ...args]);
      return JSON.stringify({ versions: ['0.1.0'] });
    }),
    /invalid version list/,
  );
  assert.equal(calls.length, 1);
});
