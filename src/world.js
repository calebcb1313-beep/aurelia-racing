// Procedural island world: heightfield, road splines, race route and scatter data.
import { clamp, lerp, smoothstep, hash2, hash3, fbm2, ridged2, valueNoise2, mod, TAU, v3 } from './math.js';

export const WORLD = {
  half: 900,
  size: 1800,
  heightRes: 512,
  terrainSeg: 420,
  waterLevel: 0,
  roadOffset: 0.38,
  bucket: 40,
  surfaceY: 0.0,
};

export const SUN_DIR = v3.norm([0.58, 0.235, 0.78]);
export const SUN_COLOR = [3.15, 1.86, 1.04];
export const ROAD_HALF = 6.5;

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Base island elevation before roads are cut into it.
export function baseHeight(x, z) {
  const wx = x + 82 * (fbm2(x * 0.0018 + 7.1, z * 0.0018 + 2.3, 3) - 0.5);
  const wz = z + 58 * (fbm2(x * 0.0018 - 4.2, z * 0.0018 + 9.7, 3) - 0.5);
  const r = Math.hypot(wx * 0.95, wz * 1.02);
  const land = 1 - smoothstep(285, 642, r);
  let h = -20 + 30 * land;
  const hills = fbm2(x * 0.0031 + 12.4, z * 0.0031 - 5.1, 5, 2.03, 0.5, 3);
  h += land * (hills - 0.28) * 35;
  h += land * (ridged2(x * 0.0052 + 2.2, z * 0.0052 + 9.3, 4, 2.07, 0.5, 8) - 0.36) * 17;
  // Central mountain, inside the ridge road.
  const m = Math.exp(-(((x + 25) ** 2 + (z + 30) ** 2) / (2 * 118 * 118)));
  h += m * (62 + 96 * ridged2(x * 0.006 + 1.3, z * 0.006 - 2.6, 4, 2.09, 0.52, 21));
  // North-east highland.
  const m2 = Math.exp(-(((x - 195) ** 2 + (z + 178) ** 2) / (2 * 102 * 102)));
  h += m2 * (14 + 52 * ridged2(x * 0.0065 - 5.1, z * 0.0065 + 3.7, 3, 2.05, 0.5, 33));
  // West ridge.
  const m3 = Math.exp(-(((x + 248) ** 2 + (z + 35) ** 2) / (2 * 88 * 88)));
  h += m3 * (10 + 34 * ridged2(x * 0.008 + 8.2, z * 0.008 + 1.4, 3, 2.05, 0.5, 47));
  h += land * (fbm2(x * 0.018 + 4, z * 0.018 - 8, 3, 2.1, 0.5, 5) - 0.5) * 4.2;
  return h;
}

// ---------- road definitions ----------
const polar = (deg, r) => [Math.cos(deg * Math.PI / 180) * r, Math.sin(deg * Math.PI / 180) * r];

function coastControl() {
  const spec = [
    [105, 405], [96, 417], [84, 430], [72, 418], [62, 441], [50, 455], [38, 433], [28, 421],
    [16, 445], [4, 455], [-8, 441], [-22, 421], [-36, 425], [-52, 431], [-68, 411], [-84, 401],
    [-100, 406], [-116, 421], [-132, 421], [-146, 411], [-160, 401], [-174, 411], [174, 425],
    [160, 421], [146, 401], [132, 391], [118, 401], [110, 405],
  ];
  return spec.map(([d, r]) => polar(d, r));
}
function innerControl() {
  const spec = [[0, 250], [35, 235], [70, 220], [105, 236], [140, 250], [175, 245], [210, 230], [245, 226], [280, 241], [315, 255]];
  return spec.map(([d, r]) => { const p = polar(d, r); return [p[0] - 20, p[1] - 10]; });
}
const connEControl = [[414, 121], [372, 118], [332, 92], [294, 57], [262, 30], [238, 8], [224, -4]];
const connWControl = [[-393, 146], [-362, 152], [-330, 164], [-290, 165], [-252, 163], [-221, 153]];
const connSControl = [[42, -398], [34, -352], [28, -302], [24, -256], [28, -232]];

