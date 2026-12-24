import '@fontsource/saira-condensed/600.css';
import '@fontsource/saira-condensed/700.css';
import '@fontsource/saira-condensed/800.css';
import '@fontsource/saira-condensed/900.css';
import '@fontsource/manrope/400.css';
import '@fontsource/manrope/500.css';
import '@fontsource/manrope/600.css';
import '@fontsource/manrope/700.css';
import './style.css';
import { initWorld, world, sampleHeightMap } from './world.js';
import { Renderer } from './renderer.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { clamp, formatTime } from './math.js';

const TECH = [
  ['Procedural Noise', 'Shader-built clouds, terrain, forests and ocean swell — every run is seamless.'],
  ['Normal Mapping', 'Fine detail normals break up flat paint, asphalt, rock and water without extra polygons.'],
  ['Roughness Map', 'Tyre-polished road tracks, damp shallows and dusty bodywork change how the sunset reflects.'],
  ['Ambient Occlusion', 'Baked heightfield cavities and procedural contact darkening keep every surface grounded.'],
  ['Soft Directional Shadows', 'A high-resolution sun shadow map with 16-tap PCF filtering stretches across roads, forest and town.'],
  ['Surface Scattering', 'Sunlight bleeds through palm fronds, cypress needles and soft-painted body panels.'],
  ['Planar Reflection', 'The ocean mirrors the real scene from a mirrored camera, rippled by live wave normals.'],
  ['Water Caustics', 'Animated turbulence webs dance across the shallows and sea floor through the turquoise water.'],
  ['Fresnel Rim Light', 'Grazing angles wrap the paintwork, leaves and skyline in warm sunset rim colour.'],
  ['Volumetric Fog', 'Ray-marched height fog with drifting noise adds depth and sunlit haze to the coast.'],
  ['Emissive Bloom', 'HDR sun, headlights, city windows, street lamps and race gates glow through a two-stage blur.'],
  ['ACES Filmic Tone Mapping', 'The whole frame is graded through ACES with exposure, bloom, vignette and film grain.'],
];

const $ = (id) => document.getElementById(id);
const els = {
  app: $('app'), gl: $('gl'), hud: $('hud'), title: $('title'), pause: $('pause'), results: $('results'), loading: $('loading'),
  loadingStatus: $('loadingStatus'), loadingBar: $('loadingBar'), techPanel: $('techPanel'), techList: $('techList'),
  btnTech: $('btnTech'), techClose: $('techClose'), btnStart: $('btnStart'), btnFree: $('btnFree'), bestTime: $('bestTime'),
  pauseBtn: $('pauseBtn'), soundBtn: $('soundBtn'), btnResume: $('btnResume'), btnRestartPause: $('btnRestartPause'), btnExitPause: $('btnExitPause'),
  btnAgain: $('btnAgain'), btnRoam: $('btnRoam'), resPlace: $('resPlace'), resSub: $('resSub'), resTime: $('resTime'), resTop: $('resTop'), resBest: $('resBest'),
  speedNum: $('speedNum'), gearText: $('gearText'), rpmFill: $('rpmFill'), nitroFill: $('nitroFill'), timeText: $('timeText'),
  posNow: $('posNow'), posTotal: $('posTotal'), cpText: $('cpText'), distText: $('distText'), modeText: $('modeText'),
  countdown: $('countdown'), toast: $('toast'), hint: $('hint'), minimap: $('minimap'), touchUI: $('touchUI'),
  joystick: $('joystick'), joyKnob: $('joyKnob'), btnGas: $('btnGas'), btnBrake: $('btnBrake'), btnDrift: $('btnDrift'), btnNitro: $('btnNitro'),
  titleKeys: $('titleKeys'), fpsChip: $('fpsChip'), fpsVal: $('fpsVal'),
};

let game = null, renderer = null, audio = null;
let uiState = 'loading';
let toastTimer = null, hintTimer = null, lastMapDraw = 0;
let minimapBase = null;
const touch = { joyId: null, joyRadius: 1, joyCx: 0, joyCy: 0 };

