// Grow a preset garden in Node, print it as text and time the automaton.
// Usage: node tools/bench.mjs [preset] [seed] [ticks]
import { createGarden, plant, step, stats, ownerAt, plantById } from '../docs/js/garden.js';
import { parsePlants, presetSettings } from '../docs/js/state.js';
import { environment } from '../docs/js/presets.js';
import { eventsForStep } from '../docs/js/conductor.js';
import { SPECIES } from '../docs/js/species.js';

const [preset = 'calm', seed = 'moss-417', ticksArg = '600'] = process.argv.slice(2);
const s = presetSettings(preset, seed);
s.seasons = process.env.SEASONS === '1';
const g = createGarden(seed);
for (const p of parsePlants(s.plants)) plant(g, p.sp, p.x);
const ticks = Number(ticksArg);
let ms = 0, notes = 0, maxCells = 0, maxPlants = 0;
for (let t = 0; t < ticks; t++) {
  const t0 = performance.now();
  step(g, environment(t * 2, s));
  ms += performance.now() - t0;
  notes += eventsForStep(g, t * 2, s).length + eventsForStep(g, t * 2 + 1, s).length;
  const st = stats(g);
  maxCells = Math.max(maxCells, st.cells);
  maxPlants = Math.max(maxPlants, st.plants);
  if (process.env.EVERY && t % Number(process.env.EVERY) === 0) console.log(t, JSON.stringify(st));
}
const draw = () => {
  const rows = [];
  for (let y = g.sky; y >= -g.soil; y--) {
    if (y === 0) { rows.push('='.repeat(g.cols)); continue; }
    let line = '';
    for (let x = 0; x < g.cols; x++) {
      const id = ownerAt(g, x, y);
      if (id < 0) { line += y < 0 ? '.' : ' '; continue; }
      const p = plantById(g, id);
      const c = p.cells.find((k) => k.x === x && k.y === y);
      line += c.kind === 'flower' ? SPECIES[p.sp].letter.toUpperCase() : c.kind === 'leaf' ? '*' : c.kind === 'root' ? ',' : '|';
    }
    rows.push(line);
  }
  return rows.join('\n');
};
console.log(draw());
console.log(JSON.stringify(stats(g)), `ticks ${ticks}, ${(ms / ticks).toFixed(3)} ms/tick, ${(notes / (ticks * 2)).toFixed(2)} notes/step, peak cells ${maxCells}, peak plants ${maxPlants}`);
