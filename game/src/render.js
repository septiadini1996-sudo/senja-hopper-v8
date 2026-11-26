// render.js — all canvas drawing: shared UI primitives, the golden-hour flight scene
// (chase camera, parallax islands, glitter path, storm cells, rings, the seaplane) and
// the flight HUD (timer, gauges, altitude ribbon, and the G3/G4 guidance cues).
// Nothing here touches the DOM beyond the 2D context it is handed.

import { formatKt, formatRp, formatTime, approachState, approachTarget, ringCue, OVERSPEED_KT, STALL_KT } from './flight.js';
import { t } from './strings.js';

export const W = 1280;
export const H = 720;

export const INK = '#2b1c10';
export const PAPER = '#fff6e3';
export const DEEP = '#22303c';
export const GOLD = '#f5b942';
export const RED = '#d33f2e';

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function txt(ctx, str, x, y, { size = 20, color = INK, align = 'left', weight = 'bold', font = 'system-ui, sans-serif', alpha = 1 } = {}) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
  ctx.restore();
}

export function chip(ctx, x, y, w, h, fill = 'rgba(34,32,28,0.82)') {
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = fill;
  ctx.fill();
}

// A drawn button: paints itself and registers its rect so the tap handler can find it.
// Buttons fire on pointerdown (see main.js) — the first click always registers.
export function button(g, id, x, y, w, h, label, { fill = '#8a3b12', color = PAPER, size = 21, disabled = false } = {}) {
  const { ctx } = g;
  roundRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = disabled ? 'rgba(90,80,70,0.55)' : fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = disabled ? 'rgba(255,246,227,0.25)' : GOLD;
  ctx.stroke();
  txt(ctx, label, x + w / 2, y + h / 2 + 1, { size, color: disabled ? 'rgba(255,246,227,0.5)' : color, align: 'center' });
  g.buttons.push({ id, x, y, w, h, disabled });
}

export function panel(ctx, x, y, w, h, fill = 'rgba(255,246,227,0.96)') {
  roundRect(ctx, x, y, w, h, 16);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(43,28,16,0.35)';
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Flight control zones: one geometry shared by the renderer (which draws them),
// the game (which hands them to the input layer) and the tests (which assert the
// keepouts: never over the dial cluster, the RINGS readout or the altitude ribbon).
export function flightZones(scheme) {
  if (scheme === 'touch' || scheme === 'gyro') {
    return [
      { id: 'padL', x: 36, y: 556, w: 62, h: 62 },
      { id: 'padR', x: 168, y: 556, w: 62, h: 62 },
      { id: 'padU', x: 102, y: 490, w: 62, h: 62 },
      { id: 'padD', x: 102, y: 622, w: 62, h: 62 },
      { id: 'thrP', x: 1082, y: 470, w: 76, h: 76 },
      { id: 'thrM', x: 1082, y: 566, w: 76, h: 76 },
    ];
  }
  if (scheme === 'joystick') {
    return [
      { id: 'stick', x: 36, y: 470, w: 210, h: 210 },
      { id: 'slider', x: 1096, y: 440, w: 56, h: 220 },
    ];
  }
  return [];
}

export const DIAL_CLUSTER = { x: 480, y: 580, w: 320, h: 130 };
export const RIBBON = { x: 1200, y: 150, w: 44, h: 430 };

// ---------------------------------------------------------------------------
// The world backdrop. In flight the camera chases the plane; on menus the sea is calm
// (the glitter path and the wake belong to the flight scene only).
export function drawBackdrop(ctx, { flown = 0, time = 0, flightScene = false, storm = false } = {}) {
  const sky = ctx.createLinearGradient(0, 0, 0, 430);
  sky.addColorStop(0, '#ffe3a1');
  sky.addColorStop(0.55, '#ffb35c');
  sky.addColorStop(1, '#ff8a5c');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 432);

  // Sun, low over the water.
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(800, 318, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,243,196,0.35)';
  ctx.beginPath();
  ctx.arc(800, 318, 78, 0, Math.PI * 2);
  ctx.fill();

  // Clouds, drifting slowly.
  ctx.fillStyle = 'rgba(255,246,227,0.85)';
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 331 + time * (4 + i)) % (W + 260)) - 130;
    const cy = 58 + (i % 3) * 44;
    cloud(ctx, cx, cy, 46 + (i % 2) * 16);
  }

  // Far islands (slow parallax), then near islands with palms (faster).
  islandBand(ctx, flown * 0.25, 402, '#8a5a7a', 150, 0);
  islandBand(ctx, flown * 0.55, 416, '#3f7a4e', 210, 1);

  // Sea.
  const sea = ctx.createLinearGradient(0, 428, 0, H);
  sea.addColorStop(0, '#2a9db0');
  sea.addColorStop(1, '#0d5a6e');
  ctx.fillStyle = sea;
  ctx.fillRect(0, 428, W, H - 428);
  ctx.strokeStyle = 'rgba(255,255,255,0.20)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const y = 452 + i * 38;
    const off = (flown * (0.4 + i * 0.13)) % 90;
    ctx.beginPath();
    for (let x = -90 + off; x < W; x += 180) {
      ctx.moveTo(x, y);
      ctx.lineTo(x + 52, y);
    }
    ctx.stroke();
  }

  // The sun-glitter path: a dashed gold trail on the water — flight scene only.
  if (flightScene) {
    ctx.strokeStyle = 'rgba(245,185,66,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const y = 448 + i * 22;
      const wdt = 26 + i * 13;
      const wob = Math.sin(time * 1.7 + i * 1.3) * 7;
      ctx.beginPath();
      ctx.moveTo(800 - wdt / 2 + wob, y);
      ctx.lineTo(800 + wdt / 2 + wob, y);
      ctx.stroke();
    }
  }
  if (storm) {
    ctx.fillStyle = 'rgba(30,34,54,0.18)';
    ctx.fillRect(0, 0, W, H);
  }
}

