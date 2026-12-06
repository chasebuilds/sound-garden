// The garden: a small cellular automaton on a side-on grid. Pure, deterministic
// for a given seed and sequence of actions, and runs in Node for the tests.
//
// Coordinates: x is the column (0 at the left). y > 0 is air, counted in rows
// above the soil line; y < 0 is soil, counted in rows below it. Every cell is
// owned by at most one plant.
//
// One tick, in order:
//   1. weather   rain wets the top soil row, the sun dries it
//   2. soil      water spreads to neighbours and seeps downward (conservative)
//   3. light     each air cell gets sunlight dimmed by every occupied cell above it
//   4. plants    roots drink, leaves and flowers catch light, the plant pays
//                upkeep per cell, gains energy only when it has both, then
//                spends energy on one growth action: a root, a leaf, a taller
//                stem, a branch, or a flower
//   5. life      thirsty or old plants lose health and wilt (flowers fall),
//                dead plants shed one cell per tick and return water to the soil,
//                ripe flowers sometimes drop a seed nearby

import { createRng } from './rng.js';
import { SPECIES } from './species.js';

export const COLS = 32;
export const SKY = 18;
export const SOIL = 6;
export const MAX_PLANTS = 22;
export const GROW_COST = 0.16;
export const FLOWER_RIPE = 70;

const LIGHT_PASS = 0.8; // fraction of light an occupied cell lets through

export function createGarden(seed, opts = {}) {
  const cols = opts.cols ?? COLS;
  const sky = opts.sky ?? SKY;
  const soil = opts.soil ?? SOIL;
  const g = {
    cols, sky, soil,
    tick: 0,
    rng: createRng(seed),
    air: new Int32Array(cols * sky).fill(-1),
    ground: new Int32Array(cols * soil).fill(-1),
    moisture: new Float32Array(cols * soil),
    light: new Float32Array(cols * sky),
    plants: [],
    nextId: 1,
    gust: 0,
    volunteers: opts.volunteers ?? true,
    events: [],
  };
  // start with damp soil, wetter deeper down, with a little seeded variation
  for (let d = 0; d < soil; d++) {
    for (let x = 0; x < cols; x++) g.moisture[d * cols + x] = 0.45 + 0.05 * d + 0.08 * (g.rng.next() - 0.5);
  }
  computeLight(g, 1);
  return g;
}

export const inAir = (g, x, y) => x >= 0 && x < g.cols && y >= 1 && y <= g.sky;
export const inSoil = (g, x, y) => x >= 0 && x < g.cols && y <= -1 && y >= -g.soil;

/** Owner plant id at a cell, or -1. Out of bounds counts as blocked (-2). */
export function ownerAt(g, x, y) {
  if (inAir(g, x, y)) return g.air[(y - 1) * g.cols + x];
  if (inSoil(g, x, y)) return g.ground[(-y - 1) * g.cols + x];
  return -2;
}

function setOwner(g, x, y, id) {
  if (inAir(g, x, y)) g.air[(y - 1) * g.cols + x] = id;
  else if (inSoil(g, x, y)) g.ground[(-y - 1) * g.cols + x] = id;
}

export const moistureAt = (g, x, depth) => g.moisture[(depth - 1) * g.cols + x];
export const lightAt = (g, x, y) => (inAir(g, x, y) ? g.light[(y - 1) * g.cols + x] : 0);

export function plantById(g, id) {
  for (const p of g.plants) if (p.id === id) return p;
  return null;
}

