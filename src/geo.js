// Shared geometry builder and primitive helpers for all mesh generators.

export class GeoBuilder {
  constructor() { this.pos = []; this.nrm = []; this.uv = []; this.col = []; this.idx = []; }
  add(x, y, z, nx, ny, nz, r = 1, g = 1, b = 1, a = 1, u = 0, v = 0) {
    const i = this.pos.length / 3;
    this.pos.push(x, y, z); this.nrm.push(nx, ny, nz); this.col.push(r, g, b, a); this.uv.push(u, v);
    return i;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  build() {
    return {
      positions: new Float32Array(this.pos), normals: new Float32Array(this.nrm), uvs: new Float32Array(this.uv),
      colors: new Float32Array(this.col), indices: new Uint32Array(this.idx),
    };
  }
}

export function computeNormals(pos, idx) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    out[a] += nx; out[a + 1] += ny; out[a + 2] += nz;
    out[b] += nx; out[b + 1] += ny; out[b + 2] += nz;
    out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) {
    const l = Math.hypot(out[i], out[i + 1], out[i + 2]);
    if (l > 1e-8) { out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; } else { out[i] = 0; out[i + 1] = 1; out[i + 2] = 0; }
  }
  return out;
}

export function appendSmooth(builder, pos, idx, colorFn) {
  const n = computeNormals(pos, idx);
  const base = builder.pos.length / 3;
  const count = pos.length / 3;
  for (let i = 0; i < count; i++) {
    const c = colorFn(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], i);
    builder.pos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    builder.nrm.push(n[i * 3], n[i * 3 + 1], n[i * 3 + 2]);
    builder.col.push(c[0], c[1], c[2], c.length > 3 ? c[3] : 1);
    builder.uv.push(0, 0);
  }
  for (let i = 0; i < idx.length; i++) builder.idx.push(base + idx[i]);
}

export function appendRaw(builder, pos, nrm, idx, colorFn) {
  const base = builder.pos.length / 3;
  const count = pos.length / 3;
  for (let i = 0; i < count; i++) {
    const c = colorFn(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], i);
    builder.pos.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    builder.nrm.push(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
    builder.col.push(c[0], c[1], c[2], c.length > 3 ? c[3] : 1);
    builder.uv.push(0, 0);
  }
  for (let i = 0; i < idx.length; i++) builder.idx.push(base + idx[i]);
}

export function rot3(x, y, z, rx = 0, ry = 0, rz = 0) {
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); const y1 = y * c - z * s, z1 = y * s + z * c; y = y1; z = z1; }
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); const x1 = x * c - y * s, y1 = x * s + y * c; x = x1; y = y1; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); const x1 = x * c + z * s, z1 = -x * s + z * c; x = x1; z = z1; }
  return [x, y, z];
}

export const BOX_FACES = [
  { n: [1, 0, 0], v: [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]] },
  { n: [-1, 0, 0], v: [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]] },
  { n: [0, 1, 0], v: [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]] },
  { n: [0, -1, 0], v: [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]] },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], v: [[-1, 1, -1], [1, 1, -1], [1, -1, -1], [-1, -1, -1]] },
];

// Add an oriented box. rot = [rx, ry, rz]. col = [r,g,b,a].
export function addBox(builder, cx, cy, cz, sx, sy, sz, rot = [0, 0, 0], col = [1, 1, 1, 1]) {
  const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
  for (const f of BOX_FACES) {
    const [nx, ny, nz] = rot3(f.n[0], f.n[1], f.n[2], rot[0], rot[1], rot[2]);
    const base = builder.pos.length / 3;
    for (const v of f.v) {
      const [ox, oy, oz] = rot3(v[0] * hx, v[1] * hy, v[2] * hz, rot[0], rot[1], rot[2]);
      builder.add(cx + ox, cy + oy, cz + oz, nx, ny, nz, col[0], col[1], col[2], col[3] ?? 1);
    }
    builder.quad(base, base + 1, base + 2, base + 3);
  }
}

export function cylinderY(x0, z0, y0, y1, r0, r1, seg = 8, caps = true) {
  const pos = [], idx = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x0 + c * r0, y0, z0 + s * r0, x0 + c * r1, y1, z0 + s * r1);
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2, b = ((i + 1) % seg) * 2;
    idx.push(a, a + 1, b + 1, a, b + 1, b);
  }
  if (caps) {
    for (const [y, r] of [[y0, r0], [y1, r1]]) {
      const ci = pos.length / 3; pos.push(x0, y, z0);
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
        const ia = pos.length / 3; pos.push(x0 + Math.cos(a) * r, y, z0 + Math.sin(a) * r);
        const ib = pos.length / 3; pos.push(x0 + Math.cos(b) * r, y, z0 + Math.sin(b) * r);
        if (y === y0) idx.push(ci, ib, ia); else idx.push(ci, ia, ib);
      }
    }
  }
  return { pos, idx };
}

export function addDiscX(builder, x, r, facing, col) {
  const seg = 24, base = builder.pos.length / 3;
  builder.add(x, 0, 0, facing, 0, 0, col[0], col[1], col[2], col[3] ?? 1);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
    builder.add(x, Math.cos(a) * r, Math.sin(a) * r, facing, 0, 0, col[0], col[1], col[2], col[3] ?? 1);
    builder.add(x, Math.cos(b) * r, Math.sin(b) * r, facing, 0, 0, col[0], col[1], col[2], col[3] ?? 1);
    builder.tri(base, base + 1 + i * 2, base + 2 + i * 2);
  }
}

export function addDiscZ(builder, cx, cy, cz, r, facing, col) {
  const seg = 20, base = builder.pos.length / 3;
  builder.add(cx, cy, cz, 0, 0, facing, col[0], col[1], col[2], col[3] ?? 1);
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, b = ((i + 1) / seg) * Math.PI * 2;
    builder.add(cx + Math.cos(a) * r, cy + Math.sin(a) * r, cz, 0, 0, facing, col[0], col[1], col[2], col[3] ?? 1);
    builder.add(cx + Math.cos(b) * r, cy + Math.sin(b) * r, cz, 0, 0, facing, col[0], col[1], col[2], col[3] ?? 1);
    builder.tri(base, base + 1 + i * 2, base + 2 + i * 2);
  }
}

export function addMeshedRing(builder, x0, x1, r, seg, col, axis = 'x') {
  // smooth cylinder band around the x axis with radial normals; used for rims/lips.
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x0, c * r, s * r, x1, c * r, s * r); nrm.push(0, c, s, 0, c, s);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2, b = ((i + 1) % seg) * 2; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  appendRaw(builder, pos, nrm, idx, () => col);
}

export function addAnnulusX(builder, x, rIn, rOut, facing, seg, col) {
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x, c * rIn, s * rIn, x, c * rOut, s * rOut); nrm.push(facing, 0, 0, facing, 0, 0);
  }
  for (let i = 0; i < seg; i++) { const a = i * 2, b = ((i + 1) % seg) * 2; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  appendRaw(builder, pos, nrm, idx, () => col);
}
