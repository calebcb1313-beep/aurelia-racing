// Jump ramps, waterfall curtains, light beams, glows and particles.
import { NOISE, SURFACE_COMMON } from './common.js';

export const PLANE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uModel; uniform mat4 uViewProj;
out vec3 vPos; out vec3 vLocal;
void main(){ vec4 wp = uModel * vec4(aPos, 1.0); vPos = wp.xyz; vLocal = aPos; gl_Position = uViewProj * wp; }`;

export const CURTAIN_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vLocal; out vec4 o;
void main(){
  float ax = abs(vLocal.x);
  float edgeX = 1.0 - smoothstep(0.78, 1.0, ax);
  float edgeY = smoothstep(0.0, 0.05, vLocal.y) * (1.0 - smoothstep(0.86, 0.92, vLocal.y));
  float scan = 0.55 + 0.45 * sin(vLocal.y * 85.0 - uTime * 8.0 + vLocal.x * 5.0);
  float bars = smoothstep(0.80, 0.96, fract(vLocal.y * 12.0 - uTime * 1.1));
  float n = fbm3(vec2(vLocal.x * 5.0 + 2.0, vLocal.y * 5.0 - uTime * 0.9));
  float streaks = smoothstep(0.55, 0.9, vnoise(vec2(vLocal.x * 18.0, vLocal.y * 2.2 - uTime * 2.5))) * 0.6;
  float a = (0.022 + 0.075 * bars + 0.06 * n * scan + 0.04 * streaks) * edgeX * edgeY;
  vec3 col = mix(vec3(0.10, 0.70, 1.0), vec3(0.78, 0.97, 1.0), n * scan) * a * 2.8;
  col *= 1.0 - clamp(fogAmount(vPos) * 0.75, 0.0, 1.0);
  o = vec4(col, 1.0);
}`;

export const BEAM_FS = `#version 300 es
${SURFACE_COMMON}
in vec3 vPos; in vec3 vLocal; out vec4 o;
void main(){
  float ax = abs(vLocal.x);
  float fadeX = pow(1.0 - smoothstep(0.0, 1.0, ax), 1.6);
  float fy = clamp(1.0 - vLocal.y, 0.0, 1.0);
  float fadeY = pow(fy, 2.2);
  float n = 0.72 + 0.28 * vnoise(vec2(vLocal.x * 4.0 + vLocal.y * 3.0, vLocal.y * 6.0 - uTime * 1.5));
  float a = fadeX * fadeY * n * 0.42;
  vec3 col = mix(vec3(0.10, 0.70, 1.0), vec3(0.9, 0.98, 1.0), fadeX * 0.5) * a;
  col *= 1.0 - clamp(fogAmount(vPos) * 0.85, 0.0, 1.0);
  o = vec4(col, 1.0);
}`;

export const GLOW_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=5) in vec4 aInstA;
layout(location=7) in vec4 aInstColor;
uniform mat4 uViewProj;
out vec2 vUV; out vec4 vColor;
void main(){
  vec3 wp = vec3(aInstA.x + aPos.x * aInstA.w, aInstA.y, aInstA.z + aPos.z * aInstA.w);
  vUV = aPos.xz; vColor = aInstColor;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vUV; in vec4 vColor; out vec4 o;
void main(){
  float r = length(vUV);
  float a = pow(clamp(1.0 - r, 0.0, 1.0), 2.6);
  vec3 col = vColor.rgb * vColor.a * a * 1.15;
  o = vec4(col, 1.0);
}`;

export const PARTICLE_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=5) in vec4 aInstA;
layout(location=6) in vec4 aInstB;
uniform mat4 uViewProj; uniform vec3 uCamRight; uniform vec3 uCamUp;
out vec2 vUV; out vec4 vB;
void main(){
  float c = cos(aInstB.y), s = sin(aInstB.y);
  vec2 q = aInstA.w * vec2(c * aPos.x - s * aPos.y, s * aPos.x + c * aPos.y);
  vec3 wp = aInstA.xyz + uCamRight * q.x + uCamUp * q.y;
  vUV = aPos.xy; vB = aInstB;
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const PARTICLE_FS = `#version 300 es
precision highp float;
${NOISE}
in vec2 vUV; in vec4 vB; out vec4 o;
uniform vec3 uSunColor;
void main(){
  float r = length(vUV);
  float a = 1.0 - smoothstep(0.12, 1.0, r);
  a = a * a * vB.x;
  float n = 0.62 + 0.38 * vnoise(vUV * 2.6 + vB.y * 11.0 + vB.z * 7.0);
  float dust = step(0.5, vB.z);
  vec3 smokeCol = mix(vec3(0.22, 0.22, 0.28), vec3(0.96, 0.68, 0.46), 0.45 + 0.4 * vnoise(vUV * 2.0 + vB.y));
  vec3 dustCol = vec3(0.48, 0.37, 0.25) * (0.75 + 0.5 * vnoise(vUV * 2.3 + vB.y));
  vec3 col = mix(smokeCol, dustCol, dust) + uSunColor * 0.10;
  o = vec4(col, a * n * 0.55);
}`;
