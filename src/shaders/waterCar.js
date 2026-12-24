// Water surface and hero car paint shaders.
import { SURFACE_COMMON } from './common.js';

export const WATER_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj;
uniform vec2 uWaterCenter;
uniform float uWaterExtent;
uniform float uTime;
out vec3 vPos;
float waveH(vec2 p, float t){
  float h = sin(dot(p, vec2(0.045, 0.032)) + t * 1.05) * 0.20;
  h += sin(dot(p, vec2(-0.082, 0.055)) + t * 1.45) * 0.11;
  h += sin(dot(p, vec2(0.13, -0.10)) + t * 1.9) * 0.05;
  return h;
}
void main(){
  vec2 p = uWaterCenter + aPos.xz * uWaterExtent;
  float h = waveH(p, uTime);
  vPos = vec3(p.x, 0.0 + h, p.y);
  gl_Position = uViewProj * vec4(vPos, 1.0);
}`;

export const WATER_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos;
out vec4 o;
uniform sampler2D uReflectTex;
uniform sampler2D uHeightTex;
uniform mat4 uReflectVP;
uniform float uWaterLevel;
float waterField(vec2 p, float t){
  float h = vnoise(p * 0.085 + vec2(t * 0.045, t * 0.025)) * 0.55;
  h += vnoise(p * 0.21 + vec2(-t * 0.07, t * 0.05) + vec2(7.3, 1.9)) * 0.28;
  h += vnoise(p * 0.62 + vec2(t * 0.11, -t * 0.08) + vec2(2.1, 8.4)) * 0.12;
  return h;
}
void main(){
  vec2 p = vPos.xz;
  float t = uTime;

  // Procedural water normal map (finite differences of an animated height field).
  float e = 0.35;
  float w0 = waterField(p, t), wx = waterField(p + vec2(e, 0.0), t), wz = waterField(p + vec2(0.0, e), t);
  vec2 slope = vec2(wx - w0, wz - w0) / e;
  // large swell slope
  vec2 sw = vec2(cos(dot(p, vec2(0.045, 0.032)) + t * 1.05) * 0.20 * 0.045 + cos(dot(p, vec2(0.13, -0.10)) + t * 1.9) * 0.05 * 0.13,
                 cos(dot(p, vec2(0.045, 0.032)) + t * 1.05) * 0.20 * 0.032 - cos(dot(p, vec2(0.13, -0.10)) + t * 1.9) * 0.05 * 0.10);
  vec3 N = normalize(vec3(-slope.x * 0.62 - sw.x * 1.6, 1.0, -slope.y * 0.62 - sw.y * 1.6));

  vec2 huv = (p + vec2(900.0)) / 1800.0;
  float floorH = textureLod(uHeightTex, clamp(huv, 0.0, 1.0), 0.0).r;
  float depth = max(vPos.y - floorH, 0.0);
  float veryShallow = 1.0 - smoothstep(0.0, 1.5, depth);
  float shallow = 1.0 - smoothstep(1.5, 9.0, depth);

  vec3 V = normalize(uCamPos - vPos);
  vec3 L = uSunDir;
  float NoV = max(dot(N, V), 0.0);
  float F = clamp(0.02 + 0.98 * pow(1.0 - NoV, 5.0), 0.02, 0.97);
  float shadow = shadowPCF(vPos + vec3(0.0, 0.2, 0.0), vec3(0.0, 1.0, 0.0));

  // Planar reflection, distorted by the animated normal.
  vec4 rp = uReflectVP * vec4(vPos.x, uWaterLevel, vPos.z, 1.0);
  vec2 ruv = rp.xy / max(rp.w, 1e-4) * 0.5 + 0.5;
  float dist = length(uCamPos - vPos);
  float distort = clamp(22.0 / max(dist, 10.0), 0.28, 1.3);
  ruv += N.xz * (0.03 + 0.05 * shallow) * distort;
  vec3 R = reflect(-V, N);
  vec3 fallback = skyFull(normalize(R + vec3(0.0, 0.04, 0.0)), L, t);
  vec3 refl = fallback;
  if (ruv.x > 0.002 && ruv.x < 0.998 && ruv.y > 0.002 && ruv.y < 0.998) {
    vec3 smp = textureLod(uReflectTex, ruv, 0.0).rgb;
    float edgeFade = smoothstep(0.0, 0.035, ruv.x) * (1.0 - smoothstep(0.965, 1.0, ruv.x)) * smoothstep(0.0, 0.035, ruv.y) * (1.0 - smoothstep(0.965, 1.0, ruv.y));
    refl = mix(fallback, smp, edgeFade);
  }

  // Water body colour: deep teal to luminous turquoise shallows.
  vec3 deepCol = vec3(0.006, 0.036, 0.062);
  vec3 midCol = vec3(0.016, 0.125, 0.155);
  vec3 shallowCol = vec3(0.11, 0.39, 0.35);
  vec3 waterCol = mix(deepCol, midCol, (1.0 - smoothstep(1.5, 28.0, depth)));
  waterCol = mix(waterCol, shallowCol, veryShallow * 0.72);
  vec3 amb = ambientLight(vec3(0.0, 1.0, 0.0));
  waterCol *= amb * 1.25 + uSunColor * 0.12 * (0.4 + 0.6 * shadow);
  // faint forward scattering of sunset light through wave crests
  float scatter = pow(clamp(dot(V, -L) * 0.5 + 0.5, 0.0, 1.0), 3.0) * (0.3 + 0.3 * slope.x + 0.3 * slope.y);
  waterCol += vec3(0.05, 0.18, 0.15) * max(scatter, 0.0) * 0.9;

  vec3 col = mix(waterCol, refl, F);

  // Sun glitter: tight GGX core plus broad sparkle lobe.
  vec3 H = normalize(V + L);
  float Fs = 0.02 + 0.98 * pow(clamp(1.0 - max(dot(H, V), 0.0), 0.0, 1.0), 5.0);
  float sp = specGGX(N, V, L, 0.075) * max(dot(N, L), 0.0) * Fs;
  col += uSunColor * sp * 1.8 * shadow;
  float rd = max(dot(R, L), 0.0);
  col += uSunColor * (pow(rd, 420.0) * 4.0 + pow(rd, 26.0) * 0.18) * shadow;

  // Water caustics shimmering in the shallows.
  float c = caustic(p * 0.07 + N.xz * 0.9, t * 0.45);
  col += vec3(0.40, 0.86, 0.86) * c * veryShallow * (0.35 + 0.65 * shadow) * (1.0 - F) * 1.25;

  // Shore foam: a bright shoreline lip plus broken swell lines.
  float foamNoise = fbm3(p * 0.42 + vec2(t * 0.09, -t * 0.06));
  float edge = 1.0 - smoothstep(0.0, 0.62, depth + (foamNoise - 0.5) * 0.45);
  float lip = smoothstep(0.46, 0.78, foamNoise + edge * 0.9) * edge;
  float line = 0.5 + 0.5 * sin(depth * 3.0 - t * 1.55 + foamNoise * 5.5 + p.x * 0.025);
  float breakLine = smoothstep(0.88, 0.99, line) * (1.0 - smoothstep(0.35, 2.6, depth)) * smoothstep(0.30, 0.68, foamNoise);
  float foam = clamp(lip * 1.35 + breakLine * 0.72, 0.0, 1.0);
  vec3 foamCol = vec3(0.88, 0.90, 0.93) * (amb * 1.15 + uSunColor * (0.12 + 0.22 * max(dot(N, L), 0.0)) * shadow);
  col = mix(col, foamCol, foam * 0.92);

  float alpha = clamp(1.0 - exp(-depth * 0.46), 0.0, 1.0);
  alpha = max(alpha, F * 0.94);
  alpha = clamp(alpha + foam * 0.85, 0.0, 1.0);
  col = applyFog(col, vPos);
  o = vec4(col, alpha);
}`;

