// Gameplay: arcade car physics, AI rivals, sprint race, free roam, particles and cameras.
import { WORLD, SUN_DIR, groundY, terrainY, nearestRoad, nearestRouteIndex, collidersNear } from './world.js';
import { clamp, lerp, damp, dampAngle, angleDiff, formatTime, smoothstep, TAU } from './math.js';

const HERO_PAINT = [0.86, 0.135, 0.022];
const RIVAL_DEFS = [
  { name: 'KIRA', paint: [0.025, 0.36, 0.52], skill: 0.955, grid: 18.0, lane: 3.2, phase: 0.4 },
  { name: 'MILO', paint: [0.70, 0.70, 0.73], skill: 0.905, grid: 12.0, lane: 2.7, phase: 2.1 },
  { name: 'NOVA', paint: [0.24, 0.055, 0.42], skill: 0.865, grid: 6.0, lane: 3.4, phase: 4.2 },
];
const GEAR_RANGES = [[0, 42], [42, 78], [78, 118], [118, 162], [162, 215], [215, 330]];
const MAX_PARTICLES = 280;
const STORAGE_KEY = 'aurelia_best_time_v1';
const PLAYER_LANE = 3.15;

export class Game {
  constructor(world, renderer, audio) {
    this.world = world; this.renderer = renderer; this.audio = audio;
    this.onEvent = () => {};
    this.route = world.route; this.cps = world.checkpoints; this.N = this.route.length;
    this.routeDs = (this.route[this.N - 1].s - this.route[0].s) / (this.N - 1);
    this.time = 0; this.raceTime = 0; this.countdown = 0; this.lastCount = 4;
    this.state = 'title'; this.paused = false; this.camMode = 0;
    this.bestTime = this.loadBest();
    this.input = { left: false, right: false, up: false, down: false, handbrake: false, nitro: false, steerAxis: 0, throttleTouch: 0, brakeTouch: 0, nitroTouch: false, handbrakeTouch: false };
    this.car = {
      x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, speed: 0, steerAngle: 0, roll: 0, pitch: 0, bob: 0, spin: 0,
      gear: 1, rpm: 0.15, nitro: 1, nitroActive: false, onRoad: true, offroad: 0, drift: 0, slip: 0,
      brakeLight: 0, brake: 0, paint: HERO_PAINT.slice(), isPlayer: true, lastLong: 0, prevLong: 0, surface: 'road',
    };
    this.rivals = RIVAL_DEFS.map((d) => ({ ...d, x: 0, y: 0, z: 0, yaw: 0, speed: 0, steer: 0, spin: 0, brake: 0, bob: 0, idx: 0, finishTime: null, finished: false, progress: 0 }));
    this.camEye = [0, 10, 0]; this.camTarget = [0, 0, 0]; this.camYaw = 0; this.camFov = 0.95; this.camDist = 7.4; this.camModeCur = 0; this.shake = 0;
    this.buildAIProfile();
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({ active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0.5, rot: 0, rotV: 0, shade: 0.5, dust: 0 }));
    this.particleData = new Float32Array(MAX_PARTICLES * 8); this.particleCount = 0; this.emitAcc = 0;
    this._colBuf = [];
    this.results = null; this.cpIndex = 0; this.position = 4; this.playerProgress = 50; this.topSpeed = 0; this.finishedAt = 0;
    this.lastCountdownNum = 4; this.toastTimer = 0; this.lastSurface = 'road';
    this.resetGrid();
    this.snapChase();
    this.hud = { speedKmh: 0, gear: 1, rpm: 0.15, nitro: 1, timer: 0, cpIndex: 0, cpTotal: this.cps.length, dist: 0, position: 4, totalCars: 4, mode: 'SPRINT' };
  }

  loadBest() {
    try { const v = parseFloat(localStorage.getItem(STORAGE_KEY) || '0'); return isFinite(v) && v > 0 ? v : 0; } catch (e) { return 0; }
  }
  saveBest() { try { localStorage.setItem(STORAGE_KEY, String(this.bestTime)); } catch (e) { /* private mode */ } }

  buildAIProfile() {
    const N = this.N, route = this.route, prof = new Float32Array(N);
    const latA = 22.5, brake = 20, accel = 10.5, vmax = 69.5;
    const tanAngle = (i) => Math.atan2(route[i].tx, route[i].tz);
    for (let i = 0; i < N; i++) {
      const lo = Math.max(0, i - 6), hi = Math.min(N - 1, i + 6);
      const dth = Math.abs(angleDiff(tanAngle(lo), tanAngle(hi)));
      const ds = Math.max(route[hi].s - route[lo].s, 1);
      const k = dth / ds;
      prof[i] = clamp(Math.sqrt(latA / Math.max(k, 1e-4)), 13, vmax);
    }
    for (let i = N - 2; i >= 0; i--) prof[i] = Math.min(prof[i], Math.sqrt(prof[i + 1] * prof[i + 1] + 2 * brake * this.routeDs));
    for (let i = 1; i < N; i++) prof[i] = Math.min(prof[i], Math.sqrt(prof[i - 1] * prof[i - 1] + 2 * accel * this.routeDs));
    this.aiProfile = prof;
  }

  routePose(idx, lane) {
    const i = clamp(Math.round(idx), 0, this.N - 1), p = this.route[i];
    const x = p.x + p.rx * lane, z = p.z + p.rz * lane;
    return { x, z, yaw: Math.atan2(p.tx, p.tz), y: groundY(x, z) };
  }

  resetGrid() {
    const idx = this.world.playerStartIdx;
    const pose = this.routePose(idx, PLAYER_LANE);
    Object.assign(this.car, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, vx: 0, vz: 0, speed: 0, steerAngle: 0, roll: 0, pitch: 0, bob: 0, spin: 0, gear: 1, rpm: 0.15, nitro: 1, nitroActive: false, onRoad: true, offroad: 0, drift: 0, slip: 0, brakeLight: 0, brake: 0, lastLong: 0, prevLong: 0, surface: 'road' });
    for (const r of this.rivals) {
      r.idx = idx + r.grid; r.speed = 0; r.steer = 0; r.finishTime = null; r.finished = false; r.brake = 0; r.spin = 0;
      this.updateRivalPose(r, 0);
    }
    this.cpIndex = 0; this.raceTime = 0; this.topSpeed = 0; this.results = null; this.particleCount = 0;
    for (const p of this.particles) p.active = false;
    this.playerProgress = idx; this.position = 4; this.lastCountdownNum = 4;
  }

  resetCar(silent = false) {
    const c = this.car;
    let pose;
    if (this.state === 'racing' || this.state === 'countdown') {
      let idx = nearestRouteIndex(c.x, c.z);
      // In a race, never reset the car ahead of the next gate.
      if (this.state === 'racing' && this.cps[this.cpIndex]) idx = Math.min(idx, this.cps[this.cpIndex].i - 8);
      idx = clamp(idx, 2, this.N - 4);
      pose = this.routePose(idx, PLAYER_LANE);
    } else {
      const nr = nearestRoad(c.x, c.z);
      if (nr) {
        const s = nr.sample, fwd = [Math.sin(c.yaw), Math.cos(c.yaw)];
        const sign = fwd[0] * s.tx + fwd[1] * s.tz >= 0 ? 1 : -1;
        const tx = s.tx * sign, tz = s.tz * sign, rx = -tz, rz = tx, lane = Math.min(PLAYER_LANE, nr.w * 0.45);
        const x = s.x + rx * lane, z = s.z + rz * lane;
        pose = { x, z, y: groundY(x, z), yaw: Math.atan2(tx, tz) };
      } else {
        const idx = clamp(nearestRouteIndex(c.x, c.z), 2, this.N - 4);
        pose = this.routePose(idx, PLAYER_LANE);
      }
    }
    Object.assign(c, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, vx: 0, vz: 0, speed: 0, steerAngle: 0, roll: 0, pitch: 0, drift: 0, slip: 0, offroad: 0, brakeLight: 0 });
    this.camYaw = pose.yaw; this.snapChase();
    if (!silent) this.onEvent('toast', 'CAR RESET');
  }

  snapChase() {
    const c = this.car;
    this.camYaw = c.yaw;
    this.camEye = [c.x - Math.sin(c.yaw) * 7.6, c.y + 3.1, c.z - Math.cos(c.yaw) * 7.6];
    this.camTarget = [c.x + Math.sin(c.yaw) * 4, c.y + 1.2, c.z + Math.cos(c.yaw) * 4];
    this.camFov = 0.95; this.camDist = 7.4;
  }

  // ---------- game flow ----------
  startRace() {
    this.resetGrid(); this.state = 'countdown'; this.countdown = 3.0; this.paused = false;
    this.camModeCur = 0; this.snapChase(); this.audio.init();
    this.onEvent('state', 'countdown');
  }
  startFreeRoam(keepPosition = false) {
    if (!keepPosition) {
      const pose = this.routePose(this.world.playerStartIdx, PLAYER_LANE);
      Object.assign(this.car, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, vx: 0, vz: 0, speed: 0, steerAngle: 0, roll: 0, pitch: 0, drift: 0, slip: 0, nitro: 1, offroad: 0 });
      for (const r of this.rivals) { r.speed = 0; r.finished = false; r.finishTime = null; r.idx = this.world.playerStartIdx + r.grid; this.updateRivalPose(r, 0); }
      this.camModeCur = 0; this.snapChase();
    }
    this.state = 'free'; this.paused = false; this.cpIndex = 0; this.results = null; this.audio.init();
    this.onEvent('state', 'free');
  }
  goToTitle() {
    this.resetGrid(); this.state = 'title'; this.paused = false; this.camModeCur = 0; this.orbitA = 0.58;
    this.bestTime = this.loadBest();
    this.onEvent('state', 'title');
  }
  togglePause() {
    if (!['racing', 'free', 'countdown'].includes(this.state)) return false;
    this.paused = !this.paused;
    this.onEvent('pause', this.paused);
    return this.paused;
  }
  pauseState() { return this.paused; }

  finishRace() {
    if (this.state !== 'racing') return;
    this.state = 'finished'; this.finishedAt = this.time;
    const t = this.raceTime;
    const pos = 1 + this.rivals.filter((r) => r.finishTime !== null && r.finishTime <= t).length;
    this.position = pos; this.car.brakeLight = 1;
    const isBest = this.bestTime === 0 || t < this.bestTime;
    if (isBest) { this.bestTime = t; this.saveBest(); }
    this.results = { time: t, position: pos, topSpeed: Math.round(this.topSpeed), best: this.bestTime, isBest, rivalTimes: this.rivals.map((r) => ({ name: r.name, time: r.finishTime })) };
    this.audio.win();
    this.onEvent('finish', this.results);
  }

  cycleCamera() { this.camModeCur = (this.camModeCur + 1) % 2; }
  resolveCollisions() {
    const c = this.car, buf = this._colBuf;
    collidersNear(c.x, c.z, buf);
    let impact = 0; const R = 1.25;
    for (let k = 0; k < buf.length; k++) {
      const o = buf[k]; let dx = c.x - o.x, dz = c.z - o.z; const minD = o.r + R, d2 = dx * dx + dz * dz;
      if (d2 >= minD * minD) continue;
      let d = Math.sqrt(d2); if (d < 1e-4) { dx = 1; dz = 0; d = 1; }
      const nx = dx / d, nz = dz / d, push = minD - d;
      c.x += nx * push; c.z += nz * push;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) { c.vx -= nx * vn * 1.25; c.vz -= nz * vn * 1.25; c.vx *= 0.9; c.vz *= 0.9; impact = Math.max(impact, -vn); }
    }
    return impact;
  }

  updatePlayer(dt) {
    const c = this.car, inp = this.input;
    const racing = this.state === 'racing', free = this.state === 'free', countdown = this.state === 'countdown', finished = this.state === 'finished';
    const canDrive = racing || free, hold = countdown || finished;
    const rawSteer = clamp((inp.right ? 1 : 0) - (inp.left ? 1 : 0) + inp.steerAxis, -1, 1);
    const steerIn = canDrive ? rawSteer : 0;
    const throttle = canDrive ? clamp(Math.max(inp.up ? 1 : 0, inp.throttleTouch), 0, 1) : 0;
    const brake = canDrive ? clamp(Math.max(inp.down ? 1 : 0, inp.brakeTouch), 0, 1) : (hold ? 1 : 0);
    const hand = canDrive ? (inp.handbrake || inp.handbrakeTouch) : hold;
    const nitroKey = canDrive && (inp.nitro || inp.nitroTouch);
    c.brake = brake;

    if (hold) {
      c.vx = 0; c.vz = 0; c.speed = 0; c.drift = 0; c.slip = 0; c.offroad = 0; c.onRoad = true;
      c.steerAngle = damp(c.steerAngle, 0, 9, dt); c.roll = damp(c.roll, 0, 8, dt); c.pitch = damp(c.pitch, 0, 8, dt);
      c.nitroActive = false; c.nitro = Math.min(1, c.nitro + dt * 0.08); c.gear = 1;
      const idleRpm = countdown ? clamp(0.16 + (inp.up || inp.throttleTouch ? 0.44 : 0) + (inp.down ? 0.12 : 0), 0.15, 0.88) : 0.15;
      c.rpm = damp(c.rpm, idleRpm, 8, dt);
      c.brakeLight = damp(c.brakeLight, finished ? 1 : 0, 12, dt);
      return;
    }

    const sy = Math.sin(c.yaw), cy = Math.cos(c.yaw), f = [sy, cy], r = [-cy, sy];
    let vLong = c.vx * f[0] + c.vz * f[1], vLat = c.vx * r[0] + c.vz * r[1];
    const prevLong = vLong;
    const nr = nearestRoad(c.x, c.z);
    const onRoad = !!nr && nr.d <= nr.w + 0.4;
    c.onRoad = onRoad; c.offroad = onRoad ? 0 : 1;
    let vMax = nitroKey && c.nitro > 0.02 && vLong > 3 ? 88 : 70;
    if (!onRoad) vMax *= 0.64;
    const shallow = !onRoad && c.y < 0.5;
    if (shallow) vMax *= 0.55;
    const wantNitro = nitroKey && c.nitro > 0.02 && throttle > 0.1 && vLong > 2 && brake < 0.1 && !shallow;
    c.nitroActive = wantNitro;

    if (brake > 0.05) {
      if (vLong > 0.5) vLong = Math.max(0, vLong - brake * 36 * dt);
      else if (!hold) vLong = Math.max(vLong - brake * 10 * dt, -19);
    }
    if (throttle > 0.02) {
      if (vLong < -0.4) vLong = Math.min(0, vLong + throttle * 26 * dt);
      else {
        const ratio = clamp(vLong / vMax, 0, 1.3);
        const engineA = (wantNitro ? 32 : 20.5) * throttle * Math.max(1.0 - ratio * ratio, 0.0);
        vLong += engineA * dt;
        if (wantNitro && vLong < vMax) vLong += 5.5 * dt;
      }
    }
    const vAbs = Math.abs(vLong);
    const drag = 0.42 + 0.018 * vAbs + (wantNitro ? 0.00024 : 0.00042) * vAbs * vAbs;
    vLong -= Math.sign(vLong) * Math.min(vAbs, drag * dt);
    if (!onRoad) vLong -= Math.sign(vLong) * Math.min(Math.abs(vLong), (0.10 + 0.032 * Math.abs(vLong)) * dt * 3.0);
    if (shallow) vLong *= Math.exp(-2.4 * dt);
    if (vLong > vMax) vLong = damp(vLong, vMax, 2.4, dt);
    if (hand && brake < 0.05) vLong *= Math.exp(-0.55 * dt);
    const hF = groundY(c.x + f[0] * 1.5, c.z + f[1] * 1.5), hR = groundY(c.x - f[0] * 1.5, c.z - f[1] * 1.5);
    const slope = clamp((hF - hR) / 3.0, -0.6, 0.6);
    vLong -= 9.81 * slope * 0.42 * dt;

    const maxSteer = 0.56 / (1 + vAbs * 0.019);
    c.steerAngle = damp(c.steerAngle, steerIn * maxSteer, 5.8, dt);
    let yawRate = (vLong / 2.9) * Math.tan(c.steerAngle);
    const driftYaw = hand && vAbs > 5;
    const yawCap = (driftYaw ? 42 : (onRoad ? 23 : 15)) / Math.max(vAbs, 7.0);
    yawRate = clamp(yawRate, -yawCap, yawCap);
    if (driftYaw) yawRate *= 1.15;
    c.yaw -= yawRate * dt;

    const sy2 = Math.sin(c.yaw), cy2 = Math.cos(c.yaw), f2 = [sy2, cy2], r2 = [-cy2, sy2];
    const wx = f[0] * vLong + r[0] * vLat, wz = f[1] * vLong + r[1] * vLat;
    let vLong2 = wx * f2[0] + wz * f2[1], vLat2 = wx * r2[0] + wz * r2[1];
    const grip = driftYaw ? 1.85 : (onRoad ? 9.5 : 5.0);
    vLat2 *= Math.exp(-grip * dt);
    if (vLong2 > vMax) vLong2 = damp(vLong2, vMax, 2.5, dt);
    c.drift = damp(c.drift, clamp((Math.abs(vLat2) - 2.0) / 6.5, 0, 1), 8, dt);
    c.vx = f2[0] * vLong2 + r2[0] * vLat2; c.vz = f2[1] * vLong2 + r2[1] * vLat2;

    if (wantNitro) c.nitro = Math.max(0, c.nitro - dt * 0.25);
    else c.nitro = Math.min(1, c.nitro + dt * (c.drift > 0.35 ? 0.15 : (onRoad ? 0.05 : 0.028)));

    c.x += c.vx * dt; c.z += c.vz * dt;
    const hit = this.resolveCollisions();
    const gy = groundY(c.x, c.z);
    if (gy < -1.05 || Math.hypot(c.x, c.z) > 865) { this.resetCar(); return; }
    c.y = damp(c.y, gy, Math.abs(c.y - gy) > 2.0 ? 60 : 15, dt);

    // recompute after collision impulses
    vLong2 = c.vx * f2[0] + c.vz * f2[1]; vLat2 = c.vx * r2[0] + c.vz * r2[1];
    c.speed = Math.hypot(c.vx, c.vz); c.slip = vLat2; c.vLong = vLong2;
    c.spin += (vLong2 / 0.365) * dt;
    const kmh = Math.abs(vLong2) * 3.6;
    if (canDrive) this.topSpeed = Math.max(this.topSpeed, kmh);
    let g = 1; for (let i = 0; i < 6; i++) if (kmh >= GEAR_RANGES[i][0]) g = i + 1;
    c.gear = g;
    const gr = GEAR_RANGES[g - 1], frac = clamp((kmh - gr[0]) / (gr[1] - gr[0]), 0, 1);
    let rpmT = 0.20 + frac * 0.74 + (throttle > 0.1 ? 0.07 : 0) + (wantNitro ? 0.08 : 0);
    if (kmh < 1 && throttle > 0.1) rpmT = 0.32 + throttle * 0.16;
    c.rpm = damp(c.rpm, clamp(rpmT, 0.12, 1.0), 10, dt);

    const accelAlong = clamp((vLong2 - prevLong) / Math.max(dt, 1e-4), -40, 30);
    const latAcc = vLong2 * yawRate;
    const rollT = clamp(-latAcc * 0.0030 - vLat2 * 0.0022, -0.085, 0.085);
    const pitchT = clamp(-slope * 0.42 - accelAlong * 0.0015, -0.055, 0.055);
    c.roll = damp(c.roll, rollT, 6, dt); c.pitch = damp(c.pitch, pitchT, 7, dt); c.bob = damp(c.bob, 0, 10, dt);
    c.brakeLight = damp(c.brakeLight, brake > 0.05 ? 1 : 0, 14, dt);
    c.surface = onRoad ? 'road' : (shallow ? 'water' : 'dirt');
    if (!onRoad) c.bob += Math.sin(this.time * 31.0 + c.x * 0.7) * 0.002 * clamp(c.speed / 20, 0, 1);
    this.emitDrivingParticles(dt, onRoad, shallow, Math.abs(vLong2), c.drift, wantNitro);

    const baseShake = clamp((c.speed / 88) * 0.10 + (wantNitro ? 0.10 : 0) + (onRoad ? 0 : clamp(c.speed / 30, 0, 1) * 0.14), 0, 0.5) * 0.25;
    this.shake = Math.max(this.shake, baseShake);
    if (hit > 5 && this.time - (this.lastThud || -9) > 0.35) { this.lastThud = this.time; this.shake = Math.min(1, this.shake + hit * 0.035); this.audio.thud(); }
  }

  spawnTireParticle(dust) {
    let p = null;
    for (let i = 0; i < MAX_PARTICLES; i++) if (!this.particles[i].active) { p = this.particles[i]; break; }
    if (!p) return;
    const c = this.car, side = Math.random() < 0.5 ? -0.86 : 0.86;
    const sx = Math.cos(c.yaw) * side + Math.sin(c.yaw) * -1.44, sz = -Math.sin(c.yaw) * side + Math.cos(c.yaw) * -1.44;
    p.active = true; p.age = 0; p.life = 0.75 + Math.random() * 0.7;
    p.x = c.x + sx; p.y = c.y + 0.28 + Math.random() * 0.12; p.z = c.z + sz;
    p.vx = c.vx * 0.20 + (Math.random() - 0.5) * 2.2 - Math.sin(c.yaw) * Math.random() * 1.0;
    p.vz = c.vz * 0.20 + (Math.random() - 0.5) * 2.2 - Math.cos(c.yaw) * Math.random() * 1.0;
    p.vy = 0.5 + Math.random() * 1.0;
    p.size = 0.32 + Math.random() * 0.35; p.rot = Math.random() * TAU; p.rotV = (Math.random() - 0.5) * 1.8;
    p.shade = Math.random(); p.dust = dust ? 1 : 0;
  }

  emitDrivingParticles(dt, onRoad, shallow, speedAbs, drift, nitro) {
    let rate = 0, dust = 0;
    if (!onRoad && speedAbs > 4) { rate = clamp(speedAbs / 18, 0, 1) * (shallow ? 34 : 24); dust = 1; }
    if (drift > 0.25 && speedAbs > 8) { rate = Math.max(rate, drift * 48); dust = onRoad ? 0 : 1; }
    if ((this.input.handbrake || this.input.handbrakeTouch) && speedAbs > 6) rate = Math.max(rate, 26);
    if (!onRoad && shallow && speedAbs > 3) { rate = Math.max(rate, 40); dust = 1; }
    this.emitAcc += rate * dt;
    let guard = 0;
    while (this.emitAcc >= 1 && guard++ < 6) { this.emitAcc -= 1; this.spawnTireParticle(dust); }
  }

  updateParticles(dt) {
    let n = 0;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i]; if (!p.active) continue;
      p.age += dt; if (p.age >= p.life) { p.active = false; continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= Math.exp(-1.5 * dt); p.vz *= Math.exp(-1.5 * dt); p.vy += 0.25 * dt;
      p.rot += p.rotV * dt; p.size += dt * 0.55;
      const t = p.age / p.life, a = Math.sin(Math.min(1, t * 1.25) * Math.PI) * (1 - t * 0.35) * 0.85;
      const o = n * 8; const d = this.particleData;
      d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = p.size;
      d[o + 4] = a; d[o + 5] = p.rot; d[o + 6] = p.shade * (p.dust > 0.5 ? 1 : 0) + p.dust * 0; d[o + 7] = 0;
      // pack: alpha, rot, seed(dust flag), shade
      d[o + 6] = p.dust > 0.5 ? 1.0 : p.shade * 0.45; d[o + 7] = p.shade;
      n++;
    }
    this.particleCount = n;
  }

  updateCamera(dt) {
    const c = this.car;
    const f = [Math.sin(c.yaw), Math.cos(c.yaw)], r = [-Math.cos(c.yaw), Math.sin(c.yaw)];
    if (this.state === 'title') {
      this.orbitA = 0.57 + Math.sin(this.time * 0.075) * 0.07;
      const a = this.orbitA, dist = 8.7 + Math.sin(this.time * 0.13) * 0.22, h = 1.62 + 0.14 * Math.sin(this.time * 0.17);
      const eye = [c.x - (f[0] * Math.cos(a) + r[0] * Math.sin(a)) * dist, c.y + h, c.z - (f[1] * Math.cos(a) + r[1] * Math.sin(a)) * dist];
      const gy = groundY(eye[0], eye[2]) + 0.95; eye[1] = Math.max(eye[1], gy, 1.3);
      this.camEye = eye;
      this.camTarget = [c.x + f[0] * 0.62 - r[0] * 1.03, c.y + 0.72, c.z + f[1] * 0.62 - r[1] * 1.03];
      this.camFov = 0.68; this.camDist = dist;
      return;
    }
    if (this.state === 'finished' && this.time - this.finishedAt > 0.35) {
      const a = 0.55 + (this.time - this.finishedAt - 0.35) * 0.16, dist = 8.4;
      const eye = [c.x + (f[0] * Math.cos(a) - r[0] * Math.sin(a)) * dist, c.y + 1.55, c.z + (f[1] * Math.cos(a) - r[1] * Math.sin(a)) * dist];
      const gy = terrainY(eye[0], eye[2]) + 0.95; eye[1] = Math.max(eye[1], gy, 1.3);
      this.camEye = eye; this.camTarget = [c.x, c.y + 0.62, c.z]; this.camFov = 0.70;
      return;
    }
    let targetYaw = c.yaw;
    if (Math.abs(c.speed) > 5) { const vYaw = Math.atan2(c.vx, c.vz); targetYaw = c.yaw + angleDiff(c.yaw, vYaw) * 0.30; }
    this.camYaw = dampAngle(this.camYaw, targetYaw, 4.0, dt);
    const farMode = this.camModeCur === 1;
    this.camDist = damp(this.camDist, farMode ? 10.6 : 7.5, 3.0, dt);
    const speedK = clamp(c.speed / 88, 0, 1);
    const dist = this.camDist + speedK * 0.95 + (c.nitroActive ? 0.45 : 0);
    const sn = Math.sin(this.camYaw), cs = Math.cos(this.camYaw);
    const sx = Math.sin(this.time * 26.3) * this.shake, sy = Math.sin(this.time * 31.7 + 1.3) * this.shake;
    const ex = c.x - sn * dist + cs * sx * 0.8, ez = c.z - cs * dist - sn * sx * 0.8;
    let ey = c.y + (farMode ? 4.4 : 2.95) + speedK * 0.18 + sy * 0.8;
    ey = Math.max(ey, groundY(ex, ez) + 1.15, 1.35);
    const lx = c.x + sn * (4.3 + speedK * 2.0) + c.vx * 0.03, lz = c.z + cs * (4.3 + speedK * 2.0) + c.vz * 0.03, ly = c.y + 1.25;
    const kE = 1 - Math.exp(-11 * dt), kT = 1 - Math.exp(-14 * dt);
    this.camEye[0] += (ex - this.camEye[0]) * kE; this.camEye[1] += (ey - this.camEye[1]) * kE; this.camEye[2] += (ez - this.camEye[2]) * kE;
    this.camTarget[0] += (lx - this.camTarget[0]) * kT; this.camTarget[1] += (ly - this.camTarget[1]) * kT; this.camTarget[2] += (lz - this.camTarget[2]) * kT;
    const fovT = clamp((farMode ? 0.88 : 0.96) + speedK * 0.21 + (c.nitroActive ? 0.08 : 0) + (c.offroad ? 0.015 : 0), 0.8, 1.3);
    this.camFov = damp(this.camFov, fovT, 4.0, dt);
    this.shake = damp(this.shake, 0, 4.0, dt);
  }

  getCamera() {
    // On narrow / portrait viewports, widen the vertical FOV so the horizontal view
    // stays usable instead of cropping the car and the road to a thin slice.
    let fov = this.camFov;
    const r = this.renderer;
    const aspect = r && r.height ? r.width / r.height : 1.6;
    if (aspect < 1.25) {
      const needed = 2 * Math.atan(Math.tan(0.46) / Math.max(aspect, 0.4));
      fov = Math.max(fov, Math.min(needed, 1.55));
    }
    return { eye: this.camEye, target: this.camTarget, up: [0, 1, 0], fov };
  }

  updateRivalPose(r, dt) {
    const id = clamp(r.idx, 0, this.N - 1), i = Math.floor(id), j = Math.min(i + 1, this.N - 1), t = id - i;
    const a = this.route[i], b = this.route[j];
    const px = lerp(a.x, b.x, t), pz = lerp(a.z, b.z, t), yawT = Math.atan2(lerp(a.tx, b.tx, t), lerp(a.tz, b.tz, t));
    const rx = -Math.sin(yawT), rz = Math.cos(yawT);
    const lane = r.lane + Math.sin(r.idx * 0.085 + r.phase) * 0.36;
    const x = px + rx * lane, z = pz + rz * lane;
    r.x = x; r.z = z; r.y = groundY(x, z);
    if (dt > 0) {
      r.yaw = dampAngle(r.yaw, yawT, 7.0, dt);
      const ahead = this.route[Math.min(i + 5, this.N - 1)];
      const turn = angleDiff(yawT, Math.atan2(ahead.tx, ahead.tz));
      r.steer = damp(r.steer || 0, clamp(-turn * 2.2, -0.48, 0.48), 6, dt);
      r.spin += (r.speed / 0.365) * dt;
      r.bob = Math.sin(this.time * 11 + r.phase) * 0.005 * clamp(r.speed / 30, 0, 1);
    } else { r.yaw = yawT; r.steer = 0; r.spin = 0; r.bob = 0; }
  }

  updateRivals(dt) {
    const racing = this.state === 'racing', fin = this.state === 'finished';
    const playerIdx = racing ? nearestRouteIndex(this.car.x, this.car.z) : this.N - 1;
    for (const r of this.rivals) {
      if (r.finished) {
        r.speed = damp(r.speed, 0, 1.6, dt); r.brake = 1;
        r.idx = Math.min(this.N - 1, r.idx + r.speed * dt / this.routeDs);
        this.updateRivalPose(r, dt);
        continue;
      }
      if (!racing && !fin) { r.speed = 0; r.brake = 0; continue; }
      const i = clamp(Math.floor(r.idx), 0, this.N - 1);
      let target = this.aiProfile[i] * r.skill;
      if (racing) target *= 1 + clamp((playerIdx - r.idx) * 0.0007, -0.045, 0.06);
      // start boost fades once rolling to create a natural launch
      if (r.speed < 1.5) r.speed += 12.5 * r.skill * dt;
      if (r.speed < target) r.speed = Math.min(target, r.speed + 8.8 * r.skill * dt);
      else r.speed = Math.max(target, r.speed - 21 * dt);
      r.speed = clamp(r.speed, 0, 96);
      const nextLimit = this.aiProfile[Math.min(i + 4, this.N - 1)] * r.skill;
      r.brake = (nextLimit < r.speed - 2.0 || target < r.speed - 2.0) ? 1 : 0;
      r.idx += r.speed * dt / this.routeDs;
      if (r.idx >= this.N - 1) {
        r.idx = this.N - 1; r.finished = true;
        if (racing) r.finishTime = this.raceTime;
      }
      r.progress = r.idx;
      this.updateRivalPose(r, dt);
    }
  }

  updateRanking() {
    const pIdx = nearestRouteIndex(this.car.x, this.car.z);
    this.playerProgress = pIdx;
    let ahead = 0;
    for (const r of this.rivals) if (r.idx > pIdx) ahead++;
    this.position = 1 + ahead;
  }

  checkCheckpoints() {
    if (this.state !== 'racing') return;
    const cp = this.cps[this.cpIndex]; if (!cp) return;
    const d = Math.hypot(this.car.x - cp.x, this.car.z - cp.z);
    if (d < cp.halfW + 1.4) {
      if (this.cpIndex === this.cps.length - 1) { this.cpIndex = this.cps.length; this.finishRace(); return; }
      this.cpIndex++;
      this.audio.chime();
      this.onEvent('checkpoint', { current: this.cpIndex, total: this.cps.length - 1 });
    }
  }

  updateCountdown(dt) {
    this.countdown -= dt;
    const n = Math.max(1, Math.ceil(this.countdown - 0.0001));
    if (this.countdown > 0 && n !== this.lastCountdownNum) {
      this.lastCountdownNum = n; this.onEvent('countdown', n); this.audio.countBeep(false);
    }
    if (this.countdown <= 0) {
      this.state = 'racing'; this.raceTime = 0; this.lastCountdownNum = 0;
      this.onEvent('go'); this.audio.countBeep(true);
    }
  }

  updateAudio() {
    const c = this.car, inp = this.input;
    const canDrive = this.state === 'racing' || this.state === 'free';
    const throttle = canDrive ? clamp(Math.max(inp.up ? 1 : 0, inp.throttleTouch), 0, 1) : 0;
    this.audio.update({
      speed: c.speed, rpm: c.rpm, throttle, drift: canDrive ? c.drift : 0, offroad: canDrive ? c.offroad : 0, nitro: c.nitroActive ? 1 : 0,
      active: (canDrive || this.state === 'countdown') && !this.paused,
    });
  }

  updateHud() {
    const c = this.car, cp = this.cps[Math.min(this.cpIndex, this.cps.length - 1)];
    let mode = 'SPRINT';
    if (this.state === 'free') mode = 'FREE ROAM'; else if (this.state === 'finished') mode = 'FINISHED';
    let dist = 0;
    if (this.state === 'racing' && this.cpIndex < this.cps.length) dist = Math.hypot(c.x - cp.x, c.z - cp.z);
    this.hud = {
      speedKmh: Math.round(Math.hypot(c.vx, c.vz) * 3.6), gear: c.gear, rpm: c.rpm, nitro: c.nitro,
      timer: this.raceTime, cpIndex: this.cpIndex, cpTotal: this.cps.length, dist, position: this.position,
      totalCars: 1 + this.rivals.length, mode, offroad: c.offroad, drift: c.drift, state: this.state,
      countdown: Math.max(0, this.countdown), paused: this.paused,
    };
  }

  update(dt) {
    dt = clamp(dt, 0, 0.05);
    this.time += dt;
    if (this.paused) {
      this.audio.update({ active: false, speed: 0, rpm: 0.15, throttle: 0, drift: 0, offroad: 0, nitro: 0 });
      return;
    }
    switch (this.state) {
      case 'title':
        this.car.rpm = damp(this.car.rpm, 0.15, 3, dt);
        this.updateParticles(dt); this.updateCamera(dt);
        this.audio.update({ active: false, speed: 0, rpm: 0.15, throttle: 0, drift: 0, offroad: 0, nitro: 0 });
        break;
      case 'countdown':
        this.updatePlayer(dt); this.updateCountdown(dt); this.updateParticles(dt); this.updateCamera(dt); this.updateAudio();
        break;
      case 'racing':
        this.raceTime += dt; this.updatePlayer(dt);
        if (this.state === 'racing') { this.updateRivals(dt); this.checkCheckpoints(); }
        if (this.state === 'racing') this.updateRanking();
        this.updateParticles(dt); this.updateCamera(dt); this.updateAudio();
        break;
      case 'free':
        this.updatePlayer(dt); this.updateParticles(dt); this.updateCamera(dt); this.updateAudio();
        break;
      case 'finished':
        this.updatePlayer(dt); this.updateRivals(dt); this.updateParticles(dt); this.updateCamera(dt); this.updateAudio();
        break;
    }
    this.updateHud();
  }

  getFrame() {
    const c = this.car;
    const gate = this.state === 'racing' && this.cpIndex < this.cps.length ? this.cps[this.cpIndex] : null;
    const cars = [{
      x: c.x, y: c.y, z: c.z, yaw: c.yaw, roll: c.roll, pitch: c.pitch, bob: c.bob, steer: c.steerAngle, spin: c.spin,
      brake: c.brakeLight, paint: c.paint, isPlayer: true,
    }];
    for (const r of this.rivals) {
      cars.push({ x: r.x, y: r.y, z: r.z, yaw: r.yaw, roll: 0, pitch: 0, bob: r.bob || 0, steer: r.steer || 0, spin: r.spin || 0, brake: r.brake || 0, paint: r.paint, isPlayer: false });
    }
    return {
      time: this.time,
      cam: this.getCamera(),
      shadowFocus: [c.x + Math.sin(c.yaw) * 15, c.y + 1, c.z + Math.cos(c.yaw) * 15],
      cars,
      gate: gate ? { x: gate.x, y: gate.y, z: gate.z, heading: gate.heading, halfW: gate.halfW } : null,
      particles: { data: this.particleData, count: this.particleCount },
    };
  }
}
