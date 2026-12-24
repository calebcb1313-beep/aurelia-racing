// CPU-side geometry generators. All meshes are plain typed-array bundles uploaded by the renderer.
import { WORLD, terrainY, world } from './world.js';
import { clamp } from './math.js';

// Shared helpers and mesh builders live in focused modules; re-exported here for existing imports.
export { GeoBuilder, computeNormals, appendSmooth, appendRaw, rot3, BOX_FACES, addBox, cylinderY, addDiscX, addDiscZ, addMeshedRing, addAnnulusX } from './geo.js';
export { buildCarMeshes } from './carMesh.js';
export { buildCypress, buildPalm, buildRock, buildUnitBox, buildLamp, buildGate, buildPlaneQuad, buildBeam, buildGlowQuad, buildParticleQuad } from './propMeshes.js';

// ---------- terrain heights (shared by terrain & query helpers) ----------
function sampleH(hs, i, j, n) {
  const N = n + 1;
  i = Math.max(0, Math.min(n, i)); j = Math.max(0, Math.min(n, j));
  return hs[j * N + i];
}

export function buildTerrain() {
  const n = WORLD.terrainSeg, N = n + 1, half = WORLD.half, step = (2 * half) / n;
  const hs = new Float32Array(N * N);
  for (let j = 0; j < N; j++) {
    const z = -half + j * step;
    for (let i = 0; i < N; i++) {
      const x = -half + i * step;
      hs[j * N + i] = terrainY(x, z);
    }
  }
  const positions = new Float32Array(N * N * 3), normals = new Float32Array(N * N * 3), colors = new Float32Array(N * N * 4);
  const dirs = [[1, 0], [0, 1], [1, 1], [1, -1]];
  for (let j = 0; j < N; j++) {
    const z = -half + j * step;
    for (let i = 0; i < N; i++) {
      const x = -half + i * step, k = j * N + i, h0 = hs[k];
      positions[k * 3] = x; positions[k * 3 + 1] = h0; positions[k * 3 + 2] = z;
      const hl = sampleH(hs, i - 1, j, n), hr = sampleH(hs, i + 1, j, n), hd = sampleH(hs, i, j - 1, n), hu = sampleH(hs, i, j + 1, n);
      let nx = -(hr - hl) / (2 * step), nz = -(hu - hd) / (2 * step), ny = 1;
      const l = Math.hypot(nx, ny, nz); normals[k * 3] = nx / l; normals[k * 3 + 1] = ny / l; normals[k * 3 + 2] = nz / l;
      // cavity AO from surrounding heightfield samples
      let occ = 0, cnt = 0;
      for (const [dx, dz] of dirs) {
        for (const rad of [2, 5, 9]) {
          const hq = sampleH(hs, i + dx * rad, j + dz * rad, n);
          const dist = rad * step * Math.hypot(dx, dz);
          occ += clamp((hq - h0) / dist, 0, 1.2); cnt++;
        }
      }
      const ao = clamp(1.0 - (occ / cnt) * 1.15, 0.32, 1.0);
      colors[k * 4] = ao; colors[k * 4 + 1] = 1; colors[k * 4 + 2] = 1; colors[k * 4 + 3] = 1;
    }
  }
  const indices = new Uint32Array(n * n * 6);
  let p = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    indices[p++] = a; indices[p++] = c; indices[p++] = b; indices[p++] = b; indices[p++] = c; indices[p++] = d;
  }
  return { positions, normals, colors, indices };
}

export function buildWaterGrid(segs = 96) {
  const positions = new Float32Array((segs + 1) * (segs + 1) * 3), indices = new Uint32Array(segs * segs * 6);
  let k = 0;
  for (let j = 0; j <= segs; j++) for (let i = 0; i <= segs; i++) {
    positions[k++] = (i / segs) * 2 - 1; positions[k++] = 0; positions[k++] = (j / segs) * 2 - 1;
  }
  let p = 0; const N = segs + 1;
  for (let j = 0; j < segs; j++) for (let i = 0; i < segs; i++) {
    const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
    indices[p++] = a; indices[p++] = c; indices[p++] = b; indices[p++] = b; indices[p++] = c; indices[p++] = d;
  }
  return { positions, indices };
}

