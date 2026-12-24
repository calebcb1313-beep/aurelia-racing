// Instanced props, buildings, gates and street lamps.
import { SURFACE_COMMON } from './common.js';

export const PROP_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in vec4 aColor;
layout(location=5) in vec4 aInstA;
layout(location=6) in vec4 aInstB;
layout(location=7) in vec4 aInstColor;
uniform mat4 uViewProj;
uniform float uTime;
uniform float uWind;
out vec3 vPos; out vec3 vNormal; out vec4 vColor; out float vLocalY;
void main(){
  vec3 lp = aPos;
  float sw = sin(uTime * 1.35 + aInstA.w * 2.0 + aInstB.w * 7.0 + lp.x * 0.3) * 0.55 + sin(uTime * 2.3 + lp.z * 0.5 + aInstB.w * 3.0) * 0.25;
  lp.x += sw * pow(max(lp.y / 9.0, 0.0), 2.0) * 0.42 * uWind;
  lp.z += sw * pow(max(lp.y / 9.0, 0.0), 2.0) * 0.22 * uWind;
  vec3 sp = lp * aInstB.xyz;
  float c = cos(aInstA.w), s = sin(aInstA.w);
  vec3 wp = vec3(c * sp.x + s * sp.z + aInstA.x, sp.y + aInstA.y, -s * sp.x + c * sp.z + aInstA.z);
  vec3 n = aNormal / aInstB.xyz;
  vNormal = normalize(vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z));
  vPos = wp;
  vColor = vec4(aColor.rgb * aInstColor.rgb, aColor.a);
  vLocalY = aPos.y;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const PROP_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec4 vColor; in float vLocalY;
out vec4 o;
uniform float uTranslucent;
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vPos);
  vec3 L = uSunDir;
  float leaf = vColor.a * uTranslucent;
  vec3 albedo = vColor.rgb;
  float n1 = vnoise(vPos.xz * 1.8 + vPos.y * 1.3);
  float n2 = vnoise(vPos.zy * 3.1 + vPos.xy * 2.2 + vec2(4.0, 2.0));
  float shadow = shadowPCF(vPos, N);

  // Procedural micro normal map (leaf and bark break-up).
  vec3 Np = normalize(N + vec3(n1 - 0.5, n2 - 0.5, (n1 - n2)) * (0.32 + 0.28 * leaf) * (1.0 - 0.5 * uTranslucent));
  float ndl = dot(Np, L);
  float ndlC = max(ndl, 0.0);
  float wrap = clamp((ndl + 0.28) / 1.28, 0.0, 1.0);
  float ao = mix(0.88, mix(0.48, 1.0, smoothstep(0.0, 6.5, vLocalY)), uTranslucent);
  ao *= mix(0.82, 1.0, n1);
  float rough = mix(0.86, 0.68, leaf) + (n1 - 0.5) * 0.16;

  float diff = mix(ndlC, wrap, 0.12 + 0.42 * leaf);
  vec3 col = albedo * (uSunColor * shadow * diff + ambientLight(Np) * mix(0.55, 1.0, ao) * 0.95);

  // Surface scattering: light passes through thin leaves when backlit by the low sun.
  float back = pow(clamp(dot(V, -L), 0.0, 1.0), 2.2);
  float through = clamp(dot(-N, L), 0.0, 1.0);
  float trans = leaf * (0.18 * wrap + 0.82 * through * back);
  col += albedo * uSunColor * trans * 1.65 * (0.35 + 0.65 * shadow);
  col += albedo * vec3(1.35, 0.72, 0.26) * leaf * 0.15 * (0.4 + 0.6 * back);

  // Subtle leaf / rock specular tied to the procedural roughness map.
  float NoV = max(dot(Np, V), 0.001);
  col += uSunColor * shadow * specGGX(Np, V, L, rough) * 0.20 * ndlC * ao;

  // Fresnel rim light.
  float rim = pow(1.0 - NoV, 4.0);
  col += vec3(1.22, 0.58, 0.28) * rim * (0.16 + 0.30 * leaf) * (0.35 + 0.65 * max(ndl * 0.5 + 0.5, 0.0));
  col *= mix(0.72, 1.0, ao);
  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;

