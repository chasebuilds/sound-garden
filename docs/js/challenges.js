// The Game Lab, as pure data and pure functions. No DOM, no clock, no audio.
//
//   CHALLENGES        twelve hand-made goals in three tiers
//   createTracker     per-attempt stats; feed it one call to observe() per musical step
//   noteAction        tell the tracker the player planted, watered or pruned
//   check             progress and stars for one challenge, from the garden and the tracker
//   makeStartGarden   the exact garden an attempt starts from (the app builds the same one)
//   dailyFor          the Daily Garden for a given day number, from a fixed seed
//   shareText         the emoji share card
//
// A "sweep" is one pass of the light across all columns. Time is counted in
// steps, so every result is deterministic and the tests can run a whole game
// in milliseconds.

import { createGarden, plant, prune, step as growStep, COLS } from './garden.js';
import { SPECIES } from './species.js';
import { PRESETS, environment } from './presets.js';
import { parsePlants, presetSettings } from './state.js';
import { createRng } from './rng.js';
import { stepDuration } from './scheduler.js';

export const TIERS = [
  { id: 'seedling', label: 'Seedling', blurb: 'Warm up your thumbs' },
  { id: 'gardener', label: 'Gardener', blurb: 'Bend the garden to a plan' },
  { id: 'composer', label: 'Composer', blurb: 'Make the whole bed play' },
];

// Starting gardens. `empty` clears the bed and stops volunteers, so every seed is yours.
const SETUPS = {
  empty(g) {
    for (const p of g.plants.slice()) prune(g, p.x, 1);
    g.volunteers = false;
  },
  dry(g) {
    for (let i = 0; i < g.moisture.length; i++) g.moisture[i] *= 0.12;
  },
};

// stars.by: 'sweeps' (faster is better) or 'seeds' (fewer is better). Completing is 1 star;
// reaching `two` earns 2; reaching `three` earns 3. All thresholds are "at most".
export const CHALLENGES = [
  { id: 'first-bloom', tier: 'seedling', title: 'First bloom', desc: 'Plant a seed. Wait. Hear the first flower sing.',
    kind: 'flowerNotes', target: 1, unit: 'flower sung', budget: 3, setup: 'empty',
    start: { preset: 'sprout', seed: 'lab-first' }, stars: { by: 'sweeps', three: 3, two: 5 } },
  { id: 'gust', tier: 'seedling', title: 'Gust of glory', desc: 'Call the wind and shake a whole bouquet loose.',
    kind: 'gust', target: 28, unit: 'flowers shaken', budget: 4,
    start: { preset: 'calm', seed: 'lab-gust' }, stars: { by: 'sweeps', three: 4, two: 8 } },
  { id: 'tiny-tune', tier: 'seedling', title: 'Tiny tune', desc: 'Grow a garden that plays 10 notes in a single sweep.',
    kind: 'sweepNotes', target: 10, unit: 'notes in a sweep', budget: 6, setup: 'empty',
    start: { preset: 'sprout', seed: 'lab-tune' }, stars: { by: 'sweeps', three: 8, two: 12 } },
  { id: 'bouquet', tier: 'seedling', title: 'Bouquet', desc: 'Open 14 flowers at the same time. Be generous with the water.',
    kind: 'openFlowers', target: 14, unit: 'flowers open', budget: 6, setup: 'empty',
    start: { preset: 'sprout', seed: 'lab-bouquet' }, stars: { by: 'sweeps', three: 10, two: 16 } },

  { id: 'choir', tier: 'gardener', title: 'Glass choir', desc: 'Three Glass lilies in bloom together. Tall, cool, and ringing.',
    kind: 'bloomSpecies', sp: 4, target: 3, unit: 'lilies in bloom', budget: 5, setup: 'empty',
    start: { preset: 'calm', seed: 'lab-choir' }, stars: { by: 'sweeps', three: 5, two: 8 } },
  { id: 'full-chord', tier: 'gardener', title: 'Full chord', desc: 'All five voices singing inside one sweep of the light.',
    kind: 'sweepVoices', target: 5, unit: 'voices in a sweep', budget: 8, setup: 'empty',
    start: { preset: 'calm', seed: 'lab-chord' }, stars: { by: 'seeds', three: 5, two: 6 } },
  { id: 'soak', tier: 'gardener', title: 'Soak', desc: 'The bed is parched. Drag the watering can until it is 60% damp.',
    kind: 'moisture', target: 60, unit: '% damp', setup: 'dry',
    start: { preset: 'calm', seed: 'lab-soak', rain: 0 }, stars: { by: 'sweeps', three: 3, two: 6 } },
  { id: 'bonsai', tier: 'gardener', title: 'Bonsai', desc: 'Cut a tall plant right back, then coax a flower out below height 6.',
    kind: 'bonsai', target: 1, unit: 'tiny bloom',
    start: { preset: 'calm', seed: 'lab-bonsai' }, stars: { by: 'sweeps', three: 4, two: 8 } },

  { id: 'night-shift', tier: 'composer', title: 'Night shift', desc: 'Under the stars, finish a sweep with 14 or more notes.',
    kind: 'nightSweep', target: 14, unit: 'notes at night', budget: 6, setup: 'empty',
    start: { preset: 'night', seed: 'lab-night' }, stars: { by: 'sweeps', three: 3, two: 6 } },
  { id: 'echo', tier: 'composer', title: 'Echo', desc: 'Make one single column ring out 6 sweeps in a row.',
    kind: 'echo', target: 6, unit: 'sweeps in a row', budget: 3, setup: 'empty',
    start: { preset: 'sprout', seed: 'lab-echo' }, stars: { by: 'seeds', three: 1, two: 2 } },
  { id: 'stack', tier: 'composer', title: 'Stack', desc: 'Three notes landing on the very same beat. Crowd your seeds.',
    kind: 'stack', target: 3, unit: 'notes at once', budget: 6, setup: 'empty',
    start: { preset: 'calm', seed: 'lab-stack' }, stars: { by: 'seeds', three: 3, two: 4 } },
  { id: 'turn-of-the-year', tier: 'composer', title: 'Turn of the year', desc: 'With Seasons on, keep 9 plants alive through 2 changes of season.',
    kind: 'seasons', target: 2, unit: 'season changes', alive: 9,
    start: { preset: 'calm', seed: 'lab-year', seasons: true }, stars: { by: 'sweeps', three: 20, two: 30 } },
];

