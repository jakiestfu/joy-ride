import type { Vec2 } from '../../vehicle/simulation';
import { lightVisible, lightShadowSamples, type LightShadow } from './light-occlusion';

/** A light in the smoke canvas' top-down pixel coordinates. A zero direction is a local glow. */
export type SmokeLight = {
  point: Vec2;
  direction: Vec2;
  color: readonly [number, number, number];
  range: number;
  radius: number;
  spread: number;
  intensity: number;
  shadow?: LightShadow;
};

export const maxSmokeLights = 12;

/** Shared by the CPU preview and shader: a soft, finite cone, with no hard triangle edge. */
export function smokeLightStrength(light: SmokeLight, point: Vec2): number {
  const x = point.x - light.point.x;
  const y = point.y - light.point.y;
  if (light.shadow && !lightVisible(light.shadow, { x, y })) return 0;
  if (Math.hypot(light.direction.x, light.direction.y) < 0.1)
    return Math.exp(-(x * x + y * y) / Math.max(1, light.radius * light.radius)) * light.intensity;
  const along = x * light.direction.x + y * light.direction.y;
  if (along < 0 || along > light.range) return 0;
  const across = x * -light.direction.y + y * light.direction.x;
  const radius = light.radius + along * light.spread;
  const distance = along / Math.max(1, light.range);
  const end = Math.max(0, Math.min(1, (1 - distance) / 0.36));
  return (
    Math.exp(-(across * across) / Math.max(1, radius * radius)) *
    end *
    end *
    (3 - 2 * end) *
    (1 - distance * 0.42) *
    light.intensity
  );
}

/** Lighting is evaluated against fluid density, so beams reveal moving wisps rather than tinting empty air. */
export const smokeLightingShader = `
uniform int vehicleLightCount;
uniform vec4 vehicleLightPosition[${maxSmokeLights}];
uniform vec4 vehicleLightShape[${maxSmokeLights}];
uniform vec4 vehicleLightColor[${maxSmokeLights}];
uniform sampler2D vehicleLightShadows;
vec3 scatterVehicleLight(vec3 baseColor, float density, vec2 canvasPoint, bool dark) {
  if (vehicleLightCount == 0) return baseColor;
  vec3 radiance = vec3(0.0);
  vec2 slope = vec2(dFdx(density), -dFdy(density));
  vec3 normal = normalize(vec3(-slope * 8.0, 0.7));
  for (int i = 0; i < ${maxSmokeLights}; i++) {
    if (i >= vehicleLightCount) break;
    vec2 offset = canvasPoint - vehicleLightPosition[i].xy;
    vec2 direction = vehicleLightShape[i].xy;
    float radius = max(1.0, vehicleLightPosition[i].w);
    float strength;
    if (dot(direction, direction) < 0.1) {
      strength = exp(-dot(offset, offset) / (radius * radius));
    } else {
      float along = dot(offset, direction);
      float distance = along / max(1.0, vehicleLightPosition[i].z);
      float across = dot(offset, vec2(-direction.y, direction.x));
      float beamWidth = radius + max(0.0, along) * vehicleLightShape[i].z;
      strength = exp(-across * across / (beamWidth * beamWidth));
      strength *= step(0.0, along) * (1.0 - smoothstep(0.64, 1.0, distance));
      strength *= 1.0 - clamp(distance, 0.0, 1.0) * 0.42;
    }
    if (strength < 0.0001) continue;
    if (vehicleLightShape[i].w > 0.0) {
      float ray = fract(atan(offset.y, offset.x) / 6.28318530718 + 1.0) * ${lightShadowSamples}.0;
      float row = (float(i) + 0.5) / ${maxSmokeLights}.0;
      float a = texture(vehicleLightShadows, vec2((floor(ray) + 0.5) / ${lightShadowSamples}.0, row)).r;
      float b = texture(vehicleLightShadows, vec2((mod(floor(ray) + 1.0, ${lightShadowSamples}.0) + 0.5) / ${lightShadowSamples}.0, row)).r;
      float reach = min(a, b) * vehicleLightShape[i].w;
      strength *= step(0.001, reach) * (1.0 - smoothstep(max(0.0, reach - 1.0), max(0.001, reach), length(offset)));
    }
    // Curling edges face the source differently as the smoke moves.
    vec2 towardLight = -offset / max(1.0, length(offset));
    float facing = max(0.0, dot(normal, normalize(vec3(towardLight * 0.65, 0.75))));
    float edge = clamp(length(slope) * 18.0, 0.0, 1.0);
    strength *= 0.72 + facing * 0.28 + edge * 0.32;
    radiance += vehicleLightColor[i].rgb * strength * vehicleLightColor[i].a;
  }
  float illumination = max(radiance.r, max(radiance.g, radiance.b));
  // Toggling a source must not change smoke outside its finite light field.
  vec3 ambient = baseColor;
  // Thin edges transmit light; dense centers retain their volume and texture.
  float transmission = 1.0 / (1.0 + max(0.0, density) * 0.11);
  vec3 lit = radiance / max(illumination, 0.0001);
  // White particles retain a neutral component under colored light. This
  // avoids turning the entire dense plume into a flat, saturated red decal.
  float chroma = max(lit.r, max(lit.g, lit.b)) - min(lit.r, min(lit.g, lit.b));
  lit = mix(lit, vec3(1.0), chroma * 0.24);
  float scattering = 1.0 - exp(-illumination * transmission * 1.28);
  return mix(ambient, lit, scattering * 0.65) + radiance * 0.045 * transmission;
}
`;
