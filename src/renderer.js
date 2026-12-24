// WebGL2 renderer for AURELIA. Raw GL gives direct control over the HDR pipeline.
import { shaders } from './shaders.js';
import { SUN_DIR, SUN_COLOR, WORLD, world } from './world.js';
import {
  buildTerrain, buildWaterGrid, buildRoads, buildCarMeshes, buildCypress, buildPalm, buildRock,
  buildUnitBox, buildLamp, buildGate, buildPlaneQuad, buildBeam, buildGlowQuad, buildParticleQuad, packInstances,
} from './meshes.js';
import { M4, v3, clamp } from './math.js';

const MAX_PARTICLES = 280;

// Quality presets. Auto adapts the render scale at runtime. Performance and
// Quality use fixed settings so the player can pick a stable trade-off.
export const QUALITY_PRESETS = {
  auto:        { coarseDpr: 1.35, fineDpr: 1.75, scale: 1.0,  adaptive: true,  shadow: 2048, reflection: 0.5,  maxSide: 2240 },
  performance: { coarseDpr: 1.0,  fineDpr: 1.0,  scale: 0.72, adaptive: false, shadow: 1024, reflection: 0.32, maxSide: 1600 },
  quality:     { coarseDpr: 2.0,  fineDpr: 2.0,  scale: 1.0,  adaptive: false, shadow: 2048, reflection: 0.5,  maxSide: 2560 },
};

function compile(gl, type, src, name) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    const lines = src.split('\n');
    let msg = `[shader:${name}] ${log}\n`;
    const m = /ERROR: \d+:(\d+)/.exec(log || '');
    if (m) {
      const ln = parseInt(m[1], 10);
      for (let i = Math.max(0, ln - 3); i < Math.min(lines.length, ln + 2); i++) msg += `${i + 1}: ${lines[i]}\n`;
    }
    gl.deleteShader(sh);
    throw new Error(msg);
  }
  return sh;
}

class Program {
  constructor(gl, name, vsSrc, fsSrc) {
    this.gl = gl; this.name = name; this.cache = new Map();
    const vs = compile(gl, gl.VERTEX_SHADER, vsSrc, name + '.vs');
    const fs = compile(gl, gl.FRAGMENT_SHADER, fsSrc, name + '.fs');
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      throw new Error(`[program:${name}] link failed: ${log}`);
    }
    gl.deleteShader(vs); gl.deleteShader(fs);
    this.program = p;
  }
  loc(n) {
    if (this.cache.has(n)) return this.cache.get(n);
    const l = this.gl.getUniformLocation(this.program, n);
    this.cache.set(n, l);
    return l;
  }
  use() { this.gl.useProgram(this.program); return this; }
  f(n, v) { const l = this.loc(n); if (l !== null) this.gl.uniform1f(l, v); return this; }
  i(n, v) { const l = this.loc(n); if (l !== null) this.gl.uniform1i(l, v); return this; }
  v2(n, x, y) { const l = this.loc(n); if (l !== null) this.gl.uniform2f(l, x, y); return this; }
  v3(n, a, b, c) { const l = this.loc(n); if (l !== null) { if (Array.isArray(a) || ArrayBuffer.isView(a)) this.gl.uniform3f(l, a[0], a[1], a[2]); else this.gl.uniform3f(l, a, b, c); } return this; }
  m4(n, m) { const l = this.loc(n); if (l !== null) this.gl.uniformMatrix4fv(l, false, m); return this; }
  tex(n, unit) { this.i(n, unit); return this; }
}

const FLOAT = 4;
const INST_STRIDE = 12 * FLOAT;
const WM = Array.from({ length: 8 }, () => new Float32Array(16));
const WHEELS = [[-0.875, 1.45, true], [0.875, 1.45, true], [-0.875, -1.44, false], [0.875, -1.44, false]];

