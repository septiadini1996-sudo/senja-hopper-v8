// logic.test.mjs — the node logic suite for Senja Hopper v8. Run: node tests/logic.test.mjs
// Drives the real flight model, world generation, save helpers, strings tables and the
// input layer (with a stub canvas) — no browser needed.

globalThis.addEventListener = globalThis.addEventListener ?? (() => {});

const { createFlight, stepFlight, settleFlight, ringCue, approachTarget, approachState, formatKt, formatRp, formatTime, gradeFromScore, HARBOUR_FEE, OVERSPEED_KT } = await import('../game/src/flight.js');
const { makeBoard, makeRings, CHALLENGES, planeSpecs } = await import('../game/src/world.js');
const { freshSave, clampSave, ISLANDS } = await import('../game/src/save.js');
const { STRINGS } = await import('../game/src/strings.js');
const { flightZones, DIAL_CLUSTER, RIBBON } = await import('../game/src/render.js');
const { Input } = await import('../game/src/input.js');
const { AudioEngine } = await import('../game/src/audio.js');

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}
const DT = 1 / 30;
function fly(f, input, seconds) {
  const events = [];
  for (let i = 0; i < seconds / DT && f.phase !== 'done'; i++) events.push(...stepFlight(f, input, DT));
  return events;
}
function jobFor(save, idx = 0) {
  return makeBoard(save, 'en')[idx];
}

// --- Formatters -------------------------------------------------------------
check('formatKt rounds to integer knots', formatKt(72.4) === '72' && formatKt(0) === '0');
check('formatRp uses Indonesian thousand dots', formatRp(516000) === 'Rp 516.000' && formatRp(25000) === 'Rp 25.000');
check('formatTime is m:ss', formatTime(74) === '1:14' && formatTime(9) === '0:09');

// --- World generation --------------------------------------------------------
{
  const save = freshSave();
  const board = makeBoard(save, 'en');
  check('board has 3 tickets', board.length === 3);
  check('first ticket flies the chain east', board[0].to === save.islandIndex + 1);
  const rings = makeRings(board[0]);
  check('ring line has 5 rings sorted by distance', rings.length === 5 && rings.every((r, i) => i === 0 || r.at > rings[i - 1].at));
  check('every ring obeys the climb envelope', rings.every((r) => r.alt <= 15 + r.at * 0.28 + 1), JSON.stringify(rings.map((r) => [r.at, r.alt])));
  check('rings stay out of the final approach', rings.every((r) => board[0].routeKm * 1000 - r.at > 600));
  const specs0 = planeSpecs(save);
  save.upgrades.engine = 3;
  check('engine upgrades raise max speed', planeSpecs(save).maxSpeedKt > specs0.maxSpeedKt);
}

// --- Takeoff, pace, determinism ----------------------------------------------
{
  const save = freshSave();
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 0, throttleDelta: 1, throttleSet: null }, 6);
  check('no liftoff without pitch', f.phase === 'water');
  fly(f, { roll: 0, pitch: 1, throttleDelta: 0, throttleSet: 1 }, 4);
  check('liftoff with speed and held pitch', f.phase === 'air' || f.everAirborne);
  const a = createFlight(jobFor(freshSave()), freshSave());
  const b = createFlight(jobFor(freshSave()), freshSave());
  const inp = { roll: 0.2, pitch: 0.6, throttleDelta: 0, throttleSet: 0.85 };
  fly(a, inp, 20);
  fly(b, inp, 20);
  check('deterministic: identical inputs give identical flights', a.altFt === b.altFt && a.flown === b.flown && a.speedKt === b.speedKt);
  check('true pace: cruise flown/time matches knots x 0.514', Math.abs(a.flown / 20 - a.speedKt * 0.514) < 6, `flown/s=${(a.flown / 20).toFixed(1)} speed=${a.speedKt.toFixed(1)}`);
}

