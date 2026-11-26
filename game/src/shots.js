// shots.js — deterministic screenshot staging. The kit's shots.json loads the game with
// ?shot=<name> and the game builds the exact frame the screenshot shows: real renders of
// the game's own code, staged through the same model and settlement the player gets.
// English is forced for judge screenshots, whatever the saved language is.

import { createFlight, settleFlight } from './flight.js';
import { makeBoard, CHALLENGES } from './world.js';
import { freshSave } from './save.js';
import { setLanguage } from './strings.js';

export function applyShot(g, name) {
  setLanguage('en');
  g.save.language = 'en';
  g.freeze = true;

  if (name === 'board') {
    g.save.day = 3;
    g.save.islandIndex = 0;
    g.save.stamps = ['Nusa Penida'];
    g.boardKey = null;
    g.screen = 'board';
    return;
  }
  if (name === 'controls') {
    g.input.setScheme('keyboard');
    g.screen = 'controls';
    return;
  }

  const save = freshSave();
  save.day = 4;
  g.save = save;
  const job = makeBoard(save, 'en')[0];

  if (name === 'receipt') {
    const f = createFlight(job, save);
    // A flown delivery, staged through the real settlement: five rings, two dead-centre,
    // a soft on-line touchdown inside the approach band.
    f.everAirborne = true;
    f.ringsHit = 5;
    f.ringsCentre = 2;
    f.touchVs = -170;
    f.touchLat = 9;
    f.approachErr = 900;
    f.approachSamples = 60;
    f.t = 74;
    f.phase = 'done';
    f.outcome = 'delivered';
    g.lastJob = job;
    g.receipt = settleFlight(f, save, CHALLENGES);
    g.screen = 'receipt';
    return;
  }

  // Cover: mid-flight at 230 FT, two rings already threaded, the next ring hanging
  // beside the plane (never over its silhouette) and the destination in sight.
  const f = createFlight(job, save);
  f.phase = 'air';
  f.everAirborne = true;
  f.throttle = 0.82;
  f.speedKt = 72;
  f.altFt = 230;
  f.vsFpm = 40;
  f.bankDeg = 4;
  f.rings[0].done = true;
  f.rings[0].hit = true;
  f.rings[1].done = true;
  f.rings[1].hit = true;
  f.ringsHit = 2;
  const next = f.rings[2];
  f.flown = next.at - 260;
  f.dist = job.routeKm * 1000 - f.flown;
  if (f.dist > 1500) {
    // Bring the destination into the frame: stage the cover on the final approach leg.
    f.dist = 1450;
    f.flown = job.routeKm * 1000 - 1450;
    next.at = f.flown + 260;
  }
  f.lat = next.lat - 460; // the ring renders well beside the plane, never on it (G6)
  next.alt = 185; // staged below the plane (230 FT): the cue reads RING ▼ 45 FT, working
  f.fuel = f.specs.fuelCapacity * 0.62;
  f.t = 96;
  g.flight = f;
  g.lastJob = job;
  g.screen = 'flight';
}