export const challengeById = (id) => CHALLENGES.find((c) => c.id === id) ?? null;

// ---------- starting garden ----------

/** The app settings an attempt starts from: a preset, with the challenge's own seed and planting. */
export function startSettings(def) {
  const { preset = 'calm', seed, ...over } = def.start;
  return { ...presetSettings(PRESETS[preset] ? preset : 'calm', seed), ...over };
}

export function runSetup(def, g) {
  SETUPS[def.setup]?.(g);
  return g;
}

/** The same garden the app builds for an attempt (settings, planting, pregrow, then the setup). */
export function makeStartGarden(def) {
  const s = startSettings(def);
  const g = createGarden(s.seed);
  for (const p of parsePlants(s.plants)) plant(g, p.sp, p.x);
  for (let i = 0; i < (PRESETS[s.preset]?.pregrow ?? 60); i++) growStep(g, environment(0, s));
  return runSetup(def, g);
}

// ---------- the tracker ----------

export function createTracker(def = {}, cols = COLS) {
  return {
    cols, need: def.alive ?? 3,
    steps: 0, seeds: 0, waters: 0, prunes: 0, lastId: 0,
    notes: 0, flowerNotes: 0, maxFlowers: 0, maxBloom: SPECIES.map(() => 0),
    bestGust: 0, prevGust: 0, bestStep: 0, bestSweep: 0, bestVoices: 0, nightBest: 0,
    bestStreak: 0, streak: new Array(cols).fill(0), hit: new Array(cols).fill(false),
    sweeps: 0, sw: null, snap: new Map(), pruned: new Map(), bonsai: 0,
    seasonChanges: 0, lastSeason: null,
  };
}

/**
 * Call once per musical step, after the garden grew and the step's notes were computed.
 *   notes: eventsForStep() output; ctx: { night, seasons, season }
 */
