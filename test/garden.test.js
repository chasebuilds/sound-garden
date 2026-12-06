import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGarden, plant, step, run, prune, water, gust, stats, snapshot, ownerAt, computeLight, lightAt, moistureAt, MAX_PLANTS, COLS, SKY, SOIL } from '../docs/js/garden.js';
import { SPECIES } from '../docs/js/species.js';
import { grown, allCells } from './helpers.js';

test('the same seed and actions grow the exact same garden', () => {
  const a = grown('same', 150);
  const b = grown('same', 150);
  assert.equal(snapshot(a), snapshot(b));
});

test('actions are part of the replay: same actions, same result', () => {
  const play = () => {
    const g = grown('acts', 40);
    water(g, 5);
    prune(g, 6, 3);
    gust(g, 1, 1);
    plant(g, 2, 31);
    return snapshot(run(g, 60));
  };
  assert.equal(play(), play());
});

test('different seeds grow different gardens from the same planting', () => {
  assert.notEqual(snapshot(grown('one', 80)), snapshot(grown('two', 80)));
});

test('a seed sprouts, grows roots and stems, and eventually flowers', () => {
  const g = createGarden('solo', { volunteers: false });
  const p = plant(g, 0, 10);
  assert.ok(p);
  assert.equal(p.cells.length, 2);
  run(g, 160, { rain: 0.2 });
  const kinds = new Set(p.cells.map((c) => c.kind));
  for (const k of ['stem', 'root', 'leaf', 'flower']) assert.ok(kinds.has(k), `no ${k}`);
});

test('every cell is owned exactly once and the occupancy grid agrees', () => {
  const g = grown('own', 300);
  const seen = new Set();
  for (const c of allCells(g)) {
    const k = `${c.x},${c.y}`;
    assert.ok(!seen.has(k), `two cells at ${k}`);
    seen.add(k);
    assert.equal(ownerAt(g, c.x, c.y), c.plant.id);
  }
  let occupied = 0;
  for (const v of g.air) if (v !== -1) occupied++;
  for (const v of g.ground) if (v !== -1) occupied++;
  assert.equal(occupied, seen.size);
});

test('roots stay underground and everything else stays in the air and in bounds', () => {
  const g = grown('bounds', 400);
  for (const c of allCells(g)) {
    assert.ok(c.x >= 0 && c.x < COLS);
    if (c.kind === 'root') assert.ok(c.y <= -1 && c.y >= -SOIL);
    else assert.ok(c.y >= 1 && c.y <= SKY);
  }
});

test('plants respect their species limits', () => {
  const g = grown('limits', 500);
  for (const p of g.plants) {
    const gr = SPECIES[p.sp].growth;
    const above = p.cells.filter((c) => c.kind !== 'root');
    const roots = p.cells.filter((c) => c.kind === 'root');
    assert.ok(roots.length <= gr.maxRoots, `${SPECIES[p.sp].id} roots ${roots.length}`);
    assert.ok(above.length <= gr.maxCells + gr.maxFlowers, `${SPECIES[p.sp].id} cells ${above.length}`);
    for (const c of above) {
      assert.ok(Math.abs(c.x - p.x) <= gr.spread + 1, 'spread');
      if (c.kind === 'stem') assert.ok(c.y <= gr.maxHeight);
    }
    assert.ok(p.cells.filter((c) => c.kind === 'flower').length <= gr.maxFlowers + 1);
  }
});

test('every cell except the seed hangs off a living parent', () => {
  const g = grown('tree', 300);
  for (const p of g.plants) {
    const ids = new Set(p.cells.map((c) => c.id));
    for (const c of p.cells) if (c.parent !== 0) assert.ok(ids.has(c.parent), `orphan ${c.kind}`);
    assert.equal(p.cells.filter((c) => c.parent === 0).length, 1);
  }
});

test('ten minutes of growth stays within the global caps and never produces NaN', () => {
  // 10 minutes at 76 bpm is about 760 garden ticks; run longer with every species packed in
  const g = createGarden('soak');
  for (let x = 0; x < COLS; x += 1) plant(g, x % SPECIES.length, x);
  assert.ok(g.plants.length <= MAX_PLANTS);
  for (let t = 0; t < 1500; t++) {
    step(g, { rain: (t % 300) / 300, growth: 1.3, heat: 1.2 });
    if (t % 50 === 0) {
      const st = stats(g);
      assert.ok(st.plants <= MAX_PLANTS);
      assert.ok(st.cells <= MAX_PLANTS * 70);
      for (const v of g.moisture) assert.ok(v >= 0 && v <= 1 && Number.isFinite(v));
      for (const p of g.plants) for (const k of ['water', 'energy', 'health']) assert.ok(Number.isFinite(p[k]), k);
    }
  }
});

test('the garden keeps living: a planted bed still has plants after a long run', () => {
  const g = grown('alive', 2000);
  assert.ok(g.plants.length >= 2, `only ${g.plants.length} plants left`);
});

test('a plant cannot be planted on an occupied column or out of bounds', () => {
  const g = createGarden('occ');
  assert.ok(plant(g, 0, 4));
  assert.equal(plant(g, 1, 4), null);
  assert.equal(plant(g, 1, -1), null);
  assert.equal(plant(g, 1, COLS), null);
  assert.equal(plant(g, 99, 8), null);
});

