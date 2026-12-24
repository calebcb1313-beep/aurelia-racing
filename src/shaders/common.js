// Shared GLSL ES 3.00 building blocks: procedural noise, sunset sky model and surface lighting helpers.
export const NOISE = `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float hash13(vec3 p3){ p3 = fract(p3 * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float vnoise3(vec3 p){
  vec3 i = floor(p), f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y);
  float b = mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s / 0.96875; }
float fbm3(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; } return s / 0.875; }
float fbm3d(vec3 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 3; i++) { s += a * vnoise3(p); p = p * 2.03 + vec3(5.1, 7.3, 2.7); a *= 0.5; } return s / 0.875; }
// Tileable caustic turbulence (after the classic "water turbulence" construction).
float caustic(vec2 uv, float time){
  vec2 p = mod(uv * 6.28318530718, 6.28318530718) - 250.0;
  vec2 i = p; float c = 1.0; float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float t = time * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten)));
  }
  c /= 4.0; c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 7.0);
}
`;

export const SKY = `
vec3 skyBase(vec3 d, vec3 sunDir){
  float y = d.y;
  float yy = max(y, 0.0);
  vec2 dh = normalize(d.xz + vec2(1e-5));
  vec2 sh = normalize(sunDir.xz + vec2(1e-5));
  float az = max(dot(dh, sh), 0.0);
  float sunAmt = max(dot(d, sunDir), 0.0);
  vec3 zenith = vec3(0.022, 0.070, 0.190);
  vec3 mid = vec3(0.155, 0.275, 0.470);
  vec3 horizonCool = vec3(0.72, 0.50, 0.55);
  vec3 horizonWarm = vec3(1.55, 0.80, 0.36);
  vec3 horizon = mix(horizonCool, horizonWarm, pow(az, 2.4));
  vec3 col = mix(mid, zenith, smoothstep(0.06, 0.72, yy));
  col = mix(horizon, col, pow(smoothstep(0.0, 0.58, yy), 0.60));
  col += vec3(1.25, 0.50, 0.18) * pow(az, 5.0) * exp(-yy * 8.5) * 0.85;
  col += vec3(1.35, 0.64, 0.28) * pow(sunAmt, 10.0) * 0.62;
  col += vec3(1.8, 0.92, 0.46) * pow(sunAmt, 90.0) * 1.0;
  float disc = smoothstep(0.99955, 0.99982, sunAmt);
  col += vec3(26.0, 13.0, 5.4) * disc;
  vec3 below = mix(vec3(0.95, 0.56, 0.38), vec3(0.18, 0.20, 0.26), smoothstep(0.0, 0.5, -y));
  col = mix(below, col, smoothstep(-0.015, 0.02, y));
  return col;
}
vec3 skyClouds(vec3 d, vec3 sunDir, float time){
  if (d.y < 0.012) return vec3(0.0);
  vec2 uv = d.xz / (d.y + 0.14);
  uv = uv * 1.05 + vec2(time * 0.0045, time * 0.0018);
  float n1 = fbm(uv * 0.85 + vec2(1.7, 9.2));
  float n2 = fbm(uv * 2.15 + vec2(7.2, 1.1) + n1 * 1.7);
  float n = n1 * 0.58 + n2 * 0.42;
  float fade = smoothstep(0.012, 0.10, d.y) * (1.0 - smoothstep(0.50, 0.95, d.y) * 0.35);
  float cover = smoothstep(0.50, 0.67, n);
  float body = smoothstep(0.54, 0.80, n);
  float sunAz = pow(max(dot(normalize(d.xz + vec2(1e-5)), normalize(sunDir.xz + vec2(1e-5))), 0.0), 2.0);
  float rim = smoothstep(0.50, 0.57, n) * (1.0 - smoothstep(0.57, 0.70, n));
  vec3 shade = mix(vec3(0.13, 0.13, 0.25), vec3(0.52, 0.35, 0.42), body);
  vec3 lit = mix(vec3(1.10, 0.68, 0.50), vec3(2.45, 1.25, 0.58), sunAz) * (0.30 + 0.85 * body);
  vec3 col = mix(shade, lit, clamp(0.20 + 0.80 * body * (0.35 + 0.65 * sunAz), 0.0, 1.0));
  col += vec3(1.85, 0.92, 0.42) * rim * sunAz * 1.35;
  // high cirrus streaks
  float cirrus = smoothstep(0.58, 0.82, fbm(uv * vec2(0.55, 2.4) + vec2(4.0, 1.0))) * smoothstep(0.10, 0.28, d.y) * 0.35;
  col = mix(col, vec3(1.25, 0.72, 0.55) * (0.5 + 0.8 * sunAz), cirrus);
  cover = max(cover, cirrus * 0.8);
  return col * cover * fade * 0.92;
}
vec3 skyFull(vec3 d, vec3 sunDir, float time){ vec3 c = skyBase(d, sunDir); if (d.y > 0.012) c += skyClouds(d, sunDir, time); return c; }
`;

