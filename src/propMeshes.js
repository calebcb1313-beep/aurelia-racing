// Instanced vegetation, rocks, buildings, lamps and small effect meshes.
import { GeoBuilder, appendSmooth, BOX_FACES, addBox, cylinderY } from './geo.js';
import { hash2, v3 } from './math.js';

// ---------- instanced vegetation & rocks ----------
export function buildCypress() {
  const b = new GeoBuilder();
  const trunk = cylinderY(0, 0, 0, 2.9, 0.29, 0.14, 7, false);
  appendSmooth(b, trunk.pos, trunk.idx, () => [0.105, 0.062, 0.034, 0]);
  const layers = [[3.45, 1.95, 3.0], [5.05, 1.58, 2.6], [6.45, 1.18, 2.3], [7.65, 0.78, 1.9]];
  layers.forEach(([cy, rad, h], li) => {
    const seg = 10, pos = [], idx = [], ox = (hash2(li, 3, 9) - 0.5) * 0.2, oz = (hash2(li, 7, 4) - 0.5) * 0.2;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, rr = rad * (0.86 + 0.28 * hash2(i, li, 5));
      pos.push(ox + Math.cos(a) * rr, cy - h * 0.5, oz + Math.sin(a) * rr);
    }
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2, rr = rad * (0.82 + 0.3 * hash2(i + 11, li, 8));
      pos.push(ox + Math.cos(a) * rr * 0.72, cy - h * 0.5 + 0.32, oz + Math.sin(a) * rr * 0.72);
    }
    pos.push(ox, cy + h * 0.5, oz);
    const apex = seg * 2, baseC = seg * 2 + 1, mid = seg;
    pos.push(ox, cy - h * 0.5, oz);
    for (let i = 0; i < seg; i++) {
      const n = (i + 1) % seg;
      idx.push(i, mid + i, mid + n, i, mid + n, n, mid + i, apex, mid + n, baseC, n, i);
    }
    appendSmooth(b, pos, idx, (x, y, z) => {
      const v = hash2(li * 7 + 1, Math.round(x * 13) + Math.round(z * 7), 5);
      const sh = 0.66 + 0.42 * v + 0.14 * (y - cy) / h;
      return [0.050 * sh, 0.140 * sh, 0.050 * sh, 1];
    });
  });
  return b.build();
}