export function observe(t, g, notes, step, ctx = {}) {
  t.steps++;
  const col = ((step % t.cols) + t.cols) % t.cols;
  if (col === 0) { t.sw = { notes: 0, voices: new Set(), night: true }; t.hit.fill(false); }
  t.bestStep = Math.max(t.bestStep, notes.length);
  if (t.sw && !ctx.night) t.sw.night = false;

  // garden shape: flowers open, who is blooming, who got cut
  let open = 0, alive = 0;
  const blooming = SPECIES.map(() => 0);
  for (const p of g.plants) {
    if (p.dead) continue;
    alive++;
    let flowers = 0, stems = 0, top = 1;
    for (const c of p.cells) {
      if (c.kind === 'flower') flowers++;
      else if (c.kind === 'stem') { stems++; if (c.y > top) top = c.y; }
    }
    open += flowers;
    if (flowers) blooming[p.sp]++;
    const prev = t.snap.get(p.id);
    if (prev && stems < prev.stems && prev.top >= 7 && top <= 4) t.pruned.set(p.id, prev.top);
    t.snap.set(p.id, { stems, top });
  }
  t.maxFlowers = Math.max(t.maxFlowers, open);
  blooming.forEach((n, i) => { t.maxBloom[i] = Math.max(t.maxBloom[i], n); });
  if (g.gust > t.prevGust + 0.5) t.bestGust = Math.max(t.bestGust, open);
  t.prevGust = g.gust;

  for (const n of notes) {
    t.notes++;
    if (n.kind === 'flower') {
      t.flowerNotes++;
      if (n.y <= 5 && t.pruned.has(n.plant)) t.bonsai = 1;
    }
    if (t.sw) { t.sw.notes++; t.sw.voices.add(n.sp); t.hit[col] = true; }
  }

  if (ctx.seasons && alive >= t.need) {
    if (t.lastSeason && ctx.season !== t.lastSeason) t.seasonChanges++;
    t.lastSeason = ctx.season ?? null;
  } else { t.seasonChanges = 0; t.lastSeason = null; }

  if (col === t.cols - 1 && t.sw) {
    t.sweeps++;
    t.bestSweep = Math.max(t.bestSweep, t.sw.notes);
    t.bestVoices = Math.max(t.bestVoices, t.sw.voices.size);
    if (t.sw.night) t.nightBest = Math.max(t.nightBest, t.sw.notes);
    for (let c = 0; c < t.cols; c++) {
      t.streak[c] = t.hit[c] ? t.streak[c] + 1 : 0;
      if (t.streak[c] > t.bestStreak) t.bestStreak = t.streak[c];
    }
    t.sw = null;
  }
  t.lastId = g.nextId;
}

/** The player used a tool. Species tools count a seed when a plant really appeared. */
export function noteAction(t, g, tool) {
  if (tool === 'water') t.waters++;
  else if (tool === 'prune') t.prunes++;
  else if (/^\d$/.test(String(tool))) {
    if (g.nextId > t.lastId) t.seeds++;
    t.lastId = g.nextId;
  }
}

// ---------- progress ----------

const MEASURE = {
  flowerNotes: (t) => t.flowerNotes,
  gust: (t) => t.bestGust,
  sweepNotes: (t) => t.bestSweep,
  openFlowers: (t, g, openNow) => Math.max(t.maxFlowers, openNow),
  bloomSpecies: (t, g, openNow, def) => t.maxBloom[def.sp],
  sweepVoices: (t) => t.bestVoices,
  moisture: (t, g) => Math.round(100 * g.moisture.reduce((a, v) => a + v, 0) / g.moisture.length),
  bonsai: (t) => t.bonsai,
  nightSweep: (t) => t.nightBest,
  echo: (t) => t.bestStreak,
  stack: (t) => t.bestStep,
  seasons: (t) => t.seasonChanges,
};

export function sweepsElapsed(t) { return t.steps / t.cols; }

export function starsFor(def, t) {
  const v = def.stars.by === 'seeds' ? t.seeds : sweepsElapsed(t);
  return v <= def.stars.three ? 3 : v <= def.stars.two ? 2 : 1;
}

/**
 * check(def, garden, tracker) -> { done, value, target, progress 0..1, stars 0..3, label }
 * Pure: the same garden and tracker always give the same answer.
 */