function cloud(ctx, x, y, s) {
  ctx.beginPath();
  ctx.ellipse(x, y, s, s * 0.36, 0, 0, Math.PI * 2);
  ctx.ellipse(x + s * 0.5, y + 4, s * 0.66, s * 0.3, 0, 0, Math.PI * 2);
  ctx.ellipse(x - s * 0.5, y + 5, s * 0.6, s * 0.27, 0, 0, Math.PI * 2);
  ctx.fill();
}

function islandBand(ctx, offset, baseY, color, spacing, palms) {
  ctx.fillStyle = color;
  const start = -((offset % spacing) + spacing) % spacing;
  for (let x = start - spacing; x < W + spacing; x += spacing) {
    const hgt = 26 + ((Math.round((x + offset) / spacing) * 37) % 23);
    ctx.beginPath();
    ctx.ellipse(x + spacing / 2, baseY + 6, spacing * 0.52, hgt, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    if (palms) {
      palm(ctx, x + spacing * 0.36, baseY - hgt + 12, color === '#3f7a4e' ? '#2c5a38' : color);
      palm(ctx, x + spacing * 0.62, baseY - hgt + 16, color === '#3f7a4e' ? '#2c5a38' : color);
    }
  }
}

function palm(ctx, x, y, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, y + 14);
  ctx.quadraticCurveTo(x + 2, y + 4, x + 4, y - 4);
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    const a = -0.4 - i * 0.5;
    ctx.beginPath();
    ctx.moveTo(x + 4, y - 4);
    ctx.quadraticCurveTo(x + 4 + Math.cos(a) * 10, y - 4 + Math.sin(a) * 8 - 3, x + 4 + Math.cos(a) * 17, y - 2 + Math.sin(a) * 13);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// The seaplane, rear view, centred on (x, y): floats and struts, a tapered fuselage,
// tailplane, cabin, the long wing, the engine pylon with its prop blur disc — and the
// red tail fin drawn LAST, over the disc, so the silhouette always reads as a seaplane.
export function drawPlane(ctx, x, y, { bank = 0, scale = 1.15, wake = 0 } = {}) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((bank * Math.PI) / 180 * 0.35);
  ctx.scale(scale, scale);

  if (wake > 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 44, 66);
      ctx.lineTo(s * (44 + wake * 30), 66 + wake * 46);
      ctx.stroke();
    }
  }

  // Floats.
  for (const s of [-1, 1]) {
    roundRect(ctx, s * 62 - 34, 52, 68, 17, 8);
    ctx.fillStyle = '#e8e2d2';
    ctx.fill();
    ctx.fillStyle = RED;
    ctx.fillRect(s * 62 - 34, 60, 68, 5);
    // Struts.
    ctx.strokeStyle = '#5a4632';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(s * 34, 18);
    ctx.lineTo(s * 52, 54);
    ctx.moveTo(s * 12, 24);
    ctx.lineTo(s * 40, 54);
    ctx.stroke();
  }

  // Fuselage: tapered, wide at the wing and narrowing to the tail.
  const body = ctx.createLinearGradient(0, -58, 0, 52);
  body.addColorStop(0, '#f7ecd2');
  body.addColorStop(1, '#e3cf9f');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -62);
  ctx.bezierCurveTo(21, -58, 27, -18, 25, 14);
  ctx.bezierCurveTo(23, 40, 13, 52, 0, 52);
  ctx.bezierCurveTo(-13, 52, -23, 40, -25, 14);
  ctx.bezierCurveTo(-27, -18, -21, -58, 0, -62);
  ctx.fill();

  // Tailplane.
  roundRect(ctx, -34, 34, 68, 10, 5);
  ctx.fillStyle = '#e8b23a';
  ctx.fill();

  // Cabin glass.
  ctx.fillStyle = '#274b63';
  ctx.beginPath();
  ctx.ellipse(0, -34, 12.5, 16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(-4, -40, 4.5, 7, -0.4, 0, Math.PI * 2);
  ctx.fill();

  // Wing, with red tips.
  roundRect(ctx, -98, -16, 196, 15, 7);
  ctx.fillStyle = '#f3e5c3';
  ctx.fill();
  roundRect(ctx, -98, -16, 20, 15, 7);
  ctx.fillStyle = RED;
  ctx.fill();
  roundRect(ctx, 78, -16, 20, 15, 7);
  ctx.fill();

  // Engine pylon and the prop blur disc.
  roundRect(ctx, -7, -52, 14, 26, 5);
  ctx.fillStyle = '#8a3b12';
  ctx.fill();
  ctx.fillStyle = 'rgba(240,240,235,0.30)';
  ctx.beginPath();
  ctx.ellipse(0, -56, 44, 10, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, -56, 44, 10, 0, 0, Math.PI * 2);
  ctx.stroke();

  // The red tail fin, drawn last over the disc.
  ctx.fillStyle = RED;
  ctx.beginPath();
  ctx.moveTo(-8, -30);
  ctx.lineTo(0, -84);
  ctx.lineTo(9, -78);
  ctx.lineTo(8, -30);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#fff6e3';
  ctx.fillRect(-7, -58, 15, 5);

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Storm cells and rings ahead, in chase view. rel = metres ahead of the plane.
function relScale(rel) {
  return 320 / (rel + 320);
}

export function drawRingsAndStorms(ctx, f, time) {
  const horizonY = 428;
  // Storm masses: dark, at the cell's lateral band, kept off the centre of the frame.
  for (const c of f.storms) {
    const rel = (c.from + c.to) / 2 - f.flown;
    if (rel < -80 || rel > 1500) continue;
    const s = relScale(Math.max(0, rel));
    const cx = 640 + (c.lat - f.lat) * 1.15 * s + (c.lat >= 0 ? 120 : -120) * s;
    const wdt = c.width * 1.5 * s + 90;
    ctx.fillStyle = 'rgba(38,42,66,0.88)';
    ctx.beginPath();
    ctx.ellipse(cx, 128 + (1 - s) * 60, wdt, 54 * s + 20, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + wdt * 0.4, 150 + (1 - s) * 60, wdt * 0.6, 40 * s + 14, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // The destination island, growing as it nears, with its name on a clean chip.
  if (f.dist < 1600) {
    const s = relScale(Math.max(0, f.dist));
    const iw = 120 + s * 330;
    const ix = 640 + (0 - f.lat) * 0.9 * s;
    ctx.fillStyle = '#3f7a4e';
    ctx.beginPath();
    ctx.ellipse(ix, horizonY + 4, iw, 20 + s * 40, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    palm(ctx, ix - iw * 0.2, horizonY - 16 - s * 30, '#2c5a38');
    palm(ctx, ix + iw * 0.24, horizonY - 10 - s * 26, '#2c5a38');
    const label = f.job.toName.toUpperCase();
    ctx.font = 'bold 21px system-ui, sans-serif';
    const lw = ctx.measureText(label).width + 30;
    const lx = Math.min(W - lw - 90, Math.max(90, ix - lw / 2));
    chip(ctx, lx, 196, lw, 36, 'rgba(34,32,28,0.85)');
    txt(ctx, label, lx + lw / 2, 215, { size: 21, color: PAPER, align: 'center' });
  }

  // Rings: golden, swelling as they approach; the next one pulses and throws a guide beam.
  const cue = ringCue(f);
  f.rings.forEach((ring, i) => {
    if (ring.done) return;
    const rel = ring.at - f.flown;
    if (rel < -30 || rel > 1400) return;
    const s = relScale(Math.max(0, rel));
    const cx = 640 + (ring.lat - f.lat) * 1.25 * s;
    const cy = horizonY - ring.alt * 0.62 * (0.35 + s * 0.75);
    const r = 26 + s * 74;
    const isNext = cue && cue.ring === ring;
    if (isNext) {
      ctx.strokeStyle = 'rgba(245,185,66,0.30)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 10]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, horizonY + 40);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.lineWidth = isNext ? 8 + Math.sin(time * 5) * 1.6 : 6;
    ctx.strokeStyle = ring.hit ? '#7dd87d' : isNext ? '#ffd968' : 'rgba(245,185,66,0.75)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, r, r * 0.92, 0, 0, Math.PI * 2);
    ctx.stroke();
    void i;
  });
}

// ---------------------------------------------------------------------------
// The flight HUD.
function dial(ctx, x, y, r, label, value, frac, color = GOLD) {
  ctx.fillStyle = 'rgba(20,26,34,0.88)';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(255,246,227,0.5)';
  ctx.stroke();
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
    ctx.strokeStyle = 'rgba(255,246,227,0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(a) * (r - 9), y + Math.sin(a) * (r - 9));
    ctx.lineTo(x + Math.cos(a) * (r - 4), y + Math.sin(a) * (r - 4));
    ctx.stroke();
  }
  const a = Math.PI * 0.75 + Math.min(1, Math.max(0, frac)) * Math.PI * 1.5;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + Math.cos(a) * (r - 16), y + Math.sin(a) * (r - 16));
  ctx.stroke();
  txt(ctx, label, x, y - r + 17, { size: 13, color: 'rgba(255,246,227,0.75)', align: 'center' });
  txt(ctx, value, x, y + r - 16, { size: 19, color: PAPER, align: 'center' });
}

function bar(ctx, x, y, w, label, frac, color) {
  txt(ctx, label, x, y + 9, { size: 14, color: PAPER });
  roundRect(ctx, x + 52, y, w, 17, 8);
  ctx.fillStyle = 'rgba(20,26,34,0.7)';
  ctx.fill();
  roundRect(ctx, x + 52, y, Math.max(10, w * Math.min(1, frac)), 17, 8);
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawFlightHUD(g) {
  const { ctx, flight: f } = g;
  // Mission chip.
  chip(ctx, 14, 14, 470, 48);
  txt(ctx, t('deliver_to', { island: f.job.toName, km: (Math.max(0, f.dist) / 1000).toFixed(1) }), 28, 39, { size: 21, color: PAPER });
  // Timer, large and top-centre, every frame (F4/G-series carry-over).
  chip(ctx, 545, 12, 190, 56);
  txt(ctx, formatTime(f.t), 640, 41, { size: 34, color: PAPER, align: 'center' });
  chip(ctx, 592, 74, 96, 26);
  txt(ctx, `HDG ${String(Math.round(90 + f.bankDeg * 0.55)).padStart(3, '0')}°`, 640, 88, { size: 14, color: PAPER, align: 'center' });
  // Rings + resources.
  chip(ctx, 14, 72, 168, 40);
  txt(ctx, `◯ ${t('rings')} ${f.ringsHit}/${f.rings.length}`, 28, 93, { size: 19, color: PAPER });
  bar(ctx, 16, 124, 128, 'FUEL', f.fuel / f.specs.fuelCapacity, '#69c24a');
  bar(ctx, 16, 150, 128, 'HULL', f.hull / 100, '#4aa3c2');

  // G3: next-ring guidance, always on while a ring remains.
  const cue = ringCue(f);
  if (cue) {
    const vert = cue.vertical === 'climb' ? t('ring_climb', { n: Math.abs(cue.dAlt) })
      : cue.vertical === 'sink' ? t('ring_sink', { n: Math.abs(cue.dAlt) }) : t('ring_online');
    const lat = cue.lateral === 'left' ? t('ring_left', { n: Math.abs(cue.dLat) })
      : cue.lateral === 'right' ? t('ring_right', { n: Math.abs(cue.dLat) }) : t('ring_centred');
    const onLine = cue.vertical === 'online' && cue.lateral === 'centred';
    chip(ctx, 470, 112, 340, 38, onLine ? 'rgba(38,96,42,0.88)' : 'rgba(34,32,28,0.82)');
    txt(ctx, `${vert} · ${lat}`, 640, 132, { size: 19, color: onLine ? '#c9f2c9' : GOLD, align: 'center' });
  }

  // G4: approach guidance in the final 600 m.
  const aState = approachState(f.dist);
  if (aState && f.phase === 'air') {
    const target = approachTarget(f.dist);
    const label = aState === 'approach' ? t('approach', { n: target }) : aState === 'descend' ? t('descend', { n: target }) : t('flare');
    chip(ctx, 470, 156, 340, 38, 'rgba(16,74,96,0.88)');
    txt(ctx, label, 640, 176, { size: 19, color: '#bfeaf7', align: 'center' });
    // The band itself: a marker for the target altitude on the ribbon is drawn below.
  }

  // Warnings, in priority order; overspeed never contradicts the ring cue (G5).
  let warn = null;
  if (f.phase === 'air' && f.speedKt < STALL_KT && f.altFt > 30) warn = t('stall');
  else if (f.speedKt > OVERSPEED_KT) warn = t('too_fast');
  else if (f.fuel < f.specs.fuelCapacity * 0.22) warn = t('low_fuel');
  if (warn) {
    chip(ctx, 505, 200, 270, 34, 'rgba(150,40,26,0.88)');
    txt(ctx, warn, 640, 218, { size: 17, color: PAPER, align: 'center' });
  }

  // Phase cues at the start of a sortie.
  let cueText = null;
  if (f.phase === 'water' && f.throttle < 0.95) cueText = t('full_throttle');
  else if (f.phase === 'water' && f.speedKt >= 52) cueText = t('pull_up');
  if (cueText) txt(ctx, cueText, 640, 520, { size: 27, color: PAPER, align: 'center' });

  // Gauges: SPD / ALT / VS (the VS dial reads the sampled vertical speed — G1).
  dial(ctx, 545, 645, 52, 'SPD', `${formatKt(f.speedKt)} KT`, f.speedKt / 95);
  dial(ctx, 640, 645, 52, 'ALT', `${Math.round(f.altFt)} FT`, f.altFt / 620);
  const vs = Math.round(f.vsFpm);
  dial(ctx, 735, 645, 52, 'VS', `${vs > 0 ? '+' : ''}${vs}`, (f.vsFpm + 1500) / 3000, f.vsFpm < -60 ? '#e88a7a' : GOLD);

  // Altitude ribbon: the marker tracks ALT across the whole 0–600 scale.
  const rb = RIBBON;
  chip(ctx, rb.x - 6, rb.y - 34, rb.w + 12, rb.h + 62, 'rgba(20,26,34,0.72)');
  txt(ctx, String(Math.round(f.altFt)), rb.x + rb.w / 2, rb.y - 16, { size: 17, color: PAPER, align: 'center' });
  ctx.strokeStyle = 'rgba(255,246,227,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(rb.x + rb.w / 2, rb.y);
  ctx.lineTo(rb.x + rb.w / 2, rb.y + rb.h);
  ctx.stroke();
  for (let v = 0; v <= 600; v += 100) {
    const y = rb.y + rb.h - (v / 600) * rb.h;
    ctx.beginPath();
    ctx.moveTo(rb.x + rb.w / 2 - 7, y);
    ctx.lineTo(rb.x + rb.w / 2 + 7, y);
    ctx.stroke();
    txt(ctx, String(v), rb.x + rb.w / 2, y - 13, { size: 11, color: 'rgba(255,246,227,0.7)', align: 'center' });
  }
  const my = rb.y + rb.h - (Math.min(600, f.altFt) / 600) * rb.h;
  ctx.fillStyle = GOLD;
  ctx.beginPath();
  ctx.moveTo(rb.x - 4, my);
  ctx.lineTo(rb.x + 12, my - 8);
  ctx.lineTo(rb.x + 12, my + 8);
  ctx.closePath();
  ctx.fill();
  const target = approachTarget(f.dist);
  if (target !== null && f.phase === 'air') {
    const ty = rb.y + rb.h - (Math.min(600, target) / 600) * rb.h;
    ctx.fillStyle = '#7fd4ea';
    ctx.beginPath();
    ctx.moveTo(rb.x + rb.w + 4, ty);
    ctx.lineTo(rb.x + rb.w - 12, ty - 8);
    ctx.lineTo(rb.x + rb.w - 12, ty + 8);
    ctx.closePath();
    ctx.fill();
  }

  // Pause button.
  roundRect(ctx, 1172, 14, 62, 62, 12);
  ctx.fillStyle = 'rgba(34,32,28,0.82)';
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.fillRect(1194, 32, 7, 26);
  ctx.fillRect(1207, 32, 7, 26);
  g.buttons.push({ id: 'pause', x: 1172, y: 14, w: 62, h: 62, disabled: false });

  // Scheme chip.
  chip(ctx, 14, 678, 218, 30);
  txt(ctx, `${t('controls')}: ${t('scheme_' + g.input.scheme)}`, 24, 694, { size: 14, color: PAPER });

  drawTouchZones(g);
}

function drawTouchZones(g) {
  const { ctx, input } = g;
  const zones = flightZones(input.scheme);
  for (const z of zones) {
    const held = input.held(z.id);
    if (z.id === 'stick') {
      ctx.fillStyle = 'rgba(20,26,34,0.4)';
      ctx.beginPath();
      ctx.arc(z.x + z.w / 2, z.y + z.h / 2, 78, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,246,227,0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
      const kx = z.x + z.w / 2 + input.stick.dx * 46;
      const ky = z.y + z.h / 2 + input.stick.dy * 46;
      ctx.fillStyle = held || input.stick.active ? GOLD : 'rgba(255,246,227,0.85)';
      ctx.beginPath();
      ctx.arc(kx, ky, 26, 0, Math.PI * 2);
      ctx.fill();
    } else if (z.id === 'slider') {
      roundRect(ctx, z.x + 16, z.y, 24, z.h, 12);
      ctx.fillStyle = 'rgba(20,26,34,0.55)';
      ctx.fill();
      const val = input.sliderValue ?? g.flight.throttle;
      const ty = z.y + z.h - val * z.h;
      roundRect(ctx, z.x, ty - 15, 56, 30, 10);
      ctx.fillStyle = GOLD;
      ctx.fill();
      txt(ctx, 'THR', z.x + 28, z.y - 16, { size: 14, color: PAPER, align: 'center' });
    } else {
      roundRect(ctx, z.x, z.y, z.w, z.h, 12);
      ctx.fillStyle = held ? 'rgba(245,185,66,0.75)' : 'rgba(20,26,34,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,246,227,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      const cx = z.x + z.w / 2;
      const cy = z.y + z.h / 2;
      if (z.id === 'thrP' || z.id === 'thrM') {
        txt(ctx, z.id === 'thrP' ? 'THR +' : 'THR −', cx, cy + 1, { size: 17, color: PAPER, align: 'center' });
        continue;
      }
      ctx.fillStyle = PAPER;
      ctx.beginPath();
      if (z.id === 'padU') { ctx.moveTo(cx, cy - 13); ctx.lineTo(cx - 11, cy + 9); ctx.lineTo(cx + 11, cy + 9); }
      else if (z.id === 'padD') { ctx.moveTo(cx, cy + 13); ctx.lineTo(cx - 11, cy - 9); ctx.lineTo(cx + 11, cy - 9); }
      else if (z.id === 'padL') { ctx.moveTo(cx - 13, cy); ctx.lineTo(cx + 9, cy - 11); ctx.lineTo(cx + 9, cy + 11); }
      else if (z.id === 'padR') { ctx.moveTo(cx + 13, cy); ctx.lineTo(cx - 9, cy - 11); ctx.lineTo(cx - 9, cy + 11); }
      ctx.closePath();
      ctx.fill();
    }
  }
}

export { formatRp };