function catmullRaw(points, closed, sub = 26) {
  const n = points.length, out = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = closed ? points[(i - 1 + n) % n] : points[Math.max(i - 1, 0)];
    const p1 = points[i];
    const p2 = closed ? points[(i + 1) % n] : points[i + 1];
    const p3 = closed ? points[(i + 2) % n] : points[Math.min(i + 2, n - 1)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (closed) out.push([out[0][0], out[0][1]]);
  else out.push([points[n - 1][0], points[n - 1][1]]);
  return out;
}

function resample(raw, closed, spacing) {
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = cum[cum.length - 1];
  const segs = Math.max(closed ? 8 : 2, Math.round(total / spacing));
  const count = closed ? segs : segs + 1;
  const step = total / segs, pts = [];
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const s = Math.min(i * step, total - 1e-5);
    while (seg < cum.length - 2 && cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / Math.max(cum[seg + 1] - cum[seg], 1e-6);
    pts.push([lerp(raw[seg][0], raw[seg + 1][0], t), lerp(raw[seg][1], raw[seg + 1][1], t)]);
  }
  return pts;
}

function smoothY(y, closed, passes = 6, radius = 5) {
  const n = y.length;
  let a = y.slice(), b = new Array(n);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < n; i++) {
      let sum = 0, cnt = 0;
      for (let k = -radius; k <= radius; k++) {
        let j = i + k;
        if (closed) j = mod(j, n); else { j = clamp(j, 0, n - 1); }
        sum += a[j]; cnt++;
      }
      b[i] = sum / cnt;
    }
    [a, b] = [b, a];
  }
  return a;
}

// ---------- live world state ----------
const roads = [];
const buckets = new Map();
export const world = {
  roads, route: [], checkpoints: [], playerStartIdx: 50, playerStartS: 0, finishIdx: 0,
  buildings: [], trees: [], rocks: [], lamps: [], glows: [], colliders: new Map(),
  heightMap: null, heightRes: WORLD.heightRes, base: baseHeight,
};

const bkey = (cx, cz) => cx * 4096 + cz;
const bcell = (v) => Math.floor(v / WORLD.bucket);

function addToBuckets(road) {
  for (let i = 0; i < road.pts.length; i++) {
    const p = road.pts[i], k = bkey(bcell(p.x), bcell(p.z));
    let arr = buckets.get(k);
    if (!arr) { arr = []; buckets.set(k, arr); }
    arr.push({ road, i, p });
  }
}

// Nearest road sample within roughly 40 m. Returns null when nothing is near.
export function nearestRoad(x, z) {
  const cx = bcell(x), cz = bcell(z);
  let best = null, bestD = 1e9;
  for (let ix = cx - 1; ix <= cx + 1; ix++) {
    for (let iz = cz - 1; iz <= cz + 1; iz++) {
      const arr = buckets.get(bkey(ix, iz));
      if (!arr) continue;
      for (let k = 0; k < arr.length; k++) {
        const e = arr[k], dx = e.p.x - x, dz = e.p.z - z, d2 = dx * dx + dz * dz;
        if (d2 < bestD) { bestD = d2; best = e; }
      }
    }
  }
  if (!best) return null;
  const s = best.p;
  return { d: Math.sqrt(bestD), sample: s, road: best.road, i: best.i, y: s.y, w: best.road.halfWidth };
}