export function check(def, g, t) {
  let open = 0;
  for (const p of g.plants) if (!p.dead) for (const c of p.cells) if (c.kind === 'flower') open++;
  const raw = MEASURE[def.kind](t, g, open, def);
  const value = Math.min(def.target, raw);
  const done = raw >= def.target;
  return { done, value, target: def.target, progress: value / def.target, stars: done ? starsFor(def, t) : 0, label: `${value} / ${def.target} ${def.unit}` };
}

/** Seeds the player may still plant, or null when the challenge has no budget. */
export const seedsLeft = (def, t) => (def.budget == null ? null : Math.max(0, def.budget - t.seeds));

// ---------- saved progress (the localStorage payload, kept pure) ----------

export const emptySave = () => ({ v: 1, stars: {}, daily: {} });

export function recordResult(save, id, stars) {
  const next = { ...save, stars: { ...save.stars } };
  next.stars[id] = Math.max(next.stars[id] ?? 0, stars);
  return next;
}

export function recordDaily(save, n, stars, seconds) {
  const prev = save.daily[n];
  const better = !prev || stars > prev.stars || (stars === prev.stars && seconds < prev.seconds);
  return { ...save, daily: { ...save.daily, [n]: better ? { stars, seconds } : prev } };
}

export function totalStars(save) {
  return CHALLENGES.reduce((n, c) => n + (save.stars[c.id] ?? 0), 0);
}

export function parseSave(text) {
  try {
    const s = JSON.parse(text);
    if (s && s.v === 1 && typeof s.stars === 'object' && typeof s.daily === 'object') return { ...emptySave(), ...s };
  } catch { /* fall through */ }
  return emptySave();
}

// ---------- the Daily Garden ----------

export const DAILY_EPOCH = Date.UTC(2026, 11, 1); // Dec 1, 2026 is #1

/** Day number for a local calendar date. */
export function dailyNumber(date = new Date()) {
  const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - DAILY_EPOCH) / 86400000);
  return Math.max(1, days + 1);
}

const DAILY_GOALS = [
  (r) => ({ kind: 'openFlowers', target: 14 + r.int(5), unit: 'flowers open', name: 'Full bloom' }),
  (r) => ({ kind: 'sweepNotes', target: 18 + r.int(6), unit: 'notes in a sweep', name: 'Busy light' }),
  (r) => ({ kind: 'sweepVoices', target: 3 + r.int(2), unit: 'voices in a sweep', name: 'Many voices' }),
  (r) => { const sp = r.int(SPECIES.length); return { kind: 'bloomSpecies', sp, target: 3, unit: `${SPECIES[sp].name} in bloom`, name: 'Triple bloom' }; },
];

/** Today's garden: a fixed seed, a fixed planting, a seed budget and one goal. Same for everyone. */
export function dailyFor(n) {
  const r = createRng(`daily:${n}`);
  const preset = r.pick(['calm', 'rain', 'night', 'sprout']);
  const list = [];
  let x = 1 + r.int(4);
  while (x < COLS - 2 && list.length < 5) { list.push(`${SPECIES[r.int(SPECIES.length)].letter}${x}`); x += 4 + r.int(4); }
  const goal = DAILY_GOALS[r.int(DAILY_GOALS.length)](r);
  return {
    id: `daily-${n}`, tier: 'daily', n, title: `Daily Garden #${n}`, ...goal,
    desc: `${goal.name}: ${goal.target} ${goal.unit}.`,
    budget: 6 + r.int(2), setup: null, alive: 1,
    start: { preset, seed: `daily-${n}`, plants: list.join('.') },
    stars: { by: 'sweeps', three: 3, two: 7 },
  };
}

// ---------- share card ----------

export const SPECIES_EMOJI = ['🌸', '🌾', '🌿', '🌱', '💎'];

/** One emoji per living plant, left to right: the garden as a row. */
export function emojiLine(g, max = 12) {
  return g.plants.filter((p) => !p.dead).sort((a, b) => a.x - b.x).slice(0, max).map((p) => SPECIES_EMOJI[p.sp]).join('');
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Seconds an attempt took at a tempo (steps are eighth notes). */
export const attemptSeconds = (t, bpm) => t.steps * stepDuration(bpm);

export function shareText(daily, stars, g, seconds, url = '') {
  const line = `Sound Garden Daily #${daily.n} ${'⭐'.repeat(stars)} ${emojiLine(g)} in ${formatTime(seconds)}`;
  return url ? `${line}\n${url}` : line;
}
