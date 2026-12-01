import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { startBrowserFixtures } from '../scripts/browser-fixtures.ts';

const root = fileURLToPath(new URL('./browser/', import.meta.url));
const refused = async () => {
  throw new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } });
};

test('browser fixtures reuse only this checkout and leave reused servers running', async () => {
  const create = vi.fn();
  const server = await startBrowserFixtures({
    request: async () => ({ ok: true, json: async () => ({ root }) }),
    create,
  });
  assert.equal(server.origin, 'http://127.0.0.1:5174');
  await server.close();
  assert.equal(create.mock.calls.length, 0);
});

test('browser fixtures refuse a different project on the test port', async () => {
  const create = vi.fn();
  await assert.rejects(
    startBrowserFixtures({
      request: async () => ({ ok: true, json: async () => ({ root: '/another-checkout' }) }),
      create,
    }),
    /Port 5174 is serving another project/,
  );
  assert.equal(create.mock.calls.length, 0);
});

test('browser fixtures start their own Vite config and close only the owned server', async () => {
  const close = vi.fn();
  const listen = vi.fn();
  const create = vi.fn(async () => ({ listen, close }));
  const server = await startBrowserFixtures({ request: refused, create });
  assert.ok(create.mock.calls[0][0].configFile.endsWith('/tests/browser/vite.config.ts'));
  assert.equal(listen.mock.calls.length, 1);
  assert.equal(close.mock.calls.length, 0);
  await server.close();
  assert.equal(close.mock.calls.length, 1);
});

test('browser fixtures clean up a failed server startup', async () => {
  const close = vi.fn();
  await assert.rejects(
    startBrowserFixtures({
      request: refused,
      create: async () => ({
        listen: async () => {
          throw new Error('Port occupied');
        },
        close,
      }),
    }),
    /Port occupied/,
  );
  assert.equal(close.mock.calls.length, 1);
});