test('the bed holds at most MAX_PLANTS', () => {
  const g = createGarden('full', { volunteers: false });
  let n = 0;
  for (let x = 0; x < COLS; x++) if (plant(g, 0, x)) n++;
  assert.equal(n, Math.min(COLS, MAX_PLANTS));
});

test('water raises soil moisture near the can and never past 1', () => {
  const g = createGarden('wet');
  const before = moistureAt(g, 10, 1);
  const added = water(g, 10);
  assert.ok(added > 0);
  assert.ok(moistureAt(g, 10, 1) > before);
  for (let i = 0; i < 10; i++) water(g, 10, 2, 5);
  for (const v of g.moisture) assert.ok(v <= 1);
  assert.equal(moistureAt(g, 25, 1), createGarden('wet').moisture[25]);
});

test('without rain the topsoil dries; with rain it gets wetter', () => {
  const dry = createGarden('dry', { volunteers: false });
  const wet = createGarden('dry', { volunteers: false });
  run(dry, 200, { rain: 0, evaporation: 0.01 });
  run(wet, 200, { rain: 1, evaporation: 0.002 });
  assert.ok(stats(wet).moisture > stats(dry).moisture + 0.1);
});

test('a plant in drought wilts and dies, then is cleared away', () => {
  const g = createGarden('drought', { volunteers: false });
  const p = plant(g, 0, 12);
  run(g, 60, { rain: 0.3 });
  g.moisture.fill(0);
  let died = false;
  for (let t = 0; t < 1200 && g.plants.includes(p); t++) {
    g.moisture.fill(0);
    step(g, { rain: 0, evaporation: 0.05 });
    if (p.dead) died = true;
  }
  assert.ok(died, 'never died');
  assert.ok(!g.plants.includes(p), 'never cleared');
});

test('the canopy shades what grows beneath it', () => {
  const g = createGarden('shade', { volunteers: false });
  plant(g, 0, 10);
  run(g, 120, { rain: 0.3 });
  computeLight(g, 1);
  assert.equal(lightAt(g, 0, SKY), 1);
  const col = g.plants[0].cells.filter((c) => c.kind !== 'root' && c.x === 10).length;
  if (col > 1) assert.ok(lightAt(g, 10, 1) < 1);
  assert.equal(lightAt(g, 10, -1), 0);
});

test('pruning a stem removes it and everything above it, and the stump can regrow', () => {
  const g = createGarden('cut', { volunteers: false });
  const p = plant(g, 0, 10);
  run(g, 150, { rain: 0.3 });
  const stem = p.cells.find((c) => c.kind === 'stem' && c.y === 2);
  assert.ok(stem);
  const before = p.cells.length;
  const removed = prune(g, stem.x, stem.y);
  assert.ok(removed >= 1);
  assert.equal(p.cells.length, before - removed);
  assert.equal(ownerAt(g, stem.x, stem.y), -1);
  for (const c of p.cells) if (c.kind !== 'root') assert.ok(c.y < 2 || c.x !== stem.x || c.parent !== stem.id);
  assert.ok(p.cells.some((c) => c.kind === 'stem' && c.tip), 'a tip to regrow from');
});

test('pruning the seed cell removes the whole plant, roots and all', () => {
  const g = createGarden('uproot', { volunteers: false });
  const p = plant(g, 3, 7);
  run(g, 50);
  const n = p.cells.length;
  assert.equal(prune(g, 7, 1), n);
  assert.equal(g.plants.length, 0);
  for (const v of g.air) assert.equal(v, -1);
  for (const v of g.ground) assert.equal(v, -1);
});

test('pruning empty ground does nothing', () => {
  const g = createGarden('nothing');
  assert.equal(prune(g, 5, 5), 0);
  assert.equal(prune(g, -3, 5), 0);
});

test('a gust shakes every flower, in left to right order, and sows at most three seeds', () => {
  const g = grown('wind', 200);
  const flowers = stats(g).flowers;
  const plantsBefore = g.plants.length;
  const shaken = gust(g, 1, 1);
  assert.equal(shaken.length, flowers);
  for (let i = 1; i < shaken.length; i++) assert.ok(shaken[i].x >= shaken[i - 1].x);
  assert.ok(g.plants.length - plantsBefore <= 3);
  assert.ok(g.gust > 0);
  run(g, 200);
  assert.ok(g.gust < 0.01, 'the wind dies down');
});

test('an empty bed is eventually visited by volunteer seedlings', () => {
  const g = createGarden('empty');
  run(g, 400);
  assert.ok(g.plants.length > 0);
  const off = createGarden('empty', { volunteers: false });
  run(off, 400);
  assert.equal(off.plants.length, 0);
});

test('step reports sprouts and deaths as events', () => {
  const g = createGarden('events', { volunteers: false });
  plant(g, 1, 3);
  let types = new Set();
  for (let t = 0; t < 900; t++) for (const e of step(g, { rain: 0.1 })) types.add(e.type);
  assert.ok(types.has('die') || types.has('seed') || types.has('gone'), [...types].join());
});
