import {
  createGpuProgram,
  deleteGpuProgram,
  gpuUniformLocation,
  bindGpuAttributes,
} from '../gpu/webgl-resources';
import type { Vec2 } from '../../vehicle/simulation';
import { recordDriveTiming } from '../performance';
import { overlayZIndex } from '../scene/page-layers';

export type SparkRenderParticle = {
  start: Vec2;
  end: Vec2;
  motion: Vec2;
  age: number;
  life: number;
  size: number;
  kind: 0 | 1 | 2 | 3 | 4 | 5;
  seed: number;
  color?: readonly [number, number, number];
};

export type ElectricalSparkPalette = {
  color: readonly [number, number, number];
  corona: readonly [number, number, number];
};
export const defaultElectricalSparkPalette: ElectricalSparkPalette = {
  color: [0.14, 0.64, 1],
  corona: [0.28, 0.13, 1],
};

const stride = 14;
// Each quad is an analytic capsule. The core stays subpixel sharp while the
// surrounding glow is integrated by the GPU; no sprite textures or blur pass.
const sparkVertex = `#version 300 es
precision highp float;
in vec2 aStart, aEnd, aMotion;
in vec4 aStyle;
in float aSeed;
in vec3 aColor;
uniform vec2 uViewport;
uniform vec4 uDisturbance;
uniform float uDisturbanceRadius;
out vec2 vLocal;
out float vLength, vCooling, vKind, vSeed, vSize;
out vec3 vColor;

vec2 emberPosition(float t) {
  float s = aSeed * 6.2831853;
  // Two incommensurate eddies give some firebrands a short reverse turn.
  // Their amplitudes and periods differ per particle, like turbulent lofting.
  float slow = 3.0 + fract(aSeed * 73.19) * 3.1;
  float fast = 7.5 + fract(aSeed * 41.73) * 6.2;
  vec2 eddy = vec2(
    (sin(slow*t+s*2.3)-sin(s*2.3)) * (5.0+fract(aSeed*91.7)*13.0)
      + (sin(fast*t-s*3.1)-sin(-s*3.1))*3.5,
    (cos(slow*t+s*1.7)-cos(s*1.7))*4.0
      + (sin(fast*t+s*4.7)-sin(s*4.7))*2.5);
  vec2 travel = aMotion*t + vec2(0.0, -t*t*(24.0+fract(aSeed*19.3)*38.0));
  vec2 point = aStart + travel + eddy;
  vec2 fromGust = point-uDisturbance.xy;
  float nearGust = exp(-dot(fromGust,fromGust) /
    max(1.0,uDisturbanceRadius*uDisturbanceRadius));
  vec2 turn = vec2(-fromGust.y,fromGust.x) /
    max(length(fromGust),14.0);
  point += (uDisturbance.zw*0.17+turn*length(uDisturbance.zw)*0.055)
    * nearGust * t;
  return point;
}

void main() {
  float age = aStyle.x;
  vCooling = clamp(age/max(aStyle.y,0.001),0.0,1.0);
  vKind = aStyle.w;
  vSeed = aSeed;
  vColor = aColor;
  vSize = aStyle.z;
  vec2 start = aStart;
  vec2 end = aEnd;
  if (vKind > 4.5) {
    // Pickup motes remain circular while their world-space positions drift independently.
    start = end;
  } else if (vKind > 1.5 && vKind < 2.5) {
    start = emberPosition(max(0.0,age-(0.018+fract(aSeed*17.2)*0.024)));
    end = emberPosition(age);
  } else if (vKind > 2.5 && vKind < 3.5) {
    vec2 axis = vec2(cos(aSeed*6.2831853),sin(aSeed*6.2831853));
    start = aStart-axis*aStyle.z*0.12;
    end = aStart+axis*aStyle.z*0.12;
  }
  vec2 delta = end-start;
  float lengthPx = max(length(delta),0.01);
  vec2 axis = lengthPx < 0.1 ? vec2(1.0,0.0) : delta/lengthPx;
  vec2 normal = vec2(-axis.y,axis.x);
  vec2 corner[6] = vec2[6](
    vec2(0.0,-1.0),vec2(0.0,1.0),vec2(1.0,-1.0),
    vec2(1.0,-1.0),vec2(0.0,1.0),vec2(1.0,1.0));
  vec2 uv = corner[gl_VertexID];
  float radius = vKind > 4.5 ? max(7.0,aStyle.z*4.5) :
    vKind > 3.5 ? max(7.0,aStyle.z*5.0) :
    vKind > 2.5 ? max(12.0,aStyle.z*2.4) :
    vKind > 1.5 ? max(8.0,aStyle.z*4.5) : max(7.0,aStyle.z*3.0);
  float axial = mix(-radius,lengthPx+radius,uv.x);
  float across = uv.y*radius;
  vLocal = vec2(axial,across);
  vLength = lengthPx;
  vec2 position = start+axis*axial+normal*across;
  gl_Position = vec4(position/uViewport*vec2(2.0,-2.0)+vec2(-1.0,1.0),0.0,1.0);
}`;