// ---------- graphics quality & FPS settings ----------
const SETTINGS_KEY = 'aurelia_settings_v1';
const QUALITY_OPTIONS = ['auto', 'performance', 'quality'];
const settings = { quality: 'auto', fps: false };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null');
  if (saved && QUALITY_OPTIONS.includes(saved.quality)) settings.quality = saved.quality;
  if (saved && typeof saved.fps === 'boolean') settings.fps = saved.fps;
} catch (e) { /* storage can be blocked */ }
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) { /* noop */ } }

function syncSettingsUI() {
  document.querySelectorAll('[data-quality]').forEach((b) => {
    const on = b.dataset.quality === settings.quality;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  document.querySelectorAll('[data-fps]').forEach((b) => {
    b.classList.toggle('active', settings.fps); b.setAttribute('aria-checked', settings.fps ? 'true' : 'false');
  });
  els.fpsChip.hidden = !settings.fps;
}

function applyQuality(mode) {
  if (!QUALITY_OPTIONS.includes(mode) || !renderer) return;
  settings.quality = mode;
  renderScale = 1; perfAcc = 0; perfFrames = 0; perfCooldown = 2.5;
  renderer.setQuality(mode);
  syncSettingsUI(); saveSettings();
}

function setFpsCounter(on) {
  settings.fps = !!on;
  fpsAcc = 0; fpsFrames = 0;
  els.fpsVal.textContent = '--'; els.fpsChip.classList.remove('low');
  syncSettingsUI(); saveSettings();
}

function wireSettings() {
  document.querySelectorAll('[data-quality]').forEach((b) => b.addEventListener('click', () => applyQuality(b.dataset.quality)));
  document.querySelectorAll('[data-fps]').forEach((b) => b.addEventListener('click', () => setFpsCounter(!settings.fps)));
  document.querySelectorAll('[data-quality], [data-fps]').forEach((b) => b.addEventListener('pointerdown', () => { if (audio) { audio.init(); audio.resume(); } }));
  syncSettingsUI();
}

function setLoading(label, pct) {
  if (els.loadingStatus) els.loadingStatus.textContent = label;
  if (els.loadingBar) els.loadingBar.style.width = `${Math.round(pct * 100)}%`;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function buildTechList() {
  els.techList.innerHTML = TECH.map(([name, desc], i) => `<li><span class="num">${String(i + 1).padStart(2, '0')}</span><div><strong>${name}</strong><em>${desc}</em></div></li>`).join('');
}

function updateBestLabel() {
  if (!game) return;
  els.bestTime.textContent = game.bestTime > 0 ? `BEST ${formatTime(game.bestTime)}` : 'BEST —';
}

function showTech(show) {
  els.techPanel.classList.toggle('is-hidden', !show);
  els.btnTech.querySelector('span').textContent = show ? '−' : '+';
}

function setUI(next) {
  uiState = next;
  els.title.classList.toggle('is-hidden', next !== 'title');
  els.pause.classList.toggle('is-hidden', next !== 'paused');
  els.results.classList.toggle('is-hidden', next !== 'results');
  els.hud.classList.toggle('is-hidden', next !== 'game');
  if (next !== 'title') showTech(false);
  if (next === 'title') { updateBestLabel(); }
  if (next === 'results') {
    const card = els.results.querySelector('.modal-card');
    card.style.animation = 'none'; void card.offsetWidth; card.style.animation = '';
  }
  if (next === 'game') { els.results.classList.add('is-hidden'); els.pause.classList.add('is-hidden'); }
}

function retriggerCountdown(text, go = false) {
  const el = els.countdown;
  el.classList.remove('show', 'go'); void el.offsetWidth;
  el.textContent = text; el.classList.add('show'); if (go) el.classList.add('go');
}

function showToast(text, ms = 1600) {
  clearTimeout(toastTimer);
  els.toast.textContent = text; els.toast.classList.add('show');
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), ms);
}

function startRaceFromUI() {
  audio.init(); audio.resume();
  showTech(false); clearInputs(); showToastOff();
  game.startRace();
}
function startFreeFromUI(keep) {
  audio.init(); audio.resume();
  showTech(false); clearInputs(); showToastOff();
  game.startFreeRoam(keep);
}
function showToastOff() { clearTimeout(toastTimer); els.toast.classList.remove('show'); }

function wireGameEvents() {
  game.onEvent = (type, data) => {
    if (type === 'state') {
      if (data === 'countdown') {
        setUI('game');
        els.hint.classList.remove('fade'); clearTimeout(hintTimer);
        hintTimer = setTimeout(() => els.hint.classList.add('fade'), 9000);
      } else if (data === 'free') {
        setUI('game'); els.hint.classList.add('fade');
        retriggerCountdown('FREE ROAM', true);
      } else if (data === 'title') {
        setUI('title'); showToastOff();
      }
    } else if (type === 'countdown') {
      retriggerCountdown(String(data), false);
    } else if (type === 'go') {
      retriggerCountdown('GO!', true);
    } else if (type === 'checkpoint') {
      showToast(`CHECKPOINT ${data.current} / ${data.total}`, 1300);
    } else if (type === 'pause') {
      setUI(data ? 'paused' : 'game');
    } else if (type === 'toast') {
      showToast(data, 1400);
    } else if (type === 'finish') {
      showResults(data);
    }
  };
}

function showResults(res) {
  const place = res.position === 1 ? '1ST PLACE' : res.position === 2 ? '2ND PLACE' : res.position === 3 ? '3RD PLACE' : '4TH PLACE';
  els.resPlace.textContent = place;
  els.resSub.textContent = res.position === 1 ? 'You owned the coast road.' : res.position === 2 ? 'So close. One clean run is all it takes.' : res.position === 3 ? 'A podium on the ridge. The coast is still yours.' : 'Shake it off. The sunset is not over yet.';
  els.resTime.textContent = formatTime(res.time);
  els.resTop.innerHTML = `${res.topSpeed} <small>KM/H</small>`;
  els.resBest.textContent = formatTime(res.best) + (res.isBest ? ' ★' : '');
  els.countdown.classList.remove('show', 'go'); showToastOff();
  setUI('results');
}

function wireButtons() {
  els.btnStart.addEventListener('click', startRaceFromUI);
  els.btnFree.addEventListener('click', () => startFreeFromUI(false));
  els.btnAgain.addEventListener('click', startRaceFromUI);
  els.btnRoam.addEventListener('click', () => startFreeFromUI(true));
  els.pauseBtn.addEventListener('click', () => { if (game && game.togglePause()) { showTech(false); } });
  els.btnResume.addEventListener('click', () => { if (game.paused) game.togglePause(); });
  els.btnRestartPause.addEventListener('click', () => { game.paused = false; startRaceFromUI(); });
  els.btnExitPause.addEventListener('click', () => { game.paused = false; clearInputs(); game.goToTitle(); });
  els.btnTech.addEventListener('click', () => showTech(els.techPanel.classList.contains('is-hidden')));
  els.techClose.addEventListener('click', () => showTech(false));
  els.soundBtn.addEventListener('click', () => {
    if (!audio) return; audio.init(); audio.resume();
    audio.setMuted(!audio.muted); els.soundBtn.classList.toggle('muted', audio.muted);
    els.soundBtn.setAttribute('aria-label', audio.muted ? 'Sound off' : 'Sound on');
  });
  for (const id of ['pauseBtn', 'soundBtn', 'btnStart', 'btnFree', 'btnAgain', 'btnRoam', 'btnResume', 'btnRestartPause', 'btnExitPause', 'btnTech', 'techClose']) {
    $(id).addEventListener('pointerdown', () => { if (audio) { audio.init(); audio.resume(); } });
  }
}

function clearInputs() {
  if (game) {
    const inp = game.input;
    inp.left = inp.right = inp.up = inp.down = inp.handbrake = inp.nitro = false;
    inp.steerAxis = 0; inp.throttleTouch = 0; inp.brakeTouch = 0; inp.nitroTouch = false; inp.handbrakeTouch = false;
  }
  touch.joyId = null;
  if (els.joyKnob) els.joyKnob.style.transform = 'translate(0px, 0px)';
  for (const id of ['btnGas', 'btnBrake', 'btnDrift', 'btnNitro']) $(id).classList.remove('pressed');
}

// ---------- keyboard ----------
const GAME_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', (e) => {
  if (!game) return;
  const c = e.code;
  if (c === 'Escape') {
    if (!els.techPanel.classList.contains('is-hidden')) { showTech(false); return; }
    if (uiState === 'game') { clearInputs(); if (game.togglePause()) showTech(false); }
    else if (uiState === 'paused') { if (game.paused) game.togglePause(); }
    return;
  }
  if (GAME_KEYS.has(c)) {
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName || '')) return;
    if (uiState === 'game' || uiState === 'paused') e.preventDefault();
    if (audio) { audio.init(); audio.resume(); }
  }
  if (e.repeat) return;
  if (uiState === 'title') {
    const onButton = e.target && e.target.closest && e.target.closest('button');
    if (c === 'Enter' && !onButton && els.techPanel.classList.contains('is-hidden')) startRaceFromUI();
    return;
  }
  if (c === 'KeyM') { els.soundBtn.click(); return; }
  if (uiState !== 'game') return;
  if (c === 'KeyR') { if (!game.paused) game.resetCar(); return; }
  if (c === 'KeyC') { if (!game.paused) game.cycleCamera(); return; }
  const inp = game.input;
  switch (c) {
    case 'KeyW': case 'ArrowUp': inp.up = true; break;
    case 'KeyS': case 'ArrowDown': inp.down = true; break;
    case 'KeyA': case 'ArrowLeft': inp.left = true; break;
    case 'KeyD': case 'ArrowRight': inp.right = true; break;
    case 'Space': inp.handbrake = true; break;
    case 'ShiftLeft': case 'ShiftRight': inp.nitro = true; break;
  }
});
window.addEventListener('keyup', (e) => {
  if (!game) return;
  const inp = game.input;
  switch (e.code) {
    case 'KeyW': case 'ArrowUp': inp.up = false; break;
    case 'KeyS': case 'ArrowDown': inp.down = false; break;
    case 'KeyA': case 'ArrowLeft': inp.left = false; break;
    case 'KeyD': case 'ArrowRight': inp.right = false; break;
    case 'Space': inp.handbrake = false; break;
    case 'ShiftLeft': case 'ShiftRight': inp.nitro = false; break;
  }
});
window.addEventListener('blur', clearInputs);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { clearInputs(); if (game && !game.paused && ['racing', 'free', 'countdown'].includes(game.state) && uiState === 'game') { game.togglePause(); showTech(false); } }
});
document.addEventListener('contextmenu', (e) => { if (e.target.closest('#app')) e.preventDefault(); });