function buildRoad(name, halfWidth, control, closed, smoothPasses, smoothRadius, joinStart, joinEnd) {
  const raw = catmullRaw(control, closed, 26);
  const pts2 = resample(raw, closed, 3.0);
  const n = pts2.length;
  let ys = pts2.map(([x, z]) => Math.max(2.3, baseHeight(x, z) + WORLD.roadOffset));
  ys = smoothY(ys, closed, smoothPasses, smoothRadius);
  ys = ys.map((y) => Math.max(2.1, y));
  const road = { name, halfWidth, closed, p2: pts2, pts: [] };
  for (let i = 0; i < n; i++) {
    road.pts.push({ x: pts2[i][0], z: pts2[i][1], y: ys[i], tx: 0, tz: 1, rx: -1, rz: 0, dist: i * 3.0 });
  }
  // tangents
  for (let i = 0; i < n; i++) {
    const a = road.pts[closed ? (i - 1 + n) % n : Math.max(i - 1, 0)];
    const b = road.pts[closed ? (i + 1) % n : Math.min(i + 1, n - 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const p = road.pts[i]; p.tx = tx; p.tz = tz; p.rx = -tz; p.rz = tx;
  }
  // total arc length (uniform samples)
  road.length = n * 3.0;
  roads.push(road);
  addToBuckets(road);
  // Connectors join existing roads: pull endpoint heights to the target road surface.
  if (joinStart !== undefined) {
    const t = nearestRoad(road.pts[0].x, road.pts[0].z);
    if (t) for (let i = 0; i < 14; i++) { const w = smoothstep(0, 1, 1 - i / 14); road.pts[i].y = lerp(road.pts[i].y, t.y, w); }
  }
  if (joinEnd !== undefined) {
    const t = nearestRoad(road.pts[n - 1].x, road.pts[n - 1].z);
    if (t) for (let i = 0; i < 14; i++) { const j = n - 1 - i, w = smoothstep(0, 1, 1 - i / 14); road.pts[j].y = lerp(road.pts[j].y, t.y, w); }
  }
  road.ptsFinal = true;
  return road;
}

export function buildRoads() {
  buildRoad('coast', 6.7, coastControl(), true, 7, 5);
  buildRoad('ridge', 5.9, innerControl(), true, 6, 4);
  buildRoad('connE', 5.4, connEControl, false, 3, 2, true, true);
  buildRoad('connW', 5.4, connWControl, false, 3, 2, true, true);
  buildRoad('connS', 5.2, connSControl, false, 3, 2, true, true);
}

// Road shoulder geometry. The flat corridor is wider than one terrain grid cell
// so coarse terrain triangles can never rise through the road surface. The road
// ribbon sits ROAD_CUT above the shelf and carries vertical skirts at both edges.
const SHELF_W = 6.5, SHELF_BLEND = 14.0, SHELF_DROP = WORLD.roadOffset;
function terrainFromBase(b, nr) {
  if (!nr) return b;
  const d = nr.d, w = nr.w, target = nr.y - SHELF_DROP;
  if (d <= w + SHELF_W) return target;
  if (d >= w + SHELF_W + SHELF_BLEND) return b;
  return lerp(target, b, smoothstep(0, 1, (d - (w + SHELF_W)) / SHELF_BLEND));
}
// Terrain height after road cuts. This is the visible ground mesh surface.
export function terrainY(x, z) {
  return terrainFromBase(baseHeight(x, z), nearestRoad(x, z));
}

// Driveable ground height: road surface on asphalt, terrain otherwise.
export function groundY(x, z) {
  const nr = nearestRoad(x, z);
  const b = baseHeight(x, z);
  if (!nr) return b;
  if (nr.d <= nr.w + 0.35) return nr.y;
  return terrainFromBase(b, nr);
}

export function roadPointNear(roadIdx, x, z) {
  const road = roads[roadIdx]; let bi = 0, bd = 1e18;
  for (let i = 0; i < road.pts.length; i++) {
    const p = road.pts[i], dx = p.x - x, dz = p.z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; bi = i; }
  }
  return bi;
}

function dedupe(points, minDist = 1.2) {
  const out = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > minDist) out.push(p);
  }
  return out;
}

function resampleOpen(raw, spacing) {
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
  const total = cum[cum.length - 1], n = Math.floor(total / spacing);
  const out = []; let seg = 0;
  for (let i = 0; i <= n; i++) {
    const s = Math.min(i * spacing, total - 1e-4);
    while (seg < cum.length - 2 && cum[seg + 1] < s) seg++;
    const t = (s - cum[seg]) / Math.max(cum[seg + 1] - cum[seg], 1e-6);
    out.push([lerp(raw[seg][0], raw[seg + 1][0], t), lerp(raw[seg][1], raw[seg + 1][1], t)]);
  }
  const last = raw[raw.length - 1], lo = out[out.length - 1];
  if (Math.hypot(last[0] - lo[0], last[1] - lo[1]) > 0.5) out.push([last[0], last[1]]);
  return out;
}