const sparkFragment = `#version 300 es
precision highp float;
in vec2 vLocal;
in float vLength, vCooling, vKind, vSeed, vSize;
in vec3 vColor;
uniform float uFade;
uniform vec2 uViewport;
uniform int uWallCount;
uniform vec4 uWalls[32];
uniform vec3 uElectricColor;
uniform vec3 uElectricCorona;
out vec4 color;
void main() {
  vec2 pixel = vec2(gl_FragCoord.x,uViewport.y-gl_FragCoord.y);
  for (int index=0;index<32;index++) {
    if (index>=uWallCount) break;
    vec4 wall = uWalls[index];
    if (pixel.x>=wall.x && pixel.x<=wall.z &&
      pixel.y>=wall.y && pixel.y<=wall.w) discard;
  }
  float dist = length(vLocal-vec2(clamp(vLocal.x,0.0,vLength),0.0));
  float aa = max(0.7,fwidth(dist));
  bool ember = vKind>1.5 && vKind<2.5;
  bool flash = vKind>2.5 && vKind<3.5;
  bool electrical = vKind>3.5 && vKind<4.5;
  if (vKind>4.5) {
    float body = exp(-dist*dist/max(0.6,vSize*vSize*0.85));
    float glow = exp(-dist*dist/max(1.5,vSize*vSize*5.0));
    float life = 1.0-smoothstep(0.4,1.0,vCooling);
    float alpha = clamp(body+glow*0.22,0.0,1.0)*life*uFade;
    color = vec4(mix(vColor,vec3(1.0),body*0.85),alpha);
    return;
  }
  if (electrical) {
    float heat = pow(1.0-vCooling,0.85+vSeed*0.25);
    float coreRadius = 0.3+vSize*0.2;
    float core = 1.0-smoothstep(max(0.0,coreRadius-aa*0.7),coreRadius+aa*0.7,dist);
    float sheath = exp(-dist*dist/max(0.6,vSize*vSize*2.5));
    float glow = exp(-dist*dist/max(4.0,vSize*vSize*15.0));
    float flicker = 0.88+0.12*sin(vSeed*157.0+vCooling*52.0);
    vec3 cool = mix(uElectricCorona,uElectricColor,sheath);
    cool = mix(cool,vec3(0.92,0.985,1.0),core*heat*0.93);
    float alpha = clamp(core+sheath*0.28+glow*0.13,0.0,1.0)*heat*flicker*uFade;
    color = vec4(cool,alpha);
    return;
  }
  float heat = pow(1.0-vCooling,
    ember?0.55:flash?1.8:0.55+vSeed*0.8);
  // Cold metal loses its white core before its amber afterglow.
  float coreRadius = flash?2.0:ember?0.32+vSize*0.26:0.38+vSize*0.13;
  float core = 1.0-smoothstep(coreRadius-aa,coreRadius+aa,dist);
  float rim = 1.0-smoothstep(coreRadius+0.55-aa,coreRadius+0.55+aa,dist);
  float haloRadius = flash?7.0:ember?2.8+vSize*0.9:2.6+vSize*0.45;
  float glow = exp(-dist*dist/(haloRadius*haloRadius));
  float flicker = ember ? 0.83+0.17*sin(vSeed*139.1+vCooling*31.0) : 1.0;
  float alpha = clamp(core+rim*0.3+glow*(ember?0.22:0.18),0.0,1.0);
  alpha *= heat*flicker*uFade;
  vec3 orange = mix(vec3(0.85,0.16,0.012),vec3(1.0,0.53,0.07),heat);
  vec3 hot = mix(orange,vec3(1.0,0.88,0.45),
    clamp(rim*heat*1.3,0.0,1.0));
  hot = mix(hot,vec3(1.0,0.99,0.87),core*heat*0.85);
  if (flash) {
    hot = mix(vec3(1.0,0.44,0.025),vec3(1.0,0.96,0.62),core);
    alpha = max(alpha,glow*0.5*heat*uFade);
  }
  color = vec4(hot,alpha);
}`;

