// flow.test.mjs — the real headless-browser event-flow suite for Senja Hopper v8.
// Run: node tools/flow.test.mjs   (needs playwright-core beside the repo, see tools-env)
// Drives the served game with real keyboard holds, mouse and CDP touch events, and reads
// flight state back through the game's __senja handle.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const pwUrl = new URL('../../tools-env/node_modules/playwright-core/index.mjs', import.meta.url);
const { chromium } = await import(pwUrl.href);
const exe = join(homedir(), '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell');

const PORT = 8123;
const BASE = `http://localhost:${PORT}`;
let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const server = spawn('node', ['serve.ts'], { cwd: repoRoot, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
process.on('exit', () => { try { server.kill(); } catch { /* already gone */ } });
for (let i = 0; i < 40; i++) {
  try { const r = await fetch(BASE); if (r.ok) break; } catch { /* not up yet */ }
  await sleep(250);
}

const browser = await chromium.launch({ executablePath: existsSync(exe) ? exe : undefined, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('  PAGE ERROR:', e.message));

async function state() {
  return page.evaluate(() => {
    const g = globalThis.__senja;
    if (!g) return { screen: 'boot' };
    const f = g.flight;
    const next = f ? f.rings.find((r) => !r.done) : null;
    return {
      screen: g.screen,
      btns: g.buttons ? g.buttons.length : 0,
      paused: g.paused,
      scheme: g.input.scheme,
      gyroStatus: g.input.gyro.status,
      saldo: g.save.saldo,
      receipt: g.receipt ? { outcome: g.receipt.outcome, grade: g.receipt.grade, total: g.receipt.total } : null,
      flight: f ? {
        throttle: f.throttle, speedKt: f.speedKt, altFt: f.altFt, vsFpm: f.vsFpm,
        dist: f.dist, flown: f.flown, lat: f.lat, phase: f.phase, outcome: f.outcome,
        ringsHit: f.ringsHit, t: f.t, fuel: f.fuel,
      } : null,
      cue: next ? { alt: next.alt, lat: next.lat } : null,
    };
  });
}
async function waitFor(fn, timeout = 30000, label = 'condition') {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await state();
    if (fn(s)) return s;
    await sleep(150);
  }
  throw new Error(`timeout waiting for ${label}`);
}
async function reset() {
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await waitFor((s) => s.screen === 'title' && s.btns > 0, 10000, 'title after reset');
}
async function startFlight() {
  await page.mouse.click(1040, 286); // MORNING BOARD
  await waitFor((s) => s.screen === 'board', 8000, 'board');
  await page.mouse.click(220, 485); // FLY THIS TICKET (first ticket)
  await waitFor((s) => s.screen === 'flight' && !!s.flight, 8000, 'flight');
}

await page.goto(BASE);
await waitFor((s) => s.screen === 'title' && s.btns > 0, 10000, 'title');

// --- 1. Navigation + scheme selection persists --------------------------------
await page.mouse.click(1040, 286);
await waitFor((s) => s.screen === 'board', 8000, 'board screen');
check('title -> MORNING BOARD navigates', true);
await page.mouse.click(90, 43);
await waitFor((s) => s.screen === 'title', 8000, 'title again');
await page.mouse.click(1040, 400); // CONTROLS (5th item: y=148+4*57+24)
await waitFor((s) => s.screen === 'controls', 8000, 'controls screen');
await page.mouse.click(794, 564); // TOUCH card USE THIS
{
  const s = await state();
  check('CONTROLS -> TOUCH -> scheme persists', s.scheme === 'touch', `scheme=${s.scheme}`);
}
await page.mouse.click(90, 43);
await waitFor((s) => s.screen === 'title', 8000, 'title after controls');

// --- 2. Rapid scheme taps commit the last tap ----------------------------------
await page.mouse.click(1040, 400);
await waitFor((s) => s.screen === 'controls', 8000, 'controls again');
await page.mouse.click(178, 564); // KEYBOARD use this
await page.mouse.click(486, 564); // JOYSTICK use this, immediately after
await sleep(250);
{
  const s = await state();
  check('rapid scheme taps commit the last tap', s.scheme === 'joystick', `scheme=${s.scheme}`);
}

// --- 3. Gyro tap reaches a spoken status ---------------------------------------
await page.mouse.click(1102, 435); // TAP TO ENABLE MOTION on the gyro card
await sleep(600);
{
  const s = await state();
  check('gyro tap settles to a spoken status (never silent)', s.gyroStatus !== 'idle', `status=${s.gyroStatus}`);
}
await page.mouse.click(90, 43);
await waitFor((s) => s.screen === 'title', 8000, 'title after gyro');

// --- 4. The human-style flight: held keys, guidance cue, rings, graded landing --
await reset();
await startFlight();
const pressed = new Set();
async function setKey(code, on) {
  if (on && !pressed.has(code)) { pressed.add(code); await page.keyboard.down(code); }
  if (!on && pressed.has(code)) { pressed.delete(code); await page.keyboard.up(code); }
}
let maxVs = -1e9;
let minVs = 1e9;
{
  const t0 = Date.now();
  while (Date.now() - t0 < 150000) {
    const s = await state();
    if (s.screen === 'receipt') break;
    if (!s.flight) { await sleep(150); continue; }
    const f = s.flight;
    maxVs = Math.max(maxVs, f.vsFpm);
    minVs = Math.min(minVs, f.vsFpm);
    let up = false, down = false, left = false, right = false, thrUp = false, thrDn = false;
    if (f.phase === 'water') {
      thrUp = f.throttle < 0.99;
      up = f.speedKt >= 53;
    } else if (f.dist < 620) {
      const target = Math.max(0, (Math.max(0, f.dist) / 600) * 130);
      if (f.altFt < target - 12) up = true; else if (f.altFt > target + 18) down = true;
      const ts = f.dist < 260 ? 45 : 58;
      thrUp = f.speedKt < ts - 3;
      thrDn = f.speedKt > ts + 5;
      if (f.lat > 25) left = true; else if (f.lat < -25) right = true;
    } else if (s.cue) {
      if (f.altFt < s.cue.alt - 14) up = true; else if (f.altFt > s.cue.alt + 20) down = true;
      if (f.lat < s.cue.lat - 22) right = true; else if (f.lat > s.cue.lat + 22) left = true;
      thrUp = f.throttle < 0.99;
    } else thrUp = f.throttle < 0.9;
    await setKey('ArrowUp', up);
    await setKey('ArrowDown', down);
    await setKey('ArrowLeft', left);
    await setKey('ArrowRight', right);
    await setKey('KeyE', thrUp);
    await setKey('KeyQ', thrDn);
    await sleep(120);
  }
  for (const c of [...pressed]) await page.keyboard.up(c);
  const s = await state();
  check('G3/G4 the flight ends in a graded landing, not a miss', s.receipt?.outcome === 'delivered', `receipt=${JSON.stringify(s.receipt)}`);
  check('G1 VS gauge swung positive in the climb', maxVs > 300, `maxVs=${Math.round(maxVs)}`);
  check('G1 VS gauge swung negative in the descent', minVs < -200, `minVs=${Math.round(minVs)}`);
  // Ring count lives on the settled stats now.
  const rings = await page.evaluate(() => globalThis.__senja.save.stats.rings);
  check('G3 at least 2 rings banked across the flight', rings >= 2, `rings=${rings}`);
}

// --- 5. Water-taxi refusal -------------------------------------------------------
await page.mouse.click(890, 648); // receipt -> TITLE
await waitFor((s) => s.screen === 'title', 8000, 'title after delivery');
await startFlight();
await page.evaluate(() => { globalThis.__senja.flight.throttle = 0.3; globalThis.__senja.flight.dist = 500; });
{
  const s = await waitFor((x) => x.screen === 'receipt', 90000, 'taxi receipt');
  check('water-taxi ends TAXIED with only the harbour fee', s.receipt?.outcome === 'taxied' && s.receipt?.total === 25000, JSON.stringify(s.receipt));
}

// --- 6. First click on receipt buttons, three receipts in a row -------------------
await page.mouse.click(640, 648); // rc-hangar (one click)
{
  const s = await state();
  check('first click: receipt -> HANGAR', s.screen === 'hangar', `screen=${s.screen}`);
}
await page.mouse.click(90, 43); // BACK
await waitFor((s) => s.screen === 'title', 8000, 'title');
await startFlight();
await page.evaluate(() => { globalThis.__senja.flight.throttle = 0.3; globalThis.__senja.flight.dist = 400; });
await waitFor((x) => x.screen === 'receipt', 90000, 'taxi receipt 2');
await page.mouse.click(390, 648); // rc-board (one click)
{
  const s = await state();
  check('first click: receipt -> MORNING BOARD', s.screen === 'board', `screen=${s.screen}`);
}
await page.mouse.click(220, 485); // fly again from the board
await waitFor((s) => s.screen === 'flight', 8000, 'flight 3');
await page.evaluate(() => { globalThis.__senja.flight.throttle = 0.3; globalThis.__senja.flight.dist = 400; });
await waitFor((x) => x.screen === 'receipt', 90000, 'taxi receipt 3');
await page.mouse.click(890, 648); // rc-title (one click)
{
  const s = await state();
  check('first click: receipt -> TITLE', s.screen === 'title', `screen=${s.screen}`);
}

// --- 7. Pause-freeze ---------------------------------------------------------------
await startFlight();
await page.keyboard.down('KeyE');
await page.keyboard.down('ArrowUp');
await sleep(4200);
await page.keyboard.up('ArrowUp');
await page.keyboard.up('KeyE');
const before = await state();
await page.mouse.click(1203, 45); // PAUSE
await waitFor((s) => s.paused, 5000, 'paused');
await page.mouse.click(640, 380); // pause -> CONTROLS
await waitFor((s) => s.screen === 'controls', 8000, 'pause controls');
await sleep(10500);
await page.mouse.click(90, 43); // BACK -> pause
await waitFor((s) => s.screen === 'flight' && s.paused, 8000, 'back at pause');
const during = await state();
check('pause-freeze: timer identical after 10 s in pause submenus', Math.abs(during.flight.t - before.flight.t) < 0.05, `t ${before.flight.t} -> ${during.flight.t}`);
check('pause-freeze: speed identical', Math.abs(during.flight.speedKt - before.flight.speedKt) < 0.01, `spd ${before.flight.speedKt} -> ${during.flight.speedKt}`);

// --- 8. G2: scheme switch mid-flight preserves throttle ------------------------------
const thrAtPause = during.flight.throttle;
await page.mouse.click(640, 380); // pause -> CONTROLS (already there? we are at pause)
await waitFor((s) => s.screen === 'controls', 8000, 'controls for switch').catch(async () => {
  // If the click above landed on RESUME instead, reopen pause controls.
  await page.mouse.click(1203, 45);
  await page.mouse.click(640, 380);
  await waitFor((s) => s.screen === 'controls', 8000, 'controls for switch (retry)');
});
await page.mouse.click(486, 564); // JOYSTICK use this
await page.mouse.click(90, 43); // BACK -> pause
await waitFor((s) => s.screen === 'flight' && s.paused, 8000, 'pause after switch');
await page.mouse.click(640, 312); // RESUME
await waitFor((s) => s.screen === 'flight' && !s.paused, 8000, 'resumed');
await sleep(600);
{
  const s = await state();
  check('G2 throttle preserved across a mid-flight scheme switch', Math.abs(s.flight.throttle - thrAtPause) < 0.02, `thr ${thrAtPause} -> ${s.flight.throttle}`);
  check('G2 scheme is now joystick', s.scheme === 'joystick', `scheme=${s.scheme}`);
}

// --- 9. Ditch -> hangar -> BACK reaches title -----------------------------------------
await page.evaluate(() => { const f = globalThis.__senja.flight; if (f) { f.throttle = 0; } });
await page.mouse.click(1203, 45); // pause
await page.mouse.click(640, 448); // QUIT TO TITLE
await waitFor((s) => s.screen === 'title', 8000, 'title after quit');
await startFlight();
await page.evaluate(() => { globalThis.__senja.flight.fuel = 0; globalThis.__senja.flight.throttle = 0; });
await waitFor((s) => s.screen === 'receipt' && s.receipt?.outcome === 'ditched', 30000, 'ditched receipt');
await page.mouse.click(640, 648); // rc-hangar
await waitFor((s) => s.screen === 'hangar', 8000, 'hangar after ditch');
await page.mouse.click(90, 43);
{
  const s = await state();
  check('ditch -> receipt -> hangar -> BACK reaches a clean title', s.screen === 'title', `screen=${s.screen}`);
}

// --- 10. Mouse-only TOUCH climb (with speed) --------------------------------------------
await page.evaluate(() => globalThis.__senja.input.setScheme('touch'));
await startFlight();
await page.mouse.move(1120, 508);
await page.mouse.down();
await sleep(2300); // THR+ held: throttle to full
await page.mouse.up();
await waitFor((s) => s.flight && s.flight.speedKt > 56, 20000, 'rotate speed on mouse touch');
await page.mouse.move(133, 521);
await page.mouse.down();
await sleep(3200); // CLIMB pad held with the mouse
await page.mouse.up();
{
  const s = await state();
  check('mouse-only TOUCH: holding CLIMB with speed climbs', s.flight.altFt > 25, `alt=${Math.round(s.flight?.altFt ?? -1)}`);
}

// --- 11. Multi-touch simultaneous zones + pointercancel ----------------------------------
await page.evaluate(() => { globalThis.__senja.input.setScheme('touch'); });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 1120, y: 508, id: 1 }, { x: 133, y: 521, id: 2 }] });
await sleep(1600);
{
  const s = await state();
  const held = await page.evaluate(() => globalThis.__senja.input.held('thrP') && globalThis.__senja.input.held('padU'));
  check('multi-touch: THR+ and pad held simultaneously', held && s.flight.throttle > 0.3, `thr=${s.flight?.throttle}`);
}
await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
await sleep(200);
{
  const heldAfter = await page.evaluate(() => globalThis.__senja.input.held('padU'));
  check('pointercancel frees the pad', heldAfter === false);
}