// --- Climb authority (F1/G-series): 0 to 250 FT in the first third of a leg ---
{
  const save = freshSave();
  const job = jobFor(save);
  const f = createFlight(job, save);
  let flownAt250 = -1;
  for (let i = 0; i < 90 / DT && f.phase !== 'done'; i++) {
    stepFlight(f, { roll: 0, pitch: 1, throttleDelta: 0, throttleSet: 1 }, DT);
    if (f.altFt >= 250 && flownAt250 < 0) flownAt250 = f.flown;
  }
  check('held pitch reaches 250 FT', flownAt250 > 0, `max alt seen, flownAt250=${flownAt250}`);
  check('250 FT reached within the first third of the leg', flownAt250 > 0 && flownAt250 < (job.routeKm * 1000) / 3, `flown=${flownAt250} leg=${job.routeKm * 1000}`);
}

// --- G1: VS gauge tracks real altitude change ---------------------------------
{
  const save = freshSave();
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 1, throttleDelta: 0, throttleSet: 1 }, 5); // airborne and climbing
  check('G1 VS clearly positive in a held climb', f.vsFpm > 300, `vs=${Math.round(f.vsFpm)}`);
  fly(f, { roll: 0, pitch: 0, throttleDelta: 0, throttleSet: 0.8 }, 3);
  check('G1 VS settles toward 0 in level flight', Math.abs(f.vsFpm) < 220, `vs=${Math.round(f.vsFpm)}`);
  fly(f, { roll: 0, pitch: -1, throttleDelta: 0, throttleSet: 0.7 }, 2.5);
  check('G1 VS clearly negative in a descent', f.vsFpm < -300, `vs=${Math.round(f.vsFpm)}`);
}

// --- Airborne requirement: the water-taxi earns no delivery -------------------
{
  const save = freshSave();
  const before = save.saldo;
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 0, throttleDelta: 0, throttleSet: 0.3 }, 400);
  check('water-only run ends as taxied', f.outcome === 'taxied', `outcome=${f.outcome}`);
  const r = settleFlight(f, save, CHALLENGES);
  check('taxied pays only the harbour fee', r.total === HARBOUR_FEE && r.grade === null);
  check('taxied earns no stamp and no delivery stat', r.stampEarned === null && save.stats.deliveries === 0 && save.saldo === before + HARBOUR_FEE);
}

// --- Rings are not counted off-altitude ---------------------------------------
{
  const save = freshSave();
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 0, throttleDelta: 0, throttleSet: 0.32 }, 400);
  check('rings crossed on the water count for nothing', f.ringsHit === 0);
}

// --- Overshoot is a miss --------------------------------------------------------
{
  const save = freshSave();
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 1, throttleDelta: 0, throttleSet: 1 }, 8);
  fly(f, { roll: 0, pitch: 0.25, throttleDelta: 0, throttleSet: 1 }, 200);
  check('flying high past the strip is a miss', f.outcome === 'missed', `outcome=${f.outcome} alt=${Math.round(f.altFt)} dist=${Math.round(f.dist)}`);
  const r = settleFlight(f, save, CHALLENGES);
  check('a miss pays nothing', r.total === 0);
}

// --- The piloted delivery: guidance-driven flight threads rings and lands -----
function pilotInput(f) {
  const cue = ringCue(f);
  let pitch;
  let throttleSet = 1;
  if (f.dist < 620) {
    const target = approachTarget(Math.max(0, f.dist)) ?? 0;
    pitch = Math.max(-1, Math.min(1, (target - f.altFt) / 45));
    throttleSet = f.dist < 260 ? 0.42 : 0.62;
  } else if (cue) {
    pitch = Math.max(-1, Math.min(1, (cue.ring.alt - f.altFt) / 45));
  } else pitch = 0;
  if (f.phase === 'water') pitch = f.speedKt >= 54 ? 1 : 0;
  const roll = cue && f.dist >= 620 ? Math.max(-1, Math.min(1, (cue.ring.lat - f.lat) / 70)) : Math.max(-1, Math.min(1, (0 - f.lat) / 90));
  return { roll, pitch, throttleDelta: 0, throttleSet };
}
{
  const save = freshSave();
  const job = jobFor(save);
  const f = createFlight(job, save);
  for (let i = 0; i < 300 / DT && f.phase !== 'done'; i++) stepFlight(f, pilotInput(f), DT);
  check('piloted flight completes', f.phase === 'done', `outcome=${f.outcome}`);
  check('piloted flight threads at least 3 rings via the cue', f.ringsHit >= 3, `rings=${f.ringsHit}`);
  check('piloted flight is a graded delivery', f.outcome === 'delivered', `outcome=${f.outcome} alt=${Math.round(f.altFt)} dist=${Math.round(f.dist)}`);
  const saldoBefore = save.saldo;
  const r = settleFlight(f, save, CHALLENGES);
  check('delivery pays ticket plus ring money', r.total > job.pay && r.grade !== null, `total=${r.total} pay=${job.pay}`);
  check('delivery earns the stamp and banks the money', r.stampEarned === job.toName && save.saldo === saldoBefore + r.total);
  check('approach cue exists in the last 600 m', approachState(500) === 'approach' && approachState(200) === 'descend' && approachState(50) === 'flare' && approachState(700) === null);
}