// Build the sprint route: coast road -> east connector -> ridge loop (clockwise) -> west finish.
export function buildRoute() {
  const coast = roads[0], ridge = roads[1], conn = roads[2];
  const coastStart = roadPointNear(0, -97, 409);
  const coastJunction = roadPointNear(0, conn.pts[0].x, conn.pts[0].z);
  const ridgeJoin = roadPointNear(1, conn.pts[conn.pts.length - 1].x, conn.pts[conn.pts.length - 1].z);
  const ridgeFinish = roadPointNear(1, -262, 9);
  const nc = coast.pts.length, nr = ridge.pts.length;
  const startIdx = mod(coastStart - 48, nc);
  const coastDist = mod(coastJunction - startIdx, nc);
  const rawPts = [];
  for (let k = 0; k <= coastDist; k++) { const p = coast.pts[mod(startIdx + k, nc)]; rawPts.push([p.x, p.z]); }
  for (let k = 0; k < conn.pts.length; k++) { const p = conn.pts[k]; rawPts.push([p.x, p.z]); }
  const ridgeDist = mod(ridgeJoin - ridgeFinish, nr);
  for (let k = 0; k <= ridgeDist; k++) { const p = ridge.pts[mod(ridgeJoin - k, nr)]; rawPts.push([p.x, p.z]); }
  const pts2 = resampleOpen(dedupe(rawPts, 0.8), 3.0);
  const route = [];
  let s = 0, px = null, pz = null;
  for (let i = 0; i < pts2.length; i++) {
    const [x, z] = pts2[i];
    if (px !== null) s += Math.hypot(x - px, z - pz);
    px = x; pz = z;
    route.push({ x, z, y: groundY(x, z), s, tx: 0, tz: 1, rx: -1, rz: 0, i });
  }
  for (let i = 0; i < route.length; i++) {
    const a = route[Math.max(i - 1, 0)], b = route[Math.min(i + 1, route.length - 1)];
    let tx = b.x - a.x, tz = b.z - a.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    const p = route[i]; p.tx = tx; p.tz = tz; p.rx = -tz; p.rz = tx;
  }
  world.route = route;
  world.routeLength = s;
  world.playerStartIdx = Math.min(50, Math.max(8, Math.floor(route.length * 0.06)));
  world.playerStartS = route[world.playerStartIdx].s;
  const startI = world.playerStartIdx;
  const sEnd = route[route.length - 1].s;
  const fracs = [0.135, 0.26, 0.375, 0.49, 0.60, 0.72, 0.845, 1.0];
  const cps = [];
  for (let q = 0; q < fracs.length; q++) {
    const targetS = route[startI].s + (sEnd - route[startI].s) * fracs[q];
    let bi = route.length - 1, bd = 1e18;
    for (let i = startI; i < route.length; i++) { const d = Math.abs(route[i].s - targetS); if (d < bd) { bd = d; bi = i; } }
    const p = route[bi], heading = Math.atan2(p.tx, p.tz);
    cps.push({ x: p.x, z: p.z, y: p.y, heading, i: bi, s: p.s, halfW: (nearestRoad(p.x, p.z)?.w || 6) + 2.0, num: q + 1 });
  }
  world.checkpoints = cps;
  world.finishIdx = cps[cps.length - 1].i;
  world.routeStart = { x: route[0].x, z: route[0].z, y: route[0].y };
}

export function nearestRouteIndex(x, z) {
  const r = world.route; let bi = 0, bd = 1e18;
  for (let i = 0; i < r.length; i += 3) {
    const dx = r[i].x - x, dz = r[i].z - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; bi = i; }
  }
  const lo = Math.max(0, bi - 3), hi = Math.min(r.length - 1, bi + 3);
  for (let i = lo; i <= hi; i++) { const dx = r[i].x - x, dz = r[i].z - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; bi = i; } }
  return bi;
}

