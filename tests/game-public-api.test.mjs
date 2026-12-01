import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import ts from 'typescript';
import { approvedEntries } from './public-api-policy.mjs';
test('game public api regressions', async () => {
  const packageRoot = resolve('packages/engine');
  const manifest = JSON.parse(await readFile(`${packageRoot}/package.json`, 'utf8'));
  assert.deepEqual(
    Object.keys(manifest.exports),
    approvedEntries.engine,
    'only deliberate engine entrypoints are public',
  );
  const entries = Object.entries(manifest.exports);
  for (const [entry, target] of entries) {
    const sourcePath = entry === '.' ? './src/index.ts' : `./src/public/${entry.slice(2)}.ts`;
    const builtPath = entry === '.' ? './lib/index.js' : `./lib/${entry.slice(2)}.js`;
    assert.equal(target.source, sourcePath);
    assert.equal(target.types, sourcePath);
    assert.equal(target.import, builtPath);
    assert.equal(target.default, builtPath);
    const source = ts.createSourceFile(
      sourcePath,
      await readFile(`${packageRoot}/${sourcePath}`, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const statement of source.statements) {
      assert(
        ts.isExportDeclaration(statement) &&
          statement.exportClause &&
          ts.isNamedExports(statement.exportClause),
        `${entry} deliberately names every export instead of forwarding an implementation module`,
      );
      assert(
        !statement.moduleSpecifier.text.includes('/vendor/'),
        'vendor implementations remain private',
      );
    }
    if (entry === '.') {
      const values = source.statements
        .filter((statement) => !statement.isTypeOnly)
        .flatMap((statement) =>
          statement.exportClause.elements
            .filter((item) => !item.isTypeOnly)
            .map((item) => item.name.text),
        );
      assert.deepEqual(
        values.sort(),
        [
          'CanvasWorld',
          'GameWorld',
          'Simulation',
          'createPlaygroundConfiguration',
          'definePlayground',
          'parsePlaygroundConfiguration',
        ].sort(),
        'the default engine entry remains small',
      );
    }
  }
  const config = ts.readConfigFile(resolve('tsconfig.json'), ts.sys.readFile);
  const options = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd()).options;
  const consumer = resolve('packages/ui/src/index.ts');
  for (const [entry, target] of entries) {
    const name = `@joy-ride/engine${entry === '.' ? '' : `/${entry.slice(2)}`}`;
    const module = ts.resolveModuleName(name, consumer, options, ts.sys).resolvedModule;
    assert.equal(
      module?.resolvedFileName,
      resolve(packageRoot, target.source),
      `resolve supported ${name}`,
    );
  }
  for (const name of [
    'vehicle/presets',
    'rendering/renderer',
    'playground/schema',
    'vendor/engine-sim/engine-sim',
    'src/index.ts',
  ]) {
    assert.equal(
      ts.resolveModuleName(`@joy-ride/engine/${name}`, consumer, options, ts.sys).resolvedModule,
      undefined,
      `hide implementation path ${name}`,
    );
  }
  let consumers = 0;
  async function checkDirectory(directory) {
    for (const item of await readdir(directory, { withFileTypes: true })) {
      if (
        ['node_modules', 'dist', '.output', '.wxt'].includes(item.name) ||
        item.name.startsWith('.')
      )
        continue;
      const path = `${directory}/${item.name}`;
      if (item.isDirectory()) await checkDirectory(path);
      else if (/\.[cm]?[jt]sx?$/.test(item.name)) {
        const source = ts.createSourceFile(
          path,
          await readFile(path, 'utf8'),
          ts.ScriptTarget.Latest,
          true,
        );
        let used = false;
        function inspect(node) {
          if (ts.isStringLiteralLike(node) && node.text.startsWith('@joy-ride/engine/')) {
            used = true;
            assert(
              Object.hasOwn(manifest.exports, `.${node.text.slice('@joy-ride/engine'.length)}`),
              `${path} uses a supported engine entry: ${node.text}`,
            );
          }
          ts.forEachChild(node, inspect);
        }
        inspect(source);
        if (used) consumers++;
      }
    }
  }
  for (const directory of ['packages/browser/src', 'packages/ui/src', 'packages/embed/src', 'apps'])
    await checkDirectory(directory);
  console.log(
    `Engine API boundaries passed: ${entries.length} explicit entrypoints, six default values, private implementation/vendor paths, ${consumers} consumers using supported groups.`,
  );
});