function wheelMat(out, base, wx, wy, wz, steer, spin) {
  M4.translation(WM[0], wx, wy, wz);
  M4.multiply(WM[1], base, WM[0]);
  if (steer !== 0) { M4.rotationY(WM[2], steer); M4.multiply(WM[3], WM[1], WM[2]); } else WM[3].set(WM[1]);
  M4.rotationX(WM[4], spin);
  M4.multiply(out, WM[3], WM[4]);
}

export class Renderer {
  constructor(canvas, world, options = {}) {
    this.canvas = canvas;
    this.world = world;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    gl.getExtension('OES_texture_float_linear');
    this.maxAniso = gl.getExtension('EXT_texture_filter_anisotropic');
    this.coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    this.dprCap = 1.75; this.maxSide = 2240; this.reflFactor = 0.5;
    this.adaptive = true; this.quality = 'auto'; this.qualityCfg = QUALITY_PRESETS.auto;
    this.width = 1; this.height = 1;
    this.emptyVAO = gl.createVertexArray();
    this.scratch = Array.from({ length: 12 }, () => new Float32Array(16));
    this.identity = M4.identity(new Float32Array(16));
    this.reflectM = M4.reflectionY(new Float32Array(16));
    this.shadowVP = new Float32Array(16);
    this.shadowSize = QUALITY_PRESETS.auto.shadow;
    this.initShadowTarget(this.shadowSize);
    this.initPrograms();
    this.initScene();
    this.setQuality(options.quality || 'auto');
  }

  initPrograms() {
    const gl = this.gl, s = shaders;
    const mk = (name, vs, fs) => new Program(gl, name, vs, fs);
    this.prog = {
      sky: mk('sky', s.SKY_VS, s.SKY_FS),
      terrain: mk('terrain', s.TERRAIN_VS, s.TERRAIN_FS),
      road: mk('road', s.ROAD_VS, s.ROAD_FS),
      water: mk('water', s.WATER_VS, s.WATER_FS),
      car: mk('car', s.CAR_VS, s.CAR_FS),
      prop: mk('prop', s.PROP_VS, s.PROP_FS),
      building: mk('building', s.BUILDING_VS, s.BUILDING_FS),
      lamp: mk('lamp', s.LAMP_VS, s.LAMP_FS),
      gate: mk('gate', s.GATE_VS, s.GATE_FS),
      curtain: mk('curtain', s.PLANE_VS, s.CURTAIN_FS),
      beam: mk('beam', s.PLANE_VS, s.BEAM_FS),
      glow: mk('glow', s.GLOW_VS, s.GLOW_FS),
      particle: mk('particle', s.PARTICLE_VS, s.PARTICLE_FS),
      shadowMain: mk('shadowMain', s.SHADOW_VS, s.SHADOW_FS),
      shadowInst: mk('shadowInst', s.SHADOW_INST_VS, s.SHADOW_FS),
      bright: mk('bright', s.POST_VS, s.BRIGHT_FS),
      blur: mk('blur', s.POST_VS, s.BLUR_FS),
      final: mk('final', s.POST_VS, s.FINAL_FS),
    };
  }