export function buildRoads() {
  const LANES = [-1, -0.5, 0, 0.5, 1], SKIRT_DROP = 1.15;
  const cols = LANES.length + 2, out = [];
  for (const road of world.roads) {
    const pts = road.pts, n = pts.length, W = road.halfWidth;
    const pos = [], nrm = [], uv = [], col = [], idx = [];
    const count = n + (road.closed ? 1 : 0);
    for (let k = 0; k < count; k++) {
      const i = k % n, p = pts[i], pa = pts[road.closed ? (i - 1 + n) % n : Math.max(i - 1, 0)], pb = pts[road.closed ? (i + 1) % n : Math.min(i + 1, n - 1)];
      const dist = road.closed ? k * 3.0 : i * 3.0;
      const ty = (pb.y - pa.y) / Math.max(1e-4, Math.hypot(pb.x - pa.x, pb.z - pa.z));
      let nx = -p.rz * ty, ny = p.rz * p.tx - p.rx * p.tz, nz = p.rx * ty;
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      for (let c = 0; c < cols; c++) {
        // c=0 and c=cols-1 are vertical skirt walls that hide the gap to the terrain shelf.
        const skirt = c === 0 || c === cols - 1;
        const latn = skirt ? (c === 0 ? -1.02 : 1.02) : LANES[c - 1];
        const lat = latn * W, sgn = Math.sign(latn);
        pos.push(p.x + p.rx * lat, p.y - (skirt ? SKIRT_DROP : 0), p.z + p.rz * lat);
        if (skirt) { nrm.push(p.rx * sgn * 0.92, 0.38, p.rz * sgn * 0.92); uv.push(c === 0 ? 0 : 1, dist); col.push(0.34, 1, 1, 1); }
        else {
          nrm.push(nx, ny, nz); uv.push(latn * 0.5 + 0.5, dist);
          col.push(0.80 + 0.20 * (1 - latn * latn * 0.6), 1, 1, 1);
        }
      }
    }
    for (let k = 0; k < count - 1; k++) for (let c = 0; c < cols - 1; c++) {
      const a = k * cols + c, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
    out.push({ positions: Float32Array.from(pos), normals: Float32Array.from(nrm), uvs: Float32Array.from(uv), colors: Float32Array.from(col), indices: Uint32Array.from(idx), halfWidth: W });
  }
  return out;
}

// Pack instance arrays for instanced draws: A (pos + rotation), B (scale + seed), Color (rgb + style)
export function packInstances(items, kind = 'prop') {
  const data = new Float32Array(items.length * 12);
  for (let i = 0; i < items.length; i++) {
    const it = items[i], o = i * 12;
    if (kind === 'glow') {
      data[o] = it.x; data[o + 1] = it.y; data[o + 2] = it.z; data[o + 3] = it.size;
      data[o + 8] = it.r; data[o + 9] = it.g; data[o + 10] = it.b; data[o + 11] = it.a;
    } else if (kind === 'building') {
      data[o] = it.x; data[o + 1] = it.y; data[o + 2] = it.z; data[o + 3] = it.ry;
      data[o + 4] = it.sx; data[o + 5] = it.sy; data[o + 6] = it.sz; data[o + 7] = it.seed;
      data[o + 8] = it.r; data[o + 9] = it.g; data[o + 10] = it.b; data[o + 11] = it.style;
    } else if (kind === 'lamp') {
      data[o] = it.x; data[o + 1] = it.y; data[o + 2] = it.z; data[o + 3] = it.ry;
      data[o + 4] = it.s; data[o + 5] = it.sy; data[o + 6] = it.s; data[o + 7] = it.seed;
    } else {
      data[o] = it.x; data[o + 1] = it.y; data[o + 2] = it.z; data[o + 3] = it.rot;
      data[o + 4] = it.s; data[o + 5] = it.s * it.sy; data[o + 6] = it.s; data[o + 7] = it.seed;
      data[o + 8] = it.r; data[o + 9] = it.g; data[o + 10] = it.b; data[o + 11] = 1;
    }
  }
  return data;
}