export const BUILDING_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=5) in vec4 aInstA;
layout(location=6) in vec4 aInstB;
layout(location=7) in vec4 aInstColor;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec3 vLocal; out vec3 vSize; out vec4 vColor; out float vSeed;
void main(){
  vec3 sp = aPos * aInstB.xyz;
  float c = cos(aInstA.w), s = sin(aInstA.w);
  vec3 wp = vec3(c * sp.x + s * sp.z + aInstA.x, sp.y + aInstA.y, -s * sp.x + c * sp.z + aInstA.z);
  vec3 n = aNormal / aInstB.xyz;
  vNormal = normalize(vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z));
  vPos = wp; vLocal = aPos; vSize = aInstB.xyz; vColor = aInstColor; vSeed = aInstB.w;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const BUILDING_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec3 vLocal; in vec3 vSize; in vec4 vColor; in float vSeed;
out vec4 o;
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vPos);
  vec3 L = uSunDir;
  float sideFace = step(abs(N.y), 0.5);
  float roof = 1.0 - sideFace;
  float style = vColor.w;
  float style2 = step(1.5, style);
  float hgt = vLocal.y * vSize.y;
  float u = (abs(N.x) > abs(N.z)) ? vLocal.z * vSize.z : vLocal.x * vSize.x;

  // Procedural facade grid -> windows, floor slabs and lit rooms.
  float cw = mix(2.5, 3.3, fract(vSeed * 1.73));
  float ch = 3.25;
  float gx = u / cw + 0.5, gy = hgt / ch + 0.17;
  vec2 cellId = floor(vec2(gx, gy)); vec2 f = fract(vec2(gx, gy));
  float marginX = mix(0.16, 0.06, style2), marginY = mix(0.24, 0.10, style2);
  float win = smoothstep(marginX, marginX + 0.055, f.x) * (1.0 - smoothstep(1.0 - marginX - 0.055, 1.0 - marginX, f.x));
  win *= smoothstep(marginY, marginY + 0.06, f.y) * (1.0 - smoothstep(1.0 - marginY - 0.06, 1.0 - marginY, f.y));
  win *= smoothstep(2.0, 3.8, hgt) * (1.0 - smoothstep(vSize.y - 1.2, vSize.y - 0.65, hgt)) * sideFace;
  float rnd = hash12(cellId + vec2(vSeed * 7.13, vSeed * 3.71));
  float rnd2 = hash12(cellId.yx * 1.91 + vec2(4.3, 9.1) + vSeed);
  float litRatio = mix(0.46, 0.36, style2);
  float lit = step(1.0 - litRatio, rnd) * win;
  vec3 warm = mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.80, 0.54), step(0.68, rnd2));
  vec3 cool = vec3(0.58, 0.84, 1.0);
  vec3 wcol = mix(warm, cool, step(0.88, rnd2));
  float grad = 0.72 + 0.34 * (f.y - marginY) / max(1.0 - 2.0 * marginY, 0.01);
  vec3 emissive = wcol * lit * (1.9 + 1.5 * rnd2) * grad;

  // Crown light strips on glass towers.
  float crown = style2 * sideFace * smoothstep(vSize.y - 1.3, vSize.y - 1.0, hgt) * (1.0 - smoothstep(vSize.y - 0.58, vSize.y - 0.38, hgt));
  vec3 crownCol = mix(vec3(0.20, 0.78, 1.0), vec3(1.0, 0.42, 0.18), step(0.5, fract(vSeed * 3.7)));
  emissive += crownCol * crown * (2.1 + 0.4 * sin(uTime * 2.2 + vSeed));
  // Ground-floor awning glow strips.
  float awning = sideFace * smoothstep(2.3, 2.6, hgt) * (1.0 - smoothstep(2.65, 2.9, hgt)) * step(0.45, fract(vSeed * 5.1));
  emissive += mix(vec3(1.0, 0.45, 0.2), vec3(0.3, 0.8, 1.0), step(0.5, fract(vSeed * 2.3))) * awning * win * 1.2;

  // Walls, glass panes, mullions and roof surfaces.
  float wallNoise = vnoise(vec2(u, hgt) * 0.42 + vec2(vSeed, 3.0));
  vec3 wall = vColor.rgb * (0.72 + 0.42 * wallNoise);
  float slab = 1.0 - 0.26 * smoothstep(0.0, 0.07, f.y) * (1.0 - smoothstep(0.07, 0.15, f.y)) * sideFace;
  wall *= slab;
  float glassMask = sideFace * mix(win, 0.92, style2);
  vec3 glassAlbedo = mix(vec3(0.015, 0.022, 0.032), vec3(0.03, 0.045, 0.06) * (0.7 + 0.6 * rnd2), style2);
  vec3 albedo = mix(wall, glassAlbedo, glassMask);
  vec3 roofCol = vec3(0.032, 0.035, 0.042) * (0.7 + 0.6 * wallNoise);
  albedo = mix(albedo, roofCol, roof);
  float roughW = 0.76 + (wallNoise - 0.5) * 0.16;
  float rough = mix(roughW, 0.09 + 0.05 * rnd2, glassMask);
  rough = mix(rough, 0.84, roof);

  // Procedural normal map: micro surface break-up on walls.
  float e = 0.22;
  float m0 = fbm3(vec2(vPos.x + vPos.y * 0.7, vPos.z - vPos.y * 0.5) * 1.25);
  float mxx = fbm3(vec2(vPos.x + e + vPos.y * 0.7, vPos.z - vPos.y * 0.5) * 1.25);
  float mzz = fbm3(vec2(vPos.x + vPos.y * 0.7, vPos.z + e - vPos.y * 0.5) * 1.25);
  vec3 Np = normalize(N + vec3(-(mxx - m0), 0.0, -(mzz - m0)) * 0.34 * (1.0 - glassMask) * sideFace * (1.0 - roof));

  float shadow = shadowPCF(vPos, N);
  float ndl = max(dot(Np, L), 0.0);
  float NoV = max(dot(Np, V), 0.001);
  float ao = sideFace * mix(0.52, 1.0, smoothstep(0.0, 10.0, hgt)) * (0.86 + 0.14 * smoothstep(0.05, 0.25, f.y));
  ao = mix(ao, 0.90, roof);
  ao *= 0.9 + 0.1 * wallNoise;

  vec3 col = albedo * (uSunColor * shadow * (ndl * 0.95 + 0.08) + ambientLight(Np) * (0.55 + 0.45 * ao));
  // sky reflection and sharp sunlight on glass
  vec3 F0 = mix(vec3(0.04), vec3(0.42, 0.50, 0.62), glassMask * 0.85);
  vec3 R = reflect(-V, Np);
  vec3 env = skyBase(R, uSunDir) + skyClouds(R, uSunDir, uTime) * 0.55;
  col += env * fresnelSchlick(NoV, F0) * (1.0 - rough * 0.66) * (0.18 + 0.82 * glassMask) * 0.88;
  col += uSunColor * shadow * specGGX(Np, V, L, rough) * F0 * ndl * 1.2;
  // fresnel rim light on roofs and edges
  col += vec3(1.15, 0.56, 0.27) * pow(1.0 - NoV, 5.0) * 0.13;
  col *= 0.72 + 0.28 * ao;
  col += emissive * (0.72 + 0.28 * ao) * (1.0 + 0.05 * sin(uTime * 0.8 + vSeed * 3.0));
  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;

