// Shareable state in the URL hash, e.g.
//   #seed=moss-417&preset=calm&key=D&scale=majorPentatonic&bpm=76&swing=0.14&plants=m3.b6.g9&seasons=1
// Decoding never throws: anything missing or malformed falls back to a default.

import { KEYS, SCALES } from './music.js';
import { PRESETS } from './presets.js';
import { SPECIES_BY_LETTER, SPECIES } from './species.js';
import { COLS } from './garden.js';

export const DEFAULTS = {
  seed: 'moss-417', preset: 'calm', key: 'D', scale: 'majorPentatonic', bpm: 76, swing: 0.14,
  rain: 0.08, night: false, seasons: false, reverb: 0.5, delay: 0.32, volume: 0.8,
  plants: PRESETS.calm.plants,
};

const num = (v, lo, hi, d) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const round = (x, k = 100) => Math.round(x * k) / k;

/** Parse "b4.h9.m14" into [{ sp, x }]: species letter then column. Invalid items are dropped. */
export function parsePlants(str) {
  const out = [];
  const used = new Set();
  for (const tok of String(str ?? '').split('.')) {
    const m = /^([a-z])(\d{1,2})$/.exec(tok.trim());
    if (!m || !(m[1] in SPECIES_BY_LETTER)) continue;
    const x = Number(m[2]);
    if (x >= COLS || used.has(x)) continue;
    used.add(x);
    out.push({ sp: SPECIES_BY_LETTER[m[1]], x });
    if (out.length >= 24) break;
  }
  return out;
}

export function formatPlants(list) {
  return list.map((p) => `${SPECIES[p.sp].letter}${p.x}`).join('.');
}

export function presetSettings(id, seed = DEFAULTS.seed) {
  const p = PRESETS[id] ?? PRESETS.calm;
  return {
    ...DEFAULTS, seed, preset: PRESETS[id] ? id : 'calm',
    key: p.key, scale: p.scale, bpm: p.bpm, swing: p.swing, rain: p.rain, night: p.night,
    reverb: p.reverb, delay: p.delay, plants: p.plants,
  };
}

export function decodeHash(hash) {
  const q = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
  const preset = PRESETS[q.get('preset')] ? q.get('preset') : DEFAULTS.preset;
  const base = presetSettings(preset);
  const seed = (q.get('seed') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || base.seed;
  const plantsRaw = q.get('plants');
  return {
    ...base,
    seed,
    key: KEYS.includes(q.get('key')) ? q.get('key') : base.key,
    scale: q.get('scale') in SCALES ? q.get('scale') : base.scale,
    bpm: Math.round(num(q.get('bpm'), 40, 160, base.bpm)),
    swing: round(num(q.get('swing'), 0, 0.4, base.swing)),
    rain: round(num(q.get('rain'), 0, 1, base.rain)),
    reverb: round(num(q.get('reverb'), 0, 1, base.reverb)),
    delay: round(num(q.get('delay'), 0, 1, base.delay)),
    volume: round(num(q.get('vol'), 0, 1, base.volume)),
    night: q.has('night') ? q.get('night') === '1' : base.night,
    seasons: q.get('seasons') === '1',
    plants: plantsRaw === null ? base.plants : formatPlants(parsePlants(plantsRaw)),
  };
}

export function encodeHash(s) {
  const q = new URLSearchParams();
  q.set('seed', s.seed);
  q.set('preset', s.preset);
  q.set('key', s.key);
  q.set('scale', s.scale);
  q.set('bpm', String(Math.round(s.bpm)));
  q.set('swing', String(round(s.swing)));
  q.set('rain', String(round(s.rain)));
  q.set('reverb', String(round(s.reverb)));
  q.set('delay', String(round(s.delay)));
  q.set('vol', String(round(s.volume)));
  q.set('night', s.night ? '1' : '0');
  if (s.seasons) q.set('seasons', '1');
  q.set('plants', s.plants);
  return '#' + q.toString();
}
