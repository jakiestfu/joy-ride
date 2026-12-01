import {
  createGpuProgram,
  createGpuBuffer,
  createGpuSurface,
  bindGpuSurface,
  deleteGpuProgram,
  gpuUniformLocation,
  gpuAttributeLocation,
} from '../gpu/webgl-resources';
import type { Vec2 } from '../../vehicle/simulation';
import type { FireMask } from '../fire/fire-mask';
import type { AlphaMask } from '../../physics/vehicle/vehicle-mask';
import { lightShadowSamples } from '../vehicle/light-occlusion';
import { burnSmokeTail, burnSmokeTailSeconds } from './burn-smoke-tail';
import { WebGLSurfaceState } from '../gpu/webgl-state';
import { cloneState } from '../../state/clone-state';
import { recordDriveCount, recordDriveTiming } from '../performance';
import { GpuTimer } from './gpu-timer';
import {
  maxSmokeLights,
  smokeLightingShader,
  type SmokeLight,
} from '../vehicle/vehicle-light-field';
import {
  naturalSmokeGl,
  type FluidBody,
  type FluidView,
  type FluidWall,
  type FluidQuality,
} from '../fluid/fluid-config';

// Adapted from Pavel Dobryakov's WebGL Fluid Simulation (MIT); see README.md.
// Smoke and combustion use the same velocity and pressure solver, with
// separate dye channels for the fire palette and residual smoke.
const qualitySize: Record<FluidQuality, { simulation: number; dye: number; iterations: number }> = {
  low: { simulation: 96, dye: 512, iterations: 8 },
  medium: { simulation: 160, dye: 960, iterations: 14 },
  high: { simulation: 320, dye: 1536, iterations: 22 },
};

const vertex = `#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main() { vUv = aPosition * 0.5 + 0.5; gl_Position = vec4(aPosition, 0.0, 1.0); }`;
const header = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 color;
`;
const flameStampVertex = `#version 300 es
in vec4 aStamp;
in float aStrength;
uniform vec2 canvasSize, dyeSize;
out float strength;
out float progress;
void main() {
  gl_Position = vec4(aStamp.xy / canvasSize * vec2(2.0, -2.0)
    + vec2(-1.0, 1.0), 0.0, 1.0);
  gl_PointSize = max(1.0, aStamp.z * 2.0 * dyeSize.x / canvasSize.x);
  strength = aStrength * (1.0 - aStamp.w * 0.32);
  progress = aStamp.w;
}`;
const flameStampFragment = `#version 300 es
precision highp float;
in float strength;
in float progress;
uniform bool agePalette;
out vec4 color;
void main() {
  vec2 point = gl_PointCoord * 2.0 - 1.0;
  float angle = atan(point.y, point.x);
  float contour = 1.0 + 0.08 * sin(angle * 5.0 + progress * 19.0)
    + 0.045 * sin(angle * 11.0 - progress * 31.0);
  float radius = dot(point, point) / (contour * contour);
  float outer = 1.0 - smoothstep(0.48, 0.88, radius);
  float middle = 1.0 - smoothstep(0.18, 0.62, radius);
  float core = 1.0 - smoothstep(0.035, 0.34, radius);
  if (agePalette) {
    float fuel = outer * strength * 1.15;
    // The weapon advances each fuel parcel across its range in about 0.3 s.
    // Seed that travel age at the GPU stamp, then let the shared solver carry
    // and age it. Fresh emission stays blue at the nozzle, not at the far tip.
    color = vec4(fuel, fuel * progress * 0.3, fuel * progress, 0.0);
  } else {
    color = vec4(outer * strength * 0.65,
      middle * strength * 1.55,
      core * strength * 2.2, 0.0);
  }
}`;
const wallMask = `
uniform sampler2D uWalls;
uniform bool hasWalls;
bool isWall(vec2 uv) {
  if (!hasWalls) return false;
  return texture(uWalls, clamp(uv, vec2(0.0), vec2(1.0))).r > 0.5;
}`;
const shaders = {
  silhouette: `${header}
uniform sampler2D uTarget, uSilhouette;
uniform vec2 size, center, forward, halfSize;
uniform float amount, time;
uniform bool imageMask;
float noise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 n = fract(sin(vec4(dot(cell, vec2(127.1, 311.7)),
    dot(cell + vec2(1.0, 0.0), vec2(127.1, 311.7)),
    dot(cell + vec2(0.0, 1.0), vec2(127.1, 311.7)),
    dot(cell + 1.0, vec2(127.1, 311.7)))) * 43758.5453);
  return mix(mix(n.x, n.y, f.x), mix(n.z, n.w, f.x), f.y);
}
void main() {
  vec2 offset = vec2(vUv.x, 1.0 - vUv.y) * size - center;
  vec2 local = vec2(dot(offset, forward), dot(offset, vec2(-forward.y, forward.x)));
  vec2 uv = local / (halfSize * 2.0) + 0.5;
  vec4 source = texture(uSilhouette, clamp(uv, 0.0, 1.0));
  float alpha = imageMask ? smoothstep(0.25, 0.8, source.a) : source.r;
  float structure = imageMask ? 0.3 + (1.0 - dot(source.rgb, vec3(0.2126, 0.7152, 0.0722))) * 1.6 : 1.0;
  alpha *= step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  float detail = noise(local * 0.14 + vec2(time * 0.7, -time * 1.3));
  color = texture(uTarget, vUv) + vec4(alpha * amount * structure * (0.75 + detail * 0.3), 0.0, 0.0, 0.0);
}`,
  copy: `${header}
uniform sampler2D uTexture;
void main() { color = texture(uTexture, vUv); }`,
  addFlame: `${header}
uniform sampler2D uTarget, uSource;
void main() { color = texture(uTarget, vUv) + texture(uSource, vUv); }`,
  splat: `${header}
uniform sampler2D uTarget;
uniform vec2 point, size;
uniform vec4 value;
uniform float radius;
void main() {
  vec2 p = (vUv - point) * size;
  color = texture(uTarget, vUv) + value * exp(-dot(p, p) / max(radius * radius, 1.0));
}`,
  splatBatch: `${header}
uniform sampler2D uTarget;
uniform vec2 size;
uniform int count;
uniform vec4 stamps[16];
uniform vec4 values[16];
void main() {
  vec4 contribution = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= count) break;
    vec2 p = (vUv - stamps[i].xy) * size;
    contribution += values[i] * exp(-dot(p, p) / max(stamps[i].z * stamps[i].z, 1.0));
  }
  color = texture(uTarget, vUv) + contribution;
}`,
  splatSegment: `${header}
uniform sampler2D uTarget;
uniform vec2 start, end, size, radii;
uniform vec4 value;
void main() {
  vec2 pixel = vUv * size;
  vec2 a = start * size, b = end * size;
  vec2 axis = b - a;
  float along = clamp(dot(pixel - a, axis) / max(dot(axis, axis), 1.0), 0.0, 1.0);
  float radius = mix(radii.x, radii.y, along);
  vec2 offset = pixel - mix(a, b, along);
  color = texture(uTarget, vUv) + value *
    exp(-dot(offset, offset) / max(radius * radius, 1.0));
}`,
  inkFlame: `${header}
uniform sampler2D uInk;
uniform vec2 uCanvasSize, uInkOrigin, uInkSize, uIgnition;
uniform float uTime, uDt;
void main() {
  vec2 point = vec2(vUv.x, 1.0 - vUv.y) * uCanvasSize;
  vec2 uv = (point - uInkOrigin) / uInkSize;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    color = vec4(0.0); return;
  }
  // Uint8Array rows are uploaded top-first into texture row zero.
  float ink = texture(uInk, uv).r;
  vec2 local = point - uInkOrigin;
  float irregularity = sin(local.x * 0.105 + local.y * 0.21) * 0.095 +
    sin(local.x * 0.27 - local.y * 0.09) * 0.055;
  float arrival = max(0.0, max(0.0, local.x - uIgnition.x) / 88.0 + irregularity);
  float age = uTime - arrival;
  float burning = smoothstep(-0.06, 0.12, age) *
    (1.0 - smoothstep(0.35, 0.75, age));
  float smoking = smoothstep(0.15, 0.36, age) *
    (1.0 - smoothstep(0.85, 1.28, age));
  float variation = 0.90 + 0.10 * sin(point.y * 0.19 + uTime * 7.0);
  float above = texture(uInk, vec2(uv.x, uv.y - 2.5 / uInkSize.y)).r;
  float upperEdge = max(0.0, ink - above);
  float fire = (ink * 0.30 + upperEdge * 1.55) * burning * variation * uDt * 5.2;
  color = vec4(fire * 0.75, fire * 1.4, fire * 1.9,
    ink * smoking * uDt * 4.8);
}`,
  inkFlow: `${header}
uniform sampler2D uVelocity;
uniform vec2 uCanvasSize, uCellSize, uInkOrigin, uInkSize;
uniform float uTime, uDt, uIgnitionX;
void main() {
  vec2 point = vec2(vUv.x, 1.0 - vUv.y) * uCanvasSize;
  vec2 local = point - uInkOrigin;
  float front = min(uInkSize.x, uIgnitionX + uTime * 88.0);
  float widthGate = smoothstep(-24.0, 10.0, local.x) *
    (1.0 - smoothstep(front - 12.0, front + 38.0, local.x));
  float heightGate = exp(-pow((local.y - uInkSize.y * 0.38) / 65.0, 2.0));
  float envelope = widthGate * heightGate;
  float curl = sin(local.x * 0.086 - uTime * 3.1) *
    cos(local.y * 0.092 + uTime * 2.4);
  vec2 flow = vec2(25.0 * curl + 12.0 * sin(local.y * 0.14 - uTime * 3.8),
    -94.0 - 24.0 * sin(local.x * 0.11 + uTime * 2.7));
  vec2 velocity = texture(uVelocity, vUv).xy +
    vec2(flow.x / uCellSize.x, -flow.y / uCellSize.y) * uDt * 0.52 * envelope;
  color = vec4(velocity, 0.0, 1.0);
}`,
  sceneInkFlame: `${header}
