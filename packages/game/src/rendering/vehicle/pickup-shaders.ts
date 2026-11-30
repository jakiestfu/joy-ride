/** Localized radial refraction over the actual vehicle sprite. */
export const pickupVertex = `#version 300 es
precision highp float;
out vec2 uv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
  uv = vec2(p.x, 1.0 - p.y);
}`;

export const pickupFragment = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform sampler2D sprite;
uniform sampler2D bloom;
uniform vec4 size;
uniform vec4 directionTime[3];
uniform vec4 tint[3];
uniform vec4 contact[3];
vec4 bodyAt(vec2 uv) {
  vec4 body = texture(sprite, uv);
  return vec4(body.rgb * body.a, body.a);
}
void main() {
  vec2 pixel = 1.0 / vec2(textureSize(sprite, 0));
  vec2 p = (uv / pixel - size.z - size.xy * 0.5) / size.x;
  vec2 offset = vec2(0.0);
  vec3 light = vec3(0.0);
  vec3 coating = vec3(0.0);
  float coverage = 0.0;
  vec2 smear = vec2(0.0);
  float deformationWeight = 0.0;
  for (int i = 0; i < 3; i++) {
    if (float(i) >= size.w) break;
    vec2 axis = directionTime[i].xy;
    float age = directionTime[i].z, strength = directionTime[i].w;
    float variation = tint[i].w;
    vec2 aspect = size.xy / size.x;
    float rayDistance = min(0.5 / max(abs(axis.x), 0.0001), aspect.y * 0.5 / max(abs(axis.y), 0.0001));
    // With no supplied contact, intersect the incoming path with the body bounds.
    vec2 origin = mix(-axis * rayDistance, contact[i].xy * aspect, contact[i].z);
    vec2 delta = p - origin;
    float radius = length(delta);
    vec2 normal = delta / max(radius, 0.025);
    // A single expanding wave, with a coherent optical irregularity unique to this impact.
    float grain = sin(p.x * 19.0 + variation * 23.0) * sin(p.y * 27.0 - variation * 17.0);
    float travel = age * max(1.8, min(5.0, contact[i].w * 2.2));
    float distance = radius - travel + grain * 0.018;
    float width = 0.15 + variation * 0.045;
    float shell = exp(-pow(distance / width, 2.0));
    float arrival = 1.0 - smoothstep(-width, width, distance);
    float envelope = smoothstep(0.0, 0.035, age) * (1.0 - smoothstep(0.28, 1.0, age));
    float film = (arrival * 0.88 + shell * 0.25) * envelope;
    float coat = film * (0.94 + grain * 0.06);
    vec2 opticalScale = size.x * pixel;
    // Refraction changes the RGBA silhouette only near the moving wave, never squeezing the car.
    float pressure = shell * envelope * (0.010 + strength * 0.012) * (0.85 + variation * 0.3);
    offset += (normal + axis * 0.12) * pressure * opticalScale;
    deformationWeight += envelope;
    smear += (normal * shell + axis * arrival * 0.25) * envelope * (0.006 + strength * 0.004) * opticalScale;
    coating += tint[i].rgb * coat;
    coverage += coat;
    light += tint[i].rgb * (film * 0.34 + shell * envelope * 0.18)
      + mix(tint[i].rgb, vec3(1.0), 0.2) * shell * envelope * 0.08;
  }
  // Reserve enough transparent space for the entire displaced silhouette, even on overlap.
  offset /= max(1.0, deformationWeight);
  smear /= max(1.0, deformationWeight);
  vec2 aspect = size.x * pixel;
  offset *= min(1.0, 0.16 / max(0.0001, length(offset / aspect)));
  smear *= min(1.0, 0.04 / max(0.0001, length(smear / aspect)));
  vec4 warped = bodyAt(uv + offset);
  vec2 crossSmear = vec2(-smear.y * pixel.x / pixel.y, smear.x * pixel.y / pixel.x) * 0.7;
  vec4 blurred = warped * 0.4 + (bodyAt(uv + offset + smear)
    + bodyAt(uv + offset - smear) + bodyAt(uv + offset + crossSmear)
    + bodyAt(uv + offset - crossSmear)) * 0.15;
  vec3 straight = blurred.rgb / max(blurred.a, 0.0001);
  vec4 red = texture(sprite, uv + offset * 1.15);
  vec4 blue = texture(sprite, uv + offset * 0.85);
  vec3 refracted = mix(straight, vec3(
    mix(straight.r, red.r, smoothstep(0.05, 0.8, red.a)), straight.g,
    mix(straight.b, blue.b, smoothstep(0.05, 0.8, blue.a))), 0.18);
  vec3 surfaceTint = coating / max(coverage, 0.001);
  vec3 shieldSurface = refracted * (surfaceTint * 0.8 + 0.12) + surfaceTint * 0.17;
  vec3 colored = mix(refracted, shieldSurface, min(0.88, coverage));
  // Cached Gaussian coverage creates a continuous soft field, without extracting a contour.
  float softCoverage = texture(bloom, uv + offset).a;
  // Color and opacity use the same displaced coordinates: the actual body changes shape.
  float bodyAlpha = blurred.a;
  float glowAlpha = softCoverage * min(0.32, coverage * 0.28);
  float alpha = bodyAlpha + glowAlpha * (1.0 - bodyAlpha);
  vec3 body = (colored + light) * bodyAlpha;
  vec3 glow = surfaceTint * glowAlpha * (1.0 - bodyAlpha);
  color = vec4(min(body + glow, vec3(alpha)), alpha);
}`;