// ---------- scatter & landmarks ----------
const COLL_CELL = 24;
const ckey = (cx, cz) => cx * 4096 + cz;
const ccell = (v) => Math.floor(v / COLL_CELL);
export function addCollider(x, z, r, type = 'solid') {
  const k = ckey(ccell(x), ccell(z));
  let arr = world.colliders.get(k);
  if (!arr) { arr = []; world.colliders.set(k, arr); }
  arr.push({ x, z, r, type });
}
export function collidersNear(x, z, out) {
  out.length = 0;
  const cx = ccell(x), cz = ccell(z);
  for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
    const arr = world.colliders.get(ckey(ix, iz));
    if (arr) for (let k = 0; k < arr.length; k++) out.push(arr[k]);
  }
  return out;
}

function nearBuilding(x, z, pad) {
  const bs = world.buildings;
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i], dx = b.x - x, dz = b.z - z, r = b.radius + pad;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}

const WALL_COLORS = [
  [0.050, 0.062, 0.080], [0.095, 0.082, 0.072], [0.035, 0.060, 0.078],
  [0.120, 0.102, 0.085], [0.028, 0.038, 0.055], [0.070, 0.070, 0.075], [0.060, 0.045, 0.042],
];

function scatterBuildings(onProgress) {
  const coast = roads[0], rng = mulberry32(73021), bs = world.buildings;
  const tryAdd = (p, lat, frontage, depth, height, style, rng) => {
    const x = p.x + p.rx * lat, z = p.z + p.rz * lat;
    const nr = nearestRoad(x, z);
    if (nr && nr.d < nr.w + 9.5) return false;
    const gy = terrainY(x, z);
    if (gy < 3.0 || gy > 64) return false;
    const radius = 0.5 * Math.hypot(frontage, depth);
    const pad = radius + 2.0;
    for (const b of bs) { const dx = b.x - x, dz = b.z - z, r = b.radius + pad; if (dx * dx + dz * dz < r * r) return false; }
    // refuse steep lots
    const h1 = terrainY(x + frontage * 0.45, z + depth * 0.45), h2 = terrainY(x - frontage * 0.45, z - depth * 0.45);
    if (Math.abs(h1 - h2) > Math.max(5.5, height * 0.35)) return false;
    // avoid crossing roads with footprint
    const ry = Math.atan2(p.tx, p.tz);
    for (const [ox, oz] of [[0.5, 0.5], [-0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]]) {
      const lx = ox * depth, lz = oz * frontage, wx = x + Math.cos(ry) * lx + Math.sin(ry) * lz, wz = z - Math.sin(ry) * lx + Math.cos(ry) * lz;
      const c = nearestRoad(wx, wz); if (c && c.d < c.w + 3.2) return false;
    }
    const col = WALL_COLORS[Math.floor(rng() * WALL_COLORS.length)];
    bs.push({ x, y: gy - 1.4, z, ry, sx: depth, sy: height + 1.4, sz: frontage, r: col[0], g: col[1], b: col[2], style, seed: rng() * 100, radius });
    addCollider(x, z, radius * 0.82, 'building');
    return true;
  };
  // Horizon Bay: hotels and towers on the inland side of the start straight.
  for (let i = 0; i < coast.pts.length; i += 3) {
    const p = coast.pts[i];
    if (p.x > -190 && p.x < 325 && p.z > 160) {
      const frontage = 11 + rng() * 7, depth = 10 + rng() * 6;
      const isTower = rng() < 0.30;
      const height = isTower ? 44 + rng() * 40 : 10 + rng() * 22;
      const lat = -(p.rx > 0 ? 0 : 0) - (coast.halfWidth + 13 + depth * 0.5 + rng() * 4);
      tryAdd(p, (coast.halfWidth + 13 + depth * 0.5 + rng() * 4) * -1, frontage, depth, height, isTower ? 2 : (rng() < 0.4 ? 1 : 0), rng);
      if (rng() < 0.62) {
        const d2 = 11 + rng() * 8;
        tryAdd(p, -(coast.halfWidth + 38 + rng() * 26 + d2 * 0.5), 11 + rng() * 8, d2, 12 + rng() * 34, rng() < 0.3 ? 2 : 0, rng);
      }
    }
  }
  // Small coastal villages on the west, east and north shores.
  for (let i = 0; i < coast.pts.length; i += 5) {
    const p = coast.pts[i];
    let zone = 0;
    if (p.x < -250 && p.z > 130 && p.x > -390) zone = 1;
    else if (p.x > 330 && p.z > -70 && p.z < 300) zone = 2;
    else if (p.z < -320 && p.x > -220 && p.x < 190) zone = 3;
    if (!zone) continue;
    if (rng() > (zone === 1 ? 0.8 : 0.62)) continue;
    const frontage = 8 + rng() * 6, depth = 8 + rng() * 5, height = 6 + rng() * 13;
    tryAdd(p, -(coast.halfWidth + 11 + depth * 0.5 + rng() * 8), frontage, depth, height, 0, rng);
  }
  onProgress && onProgress();
}

