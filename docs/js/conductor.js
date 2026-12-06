// Turns the garden into notes. The light sweeps one column per step; whatever
// grows in that column plays. Pure: give it a garden and a step, get events.
//
//   flowers   play a note: pitch from height, quantized to the scale
//   stems     sustain: a longer stem under a flower holds its note longer, and
//             Mistfern (the pad) sustains a chord tone from its whole stem
//   roots     feed the drone, whose level follows total root mass
//   age       young plants sound bright, old ones mellow
//   x         stereo position

import { SPECIES } from './species.js';
import { heightToMidi, degreeToMidi } from './music.js';

export const MAX_NOTES_PER_STEP = 4;

export function sweepColumn(step, cols) {
  return ((step % cols) + cols) % cols;
}

export function panFor(x, cols) {
  return cols > 1 ? ((x / (cols - 1)) * 2 - 1) * 0.75 : 0;
}

export function brightness(p) {
  return Math.max(0.15, Math.min(1, 1 - (p.age / (p.life ?? SPECIES[p.sp].growth.lifespan)) * 0.7));
}

function stemLength(p, cell) {
  let n = 0;
  let id = cell.parent;
  const byId = new Map(p.cells.map((c) => [c.id, c]));
  while (id && byId.has(id) && n < 40) { n++; id = byId.get(id).parent; }
  return n;
}

/**
 * events for one step: [{ sp, midi, vel, pan, bright, sustain, x, y, plant }]
 * settings: { key, scale }
 */
export function eventsForStep(g, step, settings) {
  const col = sweepColumn(step, g.cols);
  const out = [];
  for (const p of g.plants) {
    if (p.dead) continue;
    const sp = SPECIES[p.sp];
    const life = Math.max(0.25, p.health);
    for (const c of p.cells) {
      if (c.x !== col) continue;
      if (c.kind === 'flower') {
        out.push({
          sp: p.sp, plant: p.id, x: c.x, y: c.y,
          midi: heightToMidi(c.y, sp.voice, settings.key, settings.scale),
          vel: 0.55 + 0.45 * life * Math.min(1, c.age / 6 + 0.4),
          pan: panFor(c.x, g.cols), bright: brightness(p),
          sustain: 0.2 + stemLength(p, c) * 0.08,
          kind: 'flower',
        });
      }
    }
    // Mistfern's stem sustains a soft tone as the light crosses its base
    if (sp.voice.kind === 'pad' && p.x === col) {
      const top = p.cells.reduce((m, c) => (c.y > m ? c.y : m), 1);
      const stems = p.cells.filter((c) => c.kind !== 'root').length;
      if (stems >= 3) {
        out.push({
          sp: p.sp, plant: p.id, x: p.x, y: top,
          midi: heightToMidi(top, sp.voice, settings.key, settings.scale),
          vel: 0.4 + 0.4 * life, pan: panFor(p.x, g.cols), bright: brightness(p),
          sustain: 1.2 + stems * 0.05, kind: 'stem',
        });
      }
    }
  }
  // highest and healthiest first, one note per pitch, a few per step at most
  out.sort((a, b) => b.vel - a.vel || b.y - a.y || a.plant - b.plant);
  const seen = new Set();
  const notes = [];
  for (const e of out) {
    if (seen.has(e.midi)) continue;
    seen.add(e.midi);
    notes.push(e);
    if (notes.length >= MAX_NOTES_PER_STEP) break;
  }
  return notes;
}

/** Drone pitches: the tonic low, plus the fifth once the roots run deep. */
export function droneNotes(key, scale, level) {
  const root = degreeToMidi(0, key, scale, 49); // tonic between C#2 and C#3: felt, not rumbled
  const notes = [root];
  if (level > 0.026) notes.push(root + 7);
  return notes;
}