/** Plant a seed of species `sp` at column `x`. Returns the plant or null. */
export function plant(g, sp, x) {
  x = Math.round(x);
  if (!SPECIES[sp] || x < 0 || x >= g.cols) return null;
  if (g.plants.length >= MAX_PLANTS) return null;
  if (ownerAt(g, x, 1) !== -1 || ownerAt(g, x, -1) !== -1) return null;
  const p = {
    id: g.nextId++, sp, x, born: g.tick, age: 0,
    water: 0.4, energy: 0.2, health: 1, dead: false,
    life: Math.round(SPECIES[sp].growth.lifespan * (0.7 + 0.6 * g.rng.next())), // staggered, so a garden does not die all at once
    cells: [], nextCell: 1,
  };
  addCell(g, p, x, 1, 'stem', 0, true);
  addCell(g, p, x, -1, 'root', 1, true);
  g.plants.push(p);
  g.events.push({ type: 'sprout', id: p.id, sp, x });
  return p;
}

function addCell(g, p, x, y, kind, parent, tip) {
  const c = { id: p.nextCell++, x, y, kind, parent, tip, age: 0 };
  p.cells.push(c);
  setOwner(g, x, y, p.id);
  return c;
}

function removeCells(g, p, ids) {
  if (!ids.size) return 0;
  const keep = [];
  for (const c of p.cells) {
    if (ids.has(c.id)) setOwner(g, c.x, c.y, -1);
    else keep.push(c);
  }
  const removed = p.cells.length - keep.length;
  p.cells = keep;
  // a stem that lost everything above it can grow again
  for (const c of p.cells) {
    if (c.kind === 'stem' && !c.tip && !p.cells.some((k) => k.parent === c.id && k.kind === 'stem')) c.tip = true;
  }
  return removed;
}

function subtree(p, rootId) {
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of p.cells) {
      if (!ids.has(c.id) && ids.has(c.parent)) { ids.add(c.id); grew = true; }
    }
  }
  return ids;
}

function removePlant(g, p) {
  for (const c of p.cells) {
    setOwner(g, c.x, c.y, -1);
    // decay gives a little water back to the soil it grew in
    if (c.y < 0) {
      const i = (-c.y - 1) * g.cols + c.x;
      g.moisture[i] = Math.min(1, g.moisture[i] + 0.03);
    }
  }
  p.cells = [];
  g.plants.splice(g.plants.indexOf(p), 1);
  g.events.push({ type: 'gone', id: p.id, sp: p.sp, x: p.x });
}

/** Cut the cell at (x, y) and everything that grew from it. Cutting the base removes the plant. */
export function prune(g, x, y) {
  const id = ownerAt(g, x, y);
  if (id < 0) return 0;
  const p = plantById(g, id);
  const cell = p.cells.find((c) => c.x === x && c.y === y);
  if (!cell) return 0;
  if (cell.parent === 0) {
    const n = p.cells.length;
    removePlant(g, p);
    return n;
  }
  return removeCells(g, p, subtree(p, cell.id));
}

/** Pour water into the soil around column x. */
export function water(g, x, radius = 2, amount = 0.6) {
  let added = 0;
  for (let dx = -radius; dx <= radius; dx++) {
    const cx = Math.round(x) + dx;
    if (cx < 0 || cx >= g.cols) continue;
    const fall = 1 - Math.abs(dx) / (radius + 1);
    for (let d = 1; d <= g.soil; d++) {
      const i = (d - 1) * g.cols + cx;
      const before = g.moisture[i];
      g.moisture[i] = Math.min(1, before + amount * fall * Math.pow(0.7, d - 1));
      added += g.moisture[i] - before;
    }
  }
  for (const p of g.plants) if (Math.abs(p.x - x) <= radius) p.water = Math.min(1.5, p.water + 0.15);
  return added;
}

/**
 * A gust of wind. Ripe-ish flowers may scatter seeds downwind. Returns the
 * flowers that were shaken (the app plays them as a quick flourish).
 */
export function gust(g, strength = 1, dir = 1) {
  g.gust = Math.min(1.5, g.gust + strength);
  const shaken = [];
  let seeds = 0;
  for (const p of g.plants) {
    if (p.dead) continue;
    for (const c of p.cells) {
      if (c.kind !== 'flower') continue;
      shaken.push({ id: p.id, sp: p.sp, x: c.x, y: c.y, age: p.age, health: p.health });
      if (seeds < 3 && c.age > 12 && g.rng.chance(0.3)) {
        if (dropSeed(g, p, c.x + dir * (2 + g.rng.int(5)))) seeds++;
      }
    }
  }
  shaken.sort((a, b) => a.x - b.x || a.y - b.y);
  return shaken;
}

