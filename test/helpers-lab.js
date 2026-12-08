// A headless player for the Game Lab: the same step loop the app runs, minus audio and canvas.
import { step as growStep, plant, water, prune, gust, ownerAt } from '../docs/js/garden.js';
import { eventsForStep } from '../docs/js/conductor.js';
import { environment, activeScale, seasonAt } from '../docs/js/presets.js';
import { makeStartGarden, startSettings, createTracker, observe, noteAction, check } from '../docs/js/challenges.js';

export function attempt(def, firstStep = 0) {
  const s = startSettings(def);
  const g = makeStartGarden(def);
  return { def, s, g, t: createTracker(def), step: firstStep, result: null };
}

/** Run n musical steps (a garden tick every second step), checking after each. */
export function steps(a, n) {
  for (let i = 0; i < n && !a.result?.done; i++) {
    const { g, s, step } = a;
    if (step % 2 === 0) growStep(g, environment(step, s));
    const notes = eventsForStep(g, step, { key: s.key, scale: activeScale(step, s) });
    observe(a.t, g, notes, step, { night: s.night, seasons: s.seasons, season: s.seasons ? seasonAt(step).id : null });
    a.step++;
    a.result = check(a.def, g, a.t);
  }
  return a.result;
}

export function use(a, tool, x, y) {
  const { g, def, t } = a;
  if (/^\d$/.test(tool) && def.budget != null && t.seeds >= def.budget) return false;
  if (tool === 'water') water(g, x, 2, 0.5);
  else if (tool === 'prune') { if (y) prune(g, x, y); else for (let k = 1; k <= g.sky; k++) if (ownerAt(g, x, k) >= 0) { prune(g, x, k); break; } }
  else if (tool === 'wind') gust(g, 1, 1);
  else plant(g, Number(tool), x);
  noteAction(t, g, tool);
  return true;
}