export const GATE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
uniform mat4 uModel; uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec3 vLocal;
void main(){ vec4 wp = uModel * vec4(aPos, 1.0); vPos = wp.xyz; vNormal = mat3(uModel) * aNormal; vLocal = aPos; gl_Position = uViewProj * wp; }`;

export const GATE_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec3 vLocal;
out vec4 o;
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal); vec3 V = normalize(uCamPos - vPos); vec3 L = uSunDir;
  float pulse = 0.68 + 0.32 * sin(uTime * 4.2 + vLocal.y * 8.0 + vLocal.x * 2.5);
  float onBeam = smoothstep(0.905, 0.92, vLocal.y);
  float stripeBeam = 1.0 - smoothstep(0.20, 0.32, abs(fract(vLocal.x * 9.0 - uTime * 0.8) - 0.5));
  float pylonStripes = 1.0 - smoothstep(0.18, 0.30, abs(fract(vLocal.y * 15.0 - uTime * 1.15) - 0.5));
  float em = clamp(onBeam * (0.30 + 0.70 * stripeBeam) + (1.0 - onBeam) * pylonStripes * 0.9, 0.0, 1.0);
  vec3 glowCol = mix(vec3(0.10, 0.78, 1.0), vec3(0.86, 0.97, 1.0), stripeBeam * onBeam + (1.0 - onBeam) * 0.35);
  vec3 albedo = vec3(0.032, 0.038, 0.050);
  float shadow = shadowPCF(vPos, N);
  float ndl = max(dot(N, L), 0.0);
  vec3 col = albedo * (uSunColor * shadow * ndl + ambientLight(N) * 0.8);
  vec3 R = reflect(-V, N);
  col += skyBase(R, uSunDir) * fresnelSchlick(max(dot(N, V), 0.001), vec3(0.12, 0.14, 0.18)) * 0.6;
  col += glowCol * em * 3.4 * pulse;
  col = applyFog(col, vPos);
  o = vec4(col, 1.0);
}`;

