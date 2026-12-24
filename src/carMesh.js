// Hero supercar mesh: lofted body, glass canopy, aero parts, lights and wheels.
import { GeoBuilder, appendSmooth, appendRaw, addBox, addDiscX, addDiscZ, addMeshedRing, addAnnulusX } from './geo.js';
import { lerp, smoothstep } from './math.js';

// ---------- hero supercar (lofted body + aero + wheels) ----------
function appendLoft(builder, rings, colorFn, caps = true) {
  const M = rings[0].length, nr = rings.length, pos = [], idx = [];
  for (const ring of rings) for (const p of ring) pos.push(p[0], p[1], p[2]);
  for (let r = 0; r < nr - 1; r++) for (let k = 0; k < M; k++) {
    const a = r * M + k, b = r * M + (k + 1) % M, c = (r + 1) * M + (k + 1) % M, d = (r + 1) * M + k;
    idx.push(a, b, c, a, c, d);
  }
  if (caps) {
    // rear cap (faces -z)
    let cx = 0, cy = 0, cz = 0;
    for (const p of rings[0]) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const ri = pos.length / 3; pos.push(cx / M, cy / M, cz / M);
    for (let k = 0; k < M; k++) idx.push(ri, (k + 1) % M, k);
    // front cap (faces +z)
    cx = 0; cy = 0; cz = 0; const L = nr - 1;
    for (const p of rings[L]) { cx += p[0]; cy += p[1]; cz += p[2]; }
    const fi = pos.length / 3; pos.push(cx / M, cy / M, cz / M);
    for (let k = 0; k < M; k++) idx.push(fi, L * M + k, L * M + (k + 1) % M);
  }
  appendSmooth(builder, pos, idx, colorFn);
}

function bodyRing(z, W, yBot, ySh, yTop) {
  const xs = [0, 0.62, 0.90, 1.00, 1.01, 0.97, 0.86, 0.66, 0.36, 0];
  const ys = [yBot, yBot, yBot + 0.05, yBot + 0.22, ySh, lerp(ySh, yTop, 0.35), lerp(ySh, yTop, 0.70), yTop - 0.03, yTop + 0.008, yTop + 0.014];
  const pts = [];
  for (let i = 0; i < 10; i++) pts.push([W * xs[i], ys[i], z]);
  for (let i = 8; i >= 1; i--) pts.push([-W * xs[i], ys[i], z]);
  return pts;
}

function canopyRing(z, W, yBase, yTop) {
  const prof = [[1.0, 0], [0.97, 0.18], [0.88, 0.45], [0.70, 0.72], [0.42, 0.92], [0, 1]];
  const pts = [];
  for (const [xf, yf] of prof) pts.push([W * xf, lerp(yBase, yTop, Math.pow(yf, 0.82)), z]);
  for (let i = 4; i >= 1; i--) { const [xf, yf] = prof[i]; pts.push([-W * xf, lerp(yBase, yTop, Math.pow(yf, 0.82)), z]); }
  return pts;
}

function roofRing(z, w, yc) {
  return [[-w, yc - 0.024, z], [w, yc - 0.024, z], [w * 0.96, yc + 0.005, z], [w * 0.62, yc + 0.030, z], [0, yc + 0.040, z], [-w * 0.62, yc + 0.030, z], [-w * 0.96, yc + 0.005, z]];
}

