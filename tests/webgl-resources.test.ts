import { describe, expect, test } from 'vitest';
import {
  createGpuProgram,
  deleteGpuProgram,
  gpuUniformLocation,
  gpuAttributeLocation,
  setGpuUniforms,
  bindGpuAttributes,
  createGpuBuffer,
  createGpuSurface,
  bindGpuSurface,
} from '../packages/engine/src/rendering/gpu/webgl-resources';
import { WebGLSurfaceState } from '../packages/engine/src/rendering/gpu/webgl-state';
import { webgl } from './helpers/webgl.mjs';

const vertex = 'attribute vec2 position; void main() { gl_Position = vec4(position, 0., 1.); }';
const fragment = 'precision highp float; void main() { gl_FragColor = vec4(1.); }';
const uniforms = [
  { name: 'opacity', type: 0x1406 },
  { name: 'lights[0]', type: 0x8b52, size: 12 },
];
const attributes = [{ name: 'position', type: 0x8b50 }];

describe('TWGL resource ownership', () => {
  test('reflects once, preserves array locations and instanced byte layouts, and releases shaders', () => {
    const gl = webgl({ uniforms, attributes });
    const program = createGpuProgram(gl, vertex, fragment, 'test');
    expect([...gl.live].map((r) => r.kind)).toEqual(['program']);
    const buffer = createGpuBuffer(gl, new Float32Array(10));
    const reflectionCalls = gl.calls.length;
    for (let frame = 0; frame < 100; frame++) {
      expect(gpuUniformLocation(program, 'lights[0]')).toBe('lights[0]');
      expect(gpuAttributeLocation(program, 'position')).toBe(0);
    }
    expect(gl.calls.length).toBe(reflectionCalls);
    expect(gpuUniformLocation(program, 'optimizedOut')).toBeNull();
    setGpuUniforms(program, { opacity: 0.5, lights: new Float32Array(48) });
    expect(gl.calls).toContainEqual(['uniform1f', 'opacity', 0.5]);
    expect(gl.calls.find((call) => call[0] === 'uniform4fv')?.[2]).toHaveLength(48);
    bindGpuAttributes(gl, program, {
      position: { buffer, numComponents: 2, stride: 40, offset: 32, divisor: 1 },
    });
    expect(gl.calls).toContainEqual(['vertexAttribPointer', 0, 2, gl.FLOAT, false, 40, 32]);
    expect(gl.calls).toContainEqual(['vertexAttribDivisor', 0, 1]);
    deleteGpuProgram(gl, program);
    gl.deleteBuffer(buffer);
    expect(gl.live.size).toBe(0);
    expect(() => gpuUniformLocation(program, 'opacity')).toThrow('disposed');
  });

  test.each(['compile', 'link', 'reflection'])(
    'cleans temporary resources after %s failure',
    (fail) => {
      const gl = webgl({ fail, uniforms });
      expect(() => createGpuProgram(gl, vertex, fragment, 'test')).toThrow();
      expect(gl.live.size).toBe(0);
    },
  );

  test.each([
    [0x8058, 0x1401, 0x2601],
    [0x881a, 0x140b, 0x2600],
    [0x8814, 0x1406, 0x2601],
  ])('retains explicit target format %s, type %s, filter %s', (format, type, filter) => {
    const gl = webgl();
    const surface = createGpuSurface(gl, 64, 32, format, type, filter, 'paint');
    expect(gl.calls).toContainEqual([
      'texImage2D',
      gl.TEXTURE_2D,
      0,
      format,
      64,
      32,
      0,
      gl.RGBA,
      type,
      null,
    ]);
    expect(gl.calls).toContainEqual([
      'texParameteri',
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      filter,
    ]);
    expect(gl.calls).toContainEqual([
      'texParameteri',
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE,
    ]);
    bindGpuSurface(gl, surface, 64, 32);
    expect(gl.calls.at(-1)).toEqual(['viewport', 0, 0, 64, 32]);
    bindGpuSurface(gl, null, 800, 600);
    expect(gl.calls.at(-1)).toEqual(['viewport', 0, 0, 800, 600]);
    // Helpers do not hide the resources: their caller remains responsible for disposal.
    gl.deleteTexture(surface.texture);
    gl.deleteFramebuffer(surface.framebuffer);
    expect(gl.live.size).toBe(0);
  });

  test.each(['texture', 'framebuffer', 'incomplete'])(
    'cleans partial target allocation after %s failure',
    (fail) => {
      const gl = webgl({ fail });
      expect(() =>
        createGpuSurface(gl, 64, 32, gl.RGBA8, gl.UNSIGNED_BYTE, gl.NEAREST, 'paint'),
      ).toThrow();
      expect(gl.live.size).toBe(0);
    },
  );

  test('GPU checkpoints restore caller bindings and remain reusable without CPU pixel readback', () => {
    const gl = webgl();
    const target = createGpuSurface(gl, 64, 32, gl.RGBA16F, gl.HALF_FLOAT, gl.NEAREST, 'smoke');
    const read = {},
      draw = {},
      texture = {};
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, read);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, draw);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const checkpoint = new WebGLSurfaceState(
      gl,
      target.framebuffer,
      64,
      32,
      gl.RGBA16F,
      gl.HALF_FLOAT,
    );
    checkpoint.restore(target.framebuffer);
    checkpoint.restore(target.framebuffer);
    expect(gl.calls.filter((call) => call[0] === 'blitFramebuffer')).toHaveLength(3);
    expect(gl.getParameter(gl.READ_FRAMEBUFFER_BINDING)).toBe(read);
    expect(gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING)).toBe(draw);
    expect(gl.getParameter(gl.TEXTURE_BINDING_2D)).toBe(texture);
    checkpoint.dispose();
    checkpoint.dispose();
    expect(() => checkpoint.restore(target.framebuffer)).toThrow('disposed');
    gl.deleteTexture(target.texture);
    gl.deleteFramebuffer(target.framebuffer);
    expect(gl.live.size).toBe(0);
  });
});
