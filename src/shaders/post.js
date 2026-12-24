// Shadow passes, HDR bloom and final ACES composite.
import { NOISE } from './common.js';

export const SHADOW_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj; uniform mat4 uModel;
void main(){ gl_Position = uViewProj * uModel * vec4(aPos, 1.0); }`;

export const SHADOW_INST_VS = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPos;
layout(location=5) in vec4 aInstA;
layout(location=6) in vec4 aInstB;
uniform mat4 uViewProj;
void main(){
  vec3 sp = aPos * aInstB.xyz;
  float c = cos(aInstA.w), s = sin(aInstA.w);
  vec3 wp = vec3(c * sp.x + s * sp.z + aInstA.x, sp.y + aInstA.y, -s * sp.x + c * sp.z + aInstA.z);
  gl_Position = uViewProj * vec4(wp, 1.0);
}`;

export const SHADOW_FS = `#version 300 es
precision highp float;
void main(){ }`;

export const POST_VS = `#version 300 es
precision highp float;
out vec2 vUV;
void main(){
  vUV = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vUV * 2.0 - 1.0, 1.0, 1.0);
}`;

export const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uTex;
uniform float uThreshold;
void main(){
  vec3 c = texture(uTex, vUV).rgb;
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * 0.6;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  float contrib = max(soft, br - uThreshold) / max(br, 1e-4);
  o = vec4(c * contrib, 1.0);
}`;

export const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uTex;
uniform vec2 uDir;
void main(){
  vec3 c = texture(uTex, vUV).rgb * 0.1716;
  c += (texture(uTex, vUV + uDir * 1.0).rgb + texture(uTex, vUV - uDir * 1.0).rgb) * 0.1584;
  c += (texture(uTex, vUV + uDir * 2.0).rgb + texture(uTex, vUV - uDir * 2.0).rgb) * 0.1246;
  c += (texture(uTex, vUV + uDir * 3.0).rgb + texture(uTex, vUV - uDir * 3.0).rgb) * 0.0835;
  c += (texture(uTex, vUV + uDir * 4.0).rgb + texture(uTex, vUV - uDir * 4.0).rgb) * 0.0477;
  o = vec4(c, 1.0);
}`;

export const FINAL_FS = `#version 300 es
precision highp float;
precision highp int;
${NOISE}
in vec2 vUV; out vec4 o;
uniform sampler2D uScene;
uniform sampler2D uBloomA;
uniform sampler2D uBloomB;
uniform vec2 uTexel;
uniform float uTime;
uniform float uExposure;
uniform float uBloomStrength;

float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 aces(vec3 v){
  const mat3 m1 = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 m2 = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  v = m1 * v;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(m2 * (a / b), 0.0, 1.0);
}
void main(){
  vec2 uv = vUV;
  // FXAA-ish edge smoothing on the HDR buffer before bloom and grading.
  vec3 cM = texture(uScene, uv).rgb;
  vec3 cNW = texture(uScene, uv + vec2(-1.0, -1.0) * uTexel).rgb;
  vec3 cNE = texture(uScene, uv + vec2( 1.0, -1.0) * uTexel).rgb;
  vec3 cSW = texture(uScene, uv + vec2(-1.0,  1.0) * uTexel).rgb;
  vec3 cSE = texture(uScene, uv + vec2( 1.0,  1.0) * uTexel).rgb;
  float lM = luma(cM), lNW = luma(cNW), lNE = luma(cNE), lSW = luma(cSW), lSE = luma(cSE);
  float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
  float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
  vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
  float dirReduce = max((lNW + lNE + lSW + lSE) * 0.25 * 0.125, 1.0 / 128.0);
  float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
  dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * uTexel;
  vec3 rgbA = 0.5 * (texture(uScene, uv + dir * (1.0 / 3.0 - 0.5)).rgb + texture(uScene, uv + dir * (2.0 / 3.0 - 0.5)).rgb);
  vec3 rgbB = rgbA * 0.5 + 0.25 * (texture(uScene, uv - dir * 0.5).rgb + texture(uScene, uv + dir * 0.5).rgb);
  float lB = luma(rgbB);
  vec3 col = (lB < lMin || lB > lMax) ? rgbA : rgbB;

  // Emissive bloom from two blurred HDR levels.
  vec3 bloom = texture(uBloomA, uv).rgb * 0.58 + texture(uBloomB, uv).rgb * 0.60;
  col += bloom * uBloomStrength;

  // ACES filmic tone mapping with a warm sunset grade.
  col *= uExposure * vec3(1.02, 1.0, 0.98);
  col = aces(col);
  float l = luma(col);
  col = mix(vec3(l), col, 1.14);
  col = pow(max(col, 0.0), vec3(1.0 / 2.2));
  col = col * vec3(1.0, 0.987, 0.972) + vec3(0.008, 0.006, 0.012) * (1.0 - col);

  // Lens vignette and fine filmic grain.
  vec2 vq = (uv - 0.5) * vec2(1.08, 1.0);
  float vig = 1.0 - smoothstep(0.30, 0.86, length(vq));
  col *= mix(0.66, 1.0, vig);
  float gr = hash12(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0) - 0.5;
  col += gr * 0.026 * (1.0 - luma(col) * 0.55);
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
