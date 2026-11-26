// world.js — the archipelago's standing content: the island chain, the customers who
// wait on each dock, the weather the season deals, the hangar's price list and the
// harbour master's challenges. Job boards and ring lines are generated per day from a
// seed so they are stable, and ring altitudes obey the climb envelope (see flight.js).

import { makeRng, rngInt, rngPick, rngRange } from './rng.js';
import { ISLANDS } from './save.js';

export { ISLANDS };

export const CUSTOMERS = [
  { name: 'Ibu Maya', cargo: { en: 'frangipani cuttings for the garden club', id: 'stek kamboja untuk klub taman' } },
  { name: 'Pak Made', cargo: { en: 'a carburettor for the harbour launch', id: 'karburator untuk kapal pelabuhan' } },
  { name: 'Ibu Ratna', cargo: { en: 'schoolbooks for the island class', id: 'buku pelajaran untuk kelas pulau' } },
  { name: 'Bli Wayan', cargo: { en: 'propeller bolts for the harbour ferry', id: 'baut baling-baling untuk feri pelabuhan' } },
  { name: 'Pak Dominggus', cargo: { en: 'radio batteries for the lighthouse keeper', id: 'baterai radio untuk penjaga mercusuar' } },
  { name: 'Ibu Yosepha', cargo: { en: 'nutmeg seedlings for the growers\u2019 cooperative', id: 'bibit pala untuk koperasi petani' } },
  { name: 'Pak Bram', cargo: { en: 'film reels for the harbour cinema night', id: 'gulungan film untuk malam bioskop pelabuhan' } },
  { name: 'Ibu Sari', cargo: { en: 'medicine for the clinic, marked urgent', id: 'obat untuk klinik, bertanda darurat' } },
  { name: 'Pak Haji Umar', cargo: { en: 'netting twine for the fishing fleet', id: 'tali jaring untuk armada nelayan' } },
  { name: 'Ibu Lestari', cargo: { en: 'a wedding dress, folded with great care', id: 'gaun pengantin, dilipat dengan sangat hati-hati' } },
];

export const SEASONS = {
  calm: { wind: 0.4, stormCells: 0, fuelBurn: 0.9 },
  breezy: { wind: 1.0, stormCells: 1, fuelBurn: 1.0 },
  stormy: { wind: 1.8, stormCells: 2, fuelBurn: 1.15 },
};

export const UPGRADE_PRICES = {
  engine: [0, 180000, 420000, 800000],
  tank: [0, 150000, 340000, 650000],
  hull: [0, 160000, 360000, 700000],
};

// What each upgrade level buys, applied in flight.js's planeSpecs.
export function planeSpecs(save) {
  const e = save.upgrades.engine;
  const tk = save.upgrades.tank;
  const h = save.upgrades.hull;
  return {
    maxSpeedKt: 86 + e * 3,
    accel: 0.55 + e * 0.09,
    climbFts: 16.5 + e * 1.1,
    fuelCapacity: 100 + tk * 35,
    stormArmor: 1 - h * 0.18,
  };
}

export const CHALLENGES = [
  { id: 'ring-runner', name: { en: 'Ring Runner', id: 'Pemburu Cincin' }, desc: { en: 'Thread 3 rings in one flight', id: 'Tembus 3 cincin dalam satu penerbangan' }, bonus: 60000 },
  { id: 'five-gold', name: { en: 'Five Through the Gold', id: 'Lima Lewat Emas' }, desc: { en: 'Thread 5 rings in one flight', id: 'Tembus 5 cincin dalam satu penerbangan' }, bonus: 150000 },
  { id: 'dry-wings', name: { en: 'Dry Wings', id: 'Sayap Kering' }, desc: { en: 'Deliver without entering a storm cell', id: 'Kirim tanpa masuk sel badai' }, bonus: 90000 },
  { id: 'silk', name: { en: 'Silk Touchdown', id: 'Mendarat Sutra' }, desc: { en: 'Land with grade B or better', id: 'Mendarat dengan nilai B atau lebih baik' }, bonus: 120000 },
  { id: 'dead-centre', name: { en: 'Dead Centre', id: 'Tepat Tengah' }, desc: { en: 'Thread a ring dead-centre', id: 'Tembus satu cincin tepat di tengah' }, bonus: 80000 },
  { id: 'full-chain', name: { en: 'Full Chain', id: 'Rantai Penuh' }, desc: { en: 'Deliver to an island whose stamp you already hold', id: 'Kirim ke pulau yang capnya sudah kamu pegang' }, bonus: 50000 },
];

