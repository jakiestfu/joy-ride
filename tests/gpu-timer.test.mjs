import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { GpuTimer } from '../packages/engine/src/rendering/webgl-fluid/gpu-timer.ts';

test('GPU timer resolves queries asynchronously into the phase that submitted them', () => {
  const extension = { TIME_ELAPSED_EXT: 35007, GPU_DISJOINT_EXT: 36795 };
  const deleted = [];
  let available = false;
  let disjoint = false;
  let nextId = 0;
  const gl = {
    QUERY_RESULT_AVAILABLE: 34919,
    QUERY_RESULT: 34918,
    getExtension: () => extension,
    createQuery: () => ({ id: ++nextId }),
    beginQuery: vi.fn(),
    endQuery: vi.fn(),
    getParameter: () => disjoint,
    getQueryParameter: (_query, parameter) => (parameter === 34919 ? available : 2_500_000),
    deleteQuery: (query) => deleted.push(query.id),
  };
  const first = {};
  const second = {};
  vi.stubGlobal('window', { __driveGpu: first });
  const timer = new GpuTimer(gl);
  assert.equal(timer.supported, true);
  timer.begin('fire.pressure');
  timer.end();
  timer.poll();
  assert.deepEqual(first, {});
  window.__driveGpu = second;
  available = true;
  timer.poll();
  assert.deepEqual(first['fire.pressure'], {
    count: 1,
    ms: 2.5,
    max: 2.5,
    samples: [2.5],
  });
  assert.deepEqual(second, {});
  timer.begin('fire.display');
  timer.end();
  disjoint = true;
  timer.poll();
  assert.deepEqual(second, {});
  assert.deepEqual(deleted, [1, 2]);
  timer.dispose();
});

test('GPU timer leaves unsupported WebGL contexts unmeasured', () => {
  vi.stubGlobal('window', { __driveGpu: {} });
  const timer = new GpuTimer({ getExtension: () => null });
  assert.equal(timer.supported, false);
  timer.begin('fire.pressure');
  timer.end();
  timer.poll();
  assert.deepEqual(window.__driveGpu, {});
});

test('GPU timer creates no queries without an explicit profiling target', () => {
  const createQuery = vi.fn();
  vi.stubGlobal('window', {});
  const timer = new GpuTimer({
    getExtension: () => ({ TIME_ELAPSED_EXT: 35007, GPU_DISJOINT_EXT: 36795 }),
    createQuery,
  });
  timer.begin('fire.pressure');
  assert.equal(createQuery.mock.calls.length, 0);
});
