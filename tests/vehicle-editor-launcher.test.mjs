import { test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { launchVehicleEditor, vehicleEditorUrl } from '../scripts/vehicle-editor.ts';

const root = fileURLToPath(new URL('../apps/vehicle-editor', import.meta.url));
const identity = () => Promise.resolve({ ok: true, json: async () => ({ root }) });
const refused = () =>
  Promise.reject(new TypeError('fetch failed', { cause: { code: 'ECONNREFUSED' } }));
const processStub = () => Object.assign(new EventEmitter(), { kill: vi.fn(), unref: vi.fn() });

test('vehicle editor reuses the running editor and opens its developer page', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const browser = processStub(),
    run = vi.fn(() => browser);
  assert.equal(await launchVehicleEditor({}, { request: identity, run }), null);
  assert.equal(run.mock.calls.length, 1);
  assert.ok(run.mock.calls[0][1].includes(vehicleEditorUrl));
  assert.equal(browser.unref.mock.calls.length, 1);
});

test('vehicle editor refuses another project on port 5175', async () => {
  const run = vi.fn();
  await assert.rejects(
    launchVehicleEditor(
      { open: false },
      {
        request: async () => ({ ok: true, json: async () => ({ root: '/another-project' }) }),
        run,
      },
    ),
    /Port 5175 is serving another project/,
  );
  assert.equal(run.mock.calls.length, 0);
});

test('vehicle editor starts the standalone Vite editor when needed', async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const server = processStub(),
    run = vi.fn(() => server);
  const request = vi.fn().mockImplementationOnce(refused).mockImplementation(identity);
  assert.equal(await launchVehicleEditor({ open: false }, { request, run }), server);
  assert.equal(run.mock.calls.length, 1);
  assert.ok(run.mock.calls[0][1][0].endsWith('/vite/bin/vite.js'));
  assert.ok(run.mock.calls[0][1].includes('--strictPort'));
  assert.ok(run.mock.calls[0][1].includes('5175'));
  assert.equal(run.mock.calls[0][2].cwd, root);
  assert.equal(server.kill.mock.calls.length, 0);
});

test('vehicle editor stops its own failed startup without opening a browser', async () => {
  const server = processStub();
  const run = vi.fn(() => {
    queueMicrotask(() => server.emit('error', new Error('Server failed')));
    return server;
  });
  await assert.rejects(launchVehicleEditor({}, { request: refused, run }), /Server failed/);
  assert.equal(run.mock.calls.length, 1);
  assert.equal(server.kill.mock.calls.length, 1);
});