export const LAMP_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=3) in vec4 aColor;
layout(location=5) in vec4 aInstA;
layout(location=6) in vec4 aInstB;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out vec4 vColor;
void main(){
  vec3 sp = aPos * aInstB.xyz;
  float c = cos(aInstA.w), s = sin(aInstA.w);
  vec3 wp = vec3(c * sp.x + s * sp.z + aInstA.x, sp.y + aInstA.y, -s * sp.x + c * sp.z + aInstA.z);
  vec3 n = aNormal / aInstB.xyz;
  vNormal = normalize(vec3(c * n.x + s * n.z, n.y, -s * n.x + c * n.z));
  vPos = wp; vColor = aColor;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const LAMP_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in vec4 vColor; out vec4 o;
void main(){
  if (uReflect > 0.5 && vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal); vec3 V = normalize(uCamPos - vPos);
  if (vColor.a > 0.5) {
    float pulse = 0.94 + 0.06 * sin(uTime * 3.1 + vPos.x * 0.11 + vPos.z * 0.07);
    vec3 col = vColor.rgb * vColor.a * pulse;
    col += vColor.rgb * pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.7;
    o = vec4(applyFog(col, vPos), 1.0);
  } else {
    float shadow = shadowPCF(vPos, N);
    float ndl = max(dot(N, uSunDir), 0.0);
    vec3 col = vColor.rgb * (uSunColor * shadow * ndl + ambientLight(N) * 0.85);
    vec3 R = reflect(-V, N);
    col += skyBase(R, uSunDir) * fresnelSchlick(max(dot(N, V), 0.001), vec3(0.10, 0.11, 0.13)) * 0.7;
    col += uSunColor * shadow * specGGX(N, V, uSunDir, 0.30) * 0.45 * ndl;
    col += vec3(1.2, 0.6, 0.3) * pow(1.0 - max(dot(N, V), 0.0), 4.0) * 0.2;
    col = applyFog(col, vPos);
    o = vec4(col, 1.0);
  }
}`;