export function buildPalm() {
  const b = new GeoBuilder();
  const trunkCol = () => [0.145, 0.092, 0.052, 0];
  const segs = [[0, 0, 0, 1.2, 0.27, 0.215], [0.03, 0, 1.12, 2.3, 0.215, 0.17], [0.11, 0, 2.22, 3.3, 0.17, 0.14], [0.27, 0, 3.22, 4.2, 0.14, 0.115], [0.48, 0, 4.12, 4.95, 0.115, 0.095], [0.63, 0, 4.86, 5.32, 0.095, 0.13]];
  for (const [x, z, y0, y1, r0, r1] of segs) {
    const c = cylinderY(x, z, y0, y1, r0, r1, 7, false);
    appendSmooth(b, c.pos, c.idx, trunkCol);
  }
  for (let f = 0; f < 9; f++) {
    const az = (f / 9) * Math.PI * 2 + (hash2(f, 2, 8) - 0.5) * 0.25;
    const L = 2.7 + 0.65 * hash2(f, 4, 3), droop = 1.05 + 0.65 * hash2(f, 6, 1), ox = 0.63, oy = 5.22, oz = 0;
    const ca = Math.cos(az), sa = Math.sin(az), px = -sa, pz = ca, S = 6, pos = [], idx = [];
    for (let s = 0; s <= S; s++) {
      const t = s / S, cx = ox + ca * t * L, cz = oz + sa * t * L, cy = oy + 0.62 * Math.sin(t * 1.6) - droop * t * t;
      const w = 0.44 * Math.pow(Math.max(Math.sin(Math.PI * Math.min(t * 0.97 + 0.03, 1)), 0), 0.7) * (1 - 0.3 * t) + 0.028;
      pos.push(cx + px * w, cy - w * 0.28, cz + pz * w, cx - px * w, cy - w * 0.28, cz - pz * w);
    }
    for (let s = 0; s < S; s++) { const a = s * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    appendSmooth(b, pos, idx, (x, y, z) => {
      const v = hash2(Math.round(x * 17) + f * 5, Math.round(z * 13), 2);
      return [(0.060 + 0.035 * v) * (0.85 + 0.18 * (y - 4.2)), (0.170 + 0.07 * v) * (0.86 + 0.2 * (y - 4.2)), (0.058 + 0.02 * v), 1];
    });
  }
  return b.build();
}

function icosahedron() {
  const t = (1 + Math.sqrt(5)) / 2;
  let verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => v3.norm(p));
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const mid = new Map();
  const midpoint = (a, b) => {
    const key = a < b ? a + '_' + b : b + '_' + a;
    if (mid.has(key)) return mid.get(key);
    const p = v3.norm([(verts[a][0] + verts[b][0]) * 0.5, (verts[a][1] + verts[b][1]) * 0.5, (verts[a][2] + verts[b][2]) * 0.5]);
    verts.push(p); mid.set(key, verts.length - 1); return verts.length - 1;
  };
  const nf = [];
  for (const [a, b, c] of faces) { const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
  return { verts, faces: nf };
}

export function buildRock() {
  const b = new GeoBuilder();
  const { verts, faces } = icosahedron();
  const pos = [], idx = [];
  verts.forEach((p, i) => {
    const k = 0.70 + 0.42 * hash2(i, 7, 3);
    pos.push(p[0] * k * 1.05, p[1] * k * 0.78 + 0.28, p[2] * k * 0.92);
  });
  for (const [a, b2, c] of faces) idx.push(a, b2, c);
  appendSmooth(b, pos, idx, (x, y, z) => {
    const v = hash2(Math.round(x * 19) + 3, Math.round(z * 17) + Math.round(y * 11), 4);
    const sh = 0.72 + 0.42 * v;
    return [0.44 * sh, 0.415 * sh, 0.375 * sh, 0];
  });
  return b.build();
}

// ---------- buildings, lamps, gates, effects ----------
export function buildUnitBox() {
  const pos = [], nrm = [], idx = [];
  for (const f of BOX_FACES) {
    const base = pos.length / 3;
    for (const v of f.v) { pos.push(v[0] * 0.5, v[1] * 0.5 + 0.5, v[2] * 0.5); nrm.push(f.n[0], f.n[1], f.n[2]); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nrm), indices: new Uint32Array(idx) };
}

export function buildLamp() {
  const b = new GeoBuilder();
  const metal = [0.060, 0.070, 0.088, 0], metal2 = [0.105, 0.118, 0.140, 0];
  let c = cylinderY(0, 0, 0, 0.5, 0.26, 0.19, 8, true);
  appendSmooth(b, c.pos, c.idx, () => metal);
  c = cylinderY(0, 0, 0.35, 7.2, 0.095, 0.068, 8, true);
  appendSmooth(b, c.pos, c.idx, () => metal2);
  addBox(b, 0.95, 7.12, 0, 1.92, 0.085, 0.10, [0, 0, 0], metal);
  addBox(b, 0.38, 6.82, 0, 0.9, 0.055, 0.06, [0, 0, 0.62], metal);
  addBox(b, 2.02, 6.985, 0, 0.82, 0.13, 0.36, [0, 0, 0], metal);
  addBox(b, 2.04, 6.902, 0, 0.62, 0.05, 0.26, [0, 0, 0], [1.0, 0.73, 0.42, 15.0]);
  return b.build();
}

export function buildGate() {
  const b = new GeoBuilder(), col = [1, 1, 1, 1];
  addBox(b, -0.97, 0.5, 0, 0.06, 1.0, 0.055, [0, 0, 0], col);
  addBox(b, 0.97, 0.5, 0, 0.06, 1.0, 0.055, [0, 0, 0], col);
  addBox(b, 0, 0.962, 0, 2.0, 0.075, 0.06, [0, 0, 0], col);
  addBox(b, -0.955, 0.03, 0, 0.12, 0.06, 0.14, [0, 0, 0], col);
  addBox(b, 0.955, 0.03, 0, 0.12, 0.06, 0.14, [0, 0, 0], col);
  addBox(b, -0.93, 0.75, 0, 0.03, 0.38, 0.045, [0, 0, -0.08], col);
  addBox(b, 0.93, 0.75, 0, 0.03, 0.38, 0.045, [0, 0, 0.08], col);
  return b.build();
}

export function buildPlaneQuad(x0, x1, y0, y1, z = 0) {
  return {
    positions: new Float32Array([x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}

export function buildBeam() {
  const pos = [
    -1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0,
    0, 0, -1, 0, 0, 1, 0, 1, 1, 0, 1, -1,
  ];
  return { positions: new Float32Array(pos), indices: new Uint32Array([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]) };
}

export function buildGlowQuad() {
  return {
    positions: new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]),
    indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
  };
}

export function buildParticleQuad() {
  return {
    positions: new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  };
}