export const SURFACE_COMMON = `
precision highp float;
precision highp int;
precision highp sampler2DShadow;
#define PI 3.14159265359
${NOISE}
${SKY}
uniform vec3 uCamPos;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uClipY;
uniform float uReflect;
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowVP;
uniform float uShadowTexel;

vec3 fresnelSchlick(float c, vec3 F0){ return F0 + (1.0 - F0) * pow(clamp(1.0 - c, 0.0, 1.0), 5.0); }
float specGGX(vec3 N, vec3 V, vec3 L, float rough){
  vec3 H = normalize(V + L);
  float NoH = max(dot(N, H), 0.0), NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 0.001);
  float a = max(rough * rough, 0.0035);
  float a2 = a * a;
  float D = a2 / (PI * pow(NoH * NoH * (a2 - 1.0) + 1.0, 2.0) + 1e-5);
  float k = (rough + 1.0); k = k * k / 8.0;
  float G = (NoL / (NoL * (1.0 - k) + k)) * (NoV / (NoV * (1.0 - k) + k));
  return D * G / (4.0 * NoV * max(NoL, 0.001) + 0.001);
}
float shadowPCF(vec3 wp, vec3 N){
  vec3 p = wp + N * 0.05 + uSunDir * 0.035;
  vec4 sc = uShadowVP * vec4(p, 1.0);
  vec3 proj = sc.xyz / sc.w * 0.5 + 0.5;
  if (proj.x < 0.002 || proj.x > 0.998 || proj.y < 0.002 || proj.y > 0.998 || proj.z > 1.0 || proj.z < 0.0) return 1.0;
  float bias = 0.00045 + 0.0011 * (1.0 - max(dot(N, uSunDir), 0.0));
  float sum = 0.0;
  for (int x = 0; x < 4; x++) {
    for (int y = 0; y < 4; y++) {
      vec2 o = (vec2(float(x), float(y)) + 0.5 - 2.0) * uShadowTexel * 1.25;
      sum += texture(uShadowMap, vec3(proj.xy + o, proj.z - bias));
    }
  }
  return sum / 16.0;
}
vec3 ambientLight(vec3 N){
  vec3 sky = mix(vec3(0.15, 0.19, 0.29), vec3(0.30, 0.42, 0.60), N.y * 0.5 + 0.5);
  float warmth = pow(max(dot(N, uSunDir) * 0.5 + 0.5, 0.0), 2.2);
  return sky + vec3(0.62, 0.30, 0.13) * warmth * 0.55;
}
// Ray-marched volumetric height fog with drifting density.
vec3 fogTint(vec3 viewDir){
  float az = max(dot(normalize(viewDir.xz + vec2(1e-5)), normalize(uSunDir.xz + vec2(1e-5))), 0.0);
  vec3 base = mix(vec3(0.44, 0.40, 0.48), vec3(1.05, 0.58, 0.34), pow(az, 2.0));
  base += vec3(1.2, 0.58, 0.26) * pow(az, 6.0) * 0.55;
  return base * 0.70;
}
float fogAmount(vec3 wp){
  vec3 rd = wp - uCamPos; float dist = length(rd); rd /= max(dist, 1e-4);
  float acc = 0.0; float stepLen = dist / 3.0;
  for (int i = 0; i < 3; i++) {
    vec3 p = uCamPos + rd * (stepLen * (float(i) + 0.5));
    float hfall = 0.22 + 0.78 * exp(-max(p.y - 4.0, 0.0) * 0.024);
    float n = 0.55 + 0.45 * vnoise3(p * 0.017 + vec3(uTime * 0.035, 0.0, uTime * 0.022));
    acc += hfall * n * stepLen;
  }
  return 1.0 - exp(-acc * 0.00078);
}
vec3 applyFog(vec3 col, vec3 wp){
  vec3 v = normalize(wp - uCamPos);
  float f = clamp(fogAmount(wp), 0.0, 0.93);
  float sunAmt = max(dot(v, uSunDir), 0.0);
  vec3 fc = fogTint(v) + vec3(1.25, 0.62, 0.26) * pow(sunAmt, 8.0) * 0.75;
  return mix(col, fc, f);
}
`;
