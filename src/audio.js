// Tiny synthesized audio: engine, wind, tyre squeal, dirt rumble and UI chimes. No asset files.
export class AudioEngine {
  constructor() {
    this.ctx = null; this.ready = false; this.muted = false; this.volume = 0.55;
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = new AC();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(ctx.destination);

      // Engine: detuned saw + sub triangle through a resonant low-pass.
      this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
      this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 320; this.engFilter.Q.value = 1.2;
      this.osc1 = ctx.createOscillator(); this.osc1.type = 'sawtooth'; this.osc1.frequency.value = 60;
      this.osc1b = ctx.createOscillator(); this.osc1b.type = 'sawtooth'; this.osc1b.detune.value = 9; this.osc1b.frequency.value = 60;
      this.osc2 = ctx.createOscillator(); this.osc2.type = 'triangle'; this.osc2.frequency.value = 30;
      const o1g = ctx.createGain(); o1g.gain.value = 0.36; const o2g = ctx.createGain(); o2g.gain.value = 0.5;
      this.osc1.connect(o1g).connect(this.engFilter); this.osc1b.connect(o1g);
      this.osc2.connect(o2g).connect(this.engFilter);
      this.engFilter.connect(this.engGain).connect(this.master);
      this.osc1.start(); this.osc1b.start(); this.osc2.start();

      // shared looping noise buffer
      const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = last * 0.72 + w * 0.28; data[i] = last * 1.6; }
      const noise = (type, freq, q) => {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
        const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.value = freq; flt.Q.value = q;
        const g = ctx.createGain(); g.gain.value = 0;
        src.connect(flt).connect(g).connect(this.master); src.start(); return { src, flt, g };
      };
      this.wind = noise('bandpass', 820, 0.55);
      this.squeal = noise('bandpass', 2300, 5.5);
      this.dirt = noise('lowpass', 170, 0.8);
      this.ready = true;
    } catch (e) { this.ctx = null; this.ready = false; }
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.04); }
  setPaused(p) { if (this.engGain) this.engGain.gain.setTargetAtTime(p ? 0 : 0.05, this.ctx.currentTime, 0.08); }

  update({ speed = 0, rpm = 0.15, throttle = 0, drift = 0, offroad = 0, nitro = 0, active = true }) {
    if (!this.ready) return;
    const t = this.ctx.currentTime, sp = Math.min(1, Math.max(0, speed / 85));
    const f = 44 + rpm * 152 + nitro * 14;
    this.osc1.frequency.setTargetAtTime(f, t, 0.04);
    this.osc1b.frequency.setTargetAtTime(f * 1.006, t, 0.04);
    this.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.04);
    this.engFilter.frequency.setTargetAtTime(240 + rpm * 1250 + throttle * 520 + nitro * 500, t, 0.06);
    this.engGain.gain.setTargetAtTime(active ? 0.035 + throttle * 0.05 + rpm * 0.024 + nitro * 0.016 : 0.0, t, 0.08);
    this.wind.g.gain.setTargetAtTime(active ? sp * sp * 0.075 + nitro * 0.035 : 0, t, 0.12);
    this.wind.flt.frequency.setTargetAtTime(650 + sp * 900, t, 0.12);
    this.squeal.g.gain.setTargetAtTime(active ? drift * 0.085 * (1 - offroad * 0.6) : 0, t, 0.05);
    this.dirt.g.gain.setTargetAtTime(active ? offroad * sp * 0.075 : 0, t, 0.08);
  }

  tone(freq, dur = 0.12, type = 'sine', vol = 0.16, slide = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.03);
  }
  chime() { this.tone(880, 0.16, 'triangle', 0.13); setTimeout(() => this.tone(1320, 0.22, 'triangle', 0.11), 70); }
  countBeep(go = false) { this.tone(go ? 880 : 440, go ? 0.5 : 0.16, 'square', go ? 0.11 : 0.08); }
  thud() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(120, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    g.gain.setValueAtTime(0.24, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.25);
  }
  win() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.28, 'triangle', 0.12), i * 110)); }
}