  // ---------- OpenGL resource helpers ----------
  makeTexture(w, h, { hdr = true, filter = null, wrap = null } = {}) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const ifmt = hdr && this.hdr ? gl.RGBA16F : gl.RGBA8;
    const type = hdr && this.hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, gl.RGBA, type, null);
    const f = filter ?? (hdr && this.hdr ? gl.LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    const wr = wrap ?? gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wr);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wr);
    return tex;
  }

  makeColorTarget(w, h, { hdr = true, depth = true } = {}) {
    const gl = this.gl, fbo = gl.createFramebuffer();
    const tex = this.makeTexture(w, h, { hdr });
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let depthRb = null;
    if (depth) {
      depthRb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    }
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Framebuffer incomplete: 0x' + status.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, depthRb, w, h };
  }

  freeTarget(t) {
    if (!t) return;
    const gl = this.gl;
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
    if (t.tex) gl.deleteTexture(t.tex);
    if (t.depthRb) gl.deleteRenderbuffer(t.depthRb);
  }

  initShadowTarget(size = QUALITY_PRESETS.auto.shadow) {
    const gl = this.gl;
    if (this.shadow) { gl.deleteFramebuffer(this.shadow.fbo); gl.deleteTexture(this.shadow.tex); }
    this.shadowSize = size;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Shadow framebuffer incomplete: 0x' + status.toString(16));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadow = { fbo, tex, size };
  }

  makeHeightTexture() {
    const gl = this.gl, res = world.heightRes;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, res, res, 0, gl.RED, gl.FLOAT, world.heightMap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    return tex;
  }

  setQuality(mode) {
    const key = QUALITY_PRESETS[mode] ? mode : 'auto';
    const cfg = QUALITY_PRESETS[key];
    this.quality = key; this.qualityCfg = cfg;
    this.dprCap = this.coarse ? cfg.coarseDpr : cfg.fineDpr;
    this.maxSide = cfg.maxSide;
    this.reflFactor = cfg.reflection;
    this.adaptive = cfg.adaptive;
    if (cfg.shadow !== this.shadowSize) this.initShadowTarget(cfg.shadow);
    this.resize(cfg.scale, true);
    return key;
  }

  resize(scale = 1, force = false) {
    const gl = this.gl;
    const cw = Math.max(1, window.innerWidth), ch = Math.max(1, window.innerHeight);
    const s = clamp(scale, 0.45, 1);
    const dpr = Math.min(window.devicePixelRatio || 1, this.dprCap) * s;
    this.renderScale = s;
    let w = Math.round(cw * dpr), h = Math.round(ch * dpr);
    const maxSide = this.maxSide || 2240;
    if (Math.max(w, h) > maxSide) { const k = maxSide / Math.max(w, h); w = Math.round(w * k); h = Math.round(h * k); }
    if (!force && w === this.width && h === this.height) return;
    this.width = w; this.height = h;
    this.canvas.width = w; this.canvas.height = h;
    // tear down old targets
    for (const k of ['main', 'refl', 'bright', 'tempA', 'bloomA', 'tempB', 'bloomB']) this.freeTarget(this[k]);
    const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1);
    const rw = Math.max(2, Math.round(w * this.reflFactor)), rh = Math.max(2, Math.round(h * this.reflFactor));
    this.main = this.makeColorTarget(w, h, { hdr: true, depth: true });
    this.refl = this.makeColorTarget(rw, rh, { hdr: true, depth: true });
    this.bright = this.makeColorTarget(hw, hh, { hdr: true, depth: false });
    this.tempA = this.makeColorTarget(hw, hh, { hdr: true, depth: false });
    this.bloomA = this.makeColorTarget(hw, hh, { hdr: true, depth: false });
    this.tempB = this.makeColorTarget(hw, hh, { hdr: true, depth: false });
    this.bloomB = this.makeColorTarget(hw, hh, { hdr: true, depth: false });
    this.bloomW = hw; this.bloomH = hh; this.reflW = rw; this.reflH = rh;
  }

  // Upload a base mesh with attributes at fixed locations: 0 pos, 1 normal, 2 uv, 3 color.
  uploadMesh(m, { dynamicInst = null, index = true } = {}) {
    const gl = this.gl, vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const attr = (data, loc, size) => {
      if (!data) return null;
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      return buf;
    };
    const buffers = [];
    buffers.push(attr(m.positions, 0, 3));
    if (m.normals) buffers.push(attr(m.normals, 1, 3));
    if (m.uvs) buffers.push(attr(m.uvs, 2, 2));
    if (m.colors) buffers.push(attr(m.colors, 3, 4));
    let ib = null, count = 0;
    if (m.indices) {
      ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.indices, gl.STATIC_DRAW);
      count = m.indices.length;
    } else { count = m.positions.length / 3; }
    const info = { vao, buffers, ib, count, indexed: !!m.indices, instances: 0, mode: gl.TRIANGLES };
    gl.bindVertexArray(null);
    return info;
  }

  attachInstances(info, data, strideFloats = 12, isDynamic = false) {
    const gl = this.gl, buf = gl.createBuffer();
    gl.bindVertexArray(info.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, isDynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    if (!isDynamic) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    const stride = strideFloats * FLOAT;
    gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(5, 1);
    if (strideFloats >= 8) { gl.enableVertexAttribArray(6); gl.vertexAttribPointer(6, 4, gl.FLOAT, false, stride, 16); gl.vertexAttribDivisor(6, 1); }
    if (strideFloats >= 12) { gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(7, 1); }
    gl.bindVertexArray(null);
    info.instBuf = buf; info.instances = strideFloats >= 12 ? data.length / 12 : data.length / 8; info.isInstanced = true;
    return info;
  }

  draw(info, instances) {
    const gl = this.gl;
    gl.bindVertexArray(info.vao);
    if (info.indexed) {
      const inst = instances !== undefined ? instances : info.instances;
      if (info.isInstanced) gl.drawElementsInstanced(gl.TRIANGLES, info.count, gl.UNSIGNED_INT, 0, inst);
      else gl.drawElements(gl.TRIANGLES, info.count, gl.UNSIGNED_INT, 0);
    } else {
      const inst = instances !== undefined ? instances : info.instances;
      if (info.isInstanced) gl.drawArraysInstanced(gl.TRIANGLES, 0, info.count, inst);
      else gl.drawArrays(gl.TRIANGLES, 0, info.count);
    }
  }

  drawFullscreen(prog) {
    const gl = this.gl;
    prog.use();
    gl.bindVertexArray(this.emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  uploadInstanced(base, data, strideFloats = 12, opts = {}) {
    const info = this.uploadMesh(base);
    if (opts.glow) {
      // layout: A at floats 0..3 (stride 12), Color at floats 8..11 -> byte offsets 0 and 32
      const gl = this.gl, buf = gl.createBuffer();
      gl.bindVertexArray(info.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.STATIC_DRAW);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      const stride = strideFloats * FLOAT;
      gl.enableVertexAttribArray(5); gl.vertexAttribPointer(5, 4, gl.FLOAT, false, stride, 0); gl.vertexAttribDivisor(5, 1);
      gl.enableVertexAttribArray(7); gl.vertexAttribPointer(7, 4, gl.FLOAT, false, stride, 32); gl.vertexAttribDivisor(7, 1);
      gl.bindVertexArray(null);
      info.instBuf = buf; info.instances = data.length / 12; info.isInstanced = true;
      return info;
    }
    return this.attachInstances(info, data, strideFloats, false);
  }

  initScene() {
    const parts = buildCarMeshes();
    this.carParts = {};
    for (const k of Object.keys(parts)) this.carParts[k] = this.uploadMesh(parts[k]);
    this.terrain = this.uploadMesh(buildTerrain());
    this.roads = buildRoads().map((r) => { const info = this.uploadMesh(r); info.halfWidth = r.halfWidth; return info; });
    this.water = this.uploadMesh(buildWaterGrid(96));
    this.heightTex = this.makeHeightTexture();
    const w = this.world;
    const cy = w.trees.filter((t) => t.type === 0), pa = w.trees.filter((t) => t.type === 1);
    this.cypress = this.uploadInstanced(buildCypress(), packInstances(cy), 12);
    this.palm = this.uploadInstanced(buildPalm(), packInstances(pa), 12);
    this.rocks = this.uploadInstanced(buildRock(), packInstances(w.rocks), 12);
    this.buildings = this.uploadInstanced(buildUnitBox(), packInstances(w.buildings, 'building'), 12);
    this.lamps = this.uploadInstanced(buildLamp(), packInstances(w.lamps, 'lamp'), 12);
    this.glows = this.uploadInstanced(buildGlowQuad(), packInstances(w.glows, 'glow'), 12, { glow: true });
    this.gateMesh = this.uploadMesh(buildGate());
    this.curtainMesh = this.uploadMesh(buildPlaneQuad(-1, 1, 0.035, 0.90, 0.14));
    this.beamMesh = this.uploadMesh(buildBeam());
    this.particleMesh = this.uploadMesh(buildParticleQuad());
    this.attachInstances(this.particleMesh, new Float32Array(MAX_PARTICLES * 8), 8, true);
    this.counts = { cypress: cy.length, palm: pa.length, rocks: w.rocks.length, buildings: w.buildings.length, lamps: w.lamps.length, glows: w.glows.length };
    this.exposure = 1.0; this.bloomStrength = 0.95; this.bloomThreshold = 1.05;
  }

  bindSurface(prog, ctx) {
    prog.use();
    prog.m4('uViewProj', ctx.vp);
    prog.v3('uCamPos', ctx.eye);
    prog.v3('uSunDir', SUN_DIR);
    prog.v3('uSunColor', SUN_COLOR);
    prog.f('uTime', ctx.time);
    prog.m4('uShadowVP', this.shadowVP);
    prog.f('uShadowTexel', 1 / this.shadowSize);
    prog.f('uClipY', ctx.clipY);
    prog.f('uReflect', ctx.reflect ? 1 : 0);
    prog.tex('uShadowMap', 0);
  }

  computeShadowVP(focus) {
    const sun = SUN_DIR;
    const right = v3.norm(v3.cross(sun, [0, 1, 0]));
    const zAxis = [-sun[0], -sun[1], -sun[2]];
    const up = v3.cross(zAxis, right);
    const ext = 54, snap = (2 * ext / this.shadowSize) * 4;
    const fx = Math.round(v3.dot(focus, right) / snap) * snap, fy = Math.round(v3.dot(focus, up) / snap) * snap, fz = v3.dot(focus, sun);
    const sn = [right[0] * fx + up[0] * fy + sun[0] * fz, right[1] * fx + up[1] * fy + sun[1] * fz, right[2] * fx + up[2] * fy + sun[2] * fz];
    const eye = [sn[0] - sun[0] * 210, sn[1] - sun[1] * 210, sn[2] - sun[2] * 210];
    const lv = this._lv || (this._lv = new Float32Array(16)), lp = this._lp || (this._lp = new Float32Array(16));
    M4.lookAt(lv, eye, sn, [0, 1, 0]);
    M4.ortho(lp, -ext, ext, -ext, ext, 1, 430);
    M4.multiply(this.shadowVP, lp, lv);
  }

  gateModel(gate, out = new Float32Array(16)) {
    return M4.compose(out, gate.x, gate.y - 0.06, gate.z, gate.heading, 0, 0, gate.halfW + 1.8, 8.2, 2.2);
  }

  drawTerrain(ctx) {
    const p = this.prog.terrain; this.bindSurface(p, ctx); this.draw(this.terrain);
  }
  drawRoads(ctx) {
    const p = this.prog.road;
    for (const road of this.roads) { this.bindSurface(p, ctx); p.f('uRoadHalf', road.halfWidth); this.draw(road); }
  }
  drawProps(ctx, which = 'all') {
    const p = this.prog.prop; this.bindSurface(p, ctx);
    if (which === 'all' || which === 'trees') {
      p.f('uWind', 1); p.f('uTranslucent', 1); this.draw(this.cypress); this.draw(this.palm);
    }
    if (which === 'all' || which === 'rocks') {
      p.f('uWind', 0); p.f('uTranslucent', 0); this.draw(this.rocks);
    }
  }
  drawBuildings(ctx) {
    const p = this.prog.building; this.bindSurface(p, ctx); this.draw(this.buildings);
  }
  drawLamps(ctx) {
    const p = this.prog.lamp; this.bindSurface(p, ctx); this.draw(this.lamps);
  }
  drawGateFrame(ctx, gate) {
    if (!gate) return;
    const p = this.prog.gate; this.bindSurface(p, ctx); p.m4('uModel', this.gateModel(gate, this.scratch[8])); this.draw(this.gateMesh);
  }
  drawGlows(vp) {
    const gl = this.gl, p = this.prog.glow; p.use(); p.m4('uViewProj', vp);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    this.draw(this.glows);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  drawGateEnergy(ctx, gate, time) {
    if (!gate) return;
    const gl = this.gl;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    let p = this.prog.curtain; this.bindSurface(p, ctx);
    M4.compose(this.scratch[8], gate.x, gate.y, gate.z, gate.heading, 0, 0, gate.halfW + 1.3, 8.2, 1.0);
    p.m4('uModel', this.scratch[8]); this.draw(this.curtainMesh);
    p = this.prog.beam; this.bindSurface(p, ctx);
    M4.compose(this.scratch[8], gate.x, gate.y, gate.z, 0, 0, 0, 2.4, 74, 2.4);
    p.m4('uModel', this.scratch[8]); this.draw(this.beamMesh);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }
  drawWater(ctx, vpR) {
    const gl = this.gl, p = this.prog.water; this.bindSurface(p, ctx);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.refl.tex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.heightTex);
    p.tex('uReflectTex', 1); p.tex('uHeightTex', 2); p.m4('uReflectVP', vpR);
    const cx = Math.round(ctx.eye[0] / 16) * 16, cz = Math.round(ctx.eye[2] / 16) * 16;
    p.v2('uWaterCenter', cx, cz); p.f('uWaterExtent', 1600); p.f('uWaterLevel', 0);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    this.draw(this.water);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
  }
  drawParticles(frame, vp, view) {
    const count = frame.particles ? frame.particles.count : 0;
    if (!count) return;
    const gl = this.gl, p = this.prog.particle;
    gl.bindVertexArray(this.particleMesh.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleMesh.instBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, frame.particles.data.subarray(0, count * 8));
    p.use(); p.m4('uViewProj', vp);
    p.v3('uCamRight', view[0], view[4], view[8]); p.v3('uCamUp', view[1], view[5], view[9]); p.v3('uSunColor', SUN_COLOR);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.drawElementsInstanced(gl.TRIANGLES, this.particleMesh.count, gl.UNSIGNED_INT, 0, count);
    gl.depthMask(true); gl.disable(gl.BLEND);
  }

  drawCars(frame, ctx) {
    const p = this.prog.car; this.bindSurface(p, ctx);
    const mBody = this.scratch[0], mBase = this.scratch[1], mWheel = this.scratch[2];
    for (const car of frame.cars) {
      M4.compose(mBody, car.x, car.y + (car.bob || 0), car.z, car.yaw, car.roll || 0, car.pitch || 0);
      p.m4('uModel', mBody);
      p.f('uMode', 0); p.v3('uBaseColor', car.paint); p.f('uMetal', 0.34); p.f('uRough', 0.24); p.v3('uEmissive', 0, 0, 0); p.f('uEmissiveMul', 0);
      this.draw(this.carParts.paint);
      p.v3('uBaseColor', 0.016, 0.017, 0.022); p.f('uMetal', 0.30); p.f('uRough', 0.36);
      this.draw(this.carParts.carbon);
      p.f('uMode', 1); p.v3('uBaseColor', 0.012, 0.018, 0.026); p.f('uMetal', 0); p.f('uRough', 0.04);
      this.draw(this.carParts.glass);
      p.f('uMode', 4); p.v3('uEmissive', 1.0, 0.055, 0.02); p.f('uEmissiveMul', 3.2 + (car.brake || 0) * 4.6 + (car.isPlayer ? 0.5 : 0));
      this.draw(this.carParts.tail);
      p.v3('uEmissive', 0.72, 0.88, 1.0); p.f('uEmissiveMul', 4.8);
      this.draw(this.carParts.head);
      M4.compose(mBase, car.x, car.y, car.z, car.yaw, 0, 0);
      for (const [wx, wz, front] of WHEELS) {
        wheelMat(mWheel, mBase, wx, 0.365, wz, front ? -(car.steer || 0) : 0, car.spin || 0);
        p.m4('uModel', mWheel);
        p.f('uMode', 2); p.v3('uBaseColor', 0.018, 0.018, 0.021); p.f('uMetal', 0); p.f('uRough', 0.86);
        this.draw(this.carParts.tire);
        p.f('uMode', 3); p.v3('uBaseColor', 0.60, 0.62, 0.67); p.f('uMetal', 0.92); p.f('uRough', 0.20);
        this.draw(this.carParts.rim);
      }
    }
  }

  drawCarsShadow(cars) {
    const p = this.prog.shadowMain;
    p.use(); p.m4('uViewProj', this.shadowVP);
    const mBody = this.scratch[0], mBase = this.scratch[1], mWheel = this.scratch[2];
    for (const car of cars) {
      M4.compose(mBody, car.x, car.y + (car.bob || 0), car.z, car.yaw, car.roll || 0, car.pitch || 0);
      p.m4('uModel', mBody);
      for (const k of ['paint', 'glass', 'carbon', 'tail', 'head', 'tire', 'rim']) this.draw(this.carParts[k]);
      M4.compose(mBase, car.x, car.y, car.z, car.yaw, 0, 0);
      for (const [wx, wz, front] of WHEELS) {
        wheelMat(mWheel, mBase, wx, 0.365, wz, front ? -(car.steer || 0) : 0, car.spin || 0);
        p.m4('uModel', mWheel); this.draw(this.carParts.tire); this.draw(this.carParts.rim);
      }
    }
  }

  shadowPass(frame) {
    const gl = this.gl, s = this.shadow;
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo); gl.viewport(0, 0, s.size, s.size);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true); gl.colorMask(false, false, false, false);
    gl.clearDepth(1.0); gl.clear(gl.DEPTH_BUFFER_BIT);
    const p = this.prog.shadowMain; p.use(); p.m4('uViewProj', this.shadowVP); p.m4('uModel', this.identity);
    this.draw(this.terrain);
    for (const road of this.roads) this.draw(road);
    if (frame.gate) { p.m4('uModel', this.gateModel(frame.gate, this.scratch[8])); this.draw(this.gateMesh); }
    this.drawCarsShadow(frame.cars);
    const pi = this.prog.shadowInst; pi.use(); pi.m4('uViewProj', this.shadowVP);
    this.draw(this.cypress); this.draw(this.palm); this.draw(this.rocks); this.draw(this.buildings); this.draw(this.lamps);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  reflectionPass(frame, ctx, invVPR) {
    const gl = this.gl, t = this.refl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.clearColor(0.36, 0.22, 0.16, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    const s = this.prog.sky; s.use(); s.m4('uInvViewProj', invVPR); s.v3('uCamPos', ctx.eye); s.v3('uSunDir', SUN_DIR); s.f('uTime', ctx.time); s.f('uReflect', 1);
    this.drawFullscreen(s);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    this.drawTerrain(ctx); this.drawRoads(ctx); this.drawProps(ctx); this.drawBuildings(ctx); this.drawLamps(ctx);
    this.drawGateFrame(ctx, frame.gate); this.drawCars(frame, ctx);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  mainPass(frame, ctx, invVP, vpR) {
    const gl = this.gl, t = this.main;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo); gl.viewport(0, 0, t.w, t.h);
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.clearColor(0.02, 0.03, 0.05, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    const s = this.prog.sky; s.use(); s.m4('uInvViewProj', invVP); s.v3('uCamPos', ctx.eye); s.v3('uSunDir', SUN_DIR); s.f('uTime', ctx.time); s.f('uReflect', 0);
    this.drawFullscreen(s);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.shadow.tex);
    this.drawTerrain(ctx); this.drawRoads(ctx); this.drawProps(ctx); this.drawBuildings(ctx); this.drawLamps(ctx);
    this.drawGateFrame(ctx, frame.gate); this.drawCars(frame, ctx);
    this.drawGlows(ctx.vp);
    this.drawGateEnergy(ctx, frame.gate, ctx.time);
    this.drawWater(ctx, vpR);
    this.drawParticles(frame, ctx.vp, frame._view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  postPass(time) {
    const gl = this.gl, hw = this.bloomW, hh = this.bloomH;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    const quad = () => { gl.bindVertexArray(this.emptyVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    // 1. extract HDR highlights at half resolution
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.bright.fbo); gl.viewport(0, 0, hw, hh);
    const br = this.prog.bright; br.use(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.main.tex);
    br.tex('uTex', 0); br.f('uThreshold', this.bloomThreshold); quad();
    // 2. two separable blur levels: tight glow and wide soft halo
    const bl = this.prog.blur;
    const blurTo = (target, tex, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); gl.viewport(0, 0, hw, hh);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
      bl.use(); bl.tex('uTex', 0); bl.v2('uDir', dx, dy); quad();
    };
    blurTo(this.tempA, this.bright.tex, 1 / hw, 0);
    blurTo(this.bloomA, this.tempA.tex, 0, 1 / hh);
    blurTo(this.tempB, this.bloomA.tex, 2.6 / hw, 0);
    blurTo(this.bloomB, this.tempB.tex, 0, 2.6 / hh);
    // 3. composite, FXAA, ACES tone map, grade
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.width, this.height);
    const f = this.prog.final; f.use();
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.main.tex);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.bloomA.tex);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.bloomB.tex);
    f.tex('uScene', 0); f.tex('uBloomA', 1); f.tex('uBloomB', 2);
    f.v2('uTexel', 1 / this.width, 1 / this.height); f.f('uTime', time); f.f('uExposure', this.exposure); f.f('uBloomStrength', this.bloomStrength);
    quad();
    gl.activeTexture(gl.TEXTURE0); gl.depthMask(true); gl.bindVertexArray(null);
  }

  render(frame) {
    const gl = this.gl, cam = frame.cam;
    const proj = new Float32Array(16), view = new Float32Array(16), vp = new Float32Array(16), invVP = new Float32Array(16);
    const viewR = new Float32Array(16), vpR = new Float32Array(16), invVPR = new Float32Array(16);
    M4.perspective(proj, cam.fov, this.width / this.height, 0.22, 2800);
    M4.lookAt(view, cam.eye, cam.target, cam.up || [0, 1, 0]);
    M4.multiply(vp, proj, view); M4.invert(invVP, vp);
    M4.multiply(viewR, view, this.reflectM); M4.multiply(vpR, proj, viewR); M4.invert(invVPR, vpR);
    frame._view = view; frame._proj = proj; frame._vp = vp; frame._vpR = vpR;
    if (!frame.shadowFocus) frame.shadowFocus = [cam.target[0], cam.target[1], cam.target[2]];
    this.computeShadowVP(frame.shadowFocus);
    this.shadowPass(frame);
    this.reflectionPass(frame, { vp: vpR, eye: [cam.eye[0], -cam.eye[1], cam.eye[2]], time: frame.time, reflect: true, clipY: 0.04 }, invVPR);
    this.mainPass(frame, { vp, eye: cam.eye, time: frame.time, reflect: false, clipY: 0.04 }, invVP, vpR);
    this.postPass(frame.time);
  }

  // __RENDER_APPEND__
}