/** Draws all spark types as one GPU instanced batch in a local transparent region. */
export class WebGLSparks {
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly viewportUniform: WebGLUniformLocation | null;
  private readonly fadeUniform: WebGLUniformLocation | null;
  private readonly wallCountUniform: WebGLUniformLocation | null;
  private readonly wallsUniform: WebGLUniformLocation | null;
  private readonly disturbanceUniform: WebGLUniformLocation | null;
  private readonly disturbanceRadiusUniform: WebGLUniformLocation | null;
  private readonly electricColorUniform: WebGLUniformLocation | null;
  private readonly electricCoronaUniform: WebGLUniformLocation | null;
  private readonly wallData = new Float32Array(32 * 4);
  private data = new Float32Array(256 * stride);
  private lost = false;
  private overlayHost: HTMLCanvasElement | null = null;

  constructor() {
    // Keep the backing surface stable while the spark bounds grow and shrink.
    // Resizing a WebGL canvas recreates its drawing buffer and stalls compositing.
    this.canvas.width = 512;
    this.canvas.height = 512;
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: true,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error('WebGL2 is required for spark particles');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    const program = createGpuProgram(gl, sparkVertex, sparkFragment, 'Spark');
    const buffer = gl.createBuffer();
    if (!buffer) {
      deleteGpuProgram(gl, program);
      throw new Error('Unable to allocate spark buffer');
    }
    this.program = program;
    this.buffer = buffer;
    this.viewportUniform = gpuUniformLocation(program, 'uViewport');
    this.fadeUniform = gpuUniformLocation(program, 'uFade');
    this.wallCountUniform = gpuUniformLocation(program, 'uWallCount');
    this.wallsUniform = gpuUniformLocation(program, 'uWalls[0]');
    this.disturbanceUniform = gpuUniformLocation(program, 'uDisturbance');
    this.disturbanceRadiusUniform = gpuUniformLocation(program, 'uDisturbanceRadius');
    this.electricColorUniform = gpuUniformLocation(program, 'uElectricColor');
    this.electricCoronaUniform = gpuUniformLocation(program, 'uElectricCorona');
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    bindGpuAttributes(gl, program, {
      aStart: { buffer, numComponents: 2, stride: 56, offset: 0, divisor: 1 },
      aEnd: { buffer, numComponents: 2, stride: 56, offset: 8, divisor: 1 },
      aMotion: { buffer, numComponents: 2, stride: 56, offset: 16, divisor: 1 },
      aStyle: { buffer, numComponents: 4, stride: 56, offset: 24, divisor: 1 },
      aSeed: { buffer, numComponents: 1, stride: 56, offset: 40, divisor: 1 },
      aColor: { buffer, numComponents: 3, stride: 56, offset: 44, divisor: 1 },
    });
  }

  clear() {
    if (this.lost || !this.overlayHost || this.canvas.style.display === 'none') return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (this.canvas.style.display !== 'none') this.canvas.style.display = 'none';
  }

  dispose() {
    this.canvas.remove();
    this.overlayHost = null;
    deleteGpuProgram(this.gl, this.program);
    this.gl.deleteBuffer(this.buffer);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.lost = true;
  }

