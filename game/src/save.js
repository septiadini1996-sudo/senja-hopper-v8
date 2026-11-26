// save.js — the pilot's persistent record in localStorage: campaign progress, hangar
// upgrades, settings and lifetime stats. Pure data helpers (freshSave, clampSave) live
// here so the logic tests can exercise them without a browser.

export const SAVE_KEY = 'senja-hopper-v8';

export const ISLANDS = ['Bali', 'Nusa Penida', 'Lombok', 'Sumbawa', 'Flores', 'Sulawesi', 'Maluku', 'Papua'];

export function freshSave() {
  return {
    saldo: 120000,
    day: 1,
    islandIndex: 0,
    stamps: [],
    upgrades: { engine: 0, tank: 0, hull: 0 },
    scheme: null, // null = decide from the device (touch-first on coarse pointers)
    language: 'en',
    season: 'breezy',
    sound: true,
    musicLevel: 3,
    sfxLevel: 4,
    challengesDone: [],
    stats: { flights: 0, deliveries: 0, rings: 0, earned: 0, bestGrade: '' },
  };
}

const GRADE_ORDER = ['S', 'A', 'B', 'C', 'D'];

// Repairs a parsed save: every field falls back to a sane value, numbers are clamped,
// so a corrupt or hand-edited save can never wedge the game.
export function clampSave(raw) {
  const s = freshSave();
  if (!raw || typeof raw !== 'object') return s;
  const num = (v, lo, hi, dflt) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : dflt);
  s.saldo = num(raw.saldo, 0, 999999999, s.saldo);
  s.day = num(raw.day, 1, 9999, 1);
  s.islandIndex = num(raw.islandIndex, 0, ISLANDS.length - 1, 0);
  if (Array.isArray(raw.stamps)) s.stamps = [...new Set(raw.stamps.filter((x) => ISLANDS.includes(x)))];
  if (raw.upgrades && typeof raw.upgrades === 'object') {
    for (const k of ['engine', 'tank', 'hull']) s.upgrades[k] = num(raw.upgrades[k], 0, 3, 0);
  }
  if (['keyboard', 'joystick', 'touch', 'gyro'].includes(raw.scheme)) s.scheme = raw.scheme;
  if (['en', 'id'].includes(raw.language)) s.language = raw.language;
  if (['calm', 'breezy', 'stormy'].includes(raw.season)) s.season = raw.season;
  s.sound = raw.sound !== false;
  s.musicLevel = num(raw.musicLevel, 0, 5, 3);
  s.sfxLevel = num(raw.sfxLevel, 0, 5, 4);
  if (Array.isArray(raw.challengesDone)) s.challengesDone = raw.challengesDone.filter((x) => typeof x === 'string');
  if (raw.stats && typeof raw.stats === 'object') {
    s.stats.flights = num(raw.stats.flights, 0, 999999, 0);
    s.stats.deliveries = num(raw.stats.deliveries, 0, 999999, 0);
    s.stats.rings = num(raw.stats.rings, 0, 999999, 0);
    s.stats.earned = num(raw.stats.earned, 0, 999999999, 0);
    if (GRADE_ORDER.includes(raw.stats.bestGrade)) s.stats.bestGrade = raw.stats.bestGrade;
  }
  return s;
}

export function loadSave() {
  try {
    const raw = globalThis.localStorage?.getItem(SAVE_KEY);
    return clampSave(raw ? JSON.parse(raw) : null);
  } catch {
    return freshSave();
  }
}

export function storeSave(save) {
  try {
    globalThis.localStorage?.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    // Private mode or a full store: the game still runs, the record just does not persist.
  }
}

export function clearSave() {
  try {
    globalThis.localStorage?.removeItem(SAVE_KEY);
  } catch {
    // Nothing to clear.
  }
}

export function betterGrade(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return GRADE_ORDER.indexOf(a) <= GRADE_ORDER.indexOf(b) ? a : b;
}