// --- 12. Mouse-only JOYSTICK slider flight -------------------------------------------------
await page.evaluate(() => globalThis.__senja.input.setScheme('joystick'));
await page.mouse.click(1203, 45); // pause current flight
await page.mouse.click(640, 448); // quit
await waitFor((s) => s.screen === 'title', 8000, 'title for joystick');
await startFlight();
await page.mouse.move(1124, 655);
await page.mouse.down();
await page.mouse.move(1124, 460, { steps: 12 });
await page.mouse.up();
await sleep(600);
{
  const s = await state();
  check('mouse drags the JOYSTICK throttle slider', s.flight.throttle > 0.7, `thr=${s.flight?.throttle}`);
}
await waitFor((s) => s.flight && s.flight.speedKt > 56, 20000, 'joystick rotate speed');
await page.mouse.move(141, 575);
await page.mouse.down();
await page.mouse.move(141, 512, { steps: 6 });
await sleep(2800);
await page.mouse.up();
{
  const s = await state();
  check('mouse-only JOYSTICK: stick drag lifts her off', s.flight.phase === 'air' && s.flight.altFt > 10, `phase=${s.flight?.phase} alt=${Math.round(s.flight?.altFt ?? -1)}`);
}

// --- 13. 4:3 letterbox BACK tap --------------------------------------------------------------
await page.setViewportSize({ width: 1024, height: 768 });
await page.waitForFunction(() => {
  const r = document.getElementById('game').getBoundingClientRect();
  return Math.round(r.width) === 1024 && Math.round(r.height) === 576;
}, null, { timeout: 8000 });
await page.mouse.click(1203 * (1024 / 1280), 45 * (576 / 720) + 96); // pause (letterboxed coords)
await sleep(300);
await page.mouse.click(640 * (1024 / 1280), 448 * (576 / 720) + 96); // quit to title
await waitFor((s) => s.screen === 'title', 8000, 'title in 4:3');
await page.mouse.click(1040 * (1024 / 1280), 286 * (576 / 720) + 96); // MORNING BOARD
await waitFor((s) => s.screen === 'board', 8000, 'board in 4:3');
await page.mouse.click(90 * (1024 / 1280), 43 * (576 / 720) + 96); // BACK through the letterbox
{
  const s = await state();
  check('4:3 letterbox: BACK tap lands exactly', s.screen === 'title', `screen=${s.screen}`);
}
await page.setViewportSize({ width: 1280, height: 720 });

// --- 14. G6 cover composition ------------------------------------------------------------------
await page.goto(`${BASE}/?shot=cover`);
await waitFor((s) => s.screen === 'flight' && !!s.flight, 10000, 'cover staging');
{
  const geo = await page.evaluate(() => {
    const f = globalThis.__senja.flight;
    const ring = f.rings.find((r) => !r.done);
    const rel = ring.at - f.flown;
    const s = 320 / (rel + 320);
    const cx = 640 + (ring.lat - f.lat) * 1.25 * s;
    const r = 26 + s * 74;
    return { ringLeft: cx - r, planeRight: 640 + 113, dist: f.dist, rel };
  });
  check('G6 next ring hangs beside the plane, clear of its silhouette', geo.ringLeft > geo.planeRight, JSON.stringify(geo));
  check('G6 destination is in frame on the cover', geo.dist < 1600, `dist=${Math.round(geo.dist)}`);
}

await browser.close();
server.kill();
console.log(`\nflow suite: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
