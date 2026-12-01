import { test } from 'vitest';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { webgl } from './helpers/webgl.mjs';
import { createGpuProgram } from '../packages/engine/src/rendering/gpu/webgl-resources';
test('browser toy performance regressions', async () => {
  {
    const { PageSurfaceTones } =
      await import('../packages/engine/src/rendering/scene/surface-tone.ts');
    let hitTests = 0;
    let localDark = true;
    const samples = new PageSurfaceTones(() => {
      hitTests++;
      return localDark;
    });
    const car = {},
      otherCar = {};
    for (let frame = 0; frame < 120; frame++)
      assert.equal(samples.at(car, { x: 100, y: 100 }, false, (frame * 1000) / 60), true);
    assert.equal(hitTests, 24, 'a stationary car samples local surfaces at most 12.5 times/sec');
    samples.at(otherCar, { x: 100, y: 100 }, false, 2000);
    assert.equal(hitTests, 25, 'each vehicle owns its sample');
    localDark = false;
    assert.equal(
      samples.at(car, { x: 200, y: 100 }, false, 2000),
      false,
      'large movement samples immediately instead of reusing the previous panel',
    );
    localDark = true;
    assert.equal(
      samples.at(car, { x: 200, y: 100 }, true, 2001),
      true,
      'a page theme change invalidates the fallback immediately',
    );
    localDark = false;
    assert.equal(
      samples.at(car, { x: 200, y: 100 }, true, 2082),
      false,
      'stationary local theme changes are seen within 80ms',
    );
    const { WebGLFluid } = await import('../packages/engine/src/rendering/webgl-fluid/solver.ts');
    const fluid = Object.create(WebGLFluid.prototype);
    let attributeLookups = 0,
      uniformLookups = 0,
      uploads = 0,
      displayPasses = 0,
      composites = 0;
    const uploaded = new Map();
    const gl = Object.assign(
      webgl({
        uniforms: [
          { name: 'smokeColor', type: 0x8b51 },
          ...['darkBackground', 'vehicleLightCount', 'flamePalette', 'agePalette'].map((name) => ({
            name,
            type: 0x1404,
          })),
          { name: 'lifecycleOpacity', type: 0x1406 },
          ...['vehicleLightPosition[0]', 'vehicleLightShape[0]', 'vehicleLightColor[0]'].map(
            (name) => ({ name, type: 0x8b52, size: 12 }),
          ),
        ],
      }),
      {
        ARRAY_BUFFER: 0,
        FLOAT: 0,
        FRAMEBUFFER: 0,
        COLOR_BUFFER_BIT: 0,
        useProgram() {},
        bindBuffer() {},
        enableVertexAttribArray() {},
        vertexAttribPointer() {},
        getAttribLocation() {
          attributeLookups++;
          return 0;
        },
        getUniformLocation(_program, name) {
          uniformLookups++;
          return name;
        },
        uniform1i() {},
        uniform1f() {},
        uniform3f() {},
        uniform4fv(name, data) {
          uploads++;
          uploaded.set(name, [...data]);
        },
        bindFramebuffer() {},
        viewport() {},
        clearColor() {},
        clear() {},
      },
    );
    const program = createGpuProgram(
      gl,
      'void main() { gl_Position = vec4(0.); }',
      'void main() {}',
      'display test',
    );
    Object.assign(fluid, {
      gl,
      programs: { display: program },
      positions: { display: 0 },
      quad: {},
      active: true,
      lost: false,
      ghostField: false,
      tint: 'natural',
      width: 800,
      height: 600,
      canvas: { width: 800, height: 600 },
      dye: { read: {} },
      flameOrigin: { x: 0, y: 0 },
      lightPositions: new Float32Array(48),
      lightShapes: new Float32Array(48),
      lightColors: new Float32Array(48),
      align() {},
      bindWalls() {},
      texture() {},
      vec2() {},
      draw() {
        displayPasses++;
      },
    });
    for (let pass = 0; pass < 1000; pass++) fluid.use('display');
    assert.equal(attributeLookups, 0, 'simulation passes reuse linked attribute locations');
    const lights = Array.from({ length: 12 }, (_, i) => ({
      point: { x: i * 10, y: i * 5 },
      range: 300,
      radius: 10,
      direction: { x: 1, y: 0 },
      spread: 0.14,
      color: [1, 0.5, 0.25],
      intensity: 0.8,
    }));
    const context = {
      drawImage() {
        composites++;
      },
    };
    fluid.drawTo(context, {}, true, lights);
    const preparedLookups = uniformLookups;
    const initialUploads = uploads;
    for (let toggle = 0; toggle < 100; toggle++) {
      fluid.drawTo(context, {}, true, []);
      fluid.drawTo(context, {}, true, lights);
    }
    assert.equal(
      uniformLookups,
      preparedLookups,
      'repeated lighting toggles do not query GL locations',
    );
    assert.equal(
      uploads - initialUploads,
      300,
      'twelve lights upload in three batches, not 36 individual calls',
    );
    assert.equal(uploaded.get('vehicleLightPosition[0]')[44], 110);
    assert.equal(uploaded.get('vehicleLightPosition[0]')[46], 300);
    assert.equal(uploaded.get('vehicleLightShape[0]')[44], 1);
    assert.equal(uploaded.get('vehicleLightColor[0]')[45], 0.5);
    assert.equal(displayPasses, 201, 'one display render pass per active presentation');
    assert.equal(composites, displayPasses, 'each display pass is composited exactly once');
    fluid.active = false;
    for (let frame = 0; frame < 120; frame++) fluid.drawTo(context, {}, true, lights);
    assert.equal(displayPasses, 201, 'inactive effects submit zero render calls');
    fluid.active = true;
    fluid.lost = true;
    fluid.drawTo(context, {}, true, lights);
    assert.equal(displayPasses, 201, 'a lost graphics context submits zero render calls');
    const work = {
      surfaceSampling: {
        stationaryFrames: 120,
        stationaryHitTests: 24,
        movementAndThemeHitTests: hitTests - 24,
      },
      graphicsCache: {
        attributeLookups,
        uniformLookups,
        repeatedUniformLookups: uniformLookups - preparedLookups,
      },
      uploads: { lightBatches: uploads, repeatedLightBatches: uploads - initialUploads },
      rendering: {
        activePresentations: 201,
        displayPasses,
        composites,
        inactivePresentations: 120,
        inactiveDrawCalls: 0,
        lostContextDrawCalls: 0,
      },
    };
    const output = process.argv
      .find((argument) => argument.startsWith('--metrics-output='))
      ?.slice('--metrics-output='.length);
    if (output) await writeFile(output, JSON.stringify(work, null, 2) + '\n');
    console.log(JSON.stringify(work));
    console.log(
      'Browser-toy performance checks passed: bounded surface samples, cached GL attributes and batched lighting.',
    );
  }
});