function dropSeed(g, p, x) {
  if (x < 0 || x >= g.cols) return null;
  const child = plant(g, p.sp, x);
  if (child) g.events.push({ type: 'seed', id: child.id, sp: p.sp, x, from: p.id });
  return child;
}

export function computeLight(g, sun = 1) {
  for (let x = 0; x < g.cols; x++) {
    let l = sun;
    for (let y = g.sky; y >= 1; y--) {
      const i = (y - 1) * g.cols + x;
      g.light[i] = l;
      if (g.air[i] !== -1) l *= LIGHT_PASS;
    }
  }
}

function soilStep(g, rain, evaporation) {
  const { cols, soil, moisture: m, rng } = g;
  if (rain > 0) {
    for (let x = 0; x < cols; x++) m[x] += rain * 0.035 * (0.6 + 0.8 * rng.next());
  }
  for (let x = 0; x < cols; x++) m[x] -= evaporation;
  // diffusion: symmetric exchange with right and lower neighbours conserves water
  for (let d = 0; d < soil; d++) {
    for (let x = 0; x < cols; x++) {
      const i = d * cols + x;
      if (x + 1 < cols) {
        const f = 0.12 * (m[i] - m[i + 1]);
        m[i] -= f; m[i + 1] += f;
      }
      if (d + 1 < soil) {
        const j = i + cols;
        // seepage: water also sinks, unless the layer below is full
        const f = 0.1 * (m[i] - m[j]) + 0.03 * m[i] * (1 - m[j]);
        m[i] -= f; m[j] += f;
      }
    }
  }
  // the water table: the deepest row drifts toward a damp level, so deep roots never fully dry out
  for (let x = 0; x < cols; x++) { const i = (soil - 1) * cols + x; m[i] += 0.02 * (0.5 - m[i]); }
  for (let i = 0; i < m.length; i++) m[i] = m[i] < 0 ? 0 : m[i] > 1 ? 1 : m[i];
}

function pickWeighted(rng, options) {
  let total = 0;
  for (const o of options) total += o.w;
  if (total <= 0) return null;
  let r = rng.next() * total;
  for (const o of options) {
    r -= o.w;
    if (r <= 0) return o;
  }
  return options[options.length - 1];
}

function growStem(g, p, gr) {
  const tips = p.cells.filter((c) => c.kind === 'stem' && c.tip);
  if (!tips.length) return false;
  const t = g.rng.pick(tips);
  const opts = [];
  for (const dx of [0, -1, 1]) {
    const nx = t.x + dx;
    const ny = t.y + 1;
    if (ny > gr.maxHeight || Math.abs(nx - p.x) > gr.spread || ownerAt(g, nx, ny) !== -1) continue;
    // keep a column of air beside other plants so canopies do not weld together
    const w = (dx === 0 ? 1 : gr.lean * 0.5) * (0.15 + lightAt(g, nx, ny));
    opts.push({ x: nx, y: ny, w });
  }
  const o = pickWeighted(g.rng, opts);
  if (!o) { t.tip = false; return false; }
  t.tip = false;
  addCell(g, p, o.x, o.y, 'stem', t.id, true);
  return true;
}

function branch(g, p, gr) {
  const stems = p.cells.filter((c) => c.kind === 'stem' && c.y >= 2);
  if (!stems.length) return false;
  const s = g.rng.pick(stems);
  const dir = g.rng.chance(0.5) ? -1 : 1;
  for (const [dx, dy] of [[dir, 1], [-dir, 1], [dir, 0]]) {
    if (s.y + dy <= gr.maxHeight && Math.abs(s.x + dx - p.x) <= gr.spread && ownerAt(g, s.x + dx, s.y + dy) === -1) {
      addCell(g, p, s.x + dx, s.y + dy, 'stem', s.id, true);
      return true;
    }
  }
  return false;
}