export const CAR_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in vec4 aColor;
uniform mat4 uModel;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec3 vLocal; out vec4 vColor;
void main(){
  vec4 wp = uModel * vec4(aPos, 1.0);
  vPos = wp.xyz; vNormal = mat3(uModel) * aNormal; vLocal = aPos; vColor = aColor;
  gl_Position = uViewProj * wp;
}`;

export const CAR_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec3 vLocal; in vec4 vColor;
out vec4 o;
uniform vec3 uBaseColor;
uniform float uMetal;
uniform float uRough;
uniform vec3 uEmissive;
uniform float uEmissiveMul;
uniform float uMode;

void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vPos);
  vec3 L = uSunDir;
  float NoV = max(dot(N, V), 0.001);
  float shadow = shadowPCF(vPos, N);
  vec3 col = vec3(0.0);

  if (uMode > 3.5) {
    // Emissive lighting elements: headlights, tail bar, exhaust glow.
    col = uEmissive * uEmissiveMul;
    col += uEmissive * pow(1.0 - NoV, 3.0) * 0.9;
  } else if (uMode > 2.5) {
    // Machined alloy wheel faces.
    float flake = vnoise(vPos.xz * 46.0) * 0.5 + vnoise(vPos.xy * 33.0 + vec2(4.0, 1.0)) * 0.5;
    float rough = clamp(uRough + (flake - 0.5) * 0.12, 0.06, 0.9);
    vec3 F0 = mix(vec3(0.04), uBaseColor, uMetal);
    vec3 R = reflect(-V, N);
    vec3 env = skyBase(R, uSunDir) + skyClouds(R, uSunDir, uTime) * 0.8;
    col = env * fresnelSchlick(NoV, F0) * (1.0 - rough * 0.52) * 0.95;
    col += uSunColor * shadow * specGGX(N, V, L, rough) * F0 * max(dot(N, L), 0.0) * 1.8;
    col += uBaseColor * ambientLight(N) * 0.22;
    col += vec3(1.2, 0.62, 0.30) * pow(1.0 - NoV, 4.0) * 0.22;
    col *= mix(0.55, 1.0, vColor.r);
  } else if (uMode > 1.5) {
    // Rubber tyres with a dusty, rough micro-surface.
    float grain = vnoise(vPos.xz * 28.0) * 0.55 + vnoise(vPos.xy * 60.0 + vec2(2.0, 7.0)) * 0.45;
    vec3 alb = uBaseColor * (0.72 + 0.5 * grain);
    col = alb * (uSunColor * shadow * max(dot(N, L), 0.0) * 0.8 + ambientLight(N) * 0.55);
    col += vec3(0.16, 0.125, 0.095) * shadow * (0.25 + 0.5 * max(dot(N, L), 0.0)) * (0.5 + 0.5 * grain);
    col += uSunColor * shadow * specGGX(N, V, L, 0.86) * 0.10 * max(dot(N, L), 0.0);
    col += vec3(0.95, 0.56, 0.30) * pow(1.0 - NoV, 4.0) * 0.10;
    col *= mix(0.50, 1.0, vColor.r);
  } else if (uMode > 0.5) {
    // Smoked glass canopy: strong environment reflection and sharp sun glint.
    vec3 R = reflect(-V, N);
    vec3 env = skyBase(R, uSunDir) + skyClouds(R, uSunDir, uTime) * 0.9;
    float F = 0.07 + 0.93 * pow(1.0 - NoV, 5.0);
    col = env * F * 0.92 + uBaseColor * (0.22 + 0.78 * ambientLight(N));
    col += uSunColor * shadow * specGGX(N, V, L, 0.035) * 1.7 * max(dot(N, L), 0.0);
    col += vec3(1.0, 0.60, 0.34) * pow(1.0 - NoV, 4.0) * 0.18;
    col *= mix(0.52, 1.0, vColor.r);
  } else {
    // Layered clearcoat paint / carbon: roughness map, micro normal map, wrap scattering,
    // environment reflection and fresnel rim light.
    float g1 = fbm3(vLocal.xz * 3.4 + vLocal.y * 4.2 + vec2(5.0, 2.0));
    float gx = fbm3((vLocal.xz + vec2(0.09, 0.0)) * 3.4 + vLocal.y * 4.2 + vec2(5.0, 2.0));
    float gz = fbm3((vLocal.xz + vec2(0.0, 0.09)) * 3.4 + vLocal.y * 4.2 + vec2(5.0, 2.0));
    vec3 Np = normalize(N + vec3(-(gx - g1), 0.0, -(gz - g1)) * 0.15);
    float flake = vnoise(vPos.xz * 34.0 + vPos.y * 21.0);
    float dust = (1.0 - smoothstep(0.20, 0.52, vLocal.y)) * 0.60;
    float rough = clamp(uRough + (g1 - 0.5) * 0.05 + (flake - 0.5) * 0.05 + dust * 0.32, 0.035, 0.96);

    float ndl = dot(Np, L);
    float wrap = clamp((ndl + 0.34) / 1.34, 0.0, 1.0);
    float ndlC = max(ndl, 0.0);
    vec3 F0 = mix(vec3(0.04), uBaseColor, uMetal);
    vec3 diffCol = uBaseColor * (1.0 - uMetal * 0.80);
    col = diffCol * (uSunColor * shadow * wrap * 0.92 + ambientLight(Np) * 0.80);

    // Base specular lobe + separate sharp clearcoat lobe.
    vec3 F = fresnelSchlick(NoV, F0);
    col += uSunColor * shadow * specGGX(Np, V, L, rough) * (F0 + F * 0.35) * ndlC * 1.15;
    col += uSunColor * shadow * specGGX(Np, V, L, 0.055) * 0.60 * ndlC;

    // Sky environment reflection, dimmed by roughness and road dust.
    vec3 R = reflect(-V, Np);
    vec3 env = skyBase(R, uSunDir) + skyClouds(R, uSunDir, uTime) * 0.85;
    vec3 Fenv = fresnelSchlick(NoV, F0);
    col += env * Fenv * (1.0 - rough * 0.70) * (0.38 + 0.62 * uMetal) * mix(1.0, 0.32, dust);

    // Fresnel rim light wraps the silhouette in sunset colour.
    float rim = pow(1.0 - NoV, 4.2);
    col += vec3(1.25, 0.56, 0.25) * rim * (0.22 + 0.78 * max(ndl * 0.5 + 0.5, 0.0)) * 0.38;
    col += vec3(0.45, 0.62, 0.95) * pow(1.0 - NoV, 6.0) * 0.09 * max(-N.y * 0.5 + 0.5, 0.0);
    col *= 1.0 - dust * 0.24;
    col *= mix(0.42, 1.0, vColor.r);
  }

  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;