  private mountOverlay(
    host: HTMLCanvasElement,
    visible: { width: number; height: number },
    ratio: number,
  ) {
    if (this.overlayHost !== host) {
      this.canvas.remove();
      this.overlayHost = host;
      this.canvas.dataset.jrOverlay = '';
      this.canvas.style.position = host.style.position === 'absolute' ? 'absolute' : 'fixed';
      this.canvas.style.pointerEvents = 'none';
      // Effects share the world layer, including hosts without an explicit z-index.
      this.canvas.style.zIndex = host.style.zIndex || overlayZIndex('world');
      document.body.append(this.canvas);
    }
    if (this.canvas.style.display !== 'block') this.canvas.style.display = 'block';
    const overlay = host.hasAttribute('data-jr-overlay');
    const absolute = overlay && host.style.position === 'absolute';
    const position = absolute ? 'absolute' : 'fixed';
    const translate = absolute ? host.style.translate : '';
    if (this.canvas.style.position !== position) this.canvas.style.position = position;
    if (this.canvas.style.translate !== translate) this.canvas.style.translate = translate;
    const rect = overlay ? { left: 0, top: 0 } : host.getBoundingClientRect();
    const left = `${rect.left}px`,
      top = `${rect.top}px`;
    const width = `${visible.width}px`,
      height = `${visible.height}px`;
    if (this.canvas.style.left !== left) this.canvas.style.left = left;
    if (this.canvas.style.top !== top) this.canvas.style.top = top;
    if (this.canvas.style.width !== width) this.canvas.style.width = width;
    if (this.canvas.style.height !== height) this.canvas.style.height = height;
    const cols = Math.ceil(visible.width * ratio);
    const rows = Math.ceil(visible.height * ratio);
    if (this.canvas.width !== cols || this.canvas.height !== rows) {
      this.canvas.width = cols;
      this.canvas.height = rows;
    }
  }