function scatterNature(onProgress) {
  const rng = mulberry32(917331), trees = world.trees, rocks = world.rocks;
  const tints = [[0.72, 0.98, 0.60], [0.55, 0.88, 0.62], [0.95, 0.86, 0.58], [0.42, 0.78, 0.55], [0.84, 0.95, 0.72]];
  // Cypress / pine forest: clumped by a low-frequency noise mask.
  let placed = 0;
  for (let k = 0; k < 26000 && placed < 2350; k++) {
    const a = rng() * TAU, rr = Math.sqrt(rng()) * 640;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const dens = fbm2(x * 0.0065 + 3.1, z * 0.0065 - 7.3, 3, 2.03, 0.5, 77);
    if (dens < 0.47 && rng() > 0.10) continue;
    if (dens >= 0.47 && rng() > 0.72) continue;
    const h = baseHeight(x, z);
    if (h < 4.2 || h > 102) continue;
    const nr = nearestRoad(x, z);
    if (nr && nr.d < nr.w + 6.8) continue;
    if (nearBuilding(x, z, 5.5)) continue;
    const s = 0.72 + rng() * 0.78 + (rng() < 0.06 ? 0.4 : 0);
    const y = terrainY(x, z) - 0.15;
    const tint = tints[Math.floor(rng() * tints.length)];
    trees.push({ x, y, z, rot: rng() * TAU, s, sy: 0.88 + rng() * 0.28, seed: rng() * 1000, r: tint[0], g: tint[1], b: tint[2], type: 0 });
    addCollider(x, z, 0.36 * s, 'tree');
    placed++;
  }
  // Palms along the warm shoreline.
  placed = 0;
  for (let k = 0; k < 16000 && placed < 210; k++) {
    const a = rng() * TAU, rr = 350 + Math.sqrt(rng()) * 290;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const h = baseHeight(x, z);
    if (h < 1.2 || h > 7.6) continue;
    if (fbm2(x * 0.012 + 9, z * 0.012 + 2, 2, 2.0, 0.5, 19) < 0.46) continue;
    const nr = nearestRoad(x, z);
    if (nr && nr.d < nr.w + 4.8) continue;
    if (nearBuilding(x, z, 4.0)) continue;
    const s = 0.78 + rng() * 0.52;
    const tint = tints[Math.floor(rng() * tints.length)];
    trees.push({ x, y: terrainY(x, z) - 0.1, z, rot: rng() * TAU, s, sy: 0.9 + rng() * 0.22, seed: rng() * 1000, r: tint[0] * 1.08, g: tint[1] * 0.95, b: tint[2] * 0.8, type: 1 });
    addCollider(x, z, 0.30 * s, 'tree');
    placed++;
  }
  onProgress && onProgress();
  // Shoreline boulders.
  placed = 0;
  for (let k = 0; k < 9000 && placed < 130; k++) {
    const a = rng() * TAU, rr = 380 + rng() * 270;
    const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    const h = baseHeight(x, z);
    if (h < -1.4 || h > 2.9) continue;
    const nr = nearestRoad(x, z); if (nr && nr.d < nr.w + 3.5) continue;
    const s = 0.55 + rng() * 1.9;
    const shade = 0.55 + rng() * 0.35;
    rocks.push({ x, y: terrainY(x, z) - 0.25 * s, z, rot: rng() * TAU, s, sy: 0.55 + rng() * 0.5, seed: rng() * 500, r: shade, g: shade * 0.96, b: shade * 0.9, type: 2 });
    if (s > 1.25) addCollider(x, z, s * 0.82, 'rock');
    placed++;
  }
  // Mountain boulders.
  placed = 0;
  for (let k = 0; k < 1600 && placed < 46; k++) {
    const x = (rng() * 2 - 1) * 480, z = (rng() * 2 - 1) * 480;
    const h = baseHeight(x, z); if (h < 34 || h > 125) continue;
    const nr = nearestRoad(x, z); if (nr && nr.d < nr.w + 5) continue;
    const s = 0.9 + rng() * 2.2;
    const shade = 0.48 + rng() * 0.3;
    rocks.push({ x, y: terrainY(x, z) - 0.3 * s, z, rot: rng() * TAU, s, sy: 0.6 + rng() * 0.5, seed: rng() * 500, r: shade, g: shade * 0.95, b: shade * 0.88, type: 2 });
    if (s > 1.5) addCollider(x, z, s * 0.85, 'rock');
    placed++;
  }
  onProgress && onProgress();
}