function addLeaf(g, p) {
  const stems = p.cells.filter((c) => c.kind === 'stem');
  const s = g.rng.pick(stems);
  const dir = g.rng.chance(0.5) ? -1 : 1;
  for (const dx of [dir, -dir]) {
    if (ownerAt(g, s.x + dx, s.y) === -1) {
      addCell(g, p, s.x + dx, s.y, 'leaf', s.id, false);
      return true;
    }
  }
  return false;
}

function bloom(g, p) {
  const tips = p.cells.filter((c) => c.kind === 'stem' && c.y >= 2 && !p.cells.some((k) => k.parent === c.id && k.kind !== 'leaf'));
  if (!tips.length) return false;
  const t = g.rng.pick(tips);
  if (ownerAt(g, t.x, t.y + 1) !== -1) return false;
  t.tip = false;
  addCell(g, p, t.x, t.y + 1, 'flower', t.id, false);
  return true;
}

function growRoot(g, p) {
  const roots = p.cells.filter((c) => c.kind === 'root');
  const r = g.rng.pick(roots);
  const opts = [];
  for (const [dx, dy, w] of [[0, -1, 1], [-1, -1, 0.6], [1, -1, 0.6], [-1, 0, 0.25], [1, 0, 0.25]]) {
    const nx = r.x + dx;
    const ny = r.y + dy;
    if (!inSoil(g, nx, ny) || ownerAt(g, nx, ny) !== -1) continue;
    opts.push({ x: nx, y: ny, w: w * (0.2 + moistureAt(g, nx, -ny)) });
  }
  const o = pickWeighted(g.rng, opts);
  if (!o) return false;
  addCell(g, p, o.x, o.y, 'root', r.id, true);
  return true;
}

function growthAction(g, p, gr) {
  let roots = 0, above = 0, flowers = 0;
  for (const c of p.cells) {
    if (c.kind === 'root') roots++;
    else { above++; if (c.kind === 'flower') flowers++; }
  }
  const needRoots = roots < gr.maxRoots && (roots < above * 0.6 || p.water < 0.25);
  if (needRoots && growRoot(g, p)) return true;
  if (p.age >= gr.bloomAge && flowers < gr.maxFlowers && above >= 3 && g.rng.chance(0.4) && bloom(g, p)) return true;
  if (above >= gr.maxCells) return roots < gr.maxRoots && growRoot(g, p);
  const r = g.rng.next();
  if (r < gr.leafy) return addLeaf(g, p) || growStem(g, p, gr);
  if (r < gr.leafy + gr.branch && above >= 3) return branch(g, p, gr) || growStem(g, p, gr);
  return growStem(g, p, gr) || (roots < gr.maxRoots && growRoot(g, p));
}