// ---------- touch controls ----------
function enableTouchUI() {
  document.documentElement.classList.add('touch');
  els.titleKeys.textContent = 'STEER · GAS · BRAKE · DRIFT · NITRO — BUILT FOR TOUCH';
}
if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) enableTouchUI();
window.addEventListener('touchstart', () => { if (!document.documentElement.classList.contains('touch')) enableTouchUI(); }, { once: true, passive: true });

function holdButton(el, onDown, onUp) {
  let activeId = null;
  const down = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (activeId !== null) return;
    activeId = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
    el.classList.add('pressed'); if (audio) { audio.init(); audio.resume(); }
    onDown();
  };
  const up = (e) => {
    if (activeId === null) return;
    if (e && e.pointerId !== undefined && e.pointerId !== activeId) return;
    activeId = null; el.classList.remove('pressed'); onUp();
  };
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
holdButton(els.btnGas, () => { if (game) game.input.throttleTouch = 1; }, () => { if (game) game.input.throttleTouch = 0; });
holdButton(els.btnBrake, () => { if (game) game.input.brakeTouch = 1; }, () => { if (game) game.input.brakeTouch = 0; });
holdButton(els.btnDrift, () => { if (game) game.input.handbrakeTouch = true; }, () => { if (game) game.input.handbrakeTouch = false; });
holdButton(els.btnNitro, () => { if (game) game.input.nitroTouch = true; }, () => { if (game) game.input.nitroTouch = false; });