function scatterLamps(onProgress) {
  const coast = roads[0], lamps = world.lamps, glows = world.glows;
  for (let i = 0; i < coast.pts.length; i += 18) {
    const p = coast.pts[i];
    for (const side of [-1, 1]) {
      const lat = side * (coast.halfWidth + 1.7);
      const x = p.x + p.rx * lat, z = p.z + p.rz * lat;
      // Do not plant poles inside buildings.
      if (side < 0 && nearBuilding(x, z, 0.8)) continue;
      const y = terrainY(x, z) - 0.05;
      const txw = -side * p.rx, tzw = -side * p.rz;
      const ry = Math.atan2(-tzw, txw);
      lamps.push({ x, y, z, ry, s: 1.0, sy: 0.96 + 0.08 * hash2(i, side + 3, 5), seed: i * 0.13 + side });
      const ax = x + txw * 1.95, az = z + tzw * 1.95;
      glows.push({ x: ax, y: Math.max(groundY(ax, az) + 0.085, y), z: az, size: 10.5, r: 1.0, g: 0.50, b: 0.18, a: 0.55 });
    }
  }
  onProgress && onProgress();
}

function bakeHeightMap() {
  const res = world.heightRes, data = new Float32Array(res * res), half = WORLD.half;
  for (let j = 0; j < res; j++) {
    const z = (j / (res - 1)) * 2 * half - half;
    for (let i = 0; i < res; i++) {
      const x = (i / (res - 1)) * 2 * half - half;
      data[j * res + i] = terrainY(x, z);
    }
  }
  world.heightMap = data;
}

export function sampleHeightMap(x, z) {
  const res = world.heightRes, data = world.heightMap; if (!data) return 0;
  const u = clamp((x + WORLD.half) / (2 * WORLD.half), 0, 0.9999), v = clamp((z + WORLD.half) / (2 * WORLD.half), 0, 0.9999);
  const i = Math.floor(u * (res - 1)), j = Math.floor(v * (res - 1));
  return data[j * res + i];
}

export async function initWorld(onProgress) {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const step = async (label, pct, fn) => { onProgress && onProgress(label, pct); await tick(); fn(); };
  await step('CARVING COAST ROADS', 0.10, () => buildRoads());
  await step('PLOTTING THE SPRINT ROUTE', 0.24, () => buildRoute());
  await step('RAISING HORIZON BAY', 0.38, () => scatterBuildings());
  await step('PLANTING FORESTS & PALMS', 0.52, () => scatterNature());
  await step('LIGHTING THE COAST ROAD', 0.64, () => scatterLamps());
  await step('BAKING THE HEIGHTFIELD', 0.74, () => bakeHeightMap());
  return world;
}