// --- Grading monotonicity + silk = S -------------------------------------------
{
  const mk = (touchVs, touchLat, errAvg) => {
    const save = freshSave();
    const job = jobFor(save);
    const f = createFlight(job, save);
    f.phase = 'done';
    f.outcome = 'delivered';
    f.everAirborne = true;
    f.touchVs = touchVs;
    f.touchLat = touchLat;
    f.approachErr = errAvg * 60;
    f.approachSamples = 60;
    f.t = 70;
    return settleFlight(f, save, CHALLENGES);
  };
  const silk = mk(-120, 0, 6);
  const firm = mk(-450, 40, 40);
  const hard = mk(-900, 120, 120);
  check('a silk touchdown grades S', silk.grade === 'S', `grade=${silk.grade}`);
  check('grades fall monotonically with touchdown quality',
    'SABCD'.indexOf(silk.grade) <= 'SABCD'.indexOf(firm.grade) && 'SABCD'.indexOf(firm.grade) <= 'SABCD'.indexOf(hard.grade),
    `${silk.grade}/${firm.grade}/${hard.grade}`);
  check('gradeFromScore bands', gradeFromScore(0.9) === 'S' && gradeFromScore(0.75) === 'A' && gradeFromScore(0.6) === 'B' && gradeFromScore(0.45) === 'C' && gradeFromScore(0.2) === 'D');
}

// --- G5: overspeed sits above the ring-cruise band ------------------------------
check('G5 overspeed threshold is 86 KT (above cruise)', OVERSPEED_KT === 86);

// --- G2: scheme switching preserves the flight ----------------------------------
{
  const canvasStub = { style: {}, width: 1280, height: 720, addEventListener() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 96, width: 1024, height: 576 }) };
  const input = new Input(canvasStub);
  const save = freshSave();
  const f = createFlight(jobFor(save), save);
  input.setScheme('keyboard');
  input.keys.add('KeyE');
  fly(f, input.frame(), 3);
  const thrBefore = f.throttle;
  input.setScheme('joystick');
  const frame = input.frame();
  check('G2 untouched joystick slider does not snap the throttle', frame.throttleSet === null && f.throttle === thrBefore);
  input.setScheme('touch');
  check('G2 scheme switch leaves flight state alone', f.throttle === thrBefore && f.phase !== 'done');

  // 4:3 letterbox mapping: canvas displayed 1024x576 centred in a 1024x768 window.
  const p = input.toVirtual({ clientX: 512, clientY: 96 + 288 });
  check('letterbox mapping centres correctly', Math.round(p.x) === 640 && Math.round(p.y) === 360, `${p.x},${p.y}`);
}