uniform sampler2D uInk;
uniform vec2 uCanvasSize, uOrigin;
uniform vec4 uRect;
uniform float uAngle, uAge, uFarthest, uSpreadSeconds, uBurnSeconds;
uniform float uDt, uSmokeRate, uTime, uIntensity, uFixedRadius, uSmokeOnly;
uniform float uBlastAge, uBlastSeconds;
uniform bool uAgePalette;
void main() {
  vec2 point = vec2(vUv.x, 1.0 - vUv.y) * uCanvasSize;
  vec2 center = uRect.xy + uRect.zw * 0.5;
  vec2 offset = point - center;
  float c = cos(uAngle), s = sin(uAngle);
  vec2 local = vec2(offset.x * c + offset.y * s,
    -offset.x * s + offset.y * c) + uRect.zw * 0.5;
  vec2 uv = local / uRect.zw;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    color = vec4(0.0); return;
  }
  float ink = texture(uInk, uv).r;
  float arrival = uFixedRadius > 0.0
    ? step(uFixedRadius, distance(point, uOrigin)) * 999.0
    : distance(point, uOrigin) / max(uFarthest, 1.0) * uSpreadSeconds;
  float progress = (uAge - arrival) / max(uBurnSeconds, 0.01);
  float burning = smoothstep(0.0, 0.06, progress) *
    (1.0 - smoothstep(0.78, 1.02, progress));
  float smoking = smoothstep(0.12, 0.32, progress) *
    (1.0 - smoothstep(0.90, 1.08, progress));
  float above = texture(uInk, vec2(uv.x,
    uv.y - 2.5 / max(uRect.w, 1.0))).r;
  float upperEdge = max(0.0, ink - above);
  float variation = 0.90 + 0.10 * sin(point.y * 0.19 + uTime * 7.0);
  if (uBlastAge >= 0.0) {
    float envelope = 1.0 - smoothstep(uBlastSeconds * 0.28,
      uBlastSeconds, uBlastAge);
    float flash = 1.0 - smoothstep(0.04, 0.17, uBlastAge);
    float fire = (ink * 0.85 + upperEdge * 0.5) * envelope *
      (1.0 + flash * 0.55) * variation * uDt * 38.0;
    if (uAgePalette) {
      float fuel = fire * 2.0;
      float smoke = ink * envelope * uDt * 7.0 * 0.3;
      color = vec4(fuel, fuel * 0.23, fuel * 0.55, smoke);
      return;
    }
    color = vec4(fire * 0.85, fire * 1.5, fire * 2.15,
      ink * envelope * uDt * 7.0);
    return;
  }
  float fire = (ink * 0.30 + upperEdge * 1.55) * burning * variation * uDt * 5.2 * uIntensity * (1.0 - uSmokeOnly);
  if (uAgePalette) {
    // Keep smoke in alpha so it cannot age and desaturate nearby live fire.
    // All four channels still ride the same velocity field and solve.
    float fuel = (ink * 0.14 + upperEdge * 1.55) * burning * variation *
      uDt * 5.2 * uIntensity * 4.0 * (1.0 - uSmokeOnly);
    float smokePresence = mix(smoking, max(smoking, smoothstep(0.02, 0.12, progress)), uSmokeOnly);
    float smoke = ink * smokePresence * uDt * 4.8 * uSmokeRate * mix(0.08, 0.8, uSmokeOnly);
    color = vec4(fuel, fuel * 0.24, fuel * 0.55, smoke);
    return;
  }
  color = vec4(fire * 0.75, fire * 1.4, fire * 1.9,
    ink * smoking * uDt * 4.8 * uSmokeRate);
}`,
  sceneFlow: `${header}
uniform sampler2D uVelocity, uDye;
uniform vec2 uCanvasSize, uCellSize;
uniform float uTime, uDt;
void main() {
  vec2 point = vec2(vUv.x, 1.0 - vUv.y) * uCanvasSize;
  vec4 dye = max(texture(uDye, vUv), vec4(0.0));
  float heat = dot(dye.rgb, vec3(0.28, 0.22, 0.18));
  float activity = 1.0 - exp(-(heat + dye.a * 1.4) * 3.0);
  float eddy = sin(point.x * 0.086 - uTime * 3.1) *
    cos(point.y * 0.092 + uTime * 2.4);
  vec2 flow = vec2(42.0 * eddy + 12.0 * sin(point.y * 0.14 - uTime * 3.8),
    -310.0 - 78.0 * clamp(heat, 0.0, 1.0));
  vec2 velocity = texture(uVelocity, vUv).xy +
    vec2(flow.x / uCellSize.x, -flow.y / uCellSize.y) * uDt * 0.85 * activity;
  color = vec4(velocity, 0.0, 1.0);
}`,
  radialBlast: `${header}
uniform sampler2D uVelocity;
uniform vec2 uCanvasSize, uCellSize, uCenter;
uniform float uRadius;
void main() {
  vec2 point = vec2(vUv.x, 1.0 - vUv.y) * uCanvasSize;
  vec2 offset = point - uCenter;
  float distanceFromCenter = length(offset);
  float envelope = 1.0 - smoothstep(uRadius * 0.18, uRadius, distanceFromCenter);
  vec2 direction = offset / max(distanceFromCenter, 1.0);
  vec2 impulse = direction * min(uRadius, 180.0) * 2.4 * envelope;
  vec2 velocity = texture(uVelocity, vUv).xy +
    vec2(impulse.x / uCellSize.x, -impulse.y / uCellSize.y);
  color = vec4(velocity, 0.0, 1.0);
}`,
  flameSource: `${header}
uniform sampler2D uTarget;
uniform vec2 start, end, size;
uniform vec3 radii, strengths;
uniform float time;
void main() {
  vec2 pixel = vUv * size;
  vec2 a = start * size, b = end * size;
  vec2 axis = b - a;
  float along = clamp(dot(pixel - a, axis) / max(dot(axis, axis), 1.0), 0.0, 1.0);
  vec2 side = normalize(vec2(-axis.y, axis.x) + vec2(0.0001));
  float tip = along * along;
  float weave = tip * (4.0 * sin(along * 12.0 - time * 7.0)
    + 1.5 * sin(along * 27.0 + time * 5.0));
  vec2 offset = pixel - mix(a, b, along) - side * weave;
  float edge = mix(1.0, 1.0 + 0.23 * sin(along * 24.0 - time * 8.0)
    + 0.12 * sin(along * 39.0 + time * 6.0), tip);
  float fade = 1.0 - smoothstep(0.93, 1.0, along);
  vec3 radius = max(mix(vec3(7.0, 5.0, 3.0), radii, along) * edge,
    vec3(1.0));
  vec3 density = strengths * fade * exp(-dot(offset, offset) / (radius * radius));
  color = texture(uTarget, vUv) + vec4(density, 0.0);
}`,
  flameEddies: `${header}
uniform sampler2D uTarget;
uniform vec2 start, end, size, cellSize;
uniform float time, dt;
void main() {
  vec2 pixel = vec2(vUv.x, 1.0 - vUv.y) * size;
  vec2 axis = end - start;
  vec2 side = normalize(vec2(-axis.y, axis.x) + vec2(0.0001));
  vec2 centerA = mix(start, end, 0.72) + side * sin(time * 5.2) * 7.0;
  vec2 centerB = mix(start, end, 0.92) - side * cos(time * 4.1) * 9.0;
  vec2 a = pixel - centerA, b = pixel - centerB;
  float falloffA = exp(-dot(a, a) / (34.0 * 34.0));
  float falloffB = exp(-dot(b, b) / (29.0 * 29.0));
  vec2 spin = vec2(-a.y, a.x) * falloffA * 0.14
    - vec2(-b.y, b.x) * falloffB * 0.17;
  vec2 velocity = texture(uTarget, vUv).xy
    + vec2(spin.x / cellSize.x, -spin.y / cellSize.y) * dt;
  color = vec4(velocity, 0.0, 0.0);
}`,
  body: `${header}
uniform sampler2D uVelocity;
uniform vec2 size, texelSize, center, forward, halfSize, motion;
uniform float spin, bodyInfluence;
void main() {
  vec2 pixel = vec2(vUv.x, 1.0 - vUv.y) * size;
  vec2 offset = pixel - center;
  vec2 side = vec2(-forward.y, forward.x);
  float along = dot(offset, forward);
  float across = dot(offset, side);
  float longPart = along / max(halfSize.x, 1.0);
  float sidePart = across / max(halfSize.y, 1.0);
  // Rounded body envelope keeps smoke moving around the vehicle.
  float shape = sqrt(pow(abs(longPart), 4.0) + sidePart * sidePart);
  vec2 cellSize = size * texelSize;
  vec2 existing = texture(uVelocity, vUv).xy * cellSize;
  if (shape > 1.75) { color = vec4(existing / cellSize, 0.0, 1.0); return; }
  vec2 moving = motion + vec2(-offset.y, offset.x) * spin;
  if (shape < 1.0) {
    color = vec4(mix(existing, moving, bodyInfluence) / cellSize, 0.0, 1.0);
    return;
  }
  vec2 gradient = forward * (4.0 * longPart * abs(longPart) * abs(longPart) / max(halfSize.x, 1.0))
    + side * (2.0 * sidePart / max(halfSize.y, 1.0));
  vec2 normal = normalize(gradient + vec2(0.00001));
  float speed = length(motion) + abs(spin) * halfSize.y * 0.4;
  float frontPush = max(dot(moving, normal), 0.0) * 0.55;
  float sidePush = speed * 0.18;
  vec2 wake = along < 0.0 ? moving * 0.14 : vec2(0.0);
  vec2 target = moving * 0.24 + normal * (frontPush + sidePush) + wake;
  float influence = 1.0 - smoothstep(1.0, 1.75, shape);
  vec2 nextVelocity = mix(existing, target, influence * 0.78 * bodyInfluence);
  color = vec4(nextVelocity / cellSize, 0.0, 1.0);
}`,
  align: `${header}
uniform sampler2D uSource;
uniform vec2 size, oldOrigin, nextOrigin, oldScale, nextScale;
void main() {
  vec2 nextPixel = vec2(vUv.x, 1.0 - vUv.y) * size;
  vec2 physical = (nextPixel - nextOrigin) / nextScale;
  vec2 oldPixel = oldOrigin + physical * oldScale;
  vec2 uv = vec2(oldPixel.x / size.x, 1.0 - oldPixel.y / size.y);
  color = uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0
    ? vec4(0.0) : texture(uSource, uv);
}`,
  clear: `${header}
uniform sampler2D uTexture;
uniform float value;
void main() { color = texture(uTexture, vUv) * value; }`,
  curl: `${header}
uniform sampler2D uVelocity;
uniform vec2 texelSize;
void main() {
  float l = texture(uVelocity, vUv - vec2(texelSize.x, 0.0)).y;
  float r = texture(uVelocity, vUv + vec2(texelSize.x, 0.0)).y;
  float t = texture(uVelocity, vUv + vec2(0.0, texelSize.y)).x;
  float b = texture(uVelocity, vUv - vec2(0.0, texelSize.y)).x;
  color = vec4(0.5 * (r - l - t + b), 0.0, 0.0, 1.0);
}`,
  vorticity: `${header}
uniform sampler2D uVelocity, uCurl;
uniform vec2 texelSize;
uniform float curl, dt;
void main() {
  float l = texture(uCurl, vUv - vec2(texelSize.x, 0.0)).x;
  float r = texture(uCurl, vUv + vec2(texelSize.x, 0.0)).x;
  float t = texture(uCurl, vUv + vec2(0.0, texelSize.y)).x;
  float b = texture(uCurl, vUv - vec2(0.0, texelSize.y)).x;
  float c = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(t) - abs(b), abs(r) - abs(l));
  force = force / (length(force) + 0.0001) * curl * c;
  force.y *= -1.0;
  vec2 velocity = clamp(texture(uVelocity, vUv).xy + force * dt, vec2(-1000.0), vec2(1000.0));
  color = vec4(velocity, 0.0, 1.0);
}`,
  divergence: `${header}${wallMask}
uniform sampler2D uVelocity;
uniform vec2 texelSize;
void main() {
  if (isWall(vUv)) { color = vec4(0.0); return; }
  vec2 c = texture(uVelocity, vUv).xy;
  float l = texture(uVelocity, vUv - vec2(texelSize.x, 0.0)).x;
  float r = texture(uVelocity, vUv + vec2(texelSize.x, 0.0)).x;
  float t = texture(uVelocity, vUv + vec2(0.0, texelSize.y)).y;
  float b = texture(uVelocity, vUv - vec2(0.0, texelSize.y)).y;
  if (vUv.x < texelSize.x) l = -c.x;
  if (vUv.x > 1.0 - texelSize.x) r = -c.x;
  if (vUv.y > 1.0 - texelSize.y) t = -c.y;
  if (vUv.y < texelSize.y) b = -c.y;
  if (isWall(vUv - vec2(texelSize.x, 0.0))) l = -c.x;
  if (isWall(vUv + vec2(texelSize.x, 0.0))) r = -c.x;
  if (isWall(vUv + vec2(0.0, texelSize.y))) t = -c.y;
  if (isWall(vUv - vec2(0.0, texelSize.y))) b = -c.y;
  color = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}`,
  pressure: `${header}${wallMask}