// The morning board for a day: three tickets out of the island the pilot is on.
// The first ticket always flies the chain east; the others mix short hops and a
// return leg, so the campaign can always advance.
export function makeBoard(save, lang) {
  const rng = makeRng(save.day * 7919 + save.islandIndex * 131 + 17);
  const from = save.islandIndex;
  const dests = [];
  if (from < ISLANDS.length - 1) dests.push(from + 1);
  dests.push(from);
  if (from > 0) dests.push(from - 1);
  while (dests.length < 3) dests.push(from < ISLANDS.length - 1 ? from + 1 : from - 1);
  return dests.slice(0, 3).map((to, i) => {
    const hop = Math.abs(to - from);
    const routeKm = hop === 0 ? rngRange(rng, 1.6, 2.4) : hop * rngRange(rng, 2.2, 3.0);
    const cust = CUSTOMERS[rngInt(rng, 0, CUSTOMERS.length - 1)];
    const season = SEASONS[save.season] ?? SEASONS.breezy;
    const weather = rng() < 0.25 + season.wind * 0.18 ? 'stormy' : rng() < 0.45 ? 'breezy' : 'calm';
    return {
      id: `day${save.day}-${i}`,
      from,
      to,
      fromName: ISLANDS[from],
      toName: ISLANDS[to],
      customer: cust.name,
      cargo: cust.cargo[lang] ?? cust.cargo.en,
      routeKm: Math.round(routeKm * 10) / 10,
      rings: 5,
      weather,
      pay: Math.round((260000 + routeKm * 62000 + rngRange(rng, 0, 60000)) / 1000) * 1000,
      seed: save.day * 104729 + i * 7919 + from * 31337 + to * 101,
    };
  });
}

// The ring line for a job. Each ring sits at a distance along the route, at an altitude
// the climb envelope allows (flight.js: alt <= 15 + flown * 0.28, floored for variety)
// and at a lateral offset the pilot must line up on. Rings never sit in the final
// approach (last 600 m belongs to the landing).
export function makeRings(job) {
  const rng = makeRng(job.seed * 31 + 7);
  const total = job.routeKm * 1000;
  const rings = [];
  let lat = 0;
  for (let i = 0; i < job.rings; i++) {
    const at = Math.min(total - 700, total * (0.14 + (0.55 * i) / Math.max(1, job.rings - 1)) + rngRange(rng, -60, 60));
    const envelope = 15 + at * 0.28;
    const alt = Math.round(Math.min(envelope, rngRange(rng, 90, 300)));
    // The line walks gently from ring to ring (never more than ~75 m sideways), so a
    // pilot following the cue can always get from one ring to the next in time.
    lat = Math.max(-150, Math.min(150, lat + rngRange(rng, -75, 75)));
    rings.push({ at: Math.round(at), alt, lat: Math.round(lat), done: false, centre: false });
  }
  return rings.sort((a, b) => a.at - b.at);
}

// Storm cells for a job: lateral bands the wind pushes through and the hull pays for.
export function makeStorms(job) {
  const season = SEASONS[job.weather === 'stormy' ? 'stormy' : job.weather === 'breezy' ? 'breezy' : 'calm'];
  const count = job.weather === 'stormy' ? 2 : job.weather === 'breezy' ? 1 : season.stormCells;
  const rng = makeRng(job.seed * 57 + 3);
  const total = job.routeKm * 1000;
  const cells = [];
  for (let i = 0; i < count; i++) {
    cells.push({
      from: total * rngRange(rng, 0.25, 0.6),
      to: total * rngRange(rng, 0.65, 0.85),
      lat: rngRange(rng, -260, 260),
      width: rngRange(rng, 150, 240),
    });
  }
  return cells;
}
