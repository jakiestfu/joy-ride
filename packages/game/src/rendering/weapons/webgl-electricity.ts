import {
  createGpuProgram,
  deleteGpuProgram,
  setGpuUniforms,
  bindGpuAttributes,
} from '../gpu/webgl-resources';
import { electricityVertex, electricityFragment } from './electricity-shaders';

/** A simulation or a cached local field projected into the current camera. */
export type ElectricityInstanceSource = {
  writeInstances(output: Float32Array, offset?: number): number;
};

export type ElectricityStyle = {
  dark?: boolean;
  /** Stable noise coordinates across camera movement/zoom. */
  noiseOrigin?: readonly [number, number];
  noiseScale?: number;
  exposure?: number;
  color?: readonly [number, number, number];
  corona?: readonly [number, number, number];
};
/** One transparent, instanced discharge batch. No bloom buffers or GPU readbacks. */
export class WebGLElectricity {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private program!: WebGLProgram;
  private buffer!: WebGLBuffer;
  private vao!: WebGLVertexArrayObject;

  private readonly data = new Float32Array(8192 * 10);
  private width = 1;
  private height = 1;
  private lost = false;
  private disposed = false;
  private readonly onLost = (event: Event) => {
    event.preventDefault();
    this.lost = true;
  };
  private readonly onRestored = () => {
    if (!this.disposed) {
      this.initialize();
      this.lost = false;
    }
  };

  constructor(canvas = document.createElement('canvas')) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error('WebGL2 is required for electricity');
    this.gl = gl;
    this.initialize();
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }
  private initialize() {
    const gl = this.gl;
    const program = createGpuProgram(gl, electricityVertex, electricityFragment, 'Electricity');
    const buffer = gl.createBuffer(),
      vao = gl.createVertexArray();
    if (!buffer || !vao) {
      deleteGpuProgram(gl, program);
      gl.deleteBuffer(buffer);
      gl.deleteVertexArray(vao);
      throw new Error('Unable to allocate electricity renderer');
    }
    this.program = program;
    this.buffer = buffer;
    this.vao = vao;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    bindGpuAttributes(gl, program, {
      aStart: { buffer, numComponents: 2, stride: 40, offset: 0, divisor: 1 },
      aEnd: { buffer, numComponents: 2, stride: 40, offset: 8, divisor: 1 },
      aStyle: { buffer, numComponents: 4, stride: 40, offset: 16, divisor: 1 },
      aDistance: { buffer, numComponents: 2, stride: 40, offset: 32, divisor: 1 },
    });
    gl.bindVertexArray(null);
  }
  resize(width: number, height: number, pixelRatio = 1) {
    if (this.disposed) return;
    this.width = Math.max(1, Number.isFinite(width) ? width : 1);
    this.height = Math.max(1, Number.isFinite(height) ? height : 1);
    const ratio = Math.min(
      2,
      Math.max(0.25, Number.isFinite(pixelRatio) ? pixelRatio : 1),
      Math.sqrt(3_000_000 / (this.width * this.height)),
      4096 / this.width,
      4096 / this.height,
    );
    const w = Math.ceil(this.width * ratio),
      h = Math.ceil(this.height * ratio);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
  render(
    simulation: ElectricityInstanceSource | readonly ElectricityInstanceSource[],
    time: number,
    style: ElectricityStyle = {},
  ) {
    if (this.lost || this.disposed) return 0;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let count = 0;
    if (Array.isArray(simulation)) {
      for (const field of simulation) count += field.writeInstances(this.data, count);
    } else count = (simulation as ElectricityInstanceSource).writeInstances(this.data);
    if (!count) return 0;
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, count * 10);
    setGpuUniforms(this.program, {
      uViewport: [this.width, this.height],
      uTime: time,
      uNoiseOrigin: style.noiseOrigin ?? [0, 0],
      uNoiseScale: style.noiseScale ?? 1,
      uDark: style.dark === false ? 0 : 1,
      uExposure: style.exposure ?? 0.95,
      uColor: style.color ?? [0.14, 0.64, 1],
      uCorona: style.corona ?? [0.28, 0.13, 1],
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, style.dark === false ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
    gl.bindVertexArray(null);
    return count;
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.gl.deleteBuffer(this.buffer);
    deleteGpuProgram(this.gl, this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