function live(g, p, env) {
  const gr = SPECIES[p.sp].growth;
  p.age++;
  for (const c of p.cells) c.age++;

  if (p.dead) {
    // shed the highest above-ground cell, then the deepest root, one per tick
    let top = null;
    for (const c of p.cells) if (c.parent !== 0 && (!top || Math.abs(c.y) > Math.abs(top.y) || (c.y > 0 && top.y < 0))) top = c;
    if (!top) { removePlant(g, p); return; }
    removeCells(g, p, subtree(p, top.id));
    if (p.cells.length <= 1) removePlant(g, p);
    return;
  }

  let drink = 0, sun = 0;
  for (const c of p.cells) {
    if (c.kind === 'root') {
      const i = (-c.y - 1) * g.cols + c.x;
      // roots drink only while the plant is thirsty, so a full plant leaves water for others
      const take = p.water + drink < 1 ? Math.min(g.moisture[i] * 0.25, 0.006) : 0;
      g.moisture[i] -= take;
      drink += take;
    } else {
      const w = c.kind === 'leaf' ? 1 : c.kind === 'flower' ? 0.4 : c.tip ? 0.5 : 0.15;
      sun += lightAt(g, c.x, c.y) * w;
    }
  }
  p.water = Math.min(1.5, p.water + drink - p.cells.length * gr.thirst * env.heat);
  if (p.water <= 0) {
    p.water = 0;
    p.health -= 0.02;
  } else {
    // past its lifespan a plant stops recovering and slowly fades
    p.health = p.age > p.life ? p.health - 0.005 : Math.min(1, p.health + 0.008);
  }
  p.energy = Math.min(1, p.energy + (p.water > 0.05 ? 0.022 : 0.004) * Math.min(4, sun) * env.growth);

  if (p.health <= 0) {
    p.dead = true;
    g.events.push({ type: 'die', id: p.id, sp: p.sp, x: p.x });
    // a plant that lived a full life leaves a seed behind
    if (p.age > p.life * 0.8) dropSeed(g, p, p.x + (g.rng.chance(0.5) ? -1 : 1) * (1 + g.rng.int(4)));
    return;
  }
  const wilting = p.health < 0.35;
  if (!wilting && p.energy >= GROW_COST) {
    p.energy -= GROW_COST;
    growthAction(g, p, gr);
  }
  // flowers: wilting plants drop them, ripe ones may set seed
  const drop = new Set();
  for (const c of p.cells) {
    if (c.kind !== 'flower') continue;
    if (wilting && g.rng.chance(0.08)) drop.add(c.id);
    else if (c.age > FLOWER_RIPE && g.rng.chance(0.02)) {
      drop.add(c.id);
      if (g.rng.chance(0.5)) dropSeed(g, p, c.x + (g.rng.chance(0.5) ? -1 : 1) * (2 + g.rng.int(4)));
    }
  }
  if (drop.size) removeCells(g, p, drop);
}

/**
 * Advance one tick. env: { rain 0..1, sun 0..1, growth multiplier, heat (thirst multiplier), evaporation }.
 */
export function step(g, env = {}) {
  const e = { rain: 0, sun: 1, growth: 1, heat: 1, evaporation: 0.002, ...env };
  g.tick++;
  g.events.length = 0;
  g.gust *= 0.94;
  if (g.gust < 0.001) g.gust = 0;
  soilStep(g, e.rain, e.evaporation);
  computeLight(g, e.sun);
  for (const p of g.plants.slice()) live(g, p, e);
  if (g.volunteers && g.plants.length < 4 && g.rng.chance(0.04)) {
    const x = g.rng.int(g.cols);
    plant(g, g.rng.int(SPECIES.length), x);
  }
  return g.events;
}

export function run(g, ticks, env) {
  for (let i = 0; i < ticks; i++) step(g, env);
  return g;
}

export function stats(g) {
  let cells = 0, roots = 0, flowers = 0;
  for (const p of g.plants) {
    for (const c of p.cells) {
      cells++;
      if (c.kind === 'root') roots++;
      else if (c.kind === 'flower') flowers++;
    }
  }
  let wet = 0;
  for (const v of g.moisture) wet += v;
  return { plants: g.plants.length, cells, roots, flowers, moisture: wet / g.moisture.length };
}

/** A compact, exact fingerprint of the garden, for determinism checks. */
export function snapshot(g) {
  const plants = g.plants.map((p) => `${p.id}:${p.sp}:${p.x}:${p.dead ? 1 : 0}:` + p.cells.map((c) => `${c.kind[0]}${c.x},${c.y},${c.parent}`).join(';'));
  let m = 0;
  for (let i = 0; i < g.moisture.length; i++) m = (m * 31 + Math.round(g.moisture[i] * 1e5)) >>> 0;
  return `${g.tick}|${g.rng.state}|${m}|${plants.join('/')}`;
}