function joyStart(e) {
  if (touch.joyId !== null) return;
  e.preventDefault(); e.stopPropagation();
  touch.joyId = e.pointerId;
  const r = els.joystick.getBoundingClientRect();
  touch.joyCx = r.left + r.width / 2; touch.joyCy = r.top + r.height / 2; touch.joyRadius = Math.max(24, r.width * 0.32);
  try { els.joystick.setPointerCapture(e.pointerId); } catch (_) { /* noop */ }
  if (audio) { audio.init(); audio.resume(); }
  joyMove(e);
}
function joyMove(e) {
  if (touch.joyId === null || e.pointerId !== touch.joyId) return;
  e.preventDefault();
  let dx = e.clientX - touch.joyCx, dy = e.clientY - touch.joyCy;
  const r = touch.joyRadius;
  dx = clamp(dx, -r, r); dy = clamp(dy, -r * 0.42, r * 0.42);
  if (game) game.input.steerAxis = clamp(dx / r, -1, 1);
  els.joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}
function joyEnd(e) {
  if (touch.joyId === null || (e && e.pointerId !== undefined && e.pointerId !== touch.joyId)) return;
  touch.joyId = null; if (game) game.input.steerAxis = 0;
  els.joyKnob.style.transform = 'translate(0px, 0px)';
}
els.joystick.addEventListener('pointerdown', joyStart);
els.joystick.addEventListener('pointermove', joyMove, { passive: false });
els.joystick.addEventListener('pointerup', joyEnd);
els.joystick.addEventListener('pointercancel', joyEnd);
els.joystick.addEventListener('lostpointercapture', joyEnd);
els.joystick.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- minimap ----------
const MAP = { size: 360, half: 180, scale: 168 / 790 };
function buildMinimapBase() {
  const c = document.createElement('canvas'); c.width = MAP.size; c.height = MAP.size;
  const g = c.getContext('2d'), step = 3;
  for (let py = 0; py < MAP.size; py += step) {
    for (let px = 0; px < MAP.size; px += step) {
      const dx = (px + step / 2 - MAP.half) / MAP.scale, dz = (py + step / 2 - MAP.half) / MAP.scale;
      const h = sampleHeightMap(dx, dz);
      if (h < 0.35) continue;
      let col;
      if (h < 3.0) col = '#8a7f5b'; else if (h < 24) col = '#2d5a49'; else if (h < 55) col = '#244c43'; else if (h < 90) col = '#2a4448'; else if (h < 125) col = '#3d5057'; else col = '#69757b';
      g.fillStyle = col; g.fillRect(px, py, step + 0.6, step + 0.6);
    }
  }
  minimapBase = c;
}

