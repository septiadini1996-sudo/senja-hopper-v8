// flight.js — the flight model: one pure step function the game loop and the tests both
// drive. True pace (distance = speed × time, 1 kt = 0.514 m/s, no hidden multipliers).
// The named defects this version fixes live here:
//   G1 the VS gauge samples real altitude change, so it climbs, sinks and settles.
//   G2 the throttle and flight state live in the flight, never in the input scheme,
//      so switching scheme mid-flight cannot reset them.
//   G3 ringCue() always knows the next ring's altitude and line relative to the plane.
//   G4 approachTarget() gives the final 600 m a shrinking target altitude band.
//   G5 the overspeed warning sits at 86 KT, above the whole ring-cruise band, and is
//      also where control authority genuinely fades — the two systems never conflict.

import { makeRings, makeStorms, planeSpecs, SEASONS } from './world.js';

export const ROTATE_KT = 55;
export const STALL_KT = 38;
export const OVERSPEED_KT = 86;
export const APPROACH_START_M = 600;
export const CLIMB_ENVELOPE_PER_M = 0.28;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

export function formatKt(kt) {
  return String(Math.max(0, Math.round(kt)));
}

export function formatRp(n) {
  return 'Rp ' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// G4: the target altitude for the final approach — a band shrinking to the water.
export function approachTarget(distRemaining) {
  if (distRemaining >= APPROACH_START_M) return null;
  return Math.round((Math.max(0, distRemaining) / APPROACH_START_M) * 130);
}

export function approachState(distRemaining) {
  if (distRemaining >= APPROACH_START_M) return null;
  if (distRemaining > 250) return 'approach';
  if (distRemaining > 80) return 'descend';
  return 'flare';
}

export function createFlight(job, save) {
  const specs = planeSpecs(save);
  return {
    job,
    specs,
    phase: 'water', // water -> air -> done
    outcome: null, // delivered | water | taxied | missed | ditched
    throttle: 0,
    speedKt: 0,
    altFt: 0,
    vsFpm: 0,
    pitchDeg: 0,
    bankDeg: 0,
    lat: 0,
    dist: job.routeKm * 1000,
    flown: 0,
    t: 0,
    fuel: specs.fuelCapacity,
    hull: 100,
    rings: makeRings(job),
    storms: makeStorms(job),
    ringsHit: 0,
    ringsCentre: 0,
    everAirborne: false,
    enteredStorm: false,
    inStorm: false,
    approachErr: 0,
    approachSamples: 0,
    touchVs: 0,
    touchLat: 0,
    lowFuelWarned: false,
    stormWarned: false,
    stranded: 0,
  };
}

function insideStorm(f, cells) {
  return cells.some((c) => f.flown >= c.from && f.flown <= c.to && Math.abs(f.lat - c.lat) <= c.width);
}

// G3: the next ring, described relative to the plane so the HUD can guide a human onto it.
export function nextRing(f) {
  return f.rings.find((r) => !r.done) ?? null;
}

export function ringCue(f) {
  const ring = nextRing(f);
  if (!ring) return null;
  const dAlt = Math.round(ring.alt - f.altFt);
  const dLat = Math.round(ring.lat - f.lat);
  return {
    ring,
    dAlt,
    dLat,
    vertical: dAlt > 15 ? 'climb' : dAlt < -15 ? 'sink' : 'online',
    lateral: dLat > 25 ? 'right' : dLat < -25 ? 'left' : 'centred',
  };
}

function finish(f, outcome) {
  f.phase = 'done';
  f.outcome = outcome;
  return outcome === 'delivered' ? ['landed'] : [outcome];
}

export function stepFlight(f, input, dt) {
  const events = [];
  if (f.phase === 'done') return events;
  const step = Math.min(dt, 0.05);
  const specs = f.specs;
  const burn = (SEASONS[f.job.weather] ?? SEASONS.breezy).fuelBurn;
  f.t += step;

  // Throttle: a set value wins; otherwise the delta walks it. The throttle lives in the
  // flight (G2), so no input-scheme change can touch it.
  if (typeof input.throttleSet === 'number') f.throttle = clamp(input.throttleSet, 0, 1);
  else if (input.throttleDelta) f.throttle = clamp(f.throttle + input.throttleDelta * step * 0.6, 0, 1);

  // Attitude walks toward the commanded values; above the overspeed line she answers
  // more sluggishly — that is the genuine degradation the warning names (G5).
  const authority = f.speedKt > OVERSPEED_KT ? 0.65 : 1;
  const targetBank = clamp(input.roll, -1, 1) * 38 * authority;
  const targetPitch = clamp(input.pitch, -1, 1) * 16 * authority;
  f.bankDeg += (targetBank - f.bankDeg) * Math.min(1, step * 5);
  f.pitchDeg += (targetPitch - f.pitchDeg) * Math.min(1, step * 4);

  const hadFuel = f.fuel > 0;
  const power = hadFuel ? f.throttle : 0;

  const targetSpeed = power * specs.maxSpeedKt;
  const rate = f.phase === 'water' ? specs.accel * 0.55 : specs.accel;
  f.speedKt += (targetSpeed - f.speedKt) * Math.min(1, step * rate * 1.5);
  if (f.phase === 'water') f.speedKt = Math.max(0, f.speedKt - step * 1.1);
  f.speedKt = Math.max(0, f.speedKt);

  if (hadFuel) {
    f.fuel = Math.max(0, f.fuel - step * (0.14 + power * 0.5) * burn);
    if (f.fuel < specs.fuelCapacity * 0.22 && !f.lowFuelWarned) {
      f.lowFuelWarned = true;
      events.push('lowfuel');
    }
  }

  const ms = f.speedKt * 0.514; // true pace: knots to metres per second
  f.flown += ms * step;
  f.dist -= ms * step;

  // Storm state, wind push and hull wear.
  f.inStorm = insideStorm(f, f.storms);
  const gust = f.inStorm ? Math.sin(f.t * 2.3) * 9 : 0;
  if (f.inStorm) {
    f.enteredStorm = true;
    if (!f.stormWarned) {
      f.stormWarned = true;
      events.push('stormhit');
    }
    if (f.phase === 'air') {
      const wear = step * 2.0 * specs.stormArmor;
      f.hull = Math.max(0, f.hull - wear);
      if (f.hull <= 0) {
        events.push(...finish(f, 'ditched'));
        return events;
      }
    }
  }

  // Lateral drift from bank (metres per second), plus the storm gust pushing her off line.
  const latRate = f.bankDeg * 0.06 * (f.speedKt / 55) * ms * 0.065;
  f.lat = clamp(f.lat + (latRate + gust * 0.35) * step, -420, 420);

  if (f.phase === 'water') {
    f.altFt = 0;
    f.vsFpm += (0 - f.vsFpm) * Math.min(1, step * 3.5);
    if (f.speedKt >= ROTATE_KT && f.pitchDeg > 3) {
      f.phase = 'air';
      f.everAirborne = true;
      f.altFt = 2;
      events.push('liftoff');
    }
    // Stranded: out of fuel, dead in the water, short of the strip.
    if (!hadFuel && f.speedKt < 2 && f.dist > 40) {
      f.stranded += step;
      if (f.stranded > 2.5) {
        events.push(...finish(f, 'ditched'));
        return events;
      }
    } else f.stranded = 0;
  } else if (f.phase === 'air') {
    // Vertical: pitch commands a climb rate scaled by speed; below stall she sinks.
    let vsFts;
    if (f.speedKt < STALL_KT) vsFts = -9.5;
    else vsFts = (f.pitchDeg / 16) * specs.climbFts * clamp(f.speedKt / 58, 0.45, 1.1);
    const prevAlt = f.altFt;
    f.altFt = clamp(f.altFt + vsFts * step, 0, 620);
    // G1: the gauge samples the altitude change the step actually made, smoothed.
    const instFpm = step > 0 ? ((f.altFt - prevAlt) / step) * 60 : 0;
    f.vsFpm += (instFpm - f.vsFpm) * Math.min(1, step * 3.5);

    // Approach discipline: how close she rides the target band in the last 600 m.
    const target = approachTarget(f.dist);
    if (target !== null) {
      f.approachErr += Math.abs(f.altFt - target);
      f.approachSamples += 1;
    }

    if (f.altFt <= 0) {
      // Touchdown on the water.
      if (f.dist <= 320) {
        f.touchVs = f.vsFpm;
        f.touchLat = f.lat;
        events.push(...finish(f, 'delivered'));
        return events;
      }
      if (f.vsFpm < -1050 || f.hull <= 0) {
        events.push(...finish(f, 'ditched'));
        return events;
      }
      f.phase = 'water'; // an early splashdown: she can run and lift off again
      f.altFt = 0;
      events.push('splash');
    }
  }

  // Rings: crossed when the plane's distance passes theirs — altitude and line decide.
  for (const ring of f.rings) {
    if (ring.done || f.flown < ring.at) continue;
    ring.done = true;
    const altOk = Math.abs(f.altFt - ring.alt) <= 45;
    const latOk = Math.abs(f.lat - ring.lat) <= 55;
    if (altOk && latOk) {
      const centre = Math.abs(f.altFt - ring.alt) <= 15 && Math.abs(f.lat - ring.lat) <= 15;
      ring.hit = true;
      ring.centre = centre;
      f.ringsHit += 1;
      if (centre) f.ringsCentre += 1;
      events.push(centre ? 'centre' : 'ring');
    } else {
      events.push('ringmiss');
    }
  }

  // Arrival at the strip line.
  if (f.dist <= 0) {
    if (f.phase === 'air') {
      if (f.altFt <= 30) {
        f.touchVs = f.vsFpm;
        f.touchLat = f.lat;
        events.push(...finish(f, 'delivered'));
        return events;
      }
      if (f.dist < -200) {
        events.push(...finish(f, 'missed'));
        return events;
      }
    } else {
      events.push(...finish(f, f.everAirborne ? 'water' : 'taxied'));
      return events;
    }
  }
  return events;
}

const GRADES = ['S', 'A', 'B', 'C', 'D'];
export function gradeFromScore(score) {
  if (score >= 0.86) return 'S';
  if (score >= 0.7) return 'A';
  if (score >= 0.55) return 'B';
  if (score >= 0.4) return 'C';
  return 'D';
}
const GRADE_BONUS = { S: 0.4, A: 0.25, B: 0.15, C: 0.05, D: 0 };
export const HARBOUR_FEE = 25000;

// Settles a finished flight into the save and returns the receipt the UI shows.
// Mutates the save: saldo, day, island, stamps, challenges, stats — a flight that ends
// always banks what it earned before anything else can happen (quit-safe by design).
export function settleFlight(f, save, challenges) {
  const job = f.job;
  const receipt = {
    outcome: f.outcome,
    grade: null,
    bars: null,
    lines: [],
    total: 0,
    stampEarned: null,
    flightTime: f.t,
    ringsHit: f.ringsHit,
    challengeName: null,
  };
  const arrived = f.outcome === 'delivered' || f.outcome === 'water' || f.outcome === 'taxied';

  if (f.outcome === 'delivered' || f.outcome === 'water') {
    const softness = clamp01(1 - Math.abs(f.touchVs) / 950);
    const centreline = clamp01(1 - Math.abs(f.touchLat) / 130);
    const approach = f.approachSamples > 0 ? clamp01(1 - f.approachErr / f.approachSamples / 130) : 0.45;
    let grade = gradeFromScore((softness + centreline + approach) / 3);
    if (f.outcome === 'water' && GRADES.indexOf(grade) < GRADES.indexOf('C')) grade = 'C';
    receipt.grade = grade;
    receipt.bars = { softness, centreline, approach };
    receipt.lines.push({ key: 'ticket', amount: job.pay });
    if (f.ringsHit > 0) receipt.lines.push({ key: 'rings', n: f.ringsHit, amount: f.ringsHit * 15000 });
    if (f.ringsCentre > 0) receipt.lines.push({ key: 'centre', n: f.ringsCentre, amount: f.ringsCentre * 25000 });
    const bonus = Math.round(job.pay * GRADE_BONUS[grade]);
    if (bonus > 0) receipt.lines.push({ key: 'grade', grade, amount: bonus });
    // Challenges: the first time each is achieved it pays and is recorded.
    for (const ch of challenges) {
      if (save.challengesDone.includes(ch.id)) continue;
      const hit =
        (ch.id === 'ring-runner' && f.ringsHit >= 3) ||
        (ch.id === 'five-gold' && f.ringsHit >= 5) ||
        (ch.id === 'dry-wings' && !f.enteredStorm) ||
        (ch.id === 'silk' && ['S', 'A', 'B'].includes(grade)) ||
        (ch.id === 'dead-centre' && f.ringsCentre >= 1) ||
        (ch.id === 'full-chain' && save.stamps.includes(job.toName));
      if (hit) {
        save.challengesDone.push(ch.id);
        receipt.lines.push({ key: 'challenge', name: ch.name, amount: ch.bonus });
        receipt.challengeName = ch.name;
        break; // one challenge pays per flight
      }
    }
  } else if (f.outcome === 'taxied') {
    receipt.lines.push({ key: 'fee', amount: HARBOUR_FEE });
  }

  receipt.total = receipt.lines.reduce((sum, l) => sum + l.amount, 0);

  save.saldo += receipt.total;
  save.stats.flights += 1;
  save.stats.earned += Math.max(0, receipt.total);
  save.stats.rings += f.ringsHit;
  if (f.outcome === 'delivered' || f.outcome === 'water') {
    save.stats.deliveries += 1;
    const order = GRADES;
    if (!save.stats.bestGrade || order.indexOf(receipt.grade) < order.indexOf(save.stats.bestGrade)) {
      save.stats.bestGrade = receipt.grade;
    }
    if (!save.stamps.includes(job.toName)) {
      save.stamps.push(job.toName);
      receipt.stampEarned = job.toName;
    }
  }
  if (arrived) save.islandIndex = job.to;
  save.day += 1;
  receipt.newSaldo = save.saldo;
  return receipt;
}
