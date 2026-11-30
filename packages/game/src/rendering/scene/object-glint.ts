import { recordDriveCount } from '../performance';
import {
  createGpuProgram,
  deleteGpuProgram,
  gpuUniformLocation,
  setGpuUniforms,
} from '../gpu/webgl-resources';
/** A short GPU-composited glint over a mask captured once when requested. */
export class ObjectGlint {
  private canvas = document.createElement('canvas');
  private mask = document.createElement('canvas');
  private gl = this.canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private startedAt = -Infinity;
  private duration = 680;

  constructor() {
    const gl = this.gl;
    if (!gl) return;
    const vertex = `#version 300 es
      precision highp float;
      out vec2 uv;
      void main() {
        vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
        uv = p;
        gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
      }`;
    const fragment = `#version 300 es
      precision highp float;
      in vec2 uv;
      out vec4 color;
      uniform sampler2D mask;
      uniform vec2 pixel;
      uniform float progress;
      uniform bool dark;
      void main() {
        float shape = texture(mask, uv).a;
        float nearShape = max(max(texture(mask, uv + vec2(pixel.x * 3.0, 0.0)).a,
          texture(mask, uv - vec2(pixel.x * 3.0, 0.0)).a),
          max(texture(mask, uv + vec2(0.0, pixel.y * 3.0)).a,
          texture(mask, uv - vec2(0.0, pixel.y * 3.0)).a));
        float rim = max(0.0, nearShape - shape);
        float sweep = exp(-pow((fract((uv.x + uv.y * 0.28) * 4.0 - progress * 2.2) - 0.5) * 10.0, 2.0));
        float pulse = sin(3.14159265 * progress);
        float alpha = clamp((shape * (0.15 + sweep * 0.6) + rim * 0.75) * pulse, 0.0, 0.78);
        vec3 tint = dark ? vec3(1.0, 0.86, 0.55) : vec3(0.72, 0.38, 0.08);
        color = vec4(tint, alpha);
      }`;
    this.program = createGpuProgram(gl, vertex, fragment, 'Object glint');
    this.texture = gl.createTexture();
    if (!this.texture) {
      deleteGpuProgram(gl, this.program);
      this.program = null;
    }
  }

  trigger(
    width: number,
    height: number,
    dpr: number,
    paint: (context: CanvasRenderingContext2D) => void,
  ) {
    const gl = this.gl;
    if (!gl || !this.program || !this.texture) return;
    this.canvas.width = this.mask.width = Math.ceil(width * dpr);
    this.canvas.height = this.mask.height = Math.ceil(height * dpr);
    const context = this.mask.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);
    paint(context);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.mask);
    this.startedAt = performance.now();
  }

  draw(context: CanvasRenderingContext2D, width: number, height: number, dark: boolean) {
    const gl = this.gl;
    const progress = (performance.now() - this.startedAt) / this.duration;
    if (!gl || !this.program || !this.texture || progress < 0 || progress >= 1) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.uniform1i(gpuUniformLocation(this.program, 'mask'), 0);
    setGpuUniforms(this.program, {
      pixel: [1 / this.canvas.width, 1 / this.canvas.height],
      progress,
      dark: Number(dark),
    });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    recordDriveCount('composited megapixels', (this.canvas.width * this.canvas.height) / 1e6);
    context.drawImage(this.canvas, 0, 0, width, height);
  }

  dispose() {
    if (!this.gl) return;
    if (this.texture) this.gl.deleteTexture(this.texture);
    if (this.program) deleteGpuProgram(this.gl, this.program);
    this.texture = null;
    this.program = null;
  }
}