function drawMinimap(now) {
  if (!minimapBase || !game) return;
  const g = els.minimap.getContext('2d'), S = MAP.size, H = MAP.half, sc = MAP.scale;
  const X = (x) => H + x * sc, Z = (z) => H + z * sc;
  g.clearRect(0, 0, S, S);
  g.save(); g.beginPath(); g.arc(H, H, H - 3, 0, Math.PI * 2); g.clip();
  const grad = g.createRadialGradient(H * 0.78, H * 0.7, 8, H, H, H);
  grad.addColorStop(0, '#143d50'); grad.addColorStop(1, '#071722');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  g.drawImage(minimapBase, 0, 0);
  g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 2; g.beginPath(); g.arc(H, H, H * 0.64, 0, Math.PI * 2); g.stroke();
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const road of world.roads) {
    const pts = road.pts;
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      for (let i = 0; i < pts.length; i += 2) { const p = pts[i]; if (i === 0) g.moveTo(X(p.x), Z(p.z)); else g.lineTo(X(p.x), Z(p.z)); }
      if (road.closed) g.closePath();
      g.strokeStyle = pass === 0 ? 'rgba(255,244,228,0.36)' : 'rgba(13,30,42,0.92)'; g.lineWidth = pass === 0 ? 6 : 2.2; g.stroke();
    }
  }
  const r = game.route;
  g.beginPath();
  for (let i = 0; i < r.length; i += 3) { const p = r[i]; if (i === 0) g.moveTo(X(p.x), Z(p.z)); else g.lineTo(X(p.x), Z(p.z)); }
  g.strokeStyle = 'rgba(255,142,70,0.92)'; g.lineWidth = 4; g.stroke();

  const cps = world.checkpoints, activeIdx = game.state === 'racing' ? game.cpIndex : -1;
  for (let i = 0; i < cps.length; i++) {
    const p = cps[i], act = i === activeIdx;
    if (game.state === 'racing' && i < activeIdx) continue;
    if (game.state === 'finished') continue;
    if (act) {
      g.beginPath(); g.arc(X(p.x), Z(p.z), 8 + 2 * Math.sin(now * 0.006), 0, Math.PI * 2); g.fillStyle = 'rgba(107,228,255,0.22)'; g.fill();
      g.beginPath(); g.arc(X(p.x), Z(p.z), 6, 0, Math.PI * 2); g.fillStyle = '#7fe9ff'; g.fill(); g.strokeStyle = 'rgba(4,18,28,0.95)'; g.lineWidth = 2.5; g.stroke();
    } else if (i === cps.length - 1) { g.fillStyle = 'rgba(255,244,228,0.88)'; g.fillRect(X(p.x) - 4, Z(p.z) - 4, 8, 8); }
    else { g.beginPath(); g.arc(X(p.x), Z(p.z), 3.2, 0, Math.PI * 2); g.fillStyle = 'rgba(255,244,228,0.55)'; g.fill(); }
  }
  for (const rv of game.rivals) {
    const col = `rgb(${Math.round(Math.sqrt(Math.max(0, rv.paint[0])) * 255)},${Math.round(Math.sqrt(rv.paint[1]) * 255)},${Math.round(Math.sqrt(rv.paint[2]) * 255)})`;
    g.beginPath(); g.arc(X(rv.x), Z(rv.z), 5.4, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.lineWidth = 2; g.strokeStyle = 'rgba(4,12,20,0.9)'; g.stroke();
  }
  const c = game.car;
  g.save(); g.translate(X(c.x), Z(c.z)); g.rotate(Math.PI - c.yaw);
  g.shadowColor = 'rgba(255,130,50,0.95)'; g.shadowBlur = 12;
  g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5.5); g.lineTo(-9, 10); g.closePath();
  g.fillStyle = '#ff8a3d'; g.fill(); g.shadowBlur = 0; g.lineWidth = 3; g.strokeStyle = '#fff6e8'; g.stroke();
  g.restore();
  g.restore();
}

