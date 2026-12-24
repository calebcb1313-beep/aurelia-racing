// Sky dome, terrain and asphalt road shaders.
import { NOISE, SKY, SURFACE_COMMON } from './common.js';

export const SKY_VS = `#version 300 es
out vec2 vUV;
void main(){
  vUV = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
precision highp int;
${NOISE}
${SKY}
in vec2 vUV;
out vec4 o;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uReflect;
void main(){
  vec4 farP = uInvViewProj * vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(farP.xyz / farP.w - uCamPos);
  vec3 col;
  if (uReflect > 0.5 && dir.y < 0.005) {
    col = mix(vec3(0.88, 0.56, 0.42), vec3(0.22, 0.23, 0.30), smoothstep(0.0, 0.28, -dir.y)) * 0.62;
  } else {
    col = skyFull(dir, uSunDir, uTime);
  }
  o = vec4(col, 1.0);
}`;

export const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in vec4 aColor;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec4 vColor;
void main(){ vPos = aPos; vNormal = aNormal; vColor = aColor; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

export const TERRAIN_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec4 vColor;
out vec4 o;
float detH(vec2 q){ return vnoise(q * 0.8) * 0.62 + vnoise(q * 2.7 + vec2(4.2, 1.1)) * 0.38; }
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec2 p = vPos.xz;
  vec3 N0 = normalize(vNormal);
  float h = vPos.y;
  float slope = clamp(1.0 - N0.y, 0.0, 1.0);
  float nMacro = fbm3(p * 0.009 + vec2(3.7, 1.3));
  float nMid = fbm3(p * 0.055 + vec2(11.2, 4.8));
  float fine = vnoise(p * 1.3) * 0.55 + vnoise(p * 3.7 + vec2(9.0, 2.0)) * 0.45;

  // Procedural normal map from a fine detail height field.
  float e = 0.42;
  float d0 = detH(p), dx = detH(p + vec2(e, 0.0)), dz = detH(p + vec2(0.0, e));
  vec2 grad = vec2(dx - d0, dz - d0) / e;

  float rockW = smoothstep(0.19, 0.43, slope + (nMid - 0.5) * 0.17);
  rockW = max(rockW, smoothstep(104.0, 142.0, h + (nMid - 0.5) * 18.0));
  float sandW = (1.0 - smoothstep(2.4, 5.6, h + (nMid - 0.5) * 3.2)) * (1.0 - smoothstep(0.16, 0.32, slope));
  float under = 1.0 - smoothstep(-0.35, 0.80, h);
  sandW = max(sandW, (1.0 - smoothstep(-1.5, 1.2, h)) * (1.0 - smoothstep(0.2, 0.46, slope + (nMid - 0.5) * 0.2)));
  float wet = 1.0 - smoothstep(0.35, 1.65, h + (nMid - 0.5) * 0.9);
  float grassW = clamp(1.0 - sandW - rockW, 0.0, 1.0);

  vec3 grassA = vec3(0.032, 0.078, 0.024);
  vec3 grassB = vec3(0.145, 0.205, 0.058);
  vec3 grassDry = vec3(0.29, 0.235, 0.085);
  vec3 grass = mix(grassA, grassB, smoothstep(0.25, 0.78, nMid));
  grass = mix(grass, grassDry, smoothstep(0.55, 0.82, nMacro) * 0.55);
  grass *= 0.80 + 0.40 * fine;

  vec3 sandDry = mix(vec3(0.42, 0.31, 0.19), vec3(0.64, 0.48, 0.30), nMid);
  vec3 sandWet = vec3(0.115, 0.105, 0.090);
  vec3 sand = mix(sandDry, sandWet, smoothstep(0.15, 0.95, wet)) * (0.88 + 0.24 * fine);

  vec3 rockA = vec3(0.060, 0.052, 0.050);
  vec3 rockB = vec3(0.205, 0.175, 0.150);
  float strata = 0.5 + 0.5 * sin((h + nMid * 4.0 + p.x * 0.03) * 0.55);
  vec3 rock = mix(rockA, rockB, clamp(nMid * 0.5 + strata * 0.45, 0.0, 1.0)) * (0.72 + 0.5 * fine);

  vec3 albedo = grass * grassW + sand * sandW + rock * rockW;
  float rGrass = 0.88 + (fine - 0.5) * 0.10;
  float rSand = mix(0.66 + fine * 0.10, 0.20 + fine * 0.10, smoothstep(0.15, 0.95, wet));
  float rRock = 0.60 + (fine - 0.5) * 0.22;
  float rough = rGrass * grassW + rSand * sandW + rRock * rockW;
  rough = mix(rough, 0.16 + fine * 0.08, wet * 0.55);

  vec3 N = normalize(N0 + vec3(-grad.x, 0.0, -grad.y) * mix(mix(0.18, 0.30, sandW), 0.82, rockW) * (1.0 - wet * 0.45));

  // Baked cavity ambient occlusion from the heightfield + micro occlusion from noise.
  float ao = vColor.r * mix(0.80, 1.0, fine) * mix(0.86, 1.0, nMacro);
  ao *= mix(1.0, 0.82, rockW * smoothstep(0.30, 0.52, slope) * (1.0 - fine));

  // Animated water caustics on the sea floor and shallows.
  float caust = 0.0;
  if (under > 0.002) {
    float c1 = caustic(p * 0.035, uTime * 0.55);
    float c2 = caustic(p * 0.071 + vec2(3.1, 7.3), uTime * 0.42 + 2.0);
    caust = clamp(c1 * 0.85 + c2 * 0.50, 0.0, 3.0) * under;
    albedo = mix(albedo, vec3(0.52, 0.43, 0.29) * (0.7 + 0.4 * fine), under * 0.55);
  }

  float shadow = shadowPCF(vPos, N0);
  float ndl = max(dot(N, uSunDir), 0.0);
  float ndlWrap = clamp((dot(N, uSunDir) + 0.18) / 1.18, 0.0, 1.0);
  vec3 direct = albedo * uSunColor * shadow * (ndl * 0.95 + ndlWrap * 0.15 * (grassW + 0.35));
  vec3 V = normalize(uCamPos - vPos);
  vec3 col = direct + albedo * ambientLight(N) * ao;

  vec3 H = normalize(V + uSunDir);
  float Fs = 0.04 + 0.96 * pow(clamp(1.0 - max(dot(H, V), 0.0), 0.0, 1.0), 5.0);
  float spec = specGGX(N, V, uSunDir, rough) * max(dot(N, uSunDir), 0.0) * Fs;
  col += uSunColor * shadow * spec * (0.45 + 0.75 * wet) * ao * 0.9;
  float NoV = max(dot(N, V), 0.0);
  vec3 R = reflect(-V, N);
  vec3 env = skyBase(R, uSunDir) * (0.35 + 0.65 * wet);
  col += env * Fs * (1.0 - rough) * (0.25 + 0.75 * wet) * ao * 0.55;

  if (under > 0.002) {
    col += vec3(0.55, 0.90, 1.0) * caust * 0.95 * (0.35 + 0.65 * shadow) * (0.4 + 0.6 * ao);
    col = mix(col, col * vec3(0.55, 0.86, 0.95), under * 0.35);
  }
  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;

export const ROAD_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;
layout(location=3) in vec4 aColor;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec2 vUV; out float vAO;
void main(){ vPos = aPos; vNormal = aNormal; vUV = aUV; vAO = aColor.r; gl_Position = uViewProj * vec4(aPos, 1.0); }`;

export const ROAD_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec2 vUV; in float vAO;
out vec4 o;
uniform float uRoadHalf;
float detRoad(vec2 q){ return vnoise(q * 2.8) * 0.6 + vnoise(q * 7.0 + vec2(2.1, 5.7)) * 0.4; }
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec2 p = vPos.xz;
  float W = uRoadHalf;
  float x = (vUV.x * 2.0 - 1.0) * W;
  float ax = abs(x);

  float nMacro = fbm3(p * 0.045 + vec2(3.1, 8.7));
  float nMid = vnoise(p * 0.55) * 0.6 + vnoise(p * 1.7 + vec2(5.0, 1.0)) * 0.4;
  float fine = vnoise(p * 6.5) * 0.55 + hash12(floor(p * 38.0)) * 0.45;

  float e = 0.14;
  float d0 = detRoad(p), dx = detRoad(p + vec2(e, 0.0)), dz = detRoad(p + vec2(0.0, e));
  vec2 grad = vec2(dx - d0, dz - d0) / e;

  // Lane paint: worn edge lines and dashed centre line in road-space.
  float wear = 0.66 + 0.34 * smoothstep(0.25, 0.62, vnoise(p * 3.1 + vec2(1.0, 4.0)));
  float edgeBand = smoothstep(W - 0.64, W - 0.54, ax) * (1.0 - smoothstep(W - 0.34, W - 0.26, ax));
  float dash = fract(vUV.y / 11.0);
  float centerBand = (1.0 - smoothstep(0.085, 0.13, ax)) * smoothstep(0.02, 0.07, dash) * (1.0 - smoothstep(0.40, 0.47, dash));
  float paintMask = clamp(edgeBand + centerBand, 0.0, 1.0) * wear;

  // Roughness map: polished tyre tracks, damp patches, coarse shoulders.
  float centerD = abs(ax - W * 0.5);
  float track = exp(-pow((centerD - 0.82) / 0.36, 2.0));
  float tracks = clamp(track * (0.68 + 0.32 * vnoise(vec2(p.x * 0.055, p.y * 0.035) + vec2(3.0, 1.0))), 0.0, 1.0);
  float rough = 0.57 + nMid * 0.14 + fine * 0.08;
  float patches = smoothstep(0.52, 0.76, fbm3(p * 0.06 + vec2(8.0, 2.0)));
  rough = mix(rough, rough * 0.58, patches * 0.55);
  rough = mix(rough, 0.28 + fine * 0.07, tracks * 0.88);
  rough = mix(rough, 0.42, paintMask);

  vec3 asphalt = vec3(0.026, 0.029, 0.037) * (0.72 + 0.56 * nMacro) + vec3(fine) * 0.012;
  asphalt = mix(asphalt, asphalt * 0.70, tracks * 0.78);
  vec3 paintCol = mix(vec3(0.66, 0.60, 0.50), vec3(0.82, 0.52, 0.13), centerBand);
  vec3 albedo = mix(asphalt, paintCol, paintMask);

  vec3 N = normalize(normalize(vNormal) + vec3(-grad.x, 0.0, -grad.y) * 0.055 * (1.0 - paintMask * 0.78));
  float ao = vAO * (0.86 + 0.14 * nMid) * (1.0 - 0.14 * smoothstep(0.6, 0.95, ax / W));

  float shadow = shadowPCF(vPos, normalize(vNormal));
  vec3 V = normalize(uCamPos - vPos);
  vec3 L = uSunDir;
  float ndl = max(dot(N, L), 0.0);
  vec3 col = albedo * (uSunColor * shadow * (ndl * 0.95 + 0.10) + ambientLight(N) * ao);

  vec3 H = normalize(V + L);
  float Fs = 0.04 + 0.96 * pow(clamp(1.0 - max(dot(H, V), 0.0), 0.0, 1.0), 5.0);
  float sp = specGGX(N, V, L, rough) * max(dot(N, L), 0.0);
  col += uSunColor * shadow * sp * Fs * ao * 0.95;

  float NoV = max(dot(N, V), 0.001);
  vec3 R = reflect(-V, N);
  vec3 env = skyBase(R, uSunDir);
  col += env * fresnelSchlick(NoV, vec3(0.04)) * (1.0 - rough * 0.68) * ao * 0.80;
  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;