export function buildCarMeshes() {
  const paint = new GeoBuilder(), glass = new GeoBuilder(), carbon = new GeoBuilder();
  const tail = new GeoBuilder(), head = new GeoBuilder(), tire = new GeoBuilder(), rim = new GeoBuilder();
  const W = [1, 1, 1, 1];
  const bodyAO = (x, y, z) => {
    let ao = 0.42 + 0.58 * smoothstep(0.26, 0.86, y);
    if (Math.abs(z) > 1.12 && Math.abs(z) < 1.76 && y < 0.60) ao *= 0.64;
    if (z < -2.05) ao *= 0.86;
    return [ao, ao, ao, 1];
  };
  const paintAO = (ao = 0.9) => () => [ao, ao, ao, 1];

  // Main body loft: rear -> front, 18-point rings.
  const stations = [
    [-2.32, 0.52, 0.40, 0.60, 0.66], [-2.22, 0.82, 0.34, 0.66, 0.77], [-1.95, 0.95, 0.30, 0.72, 0.84],
    [-1.45, 1.00, 0.27, 0.76, 0.90], [-0.90, 0.97, 0.26, 0.74, 0.88], [-0.35, 0.95, 0.25, 0.70, 0.83],
    [0.25, 0.94, 0.25, 0.68, 0.78], [0.85, 0.97, 0.25, 0.68, 0.73], [1.45, 0.94, 0.27, 0.64, 0.67],
    [1.95, 0.84, 0.30, 0.55, 0.56], [2.25, 0.68, 0.34, 0.47, 0.48], [2.38, 0.42, 0.38, 0.42, 0.425],
  ];
  appendLoft(paint, stations.map((s) => bodyRing(s[0], s[1], s[2], s[3], s[4])), bodyAO, true);

  // Glass canopy.
  const canopy = [
    [-1.32, 0.40, 0.885, 0.90], [-0.95, 0.62, 0.885, 1.065], [-0.45, 0.70, 0.86, 1.165],
    [0.05, 0.70, 0.81, 1.155], [0.50, 0.64, 0.755, 1.015], [0.98, 0.50, 0.685, 0.715],
  ];
  appendLoft(glass, canopy.map((s) => canopyRing(s[0], s[1], s[2], s[3])), (x, y) => { const a = 0.58 + 0.42 * smoothstep(0.84, 1.14, y); return [a, a, a, 1]; }, true);

  // Painted roof spine over the glass.
  const roofs = [[-0.93, 0.30, 1.060], [-0.50, 0.385, 1.168], [-0.05, 0.392, 1.158], [0.38, 0.335, 1.040], [0.56, 0.28, 0.972]];
  appendLoft(paint, roofs.map((s) => roofRing(s[0], s[1], s[2])), paintAO(0.96), true);

  // Carbon aero: fascia, diffuser, skirts, splitter, intakes, vents, wing.
  addBox(carbon, 0, 0.625, -2.315, 1.50, 0.34, 0.055, [0, 0, 0], paintAO(0.82));
  for (let i = -2; i <= 2; i++) addBox(carbon, i * 0.26, 0.30, -2.20, 0.035, 0.19, 0.30, [0.08, 0, 0], paintAO(0.8));
  addBox(carbon, 0, 0.235, -1.75, 1.55, 0.035, 1.15, [0, 0, 0], paintAO(0.72));
  addBox(carbon, -0.985, 0.242, -0.05, 0.085, 0.065, 2.25, [0, 0, 0], paintAO(0.82));
  addBox(carbon, 0.985, 0.242, -0.05, 0.085, 0.065, 2.25, [0, 0, 0], paintAO(0.82));
  addBox(carbon, 0, 0.275, 2.12, 1.80, 0.035, 0.42, [0, 0, 0], paintAO(0.88));
  addBox(carbon, -0.88, 0.345, 2.06, 0.03, 0.11, 0.34, [0, 0, 0], paintAO(0.9));
  addBox(carbon, 0.88, 0.345, 2.06, 0.03, 0.11, 0.34, [0, 0, 0], paintAO(0.9));
  addBox(carbon, -0.972, 0.585, -0.62, 0.048, 0.23, 0.44, [0, 0, 0], paintAO(0.85));
  addBox(carbon, 0.972, 0.585, -0.62, 0.048, 0.23, 0.44, [0, 0, 0], paintAO(0.85));
  addBox(carbon, -0.50, 0.365, 2.30, 0.40, 0.10, 0.08, [0, -0.16, 0], paintAO(0.72));
  addBox(carbon, 0.50, 0.365, 2.30, 0.40, 0.10, 0.08, [0, 0.16, 0], paintAO(0.72));
  addBox(carbon, 0, 0.345, 2.355, 0.46, 0.085, 0.05, [0, 0, 0], paintAO(0.7));
  addBox(carbon, -0.42, 0.718, 0.98, 0.25, 0.022, 0.40, [0.10, 0, 0], paintAO(0.82));
  addBox(carbon, 0.42, 0.718, 0.98, 0.25, 0.022, 0.40, [0.10, 0, 0], paintAO(0.82));
  addBox(carbon, -0.56, 1.02, -2.02, 0.05, 0.28, 0.18, [0.18, 0, 0], paintAO(0.86));
  addBox(carbon, 0.56, 1.02, -2.02, 0.05, 0.28, 0.18, [0.18, 0, 0], paintAO(0.86));
  addBox(carbon, 0, 1.165, -2.01, 1.88, 0.045, 0.38, [0.16, 0, 0], paintAO(0.93));
  addBox(carbon, 0, 1.225, -2.09, 1.84, 0.03, 0.16, [0.24, 0, 0], paintAO(0.95));
  // mirrors
  addBox(carbon, -0.99, 0.848, 0.58, 0.17, 0.032, 0.055, [0, 0, 0.1], paintAO(0.82));
  addBox(carbon, 0.99, 0.848, 0.58, 0.17, 0.032, 0.055, [0, 0, -0.1], paintAO(0.82));
  addBox(paint, -1.095, 0.878, 0.58, 0.145, 0.075, 0.18, [0, 0, 0.12], paintAO(0.95));
  addBox(paint, 1.095, 0.878, 0.58, 0.145, 0.075, 0.18, [0, 0, -0.12], paintAO(0.95));
  // wing endplates in body colour
  addBox(paint, -0.955, 1.11, -2.02, 0.035, 0.23, 0.46, [0.12, 0, 0], paintAO(0.92));
  addBox(paint, 0.955, 1.11, -2.02, 0.035, 0.23, 0.46, [0.12, 0, 0], paintAO(0.92));
  // exhaust surrounds and glow discs
  addDiscZ(carbon, -0.34, 0.435, -2.345, 0.082, -1, [0.85, 0.85, 0.85, 1]);
  addDiscZ(carbon, 0.34, 0.435, -2.345, 0.082, -1, [0.85, 0.85, 0.85, 1]);
  addDiscZ(tail, -0.34, 0.435, -2.356, 0.052, -1, W);
  addDiscZ(tail, 0.34, 0.435, -2.356, 0.052, -1, W);

  // Tail light bar and corner blades.
  addBox(tail, 0, 0.806, -2.35, 1.62, 0.055, 0.032, [0, 0, 0], W);
  addBox(tail, -0.805, 0.745, -2.325, 0.038, 0.145, 0.036, [0, 0, 0.12], W);
  addBox(tail, 0.805, 0.745, -2.325, 0.038, 0.145, 0.036, [0, 0, -0.12], W);
  addBox(tail, 0, 0.60, -2.352, 0.18, 0.026, 0.025, [0, 0, 0], W);

  // Headlight strips on the front fenders.
  addBox(head, -0.61, 0.558, 2.125, 0.36, 0.036, 0.34, [0.22, -0.10, 0], W);
  addBox(head, 0.61, 0.558, 2.125, 0.36, 0.036, 0.34, [0.22, 0.10, 0], W);
  addBox(head, -0.43, 0.535, 2.235, 0.16, 0.03, 0.24, [0.25, -0.12, 0], W);
  addBox(head, 0.43, 0.535, 2.235, 0.16, 0.03, 0.24, [0.25, 0.12, 0], W);

  // Tyres: tread, sidewalls, dark inner backing discs.
  {
    const seg = 28, r = 0.365, w = 0.31, pos = [], idx = [];
    const rings = [[-w / 2, r * 0.90], [-w / 2 + 0.036, r], [w / 2 - 0.036, r], [w / 2, r * 0.90]];
    for (const [x, rad] of rings) for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2; pos.push(x, Math.cos(a) * rad, Math.sin(a) * rad);
    }
    for (let k = 0; k < 3; k++) for (let i = 0; i < seg; i++) {
      const a = k * seg + i, b = k * seg + (i + 1) % seg, c = (k + 1) * seg + (i + 1) % seg, d = (k + 1) * seg + i;
      idx.push(a, b, c, a, c, d);
    }
    appendSmooth(tire, pos, idx, () => [0.88, 0.88, 0.88, 1]);
    for (const f of [-1, 1]) {
      const sp = [], sn = [], si = [];
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        sp.push(f * w / 2, c * 0.252, s * 0.252, f * w / 2, c * r * 0.905, s * r * 0.905);
        sn.push(f, 0, 0, f, 0, 0);
      }
      for (let i = 0; i < seg; i++) { const a = i * 2, b = ((i + 1) % seg) * 2; si.push(a, a + 1, b + 1, a, b + 1, b); }
      appendRaw(tire, sp, sn, si, () => [0.82, 0.82, 0.82, 1]);
      addDiscX(tire, f * 0.105, 0.25, f, [0.006, 0.006, 0.008, 0.8]);
    }
  }
  // Alloy rim: barrel lip, hub, 10 spokes per face.
  {
    const alloy = [0.88, 0.90, 0.94, 1], darkAlloy = [0.62, 0.64, 0.68, 1];
    addMeshedRing(rim, -0.14, 0.14, 0.252, 22, darkAlloy);
    for (const f of [-1, 1]) {
      addMeshedRing(rim, f * 0.135, f * 0.165, 0.273, 28, alloy);
      addAnnulusX(rim, f * 0.166, 0.238, 0.273, f, 28, [0.95, 0.96, 0.98, 1]);
      addAnnulusX(rim, f * 0.135, 0.252, 0.273, -f, 28, darkAlloy);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2 + 0.16;
        addBox(rim, f * 0.152, Math.cos(a) * 0.162, Math.sin(a) * 0.162, 0.046, 0.225, 0.048, [a, 0, 0], [0.92, 0.93, 0.96, 1]);
      }
      addDiscX(rim, f * 0.172, 0.062, f, [1, 1, 1, 1]);
      addDiscX(rim, f * 0.178, 0.034, f, [0.3, 0.3, 0.34, 1]);
    }
  }

  return { paint: paint.build(), glass: glass.build(), carbon: carbon.build(), tail: tail.build(), head: head.build(), tire: tire.build(), rim: rim.build() };
}
