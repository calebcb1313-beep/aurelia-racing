// Sky dome, terrain and asphalt road shaders.
import { NOISE, SKY, SURFACE_COMMON } from './common.js';

export const SKY_VS = `#version 300 es
precision highp float;
out vec2 vNdc;
void main(){
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vNdc = p; gl_Position = vec4(p, 0.9999, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
${NOISE}
${SKY}
in vec2 vNdc; out vec4 fragColor;
uniform mat4 uInvViewProj; uniform vec3 uCamPos; uniform vec3 uSunDir; uniform float uTime;
void main(){
  vec4 p = uInvViewProj * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(p.xyz / p.w - uCamPos);
  vec3 col = skyFull(d, uSunDir, uTime);
  fragColor = vec4(col, 1.0);
}`;

export const TERRAIN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;
uniform mat4 uViewProj;
out vec3 vPos; out vec3 vNormal; out float vAO;
void main(){
  vPos = aPos; vNormal = aNormal; vAO = aColor.r;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const TERRAIN_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vNormal; in float vAO;
out vec4 fragColor;
void main(){
  if (vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vPos);
  float dist = length(uCamPos - vPos);
  float fine = fbm3(vPos.xz * 0.05);
  float macro = fbm3(vPos.xz * 0.0045 + vec2(3.7, 1.2));
  float grain = vnoise(vPos.xz * 1.7) * 0.5 + vnoise(vPos.xz * 5.3) * 0.5;
  float slope = 1.0 - N.y;
  vec3 grassDark = vec3(0.040, 0.072, 0.026);
  vec3 grassLush = vec3(0.115, 0.185, 0.050);
  vec3 grassDry = vec3(0.265, 0.225, 0.095);
  vec3 soil = vec3(0.115, 0.078, 0.042);
  vec3 rockCol = vec3(0.200, 0.185, 0.160);
  vec3 col = mix(grassDark, grassLush, smoothstep(0.30, 0.72, fine));
  float dry = smoothstep(0.46, 0.74, macro) * smoothstep(0.30, 0.70, fine * 0.6 + grain * 0.4);
  col = mix(col, grassDry, dry * 0.80);
  float rockAmt = smoothstep(0.26, 0.52, slope + (fine - 0.5) * 0.18);
  col = mix(col, rockCol * (0.72 + 0.5 * grain), rockAmt);
  col = mix(col, soil, (1.0 - smoothstep(0.80, 0.985, N.y)) * 0.35 * (1.0 - rockAmt * 0.5));
  // shoreline & low ground blend to wet sand
  float low = 1.0 - smoothstep(0.3, 2.6, vPos.y);
  col = mix(col, vec3(0.44, 0.38, 0.27) * (0.82 + 0.3 * grain), low * 0.78);
  col *= 0.80 + 0.40 * grain;
  col *= 1.0 - 0.38 * smoothstep(0.50, 0.85, 1.0 - vAO);
  // normal detail from terrain slope + micro variation
  vec3 Tt = normalize(vec3(1.0, 0.0, 0.0) - N * N.x + 1e-4);
  float eps = 0.35;
  float hC = fbm3(vPos.xz * 0.11), hX = fbm3((vPos.xz + vec2(eps, 0.0)) * 0.11), hZ = fbm3((vPos.xz + vec2(0.0, eps)) * 0.11);
  float amp = 0.55 * (1.0 - rockAmt * 0.4) + 0.25 * rockAmt;
  N = normalize(N + vec3(hC - hX, 0.0, hC - hZ) * amp);
  float ao = clamp(vAO, 0.0, 1.0);
  float NoL = max(dot(N, uSunDir), 0.0);
  float sh = shadowPCF(vPos, N);
  float rough = mix(0.88, 0.62, rockAmt);
  vec3 F0 = vec3(0.035);
  vec3 diff = col * (1.0 / PI);
  vec3 direct = (diff * NoL * (1.0 - 0.45 * rough) + F0 * specGGX(N, V, uSunDir, rough) * NoL * 1.6) * uSunColor * sh;
  vec3 amb = ambientLight(N) * col * ao * (0.55 + 0.45 * sh);
  vec3 h = vec3(0.0);
  if (uReflect > 0.5) {
    vec3 R = reflect(-V, N);
    float NoV = max(dot(N, V), 0.0);
    float F = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
    vec3 skyR = skyFull(normalize(vec3(R.x, abs(R.y), R.z)), uSunDir, uTime);
    h = skyR * F * 0.22 * ao * (0.4 + 0.6 * sh);
  }
  // warm backlight scatter on grass
  float back = pow(max(dot(V, -uSunDir), 0.0), 3.0) * (1.0 - rockAmt) * 0.14;
  vec3 c = direct + amb + h + col * vec3(1.1, 0.6, 0.22) * back * (0.4 + 0.6 * sh);
  c = applyFog(c, vPos);
  fragColor = vec4(c, 1.0);
}`;

export const ROAD_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aColor;
uniform mat4 uViewProj;
uniform mat4 uWetVP;
out vec3 vPos; out vec3 vNormal; out vec2 vUV; out vec4 vColor; out vec4 vWet;
void main(){
  vPos = aPos; vNormal = aNormal; vUV = aUV; vColor = aColor;
  vWet = uWetVP * vec4(aPos, 1.0);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const ROAD_FS = `#version 300 es
${SURFACE_COMMON}
uniform sampler2D uWetTex;
in vec3 vPos; in vec3 vNormal; in vec2 vUV; in vec4 vColor; in vec4 vWet;
out vec4 fragColor;
void main(){
  if (vPos.y < uClipY) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vPos);
  float skirt = step(vColor.g, 0.5);
  float u = vUV.x, v = vUV.y;
  // wetness noise field (shared with the wet overlay buffer)
  vec2 wp = vPos.xz;
  float wetN = fbm3(wp * 0.035 + vec2(4.1, 2.3));
  float wetPatch = smoothstep(0.44, 0.72, fbm(wp * 0.012 + vec2(1.3, 8.7)));
  float puddle = smoothstep(0.56, 0.76, wetN * 0.72 + wetPatch * 0.36 + 0.06) * 0.8;
  float wet = clamp(wetPatch * 0.45 + wetN * 0.25 + puddle * 0.6, 0.0, 1.0);
  // asphalt grain & aggregate
  float g1 = vnoise(wp * 3.3), g2 = vnoise(wp * 9.7 + 4.0), g3 = vnoise(wp * 27.0 + 9.0);
  float grain = g1 * 0.5 + g2 * 0.32 + g3 * 0.18;
  vec3 asphalt = mix(vec3(0.032, 0.033, 0.038), vec3(0.085, 0.086, 0.094), grain);
  asphalt = mix(asphalt, vec3(0.115, 0.11, 0.10), smoothstep(0.55, 0.9, g2) * 0.35);
  // dark, glossy wet patches
  asphalt *= mix(1.0, 0.52, wet * 0.85);
  float centerDist = abs(u - 0.5) * 2.0;
  // edge wear band (outer shoulder darkening)
  asphalt *= 0.78 + 0.22 * smoothstep(0.0, 0.22, 1.0 - centerDist);
  float L = vUV.y;
  float dash = smoothstep(0.42, 0.47, fract(L * 0.1667)) * (1.0 - smoothstep(0.72, 0.77, fract(L * 0.1667)));
  float centerLine = (1.0 - smoothstep(0.012, 0.022, abs(u - 0.5))) * dash;
  float edgeLine = (1.0 - smoothstep(0.022, 0.032, abs(abs(u - 0.5) - 0.435))) * (1.0 - smoothstep(0.012, 0.020, abs(abs(u - 0.5) - 0.452)));
  float paintWear = smoothstep(0.28, 0.62, fbm3(wp * 0.21 + 3.0) * 0.7 + g2 * 0.3);
  float paintC = max(centerLine, edgeLine) * (0.35 + 0.65 * paintWear);
  vec3 paint = mix(vec3(0.86, 0.86, 0.84), vec3(0.95, 0.72, 0.20), edgeLine);
  paint *= mix(1.0, 0.62, wet * 0.65);
  vec3 col = mix(asphalt, paint, paintC);
  // shoulder / skirt
  col = mix(col, vec3(0.022, 0.022, 0.024) * (0.7 + 0.5 * grain), skirt);
  // normal: fine aggregate bumps, flattened in puddles
  float e = 0.04;
  float nC = fbm3(wp * 1.9) * 0.5 + vnoise(wp * 7.0) * 0.5;
  float nX = fbm3((wp + vec2(e, 0.0)) * 1.9) * 0.5 + vnoise((wp + vec2(e, 0.0)) * 7.0) * 0.5;
  float nZ = fbm3((wp + vec2(0.0, e)) * 1.9) * 0.5 + vnoise((wp + vec2(0.0, e)) * 7.0) * 0.5;
  float bump = (1.0 - puddle * 0.85) * (0.38 + 0.30 * grain);
  vec3 Tt = normalize(vec3(1.0, 0.0, 0.0) - N * N.x + 1e-4);
  vec3 Bt = cross(N, Tt);
  N = normalize(N + Tt * (nC - nX) * bump * 2.4 + Bt * (nC - nZ) * bump * 2.4);
  float rough = mix(0.34, 0.06, puddle) + (grain - 0.5) * 0.10 + paintC * 0.08;
  rough = mix(rough, 0.72, skirt);
  rough = clamp(rough, 0.04, 0.95);
  vec3 F0 = vec3(0.045);
  float NoL = max(dot(N, uSunDir), 0.0);
  float sh = shadowPCF(vPos, N);
  float NoV = max(dot(N, V), 0.0);
  vec3 F = fresnelSchlick(NoV, F0);
  vec3 diff = col * (1.0 / PI) * (1.0 - 0.55 * puddle);
  vec3 direct = (diff * NoL + F * specGGX(N, V, uSunDir, rough) * NoL * 1.1) * uSunColor * sh;
  vec3 amb = ambientLight(N) * col * (0.55 + 0.45 * sh) * (1.0 - 0.35 * puddle);
  // sky reflection: sharp in puddles, blurred on damp asphalt
  vec3 R = reflect(-V, N);
  vec3 skyR = skyFull(normalize(vec3(R.x, max(R.y, 0.02), R.z)), uSunDir, uTime);
  vec3 env = skyR * F * mix(0.55, 1.0, puddle) * (1.0 - rough * 0.75) * (0.35 + 0.65 * sh);
  // wet overlay reflections sampled in world space (projected from the wet pass camera)
  vec3 wetCol = vec3(0.0);
  if (uReflect > 0.5) {
    vec2 wuv = vWet.xy / max(vWet.w, 1e-4) * 0.5 + 0.5;
    if (wuv.x > 0.0 && wuv.x < 1.0 && wuv.y > 0.0 && wuv.y < 1.0) {
      vec2 wob = (vec2(vnoise(wp * 0.9), vnoise(wp * 0.9 + 7.0)) - 0.5) * mix(0.012, 0.004, puddle);
      vec3 occl = texture(uWetTex, wuv + wob).rgb;
      wetCol = occl * F * (mix(0.16, 0.52, puddle) + 0.15) * (0.4 + 0.6 * wet);
    }
  }
  vec3 h = vec3(0.0);
  if (uReflect > 0.5) {
    vec3 R2 = reflect(-V, N);
    vec3 skyR2 = skyFull(normalize(vec3(R2.x, abs(R2.y), R2.z)), uSunDir, uTime);
    h = skyR2 * F * 0.10 * (0.3 + 0.7 * puddle) * (0.4 + 0.6 * sh);
  }
  vec3 c = direct + amb + env * 0.75 + h + wetCol * 0.85;
  c *= 1.0 - skirt * 0.25;
  c = applyFog(c, vPos);
  fragColor = vec4(c, 1.0);
}`;