  draw(
    context: CanvasRenderingContext2D,
    particles: SparkRenderParticle[],
    fade: number,
    visible: { width: number; height: number },
    pixelRatio = 1,
    host?: HTMLCanvasElement,
    walls: readonly { x: number; y: number; width: number; height: number }[] = [],
    disturbance?: { point: Vec2; velocity: Vec2; radius: number },
    electricalPalette: ElectricalSparkPalette = defaultElectricalSparkPalette,
  ) {
    if (this.lost || !particles.length || fade <= 0) {
      this.clear();
      return;
    }
    const rendered = particles.filter((particle) => {
      const end =
        particle.kind === 2
          ? emberPosition(particle.start, particle.motion, particle.age, particle.seed)
          : particle.end;
      return (
        end.x > -64 && end.x < visible.width + 64 && end.y > -64 && end.y < visible.height + 64
      );
    });
    if (!rendered.length) {
      this.clear();
      return;
    }
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const particle of rendered) {
      const end =
        particle.kind === 2
          ? emberPosition(particle.start, particle.motion, particle.age, particle.seed)
          : particle.end;
      const start =
        particle.kind === 2
          ? emberPosition(
              particle.start,
              particle.motion,
              Math.max(0, particle.age - 0.045),
              particle.seed,
            )
          : particle.start;
      left = Math.min(left, start.x, end.x);
      right = Math.max(right, start.x, end.x);
      top = Math.min(top, start.y, end.y);
      bottom = Math.max(bottom, start.y, end.y);
    }
    const x = host ? 0 : Math.floor((left - 16) / 32) * 32;
    const y = host ? 0 : Math.floor((top - 16) / 32) * 32;
    const width = host ? visible.width : Math.max(32, Math.ceil((right + 16 - x) / 32) * 32);
    const height = host ? visible.height : Math.max(32, Math.ceil((bottom + 16 - y) / 32) * 32);
    const ratio = Math.min(2, Math.max(1, pixelRatio));
    const cols = Math.ceil(width * ratio),
      rows = Math.ceil(height * ratio);
    if (host) this.mountOverlay(host, visible, ratio);
    else {
      if (cols > this.canvas.width) this.canvas.width = Math.ceil(cols / 256) * 256;
      if (rows > this.canvas.height) this.canvas.height = Math.ceil(rows / 256) * 256;
    }
    if (this.data.length < rendered.length * stride)
      this.data = new Float32Array(Math.max(rendered.length * stride, this.data.length * 2));
    let offset = 0;
    for (const particle of rendered) {
      this.data[offset] = (particle.start.x - x) * ratio;
      this.data[offset + 1] = (particle.start.y - y) * ratio;
      this.data[offset + 2] = (particle.end.x - x) * ratio;
      this.data[offset + 3] = (particle.end.y - y) * ratio;
      this.data[offset + 4] = particle.motion.x * ratio;
      this.data[offset + 5] = particle.motion.y * ratio;
      this.data[offset + 6] = particle.age;
      this.data[offset + 7] = particle.life;
      this.data[offset + 8] = particle.size * ratio;
      this.data[offset + 9] = particle.kind;
      this.data[offset + 10] = particle.seed;
      this.data[offset + 11] = particle.color?.[0] ?? 1;
      this.data[offset + 12] = particle.color?.[1] ?? 1;
      this.data[offset + 13] = particle.color?.[2] ?? 1;
      offset += stride;
    }
    const gl = this.gl;
    const gpuStarted = performance.now();
    const viewportY = host ? 0 : this.canvas.height - rows;
    gl.viewport(0, viewportY, cols, rows);
    if (!host) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, viewportY, cols, rows);
    }
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, offset), gl.DYNAMIC_DRAW);
    gl.uniform2f(this.viewportUniform, cols, rows);
    gl.uniform1f(this.fadeUniform, fade);
    gl.uniform3f(this.electricColorUniform, ...electricalPalette.color);
    gl.uniform3f(this.electricCoronaUniform, ...electricalPalette.corona);
    if (disturbance) {
      gl.uniform4f(
        this.disturbanceUniform,
        (disturbance.point.x - x) * ratio,
        (disturbance.point.y - y) * ratio,
        disturbance.velocity.x * ratio,
        disturbance.velocity.y * ratio,
      );
      gl.uniform1f(this.disturbanceRadiusUniform, disturbance.radius * ratio);
    } else {
      gl.uniform4f(this.disturbanceUniform, -1e5, -1e5, 0, 0);
      gl.uniform1f(this.disturbanceRadiusUniform, 1);
    }
    const wallCount = Math.min(32, walls.length);
    for (let index = 0; index < wallCount; index++) {
      const wall = walls[index],
        offset = index * 4;
      this.wallData[offset] = (wall.x - x) * ratio;
      this.wallData[offset + 1] = (wall.y - y) * ratio;
      this.wallData[offset + 2] = (wall.x + wall.width - x) * ratio;
      this.wallData[offset + 3] = (wall.y + wall.height - y) * ratio;
    }
    gl.uniform1i(this.wallCountUniform, wallCount);
    if (wallCount) gl.uniform4fv(this.wallsUniform, this.wallData.subarray(0, wallCount * 4));
    gl.enable(gl.BLEND);
    // The fragment shader supplies straight RGB. Store premultiplied RGB with
    // linear coverage so both DOM composition and drawImage preserve soft tails.
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, rendered.length);
    gl.disable(gl.BLEND);
    if (!host) gl.disable(gl.SCISSOR_TEST);
    recordDriveTiming('sparks.gpu', gpuStarted);
    if (!host) {
      const blitStarted = performance.now();
      context.drawImage(this.canvas, 0, 0, cols, rows, x, y, width, height);
      recordDriveTiming('sparks.blit', blitStarted);
    }
  }
}

function emberPosition(origin: Vec2, motion: Vec2, age: number, seed: number): Vec2 {
  const phase = seed * Math.PI * 2;
  const slow = 3 + ((seed * 73.19) % 1) * 3.1;
  const fast = 7.5 + ((seed * 41.73) % 1) * 6.2;
  return {
    x:
      origin.x +
      motion.x * age +
      (Math.sin(slow * age + phase * 2.3) - Math.sin(phase * 2.3)) *
        (5 + ((seed * 91.7) % 1) * 13) +
      (Math.sin(fast * age - phase * 3.1) - Math.sin(-phase * 3.1)) * 3.5,
    y:
      origin.y +
      motion.y * age -
      age * age * (24 + ((seed * 19.3) % 1) * 38) +
      (Math.cos(slow * age + phase * 1.7) - Math.cos(phase * 1.7)) * 4 +
      (Math.sin(fast * age + phase * 4.7) - Math.sin(phase * 4.7)) * 2.5,
  };
}
