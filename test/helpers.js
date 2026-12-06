// Shared fixtures for the test suite.
import { createGarden, plant, run } from '../docs/js/garden.js';
import { parsePlants } from '../docs/js/state.js';
import { PRESETS } from '../docs/js/presets.js';

/** A garden planted from a preset's layout and grown for `ticks`. */
export function grown(seed = 'test-1', ticks = 80, preset = 'calm', env = {}) {
  const g = createGarden(seed);
  for (const p of parsePlants(PRESETS[preset].plants)) plant(g, p.sp, p.x);
  return run(g, ticks, env);
}

export function allCells(g) {
  return g.plants.flatMap((p) => p.cells.map((c) => ({ ...c, plant: p })));
}