// ---------- HUD ----------
function updateHud(now) {
  const h = game.hud;
  els.speedNum.textContent = String(Math.round(clamp(h.speedKmh, 0, 999))).padStart(3, '0');
  els.gearText.textContent = h.state === 'free' ? 'D' : (h.gear || 1);
  els.rpmFill.style.width = `${clamp(h.rpm * 100, 0, 100).toFixed(1)}%`;
  els.nitroFill.style.width = `${clamp(h.nitro * 100, 0, 100).toFixed(1)}%`;
  els.posNow.textContent = h.state === 'free' ? '∞' : h.position;
  els.posTotal.textContent = h.state === 'free' ? '' : `/ ${h.totalCars}`;
  els.modeText.textContent = h.mode;
  if (h.state === 'racing') {
    if (h.cpIndex >= h.cpTotal) { els.cpText.textContent = 'FINISH'; els.distText.textContent = ''; }
    else if (h.cpIndex === h.cpTotal - 1) { els.cpText.textContent = 'FINISH'; els.distText.textContent = `${Math.round(h.dist)} m`; }
    else { els.cpText.textContent = `CP ${h.cpIndex + 1} / ${h.cpTotal}`; els.distText.textContent = `${Math.round(h.dist)} m`; }
  } else if (h.state === 'free') { els.cpText.textContent = 'OPEN WORLD'; els.distText.textContent = 'NO TIMER'; }
  else if (h.state === 'countdown') { els.cpText.textContent = 'GET READY'; els.distText.textContent = 'FULL THROTTLE'; }
  else { els.cpText.textContent = 'RACE COMPLETE'; els.distText.textContent = ''; }
  if (h.state === 'free') { els.timeText.textContent = 'FREE ROAM'; els.timeText.classList.add('free'); }
  else { els.timeText.textContent = formatTime(h.timer); els.timeText.classList.remove('free'); }
}