// --- Scheme mapping equivalence at full deflection -------------------------------
{
  const canvasStub = { style: {}, width: 1280, height: 720, addEventListener() {}, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const input = new Input(canvasStub);
  input.setScheme('keyboard');
  input.keys = new Set(['ArrowRight', 'KeyW', 'KeyE']);
  const kb = input.frame();
  input.setScheme('touch');
  input.pointers.set(1, { zone: 'padR', x: 0, y: 0, sx: 0, sy: 0 });
  input.pointers.set(2, { zone: 'padU', x: 0, y: 0, sx: 0, sy: 0 });
  input.pointers.set(3, { zone: 'thrP', x: 0, y: 0, sx: 0, sy: 0 });
  const tc = input.frame();
  input.setScheme('joystick');
  input.stick.active = true;
  input.stick.dx = 1;
  input.stick.dy = -1;
  input.sliderValue = 1;
  const js = input.frame();
  input.setScheme('gyro');
  input.gyro.status = 'live';
  input.gyro.gamma = 22;
  input.gyro.beta = -22;
  const gy = input.frame();
  const full = (fr) => fr.roll === 1 && fr.pitch === 1;
  check('all four schemes agree at full deflection (roll/pitch)', full(kb) && full(tc) && full(js) && full(gy), JSON.stringify({ kb, tc, js, gy }));
  check('full throttle demand in every scheme', kb.throttleDelta === 1 && tc.throttleDelta === 1 && js.throttleSet === 1);
}

// --- Zone geometry keepouts -------------------------------------------------------
{
  const rectsOverlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const ringsReadout = { x: 14, y: 72, w: 168, h: 40 };
  for (const scheme of ['touch', 'gyro', 'joystick']) {
    const zones = flightZones(scheme);
    check(`${scheme} zones clear the dial cluster`, zones.every((z) => !rectsOverlap(z, DIAL_CLUSTER)));
    check(`${scheme} zones clear the altitude ribbon`, zones.every((z) => !rectsOverlap(z, RIBBON)));
    check(`${scheme} zones clear the RINGS readout`, zones.every((z) => !rectsOverlap(z, ringsReadout)));
  }
}

// --- Save helpers -------------------------------------------------------------------
{
  const s = freshSave();
  const c = clampSave(JSON.parse(JSON.stringify(s)));
  check('save round-trips through clamp', JSON.stringify(c) === JSON.stringify(s));
  const corrupt = clampSave({ saldo: -5, day: 'x', islandIndex: 99, upgrades: { engine: 9 }, stamps: ['Bali', 'Narnia', 'Bali'], stats: null });
  check('corrupt saves are clamped, never fatal', corrupt.saldo === 0 && corrupt.islandIndex === ISLANDS.length - 1 && corrupt.upgrades.engine === 3 && corrupt.stamps.length === 1);
  check('clampSave(null) is a fresh save', clampSave(null).saldo === freshSave().saldo);
}

// --- createFlight never touches the save (quit-persistence by construction) ---------
{
  const save = freshSave();
  const snapshot = JSON.stringify(save);
  const f = createFlight(jobFor(save), save);
  fly(f, { roll: 0, pitch: 1, throttleDelta: 0, throttleSet: 1 }, 10);
  check('an unsettled flight leaves the save untouched', JSON.stringify(save) === snapshot);
}

// --- i18n parity + spot checks ---------------------------------------------------------
{
  const enKeys = Object.keys(STRINGS.en).sort();
  const idKeys = Object.keys(STRINGS.id).sort();
  check('EN and ID tables carry identical keys', JSON.stringify(enKeys) === JSON.stringify(idKeys),
    `missing in id: ${enKeys.filter((k) => !idKeys.includes(k))}; missing in en: ${idKeys.filter((k) => !enKeys.includes(k))}`);
  check('ID spot checks', STRINGS.id.morning_board === 'PAPAN PAGI' && STRINGS.id.hangar === 'BENGKEL' && STRINGS.id.season_breezy === 'Sepoi-sepoi');
  check('EN receipt says New balance', STRINGS.en.new_balance.startsWith('New balance'));
}

// --- Audio is headless-safe --------------------------------------------------------------
{
  const a = new AudioEngine();
  let ok = true;
  try {
    a.unlock();
    a.configure({ sound: true, musicLevel: 3, sfxLevel: 4 });
    a.sfx('ring');
    a.startMusic('menu');
    a.stopMusic();
    a.startEngine();
    a.setEngine(0.8, true);
    a.stopEngine();
  } catch { ok = false; }
  check('audio engine never throws without an AudioContext', ok);
}

console.log(`\nlogic suite: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
