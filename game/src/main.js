// main.js — the game's entrypoint: boot, the frame loop, screen routing, tap handling
// and the flight lifecycle (start → step → settle → receipt). Everything the player
// sees is drawn each frame by render.js and screens.js; every button fires on
// pointerdown, so the first click always registers.

import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { loadSave, storeSave } from './save.js';
import { setLanguage } from './strings.js';
import { createFlight, stepFlight, settleFlight } from './flight.js';
import { CHALLENGES } from './world.js';
import { W, H, drawBackdrop, drawRingsAndStorms, drawPlane, drawFlightHUD, flightZones } from './render.js';
import { drawTitle, drawBoard, drawHangar, drawControls, drawChallenges, drawStats, drawSettings, drawHowto, drawPause, drawReceipt, ensureBoard, act } from './screens.js';
import { applyShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

function fitCanvas() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
addEventListener('resize', fitCanvas);
fitCanvas();

const save = loadSave();
setLanguage(save.language);

const input = new Input(canvas);
const coarsePointer = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
input.setScheme(save.scheme ?? (coarsePointer ? 'touch' : 'keyboard'));
if (input.gyro) input.setSensitivity('std');

const audio = new AudioEngine();
audio.configure(save);
input.onFirstGesture = () => {
  audio.unlock();
  audio.configure(g.save);
  if (!audio.mode) audio.startMusic(g.screen === 'flight' ? 'flight' : 'menu');
};

const g = {
  ctx,
  canvas,
  save,
  input,
  audio,
  coarsePointer,
  screen: 'title',
  returnTo: 'title',
  board: null,
  boardKey: null,
  flight: null,
  lastJob: null,
  receipt: null,
  paused: false,
  freeze: false,
  buttons: [],
  toast: null,
  time: 0,
  startFlight(job) {
    this.flight = createFlight(job, this.save);
    this.lastJob = job;
    this.screen = 'flight';
    this.paused = false;
    audio.unlock();
    audio.startEngine();
    audio.stopMusic();
    audio.startMusic('flight');
  },
};

ensureBoard(g);

// Draws the current screen once and rebuilds the button hit list. The frame loop calls
// it every frame; the tap handler calls it synchronously after every action, so a fast
// follow-up tap always hits the NEW screen's buttons, never the previous screen's.
function drawScreen() {
  g.buttons = [];
  if (g.screen === 'flight' && g.flight) {
    const f2 = g.flight;
    drawBackdrop(ctx, { flown: f2.flown, time: g.time, flightScene: true, storm: f2.inStorm });
    drawRingsAndStorms(ctx, f2, g.time);
    const onWater = f2.phase === 'water';
    const planeY = onWater ? 492 : 486 - Math.min(64, f2.altFt * 0.16) + Math.sin(g.time * 2.1) * 2.5;
    drawPlane(ctx, 640, planeY, {
      bank: f2.bankDeg,
      scale: 1.15,
      wake: onWater && f2.speedKt > 6 ? Math.min(1, f2.speedKt / 55) : 0,
    });
    drawFlightHUD(g);
    if (g.paused) drawPause(g);
  } else {
    switch (g.screen) {
      case 'title': drawTitle(g); break;
      case 'board': drawBoard(g); break;
      case 'hangar': drawHangar(g); break;
      case 'controls': drawControls(g); break;
      case 'challenges': drawChallenges(g); break;
      case 'stats': drawStats(g); break;
      case 'settings': drawSettings(g); break;
      case 'howto': drawHowto(g); break;
      case 'receipt': drawReceipt(g); break;
      default: drawTitle(g); break;
    }
  }
}

// Taps: hit-test the buttons the last frame drew, topmost last-drawn first.
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  const p = input.toVirtual(e);
  for (let i = g.buttons.length - 1; i >= 0; i--) {
    const b = g.buttons[i];
    if (!b.disabled && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) {
      act(g, b.id);
      drawScreen(); // refresh the hit list NOW — see drawScreen's note
      return;
    }
  }
});

addEventListener('keydown', (e) => {
  if (g.screen === 'flight' && g.flight && (e.code === 'Escape' || e.code === 'KeyP')) {
    g.paused = !g.paused;
    if (g.paused) audio.setEngine(0, false);
    drawScreen();
  }
});

const EVENT_SFX = {
  ring: 'ring',
  centre: 'centre',
  liftoff: 'liftoff',
  splash: 'splash',
  stormhit: 'warn',
  lowfuel: 'warn',
  landed: 'stamp',
};

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  g.time += dt;

  if (g.screen === 'flight' && g.flight) {
    const f = g.flight;
    input.zones = g.paused ? [] : flightZones(input.scheme);
    if (!g.paused && !g.freeze) {
      const events = stepFlight(f, input.frame(), dt);
      for (const ev of events) if (EVENT_SFX[ev]) audio.sfx(EVENT_SFX[ev]);
      if (f.phase === 'done') {
        g.receipt = settleFlight(f, g.save, CHALLENGES);
        storeSave(g.save);
        g.boardKey = null;
        g.flight = null;
        g.screen = 'receipt';
        audio.stopEngine();
        audio.stopMusic();
        audio.startMusic('menu');
        audio.sfx(g.receipt.outcome === 'delivered' || g.receipt.outcome === 'water' ? 'success' : 'fail');
      }
    }
    if (g.flight) audio.setEngine(g.flight.throttle, !g.paused);
  } else {
    input.zones = [];
    audio.setEngine(0, false);
  }
  drawScreen();
  requestAnimationFrame(frame);
}

// A small handle for the game's own test suites (tools/flow.test.mjs drives the real
// game through it and reads flight state back). It changes nothing for players.
globalThis.__senja = g;

// Screenshot staging (?shot=cover|receipt|board|controls) — see shots.js.
const params = new URLSearchParams(location.search);
if (params.get('shot')) applyShot(g, params.get('shot'));

requestAnimationFrame(frame);