uniform sampler2D uPressure, uDivergence;
uniform vec2 texelSize;
void main() {
  if (isWall(vUv)) { color = vec4(0.0); return; }
  float p = texture(uPressure, vUv).x;
  float l = texture(uPressure, vUv - vec2(texelSize.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(texelSize.x, 0.0)).x;
  float t = texture(uPressure, vUv + vec2(0.0, texelSize.y)).x;
  float b = texture(uPressure, vUv - vec2(0.0, texelSize.y)).x;
  if (isWall(vUv - vec2(texelSize.x, 0.0))) l = p;
  if (isWall(vUv + vec2(texelSize.x, 0.0))) r = p;
  if (isWall(vUv + vec2(0.0, texelSize.y))) t = p;
  if (isWall(vUv - vec2(0.0, texelSize.y))) b = p;
  float divergence = texture(uDivergence, vUv).x;
  color = vec4((l + r + t + b - divergence) * 0.25, 0.0, 0.0, 1.0);
}`,
  gradient: `${header}${wallMask}
uniform sampler2D uPressure, uVelocity;
uniform vec2 texelSize;
void main() {
  if (isWall(vUv)) { color = vec4(0.0); return; }
  float p = texture(uPressure, vUv).x;
  float l = texture(uPressure, vUv - vec2(texelSize.x, 0.0)).x;
  float r = texture(uPressure, vUv + vec2(texelSize.x, 0.0)).x;
  float t = texture(uPressure, vUv + vec2(0.0, texelSize.y)).x;
  float b = texture(uPressure, vUv - vec2(0.0, texelSize.y)).x;
  if (isWall(vUv - vec2(texelSize.x, 0.0))) l = p;
  if (isWall(vUv + vec2(texelSize.x, 0.0))) r = p;
  if (isWall(vUv + vec2(0.0, texelSize.y))) t = p;
  if (isWall(vUv - vec2(0.0, texelSize.y))) b = p;
  vec2 velocity = texture(uVelocity, vUv).xy - vec2(r - l, t - b);
  if (isWall(vUv - vec2(texelSize.x, 0.0))) velocity.x = max(velocity.x, 0.0);
  if (isWall(vUv + vec2(texelSize.x, 0.0))) velocity.x = min(velocity.x, 0.0);
  if (isWall(vUv + vec2(0.0, texelSize.y))) velocity.y = min(velocity.y, 0.0);
  if (isWall(vUv - vec2(0.0, texelSize.y))) velocity.y = max(velocity.y, 0.0);
  color = vec4(velocity, 0.0, 1.0);
}`,
  advection: `${header}${wallMask}
uniform sampler2D uVelocity, uSource;
uniform vec2 velocityTexel, sourceTexel;
uniform vec4 dissipation;
uniform float dt;
uniform bool ageDye;
vec4 bilerp(sampler2D image, vec2 uv, vec2 texel) {
  vec2 st = uv / texel - 0.5;
  vec2 base = floor(st), fraction = fract(st);
  vec4 a = texture(image, (base + vec2(0.5, 0.5)) * texel);
  vec4 b = texture(image, (base + vec2(1.5, 0.5)) * texel);
  vec4 c = texture(image, (base + vec2(0.5, 1.5)) * texel);
  vec4 d = texture(image, (base + vec2(1.5, 1.5)) * texel);
  return mix(mix(a, b, fraction.x), mix(c, d, fraction.x), fraction.y);
}
void main() {
  if (isWall(vUv)) { color = vec4(0.0); return; }
  vec2 velocity = bilerp(uVelocity, vUv, velocityTexel).xy;
  vec2 coord = vUv - dt * velocity * velocityTexel;
  if (isWall(coord) || isWall(mix(vUv, coord, 0.5))) coord = vUv;
  color = bilerp(uSource, coord, sourceTexel) / (vec4(1.0) + dissipation * dt);
  if (ageDye) {
    color.g += color.r * dt;
    float fuel = color.r;
    float age = color.g / max(fuel, 0.0001);
    float burned = fuel * smoothstep(0.5, 0.85, age) * min(dt * 3.2, 1.0);
    color.rgb *= (fuel - burned) / max(fuel, 0.0001);
    color.a += burned * 0.65;
  }
}`,
  display: `${header}${wallMask}
uniform sampler2D uDye;
uniform vec3 smokeColor;
uniform bool flamePalette, darkBackground, agePalette;
uniform vec2 flameOrigin, size;
uniform float lifecycleOpacity;
${smokeLightingShader}
void main() {
  vec2 dyeSize = vec2(textureSize(uDye, 0));
  vec2 pixel = vUv * dyeSize - 0.5;
  vec2 base = floor(pixel);
  vec2 fraction = fract(pixel);
  vec2 low = (base + 0.5) / dyeSize;
  vec2 high = (base + 1.5) / dyeSize;
  vec4 material = mix(
    mix(texture(uDye, vec2(low.x, low.y)), texture(uDye, vec2(high.x, low.y)), fraction.x),
    mix(texture(uDye, vec2(low.x, high.y)), texture(uDye, vec2(high.x, high.y)), fraction.x),
    fraction.y);
  material = isWall(vUv) ? vec4(0.0) : max(material, vec4(0.0));
  vec3 density = material.rgb;
  if (!flamePalette) {
    // Unlit tire smoke reads as grey volume at night; beams supply localized brightness.
    vec3 ambientSmoke = smokeColor * (darkBackground ? 0.52 : 1.0);
    vec3 litSmoke = scatterVehicleLight(ambientSmoke, density.r, vec2(vUv.x, 1.0 - vUv.y) * size, darkBackground);
    color = vec4(litSmoke, min(1.0 - exp(-density.r * 0.9), 0.82));
    return;
  }
  if (agePalette) {
    // R is fuel, G its weighted age, B its travel, and A is separate smoke.
    // Burning fuel remains colored even while smoke overlaps it.
    float age = clamp(material.g / max(material.r, 0.0001), 0.0, 1.5);
    float travel = clamp(material.b / max(material.r, 0.0001), 0.0, 1.0);
    float visible = smoothstep(0.045, 0.7, material.r);
    float hotCore = smoothstep(0.2, 1.0, material.r) *
      smoothstep(0.045, 0.12, age) * (1.0 - smoothstep(0.43, 0.7, age));
    vec3 blue = darkBackground ? vec3(0.17, 0.65, 1.0) : vec3(0.07, 0.38, 0.82);
    vec3 rim = darkBackground ? vec3(0.88, 0.20, 0.035) : vec3(0.77, 0.17, 0.025);
    vec3 orange = darkBackground ? vec3(1.0, 0.56, 0.065) : vec3(0.94, 0.42, 0.025);
    vec3 yellow = darkBackground ? vec3(1.0, 0.84, 0.28) : vec3(1.0, 0.72, 0.13);
    vec3 ash = darkBackground ? vec3(0.37, 0.30, 0.27) : vec3(0.30, 0.26, 0.24);
    ash = scatterVehicleLight(ash, material.a, vec2(vUv.x, 1.0 - vUv.y) * size, darkBackground);
    vec3 rgb = mix(rim, orange, smoothstep(0.06, 0.42, material.r));
    rgb = mix(rgb, yellow, hotCore * 0.88);
    rgb = mix(rgb, vec3(1.0, 0.96, 0.76), hotCore * hotCore * 0.52);
    float fresh = 1.0 - smoothstep(0.035, 0.20, travel);
    rgb = mix(rgb, blue, fresh);
    float ignition = smoothstep(0.012, 0.055, age);
    float cooling = 1.0 - smoothstep(0.7, 1.1, age);
    float nozzleAlpha = mix(0.22, 1.0, smoothstep(0.015, 0.12, travel));
    float bodyAlpha = min(0.95, visible * 1.15) * ignition * cooling * nozzleAlpha;
    bodyAlpha *= lifecycleOpacity;
    float smokeAlpha = min(0.42, 1.0 - exp(-material.a * 0.48)) * lifecycleOpacity;

    // A small halo comes from neighboring *burning* fluid. The same field
    // supplies it, with no blur target or extra simulation/render pass.
    vec2 nearX = vec2(11.0, 0.0) / size;
    vec2 nearY = vec2(0.0, 11.0) / size;
    vec2 farX = vec2(21.0, 0.0) / size;
    vec2 farY = vec2(0.0, 21.0) / size;
    vec4 nearFuel = (texture(uDye, vUv + nearX) + texture(uDye, vUv - nearX)
      + texture(uDye, vUv + nearY) + texture(uDye, vUv - nearY)) * 0.25;
    vec4 farFuel = (texture(uDye, vUv + farX) + texture(uDye, vUv - farX)
      + texture(uDye, vUv + farY) + texture(uDye, vUv - farY)) * 0.25;
    vec4 glowField = mix(nearFuel, farFuel, 0.4);
    float glowAge = glowField.g / max(glowField.r, 0.0001);
    float glowTravel = glowField.b / max(glowField.r, 0.0001);
    float burning = smoothstep(0.04, 0.11, glowAge) *
      (1.0 - smoothstep(0.52, 0.82, glowAge));
    float haloAlpha = (1.0 - exp(-glowField.r * 0.68)) * burning * 0.33;
    haloAlpha *= 1.0 - smoothstep(0.06, 0.48, material.r);
    haloAlpha *= lifecycleOpacity;
    vec3 haloRgb = mix(orange, blue,
      (1.0 - smoothstep(0.02, 0.25, glowTravel)) * 0.7);
    float litAlpha = bodyAlpha + haloAlpha * (1.0 - bodyAlpha);
    vec3 lit = (rgb * bodyAlpha + haloRgb * haloAlpha * (1.0 - bodyAlpha)) /
      max(litAlpha, 0.0001);
    float alpha = litAlpha + smokeAlpha * (1.0 - litAlpha);
    color = vec4((lit * litAlpha + ash * smokeAlpha * (1.0 - litAlpha)) /
      max(alpha, 0.0001), alpha);
    return;
  }
  vec3 rim = darkBackground ? vec3(0.92, 0.28, 0.025) : vec3(0.85, 0.25, 0.015);
  vec3 orange = darkBackground ? vec3(1.0, 0.55, 0.045) : vec3(0.98, 0.44, 0.015);
  vec3 hot = darkBackground ? vec3(1.0, 0.87, 0.35) : vec3(1.0, 0.77, 0.19);
  vec3 rgb = mix(rim, orange, smoothstep(0.04, 0.35, density.g));
  rgb = mix(rgb, hot, smoothstep(0.1, 0.62, density.b));
  rgb = mix(rgb, vec3(1.0, 0.97, 0.82),
    smoothstep(0.75, 1.65, density.b) * 0.72);
  float ignition = 1.0 - smoothstep(8.0, 32.0,
    length(vUv * size - flameOrigin));
  rgb = mix(rgb, vec3(0.28, 0.65, 1.0), ignition * 0.68);
  float heat = dot(density, vec3(0.8, 1.0, 1.25));
  float flameAlpha = smoothstep(0.1, 0.43, heat) *
    min(0.98, 0.7 + heat * 0.17);
  float smokeAlpha = min(1.0 - exp(-material.a * 0.82), 0.72) * (1.0 - flameAlpha);
  float alpha = flameAlpha + smokeAlpha;
  vec3 smoke = darkBackground ? vec3(0.57, 0.58, 0.57) : vec3(0.39, 0.40, 0.39);
  smoke = scatterVehicleLight(smoke, material.a, vec2(vUv.x, 1.0 - vUv.y) * size, darkBackground);
  color = vec4((rgb * flameAlpha + smoke * smokeAlpha) / max(alpha, 0.0001),
    alpha * lifecycleOpacity);
}`,
} as const;

type ProgramName = keyof typeof shaders;
type Surface = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  width: number;
  height: number;
  bytesPerPixel: number;
};
type Pair = { read: Surface; write: Surface; swap: () => void };
export type SmokeSilhouette = {
  image: HTMLImageElement | HTMLCanvasElement;
  source: { x: number; y: number; width: number; height: number };
};
export type FluidInjection = {
  point: Vec2;
  amount: number;
  flow: Vec2;
  radiusPx: number;
  swirlPx: number;
};
export type WebGLFluidState = {
  velocity: WebGLSurfaceState | null;
  dye: WebGLSurfaceState | null;
  width: number;
  height: number;
  quality: FluidQuality;
  view: FluidView | null;
  active: boolean;
  sceneFireActive: boolean;
  idle: number;
  radialBlasts: { center: Vec2; radius: number }[];
  flameOrigin: Vec2;
  dispose: () => void;
};
export type FlameStamp = {
  point: Vec2;
  radius: number;
  progress: number;
  flow: Vec2;
  blast?: boolean;
  strength?: number;
  /** Keeps rocket jet flow separate from other point and path sources. */
  source?: 'rocket';
  /** Ground fire and short exhaust jets must not create a velocity line to a distant weapon. */
  stir?: boolean;
};

export class WebGLFluid {
  private readonly batchStamps = new Float32Array(16 * 4);
  private readonly batchValues = new Float32Array(16 * 4);
  readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly programs = {} as Record<ProgramName, WebGLProgram>;
  private readonly quad: WebGLBuffer;
  private readonly positions = {} as Record<ProgramName, number>;
  private readonly lightPositions = new Float32Array(maxSmokeLights * 4);
  private readonly lightShapes = new Float32Array(maxSmokeLights * 4);
  private readonly lightColors = new Float32Array(maxSmokeLights * 4);
  private readonly lightDepths = new Float32Array(lightShadowSamples * maxSmokeLights);
  private lightDepthTexture: WebGLTexture | null = null;
  private readonly silhouettes = new Map<
    AlphaMask,
    { texture: WebGLTexture; image?: SmokeSilhouette['image']; bytes: number }
  >();
  private flameStampProgram: WebGLProgram | null = null;
  private flameStampBuffer: WebGLBuffer | null = null;
  private flameSource: Surface | null = null;
  private flameInk: {
    texture: WebGLTexture;
    x: number;
    y: number;
    width: number;
    height: number;
    ignitionX: number;
  } | null = null;
  private readonly sceneInk = new Map<
    object,
    {
      texture: WebGLTexture;
      width: number;
      height: number;
      alpha: Uint8Array;
      revision: number;
    }
  >();
  private flameStampData = new Float32Array(2048 * 5);
  private simulation!: { width: number; height: number };
  private dyeSize!: { width: number; height: number };
  private velocity!: Pair;
  private dye!: Pair;
  private pressure!: Pair;
  private curl!: Surface;
  private divergence!: Surface;
  private wallTexture: WebGLTexture | null = null;
  private wallPixels = new Uint8Array(0);
  private wallNext = new Uint8Array(0);
  private hasWalls = false;
  private allSurfaces: Surface[] = [];
  private width = 1;
  private height = 1;
  private pixelRatio = 1;
  private presentationPixelRatio?: number;
  private view: FluidView | null = null;
  private active = false;
  private sceneFireActive = false;
  private radialBlasts: { center: Vec2; radius: number }[] = [];
  private idle = 0;
  private lost = false;
  private flameOrigin: Vec2 = { x: 0, y: 0 };
  private gpuTimer: GpuTimer | null = null;

  private beginGpu(label: string) {
    if (process.env.NODE_ENV === 'production' || !this.flamePalette) return;
    const target = window as typeof window & {
      __driveGpu?: Record<string, unknown>;
      __driveGpuSupported?: boolean;
    };
    if (!target.__driveGpu && !this.gpuTimer) return;
    this.gpuTimer ??= new GpuTimer(this.gl);
    target.__driveGpuSupported = this.gpuTimer.supported;
    this.gpuTimer.begin(label);
  }

  private endGpu() {
    this.gpuTimer?.end();
  }

  captureState(): WebGLFluidState {
    if (this.lost) throw new Error('Cannot checkpoint a lost fluid context');
    const gl = this.gl;
    const hasField = this.active || this.sceneFireActive || this.radialBlasts.length > 0;
    const velocity = hasField
      ? new WebGLSurfaceState(
          gl,
          this.velocity.read.framebuffer,
          this.velocity.read.width,
          this.velocity.read.height,
          gl.RGBA16F,
          gl.HALF_FLOAT,
        )
      : null;
    let dye: WebGLSurfaceState | null = null;
    try {
      dye = hasField
        ? new WebGLSurfaceState(
            gl,
            this.dye.read.framebuffer,
            this.dye.read.width,
            this.dye.read.height,
            gl.RGBA16F,
            gl.HALF_FLOAT,
          )
        : null;
    } catch (error) {
      velocity?.dispose();
      throw error;
    }
    return {
      velocity,
      dye,
      width: this.width,
      height: this.height,
      quality: this.quality,
      view: cloneState(this.view),
      active: this.active,
      sceneFireActive: this.sceneFireActive,
      idle: this.idle,
      radialBlasts: cloneState(this.radialBlasts),
      flameOrigin: cloneState(this.flameOrigin),
      dispose: () => {
        velocity?.dispose();
        dye?.dispose();
      },
    };
  }

  restoreState(state: WebGLFluidState) {
    if (this.lost) throw new Error('Cannot restore a lost fluid context');
    this.quality = state.quality;
    this.resize(state.width, state.height, true);
    this.reset();
    state.velocity?.restore(
      this.velocity.read.framebuffer,
      this.velocity.read.width,
      this.velocity.read.height,
    );
    state.dye?.restore(this.dye.read.framebuffer, this.dye.read.width, this.dye.read.height);
    this.view = cloneState(state.view);
    this.active = state.active;
    this.sceneFireActive = state.sceneFireActive;
    this.idle = state.idle;
    this.radialBlasts = cloneState(state.radialBlasts);
    this.flameOrigin = cloneState(state.flameOrigin);
  }

  constructor(
    width: number,
    height: number,
    private quality: FluidQuality,
    private tint: readonly number[] = naturalSmokeGl,
    private readonly vorticity = 18,
    private readonly flamePalette = false,
    private readonly flameSmokeTail = false,
    private readonly ghostField = false,
    private readonly agePalette = false,
  ) {
    const gl = this.canvas.getContext('webgl2', {
      alpha: true,
      depth: false,
      stencil: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl || !gl.getExtension('EXT_color_buffer_float'))
      throw new Error('Float WebGL2 render targets are unavailable');
    this.gl = gl;
    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    this.quad = createGpuBuffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));
    for (const [name, source] of Object.entries(shaders) as [ProgramName, string][]) {
      if (
        (name === 'inkFlame' ||
          name === 'inkFlow' ||
          name === 'sceneInkFlame' ||
          name === 'sceneFlow') &&
        !this.flameSmokeTail
      )
        continue;
      const program = createGpuProgram(gl, vertex, source, `Fluid ${name}`);
      this.programs[name] = program;
      this.positions[name] = gpuAttributeLocation(program, 'aPosition');
    }
    // Resolve the lighting arrays before driving, never on the first brake or light toggle.
    for (const name of [
      'vehicleLightPosition[0]',
      'vehicleLightShape[0]',
      'vehicleLightColor[0]',
      'vehicleLightShadows',
    ])
      this.uniform('display', name);
    if (this.flamePalette) {
      const stampProgram = createGpuProgram(
        gl,
        flameStampVertex,
        flameStampFragment,
        'Flame stamps',
      );
      const stampBuffer = gl.createBuffer();
      if (!stampBuffer) {
        deleteGpuProgram(gl, stampProgram);
        throw new Error('Unable to allocate flame stamps');
      }
      this.flameStampProgram = stampProgram;
      this.flameStampBuffer = stampBuffer;
    }
    this.resize(width, height);
  }

  get resolution() {
    return {
      quality: this.quality,
      cols: this.simulation.width,
      rows: this.simulation.height,
      engine: 'WebGL2' as const,
    };
  }
  get available() {
    return !this.lost;
  }
  dispose() {
    if (this.lost) return;
    this.gpuTimer?.dispose();
    for (const surface of this.allSurfaces) {
      this.gl.deleteTexture(surface.texture);
      this.gl.deleteFramebuffer(surface.framebuffer);
    }
    for (const program of Object.values(this.programs)) deleteGpuProgram(this.gl, program);
    for (const mask of this.sceneInk.values()) this.gl.deleteTexture(mask.texture);
    if (this.flameInk) this.gl.deleteTexture(this.flameInk.texture);
    if (this.wallTexture) this.gl.deleteTexture(this.wallTexture);
    if (this.lightDepthTexture) this.gl.deleteTexture(this.lightDepthTexture);
    for (const material of this.silhouettes.values()) this.gl.deleteTexture(material.texture);
    this.silhouettes.clear();
    if (this.flameStampProgram) deleteGpuProgram(this.gl, this.flameStampProgram);
    if (this.flameStampBuffer) this.gl.deleteBuffer(this.flameStampBuffer);
    this.gl.deleteBuffer(this.quad);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.lost = true;
  }
  /** Texture payload held by an active smoke simulation. */
  get managedBytes() {
    return this.active && !this.lost
      ? this.allSurfaces.reduce(
          (sum, surface) => sum + surface.width * surface.height * surface.bytesPerPixel,
          0,
        ) +
          this.wallPixels.byteLength +
          this.wallNext.byteLength +
          (this.lightDepthTexture ? this.lightDepths.byteLength : 0) +
          [...this.silhouettes.values()].reduce((bytes, material) => bytes + material.bytes, 0) +
          [...this.sceneInk.values()].reduce((bytes, mask) => bytes + mask.width * mask.height, 0)
      : 0;
  }
  get hasSceneFire() {
    return this.sceneFireActive;
  }
  activateBuoyancy() {
    this.sceneFireActive = true;
  }
  queueRadialBlast(center: Vec2, radius: number) {
    this.radialBlasts.push({ center, radius });
    this.sceneFireActive = true;
  }
  setTint(tint: readonly [number, number, number]) {
    this.tint = tint;
  }
  /** Whether the field is simulating and presenting. */
  get running() {
    return this.active && !this.lost;
  }
  setQuality(quality: FluidQuality) {
    if (quality === this.quality) return;
    this.quality = quality;
    if (!this.lost) this.resize(this.width, this.height, true);
  }

  private use(name: ProgramName) {
    const gl = this.gl,
      program = this.programs[name];
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const position = this.positions[name];
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  }
  private uniform(program: ProgramName, name: string) {
    return gpuUniformLocation(this.programs[program], name);
  }
  private texture(program: ProgramName, name: string, source: Surface, unit: number) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.uniform1i(this.uniform(program, name), unit);
  }
  private bindWalls(program: 'divergence' | 'pressure' | 'gradient' | 'advection' | 'display') {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTexture);
    gl.uniform1i(this.uniform(program, 'uWalls'), 2);
    gl.uniform1i(this.uniform(program, 'hasWalls'), Number(this.hasWalls));
  }
  private vec2(program: ProgramName, name: string, x: number, y: number) {
    this.gl.uniform2f(this.uniform(program, name), x, y);
  }
  private draw(target: Surface | null) {
    const gl = this.gl;
    bindGpuSurface(
      gl,
      target,
      target?.width ?? this.canvas.width,
      target?.height ?? this.canvas.height,
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    recordDriveCount(this.flamePalette ? 'gpu.combustion.passes' : 'gpu.smoke.passes');
  }
  private surface(width: number, height: number, byte = false): Surface {
    const gl = this.gl;
    const handles = createGpuSurface(
      gl,
      width,
      height,
      byte ? gl.RGBA8 : gl.RGBA16F,
      byte ? gl.UNSIGNED_BYTE : gl.HALF_FLOAT,
      gl.NEAREST,
      'Fluid render target',
    );
    const surface = { ...handles, width, height, bytesPerPixel: byte ? 4 : 8 };
    this.allSurfaces.push(surface);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return surface;
  }
  private pair(width: number, height: number): Pair {
    const pair = {
      read: this.surface(width, height),
      write: this.surface(width, height),
      swap: () => {
        [pair.read, pair.write] = [pair.write, pair.read];
      },
    };
    return pair;
  }
  private scaled(longSide: number) {
    // World-camera scene dimensions round independently during easing. Size the
    // fields from their stable physical bitmap to avoid one-texel allocation churn.
    const aspect =
      this.presentationPixelRatio === undefined
        ? this.width / this.height
        : this.canvas.width / this.canvas.height;
    return aspect >= 1
      ? { width: longSide, height: Math.max(1, Math.round(longSide / aspect)) }
      : { width: Math.max(1, Math.round(longSide * aspect)), height: longSide };
  }
  resize(width: number, height: number, force = false, presentationPixelRatio?: number) {
    if (this.lost) return;
    width = Math.max(1, Math.round(width));
    height = Math.max(1, Math.round(height));
    if (presentationPixelRatio !== undefined)
      this.presentationPixelRatio = Math.max(0.1, Math.min(2, presentationPixelRatio));
    const pixelRatio = this.presentationPixelRatio ?? Math.min(2, window.devicePixelRatio || 1);
    if (
      !force &&
      width === this.width &&
      height === this.height &&
      pixelRatio === this.pixelRatio &&
      this.allSurfaces.length
    )
      return;
    const previous = this.allSurfaces.length
      ? {
          surfaces: this.allSurfaces,
          velocity: this.velocity,
          dye: this.dye,
          active: this.active,
          view: this.view,
          idle: this.idle,
        }
      : null;
    // Existing field pixels retain their normalized position when an aperture changes.
    // Remember that stretch in the old view so align() can keep smoke fixed in world space.
    if (previous?.view) {
      const x = width / this.width,
        y = height / this.height;
      previous.view = {
        origin: { x: previous.view.origin.x * x, y: previous.view.origin.y * y },
        scaleX: previous.view.scaleX * x,
        scaleY: previous.view.scaleY * y,
      };
      this.flameOrigin = { x: this.flameOrigin.x * x, y: this.flameOrigin.y * y };
    }
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    const q = qualitySize[this.quality];
    const dyeLongSide =
      this.quality === 'high'
        ? Math.min(2304, Math.max(q.dye, Math.round(Math.max(width, height) * pixelRatio)))
        : q.dye;
    // The display pass shades a bilinearly sampled dye field; all of its distances are
    // in CSS pixels. Output pixels beyond ~1.5 per dye texel add GPU cost, not detail,
    // so dense displays shade no more than CSS resolution unless the dye resolves more.
    const displayRatio = Math.min(
      pixelRatio,
      Math.max(1, (dyeLongSide * 1.5) / Math.max(width, height)),
    );
    const bitmapWidth = Math.round(width * displayRatio),
      bitmapHeight = Math.round(height * displayRatio);
    if (this.canvas.width !== bitmapWidth) this.canvas.width = bitmapWidth;
    if (this.canvas.height !== bitmapHeight) this.canvas.height = bitmapHeight;
    const simulation = this.scaled(q.simulation);
    const dyeSize = this.scaled(dyeLongSide);
    if (
      !force &&
      previous &&
      simulation.width === this.simulation.width &&
      simulation.height === this.simulation.height &&
      dyeSize.width === this.dyeSize.width &&
      dyeSize.height === this.dyeSize.height
    ) {
      this.view = previous.view;
      return;
    }
    const gl = this.gl;
    this.allSurfaces = [];
    this.simulation = simulation;
    if (this.wallTexture) gl.deleteTexture(this.wallTexture);
    this.wallTexture = gl.createTexture();
    if (!this.wallTexture) throw new Error('Unable to allocate fluid wall mask');
    gl.bindTexture(gl.TEXTURE_2D, this.wallTexture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.wallPixels = new Uint8Array(this.simulation.width * this.simulation.height);
    this.wallNext = new Uint8Array(this.wallPixels.length);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      this.simulation.width,
      this.simulation.height,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      this.wallPixels,
    );
    this.hasWalls = false;
    this.dyeSize = dyeSize;
    this.velocity = this.pair(this.simulation.width, this.simulation.height);
    this.dye = this.pair(this.dyeSize.width, this.dyeSize.height);
    this.flameSource = this.flamePalette
      ? this.surface(this.dyeSize.width, this.dyeSize.height, true)
      : null;
    this.pressure = this.pair(this.simulation.width, this.simulation.height);
    this.curl = this.surface(this.simulation.width, this.simulation.height);
    this.divergence = this.surface(this.simulation.width, this.simulation.height);
    if (previous?.active) {
      this.use('copy');
      this.texture('copy', 'uTexture', previous.velocity.read, 0);
      this.draw(this.velocity.read);
      this.texture('copy', 'uTexture', previous.dye.read, 0);
      this.draw(this.dye.read);
    }
    for (const surface of previous?.surfaces ?? []) {
      gl.deleteTexture(surface.texture);
      gl.deleteFramebuffer(surface.framebuffer);
    }
    this.view = previous?.view ?? null;
    this.active = previous?.active ?? false;
    this.idle = previous?.idle ?? 0;
  }
  reset() {
    if (this.lost) return;
    const gl = this.gl;
    for (const mask of this.sceneInk.values()) gl.deleteTexture(mask.texture);
    this.sceneInk.clear();
    gl.clearColor(0, 0, 0, 0);
    for (const surface of this.allSurfaces) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, surface.framebuffer);
      gl.viewport(0, 0, surface.width, surface.height);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    this.active = false;
    this.sceneFireActive = false;
    this.radialBlasts = [];
    this.idle = 0;
    this.view = null;
  }
  align(next: FluidView) {
    if (!this.view || !this.active) {
      this.view = next;
      return;
    }
    const old = this.view;
    const motion = Math.abs(next.origin.x - old.origin.x) + Math.abs(next.origin.y - old.origin.y);
    const scale = Math.abs(next.scaleX / old.scaleX - 1) + Math.abs(next.scaleY / old.scaleY - 1);
    if (motion < 0.2 && scale < 0.001) return;
    const gl = this.gl;
    this.beginGpu('fire.align');
    this.use('align');
    this.vec2('align', 'size', this.width, this.height);
    this.vec2('align', 'oldOrigin', old.origin.x, old.origin.y);
    this.vec2('align', 'nextOrigin', next.origin.x, next.origin.y);
    this.vec2('align', 'oldScale', old.scaleX, old.scaleY);
    this.vec2('align', 'nextScale', next.scaleX, next.scaleY);
    for (const pair of [this.velocity, this.dye]) {
      this.texture('align', 'uSource', pair.read, 0);
      this.draw(pair.write);
      pair.swap();
    }
    this.endGpu();
    if (this.flamePalette)
      this.flameOrigin = {
        x: next.origin.x + ((this.flameOrigin.x - old.origin.x) / old.scaleX) * next.scaleX,
        y: next.origin.y + ((this.flameOrigin.y - old.origin.y) / old.scaleY) * next.scaleY,
      };
    this.view = next;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  private splat(pair: Pair, point: Vec2, radius: number, value: [number, number, number, number]) {
    if (
      point.x < -radius * 2 ||
      point.y < -radius * 2 ||
      point.x > this.width + radius * 2 ||
      point.y > this.height + radius * 2
    )
      return;
    const gl = this.gl;
    this.use('splat');
    this.texture('splat', 'uTarget', pair.read, 0);
    this.vec2('splat', 'point', point.x / this.width, 1 - point.y / this.height);
    this.vec2('splat', 'size', this.width, this.height);
    gl.uniform1f(this.uniform('splat', 'radius'), Math.max(2, radius));
    gl.uniform4f(this.uniform('splat', 'value'), ...value);
    this.draw(pair.write);
    pair.swap();
  }
  private splatBatch(pair: Pair, count: number) {
    if (!count) return;
    const gl = this.gl;
    this.use('splatBatch');
    this.texture('splatBatch', 'uTarget', pair.read, 0);
    this.vec2('splatBatch', 'size', this.width, this.height);
    gl.uniform1i(this.uniform('splatBatch', 'count'), count);
    gl.uniform4fv(this.uniform('splatBatch', 'stamps[0]'), this.batchStamps.subarray(0, count * 4));
    gl.uniform4fv(this.uniform('splatBatch', 'values[0]'), this.batchValues.subarray(0, count * 4));
    this.draw(pair.write);
    pair.swap();
  }
  private splatSegment(
    pair: Pair,
    from: Vec2,
    to: Vec2,
    startRadius: number,
    endRadius: number,
    value: [number, number, number, number],
  ) {
    const gl = this.gl;
    this.use('splatSegment');
    this.texture('splatSegment', 'uTarget', pair.read, 0);
    this.vec2('splatSegment', 'start', from.x / this.width, 1 - from.y / this.height);
    this.vec2('splatSegment', 'end', to.x / this.width, 1 - to.y / this.height);
    this.vec2('splatSegment', 'size', this.width, this.height);
    this.vec2('splatSegment', 'radii', Math.max(2, startRadius), Math.max(2, endRadius));
    gl.uniform4f(this.uniform('splatSegment', 'value'), ...value);
    this.draw(pair.write);
    pair.swap();
  }
  private splatFlame(
    from: Vec2,
    to: Vec2,
    radii: readonly [number, number, number],
    strengths: readonly [number, number, number],
    time: number,
  ) {
    const gl = this.gl;
    this.use('flameSource');
    this.texture('flameSource', 'uTarget', this.dye.read, 0);
    this.vec2('flameSource', 'start', from.x / this.width, 1 - from.y / this.height);
    this.vec2('flameSource', 'end', to.x / this.width, 1 - to.y / this.height);
    this.vec2('flameSource', 'size', this.width, this.height);
    gl.uniform3f(this.uniform('flameSource', 'radii'), ...radii);
    gl.uniform3f(this.uniform('flameSource', 'strengths'), ...strengths);
    gl.uniform1f(this.uniform('flameSource', 'time'), time);
    this.draw(this.dye.write);
    this.dye.swap();
  }
  private stirFlame(from: Vec2, to: Vec2, time: number, dt: number, cellX: number, cellY: number) {
    const gl = this.gl;
    this.use('flameEddies');
    this.texture('flameEddies', 'uTarget', this.velocity.read, 0);
    this.vec2('flameEddies', 'start', from.x, from.y);
    this.vec2('flameEddies', 'end', to.x, to.y);
    this.vec2('flameEddies', 'size', this.width, this.height);
    this.vec2('flameEddies', 'cellSize', cellX, cellY);
    gl.uniform1f(this.uniform('flameEddies', 'time'), time);
    gl.uniform1f(this.uniform('flameEddies', 'dt'), dt);
    this.draw(this.velocity.write);
    this.velocity.swap();
  }
  private applyBody(body: FluidBody) {
    const gl = this.gl;
    this.use('body');
    this.texture('body', 'uVelocity', this.velocity.read, 0);
    this.vec2('body', 'size', this.width, this.height);
    this.vec2('body', 'texelSize', 1 / this.simulation.width, 1 / this.simulation.height);
    this.vec2('body', 'center', body.center.x, body.center.y);
    this.vec2('body', 'forward', body.forward.x, body.forward.y);
    this.vec2('body', 'halfSize', body.halfLength, body.halfWidth);
    this.vec2('body', 'motion', body.velocity.x, body.velocity.y);
    gl.uniform1f(this.uniform('body', 'spin'), body.spin);
    gl.uniform1f(
      this.uniform('body', 'bodyInfluence'),
      body.influence ?? (this.flamePalette ? 0.35 : 1),
    );
    this.draw(this.velocity.write);
    this.velocity.swap();
  }
  private updateWalls(walls: readonly FluidWall[]) {
    const { width: cols, height: rows } = this.simulation;
    this.wallNext.fill(0);
    let hasWalls = false;
    for (const wall of walls) {
      if (wall.width <= 0 || wall.height <= 0) continue;
      // Conservative coverage keeps thin DOM borders from disappearing at
      // lower fluid resolutions; the canvas clip supplies the exact edge.
      const left = Math.max(0, Math.floor((wall.x / this.width) * cols));
      const right = Math.min(cols - 1, Math.ceil(((wall.x + wall.width) / this.width) * cols) - 1);
      const top = Math.max(0, Math.floor((wall.y / this.height) * rows));
      const bottom = Math.min(
        rows - 1,
        Math.ceil(((wall.y + wall.height) / this.height) * rows) - 1,
      );
      for (let y = top; y <= bottom; y++)
        for (let x = left; x <= right; x++) {
          this.wallNext[(rows - 1 - y) * cols + x] = 255;
          hasWalls = true;
        }
    }
    let changed = hasWalls !== this.hasWalls;
    if (!changed)
      for (let i = 0; i < this.wallNext.length; i++) {
        if (this.wallNext[i] !== this.wallPixels[i]) {
          changed = true;
          break;
        }
      }
    this.hasWalls = hasWalls;
    if (!changed) return;
    [this.wallPixels, this.wallNext] = [this.wallNext, this.wallPixels];
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.wallTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RED, gl.UNSIGNED_BYTE, this.wallPixels);
  }
  inject(point: Vec2, amount: number, flow: Vec2, radiusPx: number, swirlPx: number) {
    if (this.lost || amount <= 0) return;
    this.active = true;
    this.idle = 0;
    const cellX = this.width / this.simulation.width;
    const cellY = this.height / this.simulation.height;
    this.splat(this.velocity, point, radiusPx * 1.3, [
      (flow.x / cellX) * amount * 0.22,
      (-flow.y / cellY) * amount * 0.22,
      0,
      0,
    ]);
    if (swirlPx)
      this.splat(
        this.velocity,
        { x: point.x + radiusPx * 0.5, y: point.y + radiusPx * 0.5 },
        radiusPx,
        [(-swirlPx / cellX) * amount * 0.08, (swirlPx / cellY) * amount * 0.08, 0, 0],
      );
    this.splat(this.dye, point, radiusPx * 1.2, [amount * 2.2, 0, 0, 0]);
  }
  /** Feed the complete painted body into the same dye/advection path as tire smoke. */
  injectSilhouette(
    mask: AlphaMask,
    body: FluidBody,
    amount: number,
    time: number,
    source?: SmokeSilhouette,
  ) {
    if (this.lost || amount <= 0) return;
    const gl = this.gl;
    let material = this.silhouettes.get(mask);
    if (!material || material.image !== source?.image) {
      if (material) gl.deleteTexture(material.texture);
      const texture = gl.createTexture();
      if (!texture) throw new Error('Unable to allocate smoke silhouette');
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let bytes = mask.solid.byteLength;
      if (source) {
        const image = document.createElement('canvas');
        image.width = Math.min(512, Math.round(source.source.width));
        image.height = Math.max(
          1,
          Math.round((image.width * source.source.height) / source.source.width),
        );
        image
          .getContext('2d')!
          .drawImage(
            source.image,
            source.source.x,
            source.source.y,
            source.source.width,
            source.source.height,
            0,
            0,
            image.width,
            image.height,
          );
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
        bytes = image.width * image.height * 4;
      } else {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          mask.columns,
          mask.rows,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          mask.solid.map((pixel) => (pixel ? 255 : 0)),
        );
      }
      material = { texture, image: source?.image, bytes };
      this.silhouettes.set(mask, material);
      if (this.silhouettes.size > 8) {
        const oldest = this.silhouettes.keys().next().value!;
        gl.deleteTexture(this.silhouettes.get(oldest)!.texture);
        this.silhouettes.delete(oldest);
      }
    }
    this.active = true;
    this.idle = 0;
    this.use('silhouette');
    this.texture('silhouette', 'uTarget', this.dye.read, 0);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, material.texture);
    gl.uniform1i(this.uniform('silhouette', 'uSilhouette'), 3);
    gl.uniform1i(this.uniform('silhouette', 'imageMask'), Number(!!source));
    this.vec2('silhouette', 'size', this.width, this.height);
    this.vec2('silhouette', 'center', body.center.x, body.center.y);
    this.vec2('silhouette', 'forward', body.forward.x, body.forward.y);
    this.vec2('silhouette', 'halfSize', body.halfLength, body.halfWidth);
    gl.uniform1f(this.uniform('silhouette', 'amount'), amount);
    gl.uniform1f(this.uniform('silhouette', 'time'), time);
    this.draw(this.dye.write);
    this.dye.swap();
  }

  private bindLightShadows(lights: readonly SmokeLight[]) {
    if (!lights.some((light) => light.shadow)) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE3);
    if (!this.lightDepthTexture) {
      this.lightDepthTexture = gl.createTexture();
      if (!this.lightDepthTexture) throw new Error('Unable to allocate light occlusion');
      gl.bindTexture(gl.TEXTURE_2D, this.lightDepthTexture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        lightShadowSamples,
        maxSmokeLights,
        0,
        gl.RED,
        gl.FLOAT,
        null,
      );
    } else gl.bindTexture(gl.TEXTURE_2D, this.lightDepthTexture);
    this.lightDepths.fill(1);
    for (let i = 0; i < lights.length; i++) {
      const shadow = lights[i].shadow;
      if (shadow) this.lightDepths.set(shadow.distances, i * lightShadowSamples);
    }
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      lightShadowSamples,
      maxSmokeLights,
      gl.RED,
      gl.FLOAT,
      this.lightDepths,
    );
    gl.uniform1i(this.uniform('display', 'vehicleLightShadows'), 3);
  }
  /** Merge smoke sources before touching the full-size fluid textures. */
  injectBatch(sources: readonly FluidInjection[]) {
    if (this.lost || sources.length === 0) return;
    if (sources.length === 1) {
      const source = sources[0];
      this.inject(source.point, source.amount, source.flow, source.radiusPx, source.swirlPx);
      return;
    }
    this.active = true;
    this.idle = 0;
    const cellX = this.width / this.simulation.width;
    const cellY = this.height / this.simulation.height;
    let count = 0;
    const add = (point: Vec2, radius: number, x: number, y: number) => {
      if (
        point.x < -radius * 2 ||
        point.y < -radius * 2 ||
        point.x > this.width + radius * 2 ||
        point.y > this.height + radius * 2
      )
        return;
      const offset = count * 4;
      this.batchStamps[offset] = point.x / this.width;
      this.batchStamps[offset + 1] = 1 - point.y / this.height;
      this.batchStamps[offset + 2] = Math.max(2, radius);
      this.batchStamps[offset + 3] = 0;
      this.batchValues[offset] = x;
      this.batchValues[offset + 1] = y;
      this.batchValues[offset + 2] = 0;
      this.batchValues[offset + 3] = 0;
      count++;
      if (count === 16) {
        this.splatBatch(this.velocity, count);
        count = 0;
      }
    };
    for (const source of sources) {
      const { point, amount, flow, radiusPx, swirlPx } = source;
      if (amount <= 0) continue;
      add(
        point,
        radiusPx * 1.3,
        (flow.x / cellX) * amount * 0.22,
        (-flow.y / cellY) * amount * 0.22,
      );
      if (swirlPx)
        add(
          { x: point.x + radiusPx * 0.5, y: point.y + radiusPx * 0.5 },
          radiusPx,
          (-swirlPx / cellX) * amount * 0.08,
          (swirlPx / cellY) * amount * 0.08,
        );
    }
    this.splatBatch(this.velocity, count);
    count = 0;
    for (const source of sources) {
      const { point, amount, radiusPx } = source;
      if (amount <= 0) continue;
      const radius = radiusPx * 1.2;
      if (
        point.x < -radius * 2 ||
        point.y < -radius * 2 ||
        point.x > this.width + radius * 2 ||
        point.y > this.height + radius * 2
      )
        continue;
      const offset = count * 4;
      this.batchStamps[offset] = point.x / this.width;
      this.batchStamps[offset + 1] = 1 - point.y / this.height;
      this.batchStamps[offset + 2] = Math.max(2, radius);
      this.batchStamps[offset + 3] = 0;
      this.batchValues[offset] = amount * 2.2;
      this.batchValues[offset + 1] = 0;
      this.batchValues[offset + 2] = 0;
      this.batchValues[offset + 3] = 0;
      count++;
      if (count === 16) {
        this.splatBatch(this.dye, count);
        count = 0;
      }
    }
    this.splatBatch(this.dye, count);
  }
  /** Move existing smoke along a cursor sweep without adding dye. */
  disturb(point: Vec2, velocity: Vec2, radiusPx: number, dt: number) {
    if (!this.active || this.lost || dt <= 0) return;
    const cellX = this.width / this.simulation.width;
    const cellY = this.height / this.simulation.height;
    const previous = { x: point.x - velocity.x * dt, y: point.y - velocity.y * dt };
    this.splatSegment(this.velocity, previous, point, radiusPx, radiusPx, [
      (velocity.x / cellX) * dt * 2.8,
      (-velocity.y / cellY) * dt * 2.8,
      0,
      0,
    ]);
  }
  /** Three flame color bands in one dye field and one velocity/pressure solve. */
  injectFlameSegment(from: Vec2, to: Vec2, amount: number, flow: Vec2, time: number) {
    if (this.lost || amount <= 0) return;
    this.active = true;
    this.idle = 0;
    this.flameOrigin = from;
    const cellX = this.width / this.simulation.width;
    const cellY = this.height / this.simulation.height;
    this.splatSegment(this.velocity, from, to, 8, 21, [
      (flow.x / cellX) * amount * 0.26,
      (-flow.y / cellY) * amount * 0.26,
      0,
      0,
    ]);
    const tip = { x: from.x + (to.x - from.x) * 0.9, y: from.y + (to.y - from.y) * 0.9 };
    this.stirFlame(from, tip, time, amount, cellX, cellY);
    this.splatFlame(from, to, [24, 17, 9], [amount * 0.65, amount * 1.55, amount * 2.2], time);
  }
  /** Stamp the moving weapon jets into one dye source, then run one fluid solve. */
  injectFlameStamps(stamps: readonly FlameStamp[], dt: number, time: number) {
    if (
      !stamps.length ||
      this.lost ||
      !this.flameSource ||
      !this.flameStampProgram ||
      !this.flameStampBuffer
    )
      return;
    this.beginGpu('fire.stamps');
    const gl = this.gl;
    const count = Math.min(stamps.length, this.flameStampData.length / 5);
    let origin: FlameStamp | null = null;
    let tip: FlameStamp | null = null;
    let flowX = 0,
      flowY = 0,
      jetCount = 0;
    for (let index = 0; index < count; index++) {
      const stamp = stamps[Math.floor((index * stamps.length) / count)];
      if (!stamp.blast && stamp.stir !== false) {
        if (!origin || stamp.progress < origin.progress) origin = stamp;
        if (!tip || stamp.progress > tip.progress) tip = stamp;
        flowX += stamp.flow.x;
        flowY += stamp.flow.y;
        jetCount++;
      }
      const offset = index * 5;
      this.flameStampData[offset] = stamp.point.x;
      this.flameStampData[offset + 1] = stamp.point.y;
      this.flameStampData[offset + 2] = Math.max(3, stamp.radius);
      this.flameStampData[offset + 3] = stamp.progress;
      this.flameStampData[offset + 4] =
        (stamp.blast ? Math.min(0.4, dt * 12) : Math.min(0.08, dt * 0.65)) * (stamp.strength ?? 1);
    }
    this.active = true;
    this.idle = 0;
    this.flameOrigin = origin?.point ?? { x: -1000, y: -1000 };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.flameSource.framebuffer);
    gl.viewport(0, 0, this.flameSource.width, this.flameSource.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.flameStampProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flameStampBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.flameStampData.subarray(0, count * 5), gl.DYNAMIC_DRAW);
    const stampLocation = gpuAttributeLocation(this.flameStampProgram, 'aStamp');
    const strengthLocation = gpuAttributeLocation(this.flameStampProgram, 'aStrength');
    gl.enableVertexAttribArray(stampLocation);
    gl.vertexAttribPointer(stampLocation, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(strengthLocation);
    gl.vertexAttribPointer(strengthLocation, 1, gl.FLOAT, false, 20, 16);
    gl.uniform2f(gpuUniformLocation(this.flameStampProgram, 'canvasSize'), this.width, this.height);
    gl.uniform2f(
      gpuUniformLocation(this.flameStampProgram, 'dyeSize'),
      this.flameSource.width,
      this.flameSource.height,
    );
    gl.uniform1i(gpuUniformLocation(this.flameStampProgram, 'agePalette'), Number(this.agePalette));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
    this.use('addFlame');
    this.texture('addFlame', 'uTarget', this.dye.read, 0);
    this.texture('addFlame', 'uSource', this.flameSource, 1);
    this.draw(this.dye.write);
    this.dye.swap();
    if (!origin || !tip || !jetCount) {
      this.endGpu();
      return;
    }
    const cellX = this.width / this.simulation.width;
    const cellY = this.height / this.simulation.height;
    const flow = { x: flowX / jetCount, y: flowY / jetCount };
    const flowImpulse: [number, number, number, number] = [
      (flow.x / cellX) * dt * 0.18,
      (-flow.y / cellY) * dt * 0.18,
      0,
      0,
    ];
    // The two nozzles share dye and pressure, but need distinct tip vortices.
    const flowLength = Math.hypot(flow.x, flow.y);
    if (flowLength > 0.001) {
      let minSide = Infinity,
        maxSide = -Infinity;
      for (const stamp of stamps) {
        if (stamp.blast || stamp.stir === false) continue;
        const side = (-stamp.point.x * flow.y + stamp.point.y * flow.x) / flowLength;
        minSide = Math.min(minSide, side);
        maxSide = Math.max(maxSide, side);
      }
      if (maxSide - minSide > 10) {
        const midpoint = (minSide + maxSide) * 0.5;
        let firstFrom: FlameStamp | null = null;
        let firstTo: FlameStamp | null = null;
        let secondFrom: FlameStamp | null = null;
        let secondTo: FlameStamp | null = null;
        for (const stamp of stamps) {
          if (stamp.blast || stamp.stir === false) continue;
          const side = (-stamp.point.x * flow.y + stamp.point.y * flow.x) / flowLength;
          if (side < midpoint) {
            if (!firstFrom || stamp.progress < firstFrom.progress) firstFrom = stamp;
            if (!firstTo || stamp.progress > firstTo.progress) firstTo = stamp;
          } else {
            if (!secondFrom || stamp.progress < secondFrom.progress) secondFrom = stamp;
            if (!secondTo || stamp.progress > secondTo.progress) secondTo = stamp;
          }
        }
        if (firstFrom && firstTo && secondFrom && secondTo) {
          this.splatSegment(this.velocity, firstFrom.point, firstTo.point, 7, 19, flowImpulse);
          this.splatSegment(this.velocity, secondFrom.point, secondTo.point, 7, 19, flowImpulse);
          this.stirFlame(firstFrom.point, firstTo.point, time, dt * 0.55, cellX, cellY);
          this.stirFlame(secondFrom.point, secondTo.point, time, dt * 0.55, cellX, cellY);
          this.endGpu();
          return;
        }
      }
    }
    this.splatSegment(this.velocity, origin.point, tip.point, 7, 19, flowImpulse);
    this.stirFlame(origin.point, tip.point, time, dt * 0.55, cellX, cellY);
    this.endGpu();
  }
  /** Upload a static object's alpha once, then use it as a connected combustion source. */
  setFlameInk(mask: {
    alpha: Uint8Array;
    pixelWidth: number;
    pixelHeight: number;
    x: number;
    y: number;
    width: number;
    height: number;
    origin: Vec2;
  }) {
    if (!this.flamePalette || !this.flameSmokeTail || this.lost) return;
    const gl = this.gl;
    if (this.flameInk) gl.deleteTexture(this.flameInk.texture);
    const texture = gl.createTexture();
    if (!texture) throw new Error('Unable to allocate flame ink texture');
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R8,
      mask.pixelWidth,
      mask.pixelHeight,
      0,
      gl.RED,
      gl.UNSIGNED_BYTE,
      mask.alpha,
    );
    this.flameInk = {
      texture,
      x: mask.x,
      y: mask.y,
      width: mask.width,
      height: mask.height,
      ignitionX: mask.origin.x - mask.x,
    };
  }
  /** One continuous mask pass feeds fire and smoke into the same fluid solve. */
  injectFlameInk(time: number, dt: number) {
    const mask = this.flameInk;
    if (!mask || !this.flameSource || this.lost || time > (mask.width - mask.ignitionX) / 88 + 1.28)
      return;
    const gl = this.gl;
    this.active = true;
    this.idle = 0;
    this.flameOrigin = { x: -1000, y: -1000 };
    this.use('inkFlame');
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, mask.texture);
    gl.uniform1i(this.uniform('inkFlame', 'uInk'), 0);
    this.vec2('inkFlame', 'uCanvasSize', this.width, this.height);
    this.vec2('inkFlame', 'uInkOrigin', mask.x, mask.y);
    this.vec2('inkFlame', 'uInkSize', mask.width, mask.height);
    this.vec2('inkFlame', 'uIgnition', mask.ignitionX, 0);
    gl.uniform1f(this.uniform('inkFlame', 'uTime'), time);
    gl.uniform1f(this.uniform('inkFlame', 'uDt'), Math.min(0.05, dt));
    this.draw(this.flameSource);
    this.use('addFlame');
    this.texture('addFlame', 'uTarget', this.dye.read, 0);
    this.texture('addFlame', 'uSource', this.flameSource, 1);
    this.draw(this.dye.write);
    this.dye.swap();
    this.use('inkFlow');
    this.texture('inkFlow', 'uVelocity', this.velocity.read, 0);
    this.vec2('inkFlow', 'uCanvasSize', this.width, this.height);
    this.vec2(
      'inkFlow',
      'uCellSize',
      this.width / this.simulation.width,
      this.height / this.simulation.height,
    );
    this.vec2('inkFlow', 'uInkOrigin', mask.x, mask.y);
    this.vec2('inkFlow', 'uInkSize', mask.width, mask.height);
    gl.uniform1f(this.uniform('inkFlow', 'uIgnitionX'), mask.ignitionX);
    gl.uniform1f(this.uniform('inkFlow', 'uTime'), time);
    gl.uniform1f(this.uniform('inkFlow', 'uDt'), Math.min(0.05, dt));
    this.draw(this.velocity.write);
    this.velocity.swap();
  }
  /** Batch live destructible masks into one GPU fire/smoke field. */
  injectBurnMasks(masks: readonly FireMask[], dt: number, time: number) {
    if (!this.flameSmokeTail || !this.flameSource || this.lost) return;
    this.beginGpu('fire.mask');
    const gl = this.gl;
    const source = this.flameSource;
    const seen = new Set<object>();
    gl.bindFramebuffer(gl.FRAMEBUFFER, source.framebuffer);
    gl.viewport(0, 0, source.width, source.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.use('sceneInkFlame');
    this.vec2('sceneInkFlame', 'uCanvasSize', this.width, this.height);
    gl.uniform1f(this.uniform('sceneInkFlame', 'uDt'), Math.min(0.05, dt));
    gl.uniform1f(this.uniform('sceneInkFlame', 'uTime'), time);
    gl.uniform1i(this.uniform('sceneInkFlame', 'uAgePalette'), Number(this.agePalette));
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    let visible = 0;
    for (const mask of masks) {
      if (
        mask.width <= 0 ||
        mask.height <= 0 ||
        mask.pixelWidth <= 0 ||
        mask.pixelHeight <= 0 ||
        mask.alpha.length < mask.pixelWidth * mask.pixelHeight
      )
        continue;
      const centerX = mask.x + mask.width / 2;
      const centerY = mask.y + mask.height / 2;
      const radius = Math.hypot(mask.width, mask.height) / 2 + 5;
      if (
        centerX + radius < 0 ||
        centerX - radius > this.width ||
        centerY + radius < 0 ||
        centerY - radius > this.height
      )
        continue;
      const left = Math.max(0, Math.floor(((centerX - radius) * source.width) / this.width));
      const right = Math.min(
        source.width,
        Math.ceil(((centerX + radius) * source.width) / this.width),
      );
      const bottom = Math.max(
        0,
        Math.floor(((this.height - centerY - radius) * source.height) / this.height),
      );
      const top = Math.min(
        source.height,
        Math.ceil(((this.height - centerY + radius) * source.height) / this.height),
      );
      if (right <= left || top <= bottom) continue;
      seen.add(mask.key);
      let cached = this.sceneInk.get(mask.key);
      if (!cached || cached.width !== mask.pixelWidth || cached.height !== mask.pixelHeight) {
        if (cached) gl.deleteTexture(cached.texture);
        const texture = gl.createTexture();
        if (!texture) continue;
        cached = {
          texture,
          width: mask.pixelWidth,
          height: mask.pixelHeight,
          alpha: mask.alpha,
          revision: mask.revision ?? 0,
        };
        this.sceneInk.set(mask.key, cached);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          cached.width,
          cached.height,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          mask.alpha,
        );
      } else {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, cached.texture);
        if (cached.alpha !== mask.alpha || cached.revision !== (mask.revision ?? 0)) {
          gl.texSubImage2D(
            gl.TEXTURE_2D,
            0,
            0,
            0,
            cached.width,
            cached.height,
            gl.RED,
            gl.UNSIGNED_BYTE,
            mask.alpha,
          );
          cached.alpha = mask.alpha;
          cached.revision = mask.revision ?? 0;
        }
      }
      gl.uniform1i(this.uniform('sceneInkFlame', 'uInk'), 0);
      gl.scissor(left, bottom, right - left, top - bottom);
      gl.uniform4f(this.uniform('sceneInkFlame', 'uRect'), mask.x, mask.y, mask.width, mask.height);
      this.vec2('sceneInkFlame', 'uOrigin', mask.origin.x, mask.origin.y);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uAngle'), mask.angle ?? 0);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uAge'), mask.age);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uFarthest'), mask.farthest);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uSpreadSeconds'), mask.spreadSeconds);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uBurnSeconds'), mask.burnSeconds);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uSmokeRate'), (mask.smokeRate ?? 13) / 13);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uIntensity'), mask.intensity ?? 1);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uFixedRadius'), mask.fixedRadius ?? 0);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uSmokeOnly'), mask.smokeOnly ? 1 : 0);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uBlastAge'), mask.blastAge ?? -1);
      gl.uniform1f(this.uniform('sceneInkFlame', 'uBlastSeconds'), mask.blastSeconds ?? 0);
      this.draw(source);
      visible++;
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    for (const [key, cached] of this.sceneInk)
      if (!seen.has(key)) {
        gl.deleteTexture(cached.texture);
        this.sceneInk.delete(key);
      }
    if (!visible) {
      this.endGpu();
      return;
    }
    this.active = true;
    this.sceneFireActive = true;
    this.idle = 0;
    this.flameOrigin = { x: -1000, y: -1000 };
    this.use('addFlame');
    this.texture('addFlame', 'uTarget', this.dye.read, 0);
    this.texture('addFlame', 'uSource', source, 1);
    this.draw(this.dye.write);
    this.dye.swap();
    this.endGpu();
  }
  private applySceneFlow(dt: number, time: number) {
    const gl = this.gl;
    this.use('sceneFlow');
    this.texture('sceneFlow', 'uVelocity', this.velocity.read, 0);
    this.texture('sceneFlow', 'uDye', this.dye.read, 1);
    this.vec2('sceneFlow', 'uCanvasSize', this.width, this.height);
    this.vec2(
      'sceneFlow',
      'uCellSize',
      this.width / this.simulation.width,
      this.height / this.simulation.height,
    );
    gl.uniform1f(this.uniform('sceneFlow', 'uTime'), time);
    gl.uniform1f(this.uniform('sceneFlow', 'uDt'), Math.min(0.05, dt));
    this.draw(this.velocity.write);
    this.velocity.swap();
  }
  step(dt: number, body: FluidBody | null, walls: readonly FluidWall[] = []) {
    if (!this.active || this.lost) return;
    const gl = this.gl;
    dt = Math.min(0.05, dt);
    this.idle += dt;
    if (
      this.idle >
      (this.ghostField
        ? 1.7
        : this.flamePalette
          ? this.flameSmokeTail
            ? burnSmokeTailSeconds
            : 1.35
          : 10)
    ) {
      this.reset();
      return;
    }
    this.beginGpu('fire.curlAndWalls');
    gl.disable(gl.BLEND);
    this.updateWalls(walls);
    const texelX = 1 / this.simulation.width,
      texelY = 1 / this.simulation.height;
    if (body) this.applyBody(body);
    this.use('curl');
    this.vec2('curl', 'texelSize', texelX, texelY);
    this.texture('curl', 'uVelocity', this.velocity.read, 0);
    this.draw(this.curl);
    this.use('vorticity');
    this.vec2('vorticity', 'texelSize', texelX, texelY);
    this.texture('vorticity', 'uVelocity', this.velocity.read, 0);
    this.texture('vorticity', 'uCurl', this.curl, 1);
    gl.uniform1f(this.uniform('vorticity', 'curl'), this.vorticity);
    gl.uniform1f(this.uniform('vorticity', 'dt'), dt);
    this.draw(this.velocity.write);
    this.velocity.swap();
    this.use('divergence');
    this.bindWalls('divergence');
    this.vec2('divergence', 'texelSize', texelX, texelY);
    this.texture('divergence', 'uVelocity', this.velocity.read, 0);
    this.draw(this.divergence);
    this.endGpu();
    this.beginGpu('fire.pressure');
    this.use('clear');
    this.texture('clear', 'uTexture', this.pressure.read, 0);
    gl.uniform1f(this.uniform('clear', 'value'), 0.8);
    this.draw(this.pressure.write);
    this.pressure.swap();
    this.use('pressure');
    this.bindWalls('pressure');
    this.vec2('pressure', 'texelSize', texelX, texelY);
    this.texture('pressure', 'uDivergence', this.divergence, 0);
    for (let i = 0; i < qualitySize[this.quality].iterations; i++) {
      this.texture('pressure', 'uPressure', this.pressure.read, 1);
      this.draw(this.pressure.write);
      this.pressure.swap();
    }
    this.use('gradient');
    this.bindWalls('gradient');
    this.vec2('gradient', 'texelSize', texelX, texelY);
    this.texture('gradient', 'uPressure', this.pressure.read, 0);
    this.texture('gradient', 'uVelocity', this.velocity.read, 1);
    this.draw(this.velocity.write);
    this.velocity.swap();
    this.endGpu();
    this.beginGpu('fire.transport');
    // Projection can change velocities inside the car; restore the moving
    // solid boundary before transporting smoke through the wake.
    if (body) this.applyBody(body);
    this.use('advection');
    this.bindWalls('advection');
    gl.uniform1i(this.uniform('advection', 'ageDye'), 0);
    this.vec2('advection', 'velocityTexel', texelX, texelY);
    this.vec2('advection', 'sourceTexel', texelX, texelY);
    gl.uniform1f(this.uniform('advection', 'dt'), dt);
    gl.uniform4f(this.uniform('advection', 'dissipation'), 0.2, 0.2, 0.2, 0.2);
    this.texture('advection', 'uVelocity', this.velocity.read, 0);
    this.texture('advection', 'uSource', this.velocity.read, 1);
    this.draw(this.velocity.write);
    this.velocity.swap();
    // Apply buoyancy after pressure projection so it transports both the
    // newly emitted flame and the residual smoke on this same step.
    if (this.sceneFireActive) this.applySceneFlow(dt, performance.now() * 0.001);
    for (const blast of this.radialBlasts) {
      this.use('radialBlast');
      this.texture('radialBlast', 'uVelocity', this.velocity.read, 0);
      this.vec2('radialBlast', 'uCanvasSize', this.width, this.height);
      this.vec2(
        'radialBlast',
        'uCellSize',
        this.width / this.simulation.width,
        this.height / this.simulation.height,
      );
      this.vec2('radialBlast', 'uCenter', blast.center.x, blast.center.y);
      gl.uniform1f(this.uniform('radialBlast', 'uRadius'), blast.radius);
      this.draw(this.velocity.write);
      this.velocity.swap();
    }
    this.radialBlasts = [];
    this.use('advection');
    this.bindWalls('advection');
    gl.uniform1i(this.uniform('advection', 'ageDye'), Number(this.agePalette));
    this.vec2('advection', 'velocityTexel', texelX, texelY);
    gl.uniform1f(this.uniform('advection', 'dt'), dt);
    this.vec2('advection', 'sourceTexel', 1 / this.dyeSize.width, 1 / this.dyeSize.height);
    // Fresh fuel stays bright during firing; residual flame burns out quickly.
    const activeFlame = this.idle < 0.1;
    const ageDecay = activeFlame ? 1.0 : 2.8;
    gl.uniform4f(
      this.uniform('advection', 'dissipation'),
      this.agePalette
        ? ageDecay
        : this.flamePalette
          ? activeFlame
            ? 0.7
            : 3.0
          : this.ghostField
            ? 2.1
            : 0.65,
      this.agePalette ? ageDecay : this.flamePalette ? (activeFlame ? 0.85 : 3.8) : 0,
      this.agePalette ? ageDecay : this.flamePalette ? (activeFlame ? 1.05 : 4.8) : 0,
      this.flameSmokeTail ? burnSmokeTail(this.idle).dissipation : 0,
    );
    this.texture('advection', 'uVelocity', this.velocity.read, 0);
    this.texture('advection', 'uSource', this.dye.read, 1);
    this.draw(this.dye.write);
    this.dye.swap();
    this.endGpu();
  }
  drawTo(
    context: CanvasRenderingContext2D,
    view: FluidView,
    darkBackground = false,
    lights: readonly SmokeLight[] = [],
  ) {
    if (!this.active || this.lost) return;
    this.align(view);
    const displayStarted = performance.now();
    this.beginGpu('fire.display');
    const gl = this.gl;
    const display = 'display';
    this.use(display);
    this.bindWalls(display);
    this.texture(display, 'uDye', this.dye.read, 0);
    const tint = this.tint;
    gl.uniform3f(this.uniform(display, 'smokeColor'), tint[0], tint[1], tint[2]);
    gl.uniform1i(this.uniform(display, 'darkBackground'), Number(darkBackground));
    const count = Math.min(lights.length, maxSmokeLights);
    gl.uniform1i(this.uniform('display', 'vehicleLightCount'), count);
    for (let i = 0; i < count; i++) {
      const light = lights[i];
      const offset = i * 4;
      this.lightPositions[offset] = light.point.x;
      this.lightPositions[offset + 1] = light.point.y;
      this.lightPositions[offset + 2] = light.range;
      this.lightPositions[offset + 3] = light.radius;
      this.lightShapes[offset] = light.direction.x;
      this.lightShapes[offset + 1] = light.direction.y;
      this.lightShapes[offset + 2] = light.spread;
      this.lightShapes[offset + 3] = light.shadow?.range ?? 0;
      this.lightColors[offset] = light.color[0];
      this.lightColors[offset + 1] = light.color[1];
      this.lightColors[offset + 2] = light.color[2];
      this.lightColors[offset + 3] = light.intensity;
    }
    this.bindLightShadows(lights.slice(0, count));
    if (count) {
      gl.uniform4fv(this.uniform('display', 'vehicleLightPosition[0]'), this.lightPositions);
      gl.uniform4fv(this.uniform('display', 'vehicleLightShape[0]'), this.lightShapes);
      gl.uniform4fv(this.uniform('display', 'vehicleLightColor[0]'), this.lightColors);
    }
    gl.uniform1i(this.uniform('display', 'flamePalette'), Number(this.flamePalette));
    gl.uniform1i(this.uniform('display', 'agePalette'), Number(this.agePalette));
    gl.uniform1f(
      this.uniform('display', 'lifecycleOpacity'),
      this.flameSmokeTail ? burnSmokeTail(this.idle).opacity : 1,
    );
    this.vec2('display', 'flameOrigin', this.flameOrigin.x, this.height - this.flameOrigin.y);
    this.vec2('display', 'size', this.width, this.height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.draw(null);
    this.endGpu();
    recordDriveTiming('fire.displayWebgl', displayStarted);
    recordDriveCount('composited megapixels', (this.canvas.width * this.canvas.height) / 1e6);
    const compositeStarted = performance.now();
    context.drawImage(this.canvas, 0, 0, this.width, this.height);
    recordDriveTiming('fire.compositeCanvas', compositeStarted);
  }
}

export type FireVisualModel = 'fuel-age' | 'heat-bands';

/** Both fire looks use the same fluid solver; fuel-age is the playable default. */
export function createFireFluid(
  width: number,
  height: number,
  quality: FluidQuality,
  model: FireVisualModel = 'fuel-age',
): WebGLFluid {
  return new WebGLFluid(
    width,
    height,
    quality,
    undefined,
    12,
    true,
    true,
    false,
    model === 'fuel-age',
  );
}