// ---------- main loop ----------
let lastTime = 0, firstFrame = true;
let renderScale = 1, perfAcc = 0, perfFrames = 0, perfCooldown = 2;
let fpsAcc = 0, fpsFrames = 0;
function updateFps(rawDt) {
  if (!settings.fps) return;
  if (rawDt <= 0 || rawDt > 2) { fpsAcc = 0; fpsFrames = 0; return; }
  fpsAcc += rawDt; fpsFrames++;
  if (fpsAcc >= 0.45) {
    const fps = Math.round(fpsFrames / fpsAcc);
    els.fpsVal.textContent = String(fps);
    els.fpsChip.classList.toggle('low', fps < 30);
    fpsAcc = 0; fpsFrames = 0;
  }
}
function adaptQuality(rawDt) {
  if (!renderer.adaptive) { perfAcc = 0; perfFrames = 0; return; }
  if (rawDt <= 0 || rawDt > 0.25) { perfAcc = 0; perfFrames = 0; return; }
  perfAcc += rawDt; perfFrames++; perfCooldown -= rawDt;
  if (perfFrames < 30) return;
  const avg = perfAcc / perfFrames; perfAcc = 0; perfFrames = 0;
  if (perfCooldown > 0) return;
  if (avg > 1 / 38 && renderScale > 0.56) { renderScale = Math.max(0.55, renderScale - 0.15); renderer.resize(renderScale); perfCooldown = 2.5; }
  else if (avg < 1 / 57 && renderScale < 1) { renderScale = Math.min(1, renderScale + 0.1); renderer.resize(renderScale); perfCooldown = 5; }
}
function frame(now) {
  const t = now / 1000;
  const rawDt = lastTime === 0 ? 0 : Math.max(0, t - lastTime);
  lastTime = t;
  if (game && renderer) {
    updateFps(rawDt);
    adaptQuality(rawDt);
    // Sub-step long frames so physics stays stable and the clock stays real-time.
    let remaining = Math.min(0.15, rawDt);
    if (remaining <= 0) game.update(0);
    while (remaining > 0) { const step = Math.min(remaining, 1 / 30); game.update(step); remaining -= step; }
    renderer.render(game.getFrame());
    updateHud(now);
    if (now - lastMapDraw > 50) { drawMinimap(now); lastMapDraw = now; }
    if (firstFrame) {
      firstFrame = false;
      els.loading.classList.add('is-hidden');
      setUI('title');
      setTimeout(() => { if (els.loading && els.loading.parentNode) els.loading.parentNode.removeChild(els.loading); }, 1100);
    }
  }
  requestAnimationFrame(frame);
}

window.addEventListener('resize', () => { if (renderer) renderer.resize(renderer.renderScale); });

async function boot() {
  buildTechList();
  wireButtons();
  try {
    setLoading('BUILDING AURELIA', 0.04);
    await tick();
    await initWorld((label, pct) => setLoading(label, pct));
    setLoading('COMPILING SHADERS', 0.86); await tick();
    renderer = new Renderer(els.gl, world, { quality: settings.quality });
    setLoading('LIGHTING THE GRID', 0.94); await tick();
    audio = new AudioEngine();
    game = new Game(world, renderer, audio);
    window.__game = game; window.__renderer = renderer; window.__world = world; window.__audio = audio;
    wireGameEvents();
    wireSettings();
    buildMinimapBase();
    updateBestLabel();
    setLoading('READY TO DRIVE', 1.0);
    await tick();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    els.loadingStatus.textContent = 'WEBGL2 STARTUP FAILED';
    els.loadingStatus.style.color = '#ff8a6a';
    const detail = document.createElement('div');
    detail.style.cssText = 'margin-top:10px;max-width:520px;font-size:11px;line-height:1.6;color:rgba(255,244,229,.65);font-family:monospace;white-space:pre-wrap;text-align:left;';
    detail.textContent = String(err && err.message || err).slice(0, 900);
    els.loading.querySelector('.loading-inner').appendChild(detail);
  }
}
boot();
