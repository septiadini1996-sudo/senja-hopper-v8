// audio.js — every sound in the game is synthesized with WebAudio: no files, no network.
// The engine is defensive: if AudioContext is missing, suspended or throws, every method
// quietly does nothing, so headless browsers and locked-down devices never crash the game.

const MELODY = [0, 2, 4, 7, 9, 7, 4, 2, 0, 2, 4, 4, 2, 1, 2, -1]; // pentatonic-ish line, semitone offsets
const BASE_HZ = 392; // G4

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.engineNodes = null;
    this.musicTimer = null;
    this.musicStep = 0;
    this.mode = null;
    this.settings = { sound: true, musicLevel: 3, sfxLevel: 4 };
  }

  configure(settings) {
    this.settings = { ...this.settings, ...settings };
    if (this.master) this.master.gain.value = this.settings.sound ? 0.9 : 0;
    if (this.musicGain) this.musicGain.gain.value = (this.settings.musicLevel / 5) * 0.30;
    if (this.sfxGain) this.sfxGain.gain.value = (this.settings.sfxLevel / 5) * 0.6;
  }

  // Must be called from a user gesture at least once; safe to call any time after.
  unlock() {
    try {
      if (!this.ctx) {
        const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.connect(this.master);
        this.sfxGain = this.ctx.createGain();
        this.sfxGain.connect(this.master);
        this.configure(this.settings);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  tone({ freq = 440, dur = 0.15, type = 'sine', gain = 0.2, when = 0, slide = 0, dest = null }) {
    if (!this.ctx || !this.settings.sound) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
      g.gain.setValueAtTime(0, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(g);
      g.connect(dest ?? this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    } catch {
      // A failed note never breaks the game.
    }
  }

  noise({ dur = 0.25, gain = 0.2, freq = 800, when = 0 }) {
    if (!this.ctx || !this.settings.sound) return;
    try {
      const t0 = this.ctx.currentTime + when;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = freq;
      const g = this.ctx.createGain();
      g.gain.value = gain;
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(t0);
    } catch {
      // Quiet.
    }
  }

  sfx(name) {
    if (!this.ctx || !this.settings.sound) return;
    switch (name) {
      case 'click': this.tone({ freq: 660, dur: 0.06, type: 'triangle', gain: 0.15 }); break;
      case 'ring':
        this.tone({ freq: 1318, dur: 0.18, gain: 0.22 });
        this.tone({ freq: 1760, dur: 0.24, gain: 0.18, when: 0.07 });
        break;
      case 'centre':
        this.tone({ freq: 1046, dur: 0.16, gain: 0.2 });
        this.tone({ freq: 1318, dur: 0.16, gain: 0.2, when: 0.08 });
        this.tone({ freq: 1568, dur: 0.3, gain: 0.22, when: 0.16 });
        break;
      case 'stamp':
        this.noise({ dur: 0.12, gain: 0.4, freq: 300 });
        this.tone({ freq: 120, dur: 0.22, type: 'sine', gain: 0.5, slide: -60 });
        break;
      case 'splash': this.noise({ dur: 0.5, gain: 0.3, freq: 900 }); break;
      case 'liftoff': this.tone({ freq: 300, dur: 0.4, type: 'triangle', gain: 0.15, slide: 320 }); break;
      case 'warn': this.tone({ freq: 220, dur: 0.14, type: 'square', gain: 0.1 }); break;
      case 'success':
        [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.22, gain: 0.18, when: i * 0.09 }));
        break;
      case 'fail': this.tone({ freq: 196, dur: 0.4, type: 'triangle', gain: 0.18, slide: -70 }); break;
      default: break;
    }
  }

  // A cheerful tropical loop: a marimba-ish melody over a soft bass, scheduled a step at
  // a time. 'flight' mode plays it a touch faster and brighter than the menu mode.
  startMusic(mode) {
    this.mode = mode;
    if (!this.ctx || this.musicTimer) return;
    const stepDur = mode === 'flight' ? 0.21 : 0.26;
    this.musicTimer = setInterval(() => {
      if (!this.ctx || !this.settings.sound || this.settings.musicLevel === 0) return;
      const i = this.musicStep++;
      const note = MELODY[i % MELODY.length];
      if (note >= 0) {
        const freq = BASE_HZ * Math.pow(2, note / 12);
        this.tone({ freq, dur: 0.22, type: 'triangle', gain: 0.5, dest: this.musicGain });
      }
      if (i % 4 === 0) {
        const bass = BASE_HZ / 2 * Math.pow(2, (MELODY[(i >> 2) % MELODY.length] % 12) / 12);
        this.tone({ freq: Math.max(60, bass), dur: 0.5, type: 'sine', gain: 0.5, dest: this.musicGain });
      }
    }, stepDur * 1000);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.mode = null;
  }

  // The engine loop: a detuned saw pair through a lowpass, pitch and volume tracking the
  // throttle. Flight only — the caller starts and stops it with the flight.
  startEngine() {
    if (!this.ctx || this.engineNodes) return;
    try {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 55;
      const osc2 = this.ctx.createOscillator();
      osc2.type = 'square';
      osc2.frequency.value = 28;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 300;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      osc.start();
      osc2.start();
      this.engineNodes = { osc, osc2, filter, g };
    } catch {
      this.engineNodes = null;
    }
  }

  setEngine(throttle, running) {
    if (!this.engineNodes || !this.ctx) return;
    try {
      const t = this.ctx.currentTime;
      const on = running && this.settings.sound ? 1 : 0;
      this.engineNodes.g.gain.setTargetAtTime(on * (0.05 + throttle * 0.16), t, 0.1);
      this.engineNodes.osc.frequency.setTargetAtTime(50 + throttle * 95, t, 0.1);
      this.engineNodes.osc2.frequency.setTargetAtTime(25 + throttle * 48, t, 0.1);
      this.engineNodes.filter.frequency.setTargetAtTime(240 + throttle * 700, t, 0.1);
    } catch {
      // Quiet.
    }
  }

  stopEngine() {
    if (!this.engineNodes) return;
    try {
      this.engineNodes.osc.stop();
      this.engineNodes.osc2.stop();
    } catch {
      // Already stopped.
    }
    this.engineNodes = null;
  }
}
