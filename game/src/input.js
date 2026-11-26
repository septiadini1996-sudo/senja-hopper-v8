// input.js — every control scheme feeds ONE normalized input frame:
//   { roll: -1..1, pitch: -1..1, throttleDelta: -1..1, throttleSet: 0..1 | null }
// Keyboard pitch is HOLD-based (a held key pitches continuously). On-screen zones use
// unified Pointer Events with pointer capture, so a mouse drives them exactly like a
// finger — nothing is gated on pointerType. The scheme only chooses the source; the
// flight's throttle and state are never stored here, so switching scheme mid-flight
// preserves them (the joystick slider wakes up reading the live throttle).

export const SCHEMES = ['keyboard', 'joystick', 'touch', 'gyro'];

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.scheme = 'keyboard';
    this.keys = new Set();
    this.pointers = new Map(); // pointerId -> { zone, x, y, sx, sy }
    this.zones = []; // set per frame by the game: [{ id, x, y, w, h }]
    this.stick = { active: false, dx: 0, dy: 0 };
    this.sliderValue = null; // null until the pilot drags it: then it owns the throttle
    this.gyro = { status: 'idle', beta: 0, gamma: 0, neutralBeta: 0, neutralGamma: 0, sensitivity: 1 };
    this.onFirstGesture = null;
    this._gestured = false;
    this._bind();
  }

  _gesture() {
    if (this._gestured) return;
    this._gestured = true;
    if (this.onFirstGesture) this.onFirstGesture();
  }

  toVirtual(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * this.canvas.width,
      y: ((e.clientY - r.top) / r.height) * this.canvas.height,
    };
  }

  _bind() {
    const el = this.canvas;
    el.style.touchAction = 'none';

    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this._gesture();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    el.addEventListener('pointerdown', (e) => {
      this._gesture();
      const p = this.toVirtual(e);
      const zone = this.zones.find((z) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h);
      if (!zone) return;
      try { el.setPointerCapture(e.pointerId); } catch { /* capture is a nicety */ }
      this.pointers.set(e.pointerId, { zone: zone.id, x: p.x, y: p.y, sx: p.x, sy: p.y });
      if (zone.id === 'stick') this.stick.active = true;
    });
    el.addEventListener('pointermove', (e) => {
      const rec = this.pointers.get(e.pointerId);
      if (!rec) return;
      const p = this.toVirtual(e);
      rec.x = p.x;
      rec.y = p.y;
      if (rec.zone === 'stick') {
        this.stick.dx = clamp((p.x - rec.sx) / 55, -1, 1);
        this.stick.dy = clamp((p.y - rec.sy) / 55, -1, 1);
      }
      if (rec.zone === 'slider') {
        const z = this.zones.find((zz) => zz.id === 'slider');
        if (z) this.sliderValue = clamp(1 - (p.y - z.y) / z.h, 0, 1);
      }
    });
    const release = (e) => {
      const rec = this.pointers.get(e.pointerId);
      if (rec?.zone === 'stick') {
        this.stick.active = false;
        this.stick.dx = 0;
        this.stick.dy = 0;
      }
      this.pointers.delete(e.pointerId);
    };
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
  }

  setScheme(scheme) {
    if (!SCHEMES.includes(scheme)) return;
    this.scheme = scheme;
    this.pointers.clear();
    this.stick.active = false;
    this.stick.dx = 0;
    this.stick.dy = 0;
    this.sliderValue = null; // wakes up reading the flight's live throttle — no snap (G2)
  }

  held(zoneId) {
    for (const rec of this.pointers.values()) if (rec.zone === zoneId) return true;
    return false;
  }

  key(...codes) {
    return codes.some((c) => this.keys.has(c));
  }

  // Gyro: the permission request is the FIRST synchronous statement of the tap handler
  // that calls this — iOS refuses it any other way. Every outcome lands in gyro.status
  // as live text; nothing fails silently.
  enableGyro() {
    const DOE = globalThis.DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission === 'function') {
      DOE.requestPermission()
        .then((res) => {
          this.gyro.status = res === 'granted' ? 'live' : 'denied';
          if (res === 'granted') this._listenGyro();
        })
        .catch(() => { this.gyro.status = 'denied'; });
      this.gyro.status = 'needs-tap';
      return;
    }
    if (DOE) {
      this.gyro.status = 'live';
      this._listenGyro();
      return;
    }
    this.gyro.status = 'unsupported';
  }

  _listenGyro() {
    if (this._gyroListening) return;
    this._gyroListening = true;
    addEventListener('deviceorientation', (e) => {
      if (e.beta == null || e.gamma == null) return;
      this.gyro.beta = e.beta;
      this.gyro.gamma = e.gamma;
    });
  }

  calibrateGyro() {
    this.gyro.neutralBeta = this.gyro.beta;
    this.gyro.neutralGamma = this.gyro.gamma;
  }

  setSensitivity(name) {
    this.gyro.sensitivity = name === 'calm' ? 0.6 : name === 'hot' ? 1.6 : 1;
    this.gyro.sensitivityName = name;
  }

  frame() {
    const out = { roll: 0, pitch: 0, throttleDelta: 0, throttleSet: null };
    if (this.scheme === 'keyboard') {
      out.roll = (this.key('ArrowRight', 'KeyD') ? 1 : 0) - (this.key('ArrowLeft', 'KeyA') ? 1 : 0);
      out.pitch = (this.key('ArrowUp', 'KeyW') ? 1 : 0) - (this.key('ArrowDown', 'KeyS') ? 1 : 0);
      out.throttleDelta = (this.key('KeyE') ? 1 : 0) - (this.key('KeyQ') ? 1 : 0);
    } else if (this.scheme === 'touch' || this.scheme === 'gyro') {
      out.roll = (this.held('padR') ? 1 : 0) - (this.held('padL') ? 1 : 0);
      out.pitch = (this.held('padU') ? 1 : 0) - (this.held('padD') ? 1 : 0);
      out.throttleDelta = (this.held('thrP') ? 1 : 0) - (this.held('thrM') ? 1 : 0);
      if (this.scheme === 'gyro' && this.gyro.status === 'live') {
        const s = this.gyro.sensitivity;
        out.roll = clamp((this.gyro.gamma - this.gyro.neutralGamma) / 22 * s, -1, 1);
        out.pitch = clamp(-(this.gyro.beta - this.gyro.neutralBeta) / 22 * s, -1, 1);
      }
    } else if (this.scheme === 'joystick') {
      if (this.stick.active) {
        out.roll = this.stick.dx;
        out.pitch = -this.stick.dy;
      }
      if (this.sliderValue !== null) out.throttleSet = this.sliderValue;
      out.throttleDelta = (this.held('thrP') ? 1 : 0) - (this.held('thrM') ? 1 : 0);
    }
    return out;
  }
}
