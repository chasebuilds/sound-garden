// Game Lab: the challenge rules, driven through the real garden, conductor and presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { snapshot, plant, COLS } from '../docs/js/garden.js';
import { SPECIES } from '../docs/js/species.js';
import { parsePlants } from '../docs/js/state.js';
import {
  CHALLENGES, TIERS, challengeById, makeStartGarden, createTracker, observe, noteAction, check, starsFor, seedsLeft,
  dailyNumber, dailyFor, DAILY_EPOCH, shareText, emojiLine, formatTime, attemptSeconds,
  emptySave, recordResult, recordDaily, totalStars, parseSave, SPECIES_EMOJI,
} from '../docs/js/challenges.js';
import { attempt, steps, use } from './helpers-lab.js';

const SWEEP = COLS;
const def = (id) => challengeById(id);
const flowers = (g) => g.plants.filter((p) => !p.dead).reduce((n, p) => n + p.cells.filter((c) => c.kind === 'flower').length, 0);

test('twelve challenges in three tiers of four, each fully described', () => {
  assert.equal(CHALLENGES.length, 12);
  assert.equal(new Set(CHALLENGES.map((c) => c.id)).size, 12);
  for (const t of TIERS) assert.equal(CHALLENGES.filter((c) => c.tier === t.id).length, 4, t.id);
  for (const c of CHALLENGES) {
    assert.ok(c.title && c.desc && c.unit, c.id);
    assert.ok(c.target > 0 && c.stars.three <= c.stars.two, c.id);
    assert.ok(['sweeps', 'seeds'].includes(c.stars.by), c.id);
    assert.ok(c.start.seed, c.id);
  }
});

test('starting gardens are deterministic and match their setup', () => {
  for (const c of CHALLENGES) assert.equal(snapshot(makeStartGarden(c)), snapshot(makeStartGarden(c)), c.id);
  for (const c of CHALLENGES.filter((x) => x.setup === 'empty')) {
    const g = makeStartGarden(c);
    assert.equal(g.plants.length, 0, c.id);
    assert.equal(g.volunteers, false, c.id);
  }
  const dry = makeStartGarden(def('soak'));
  const wet = makeStartGarden({ ...def('soak'), setup: null });
  assert.ok(dry.moisture.reduce((a, v) => a + v, 0) < wet.moisture.reduce((a, v) => a + v, 0) * 0.3);
});

test('an idle player completes none of the planting challenges', () => {
  for (const id of ['first-bloom', 'tiny-tune', 'choir', 'full-chord', 'echo', 'soak', 'bonsai']) {
    const a = attempt(def(id));
    assert.equal(steps(a, SWEEP * 12).done, false, id);
  }
});

test('first bloom: one seed is enough, and it earns three stars when quick', () => {
  const a = attempt(def('first-bloom'));
  use(a, '0', 5);
  const r = steps(a, SWEEP * 12);
  assert.equal(r.done, true);
  assert.equal(a.t.seeds, 1);
  assert.equal(r.stars, 3);
});

test('seed budgets: seedsLeft counts down and a failed plant is not a seed', () => {
  const a = attempt(def('first-bloom'));
  assert.equal(seedsLeft(a.def, a.t), 3);
  use(a, '0', 5);
  use(a, '1', 5); // that column is taken, nothing planted
  assert.equal(a.t.seeds, 1);
  assert.equal(seedsLeft(a.def, a.t), 2);
  assert.equal(seedsLeft({ ...a.def, budget: undefined }, a.t), null);
  use(a, '1', 9); use(a, '2', 13);
  assert.equal(seedsLeft(a.def, a.t), 0);
  assert.equal(use(a, '3', 20), false, 'the helper refuses past the budget, like the app does');
});

test('gust of glory: an early gust falls short, a gust at full bloom completes', () => {
  const early = attempt(def('gust'));
  steps(early, 1);
  use(early, 'wind', 5);
  assert.equal(steps(early, 2).done, false);
  assert.ok(early.t.bestGust > 0 && early.t.bestGust < 28);

  const a = attempt(def('gust'));
  for (let i = 0; i < SWEEP * 20 && !a.result?.done; i++) {
    steps(a, 1);
    if (flowers(a.g) >= 28 && a.t.bestGust === 0) use(a, 'wind', 5);
  }
  assert.equal(a.result.done, true);
});

test('tiny tune: six well-spread seeds sing ten notes in one sweep', () => {
  const a = attempt(def('tiny-tune'));
  [[0, 4], [1, 8], [4, 12], [0, 16], [1, 20], [4, 24]].forEach(([sp, x]) => use(a, String(sp), x));
  const r = steps(a, SWEEP * 20);
  assert.equal(r.done, true);
  assert.ok(a.t.bestSweep >= 10);
});

test('bouquet: a handful of seeds opens fourteen flowers; an idle bed never does', () => {
  const a = attempt(def('bouquet'));
  [[0, 2], [1, 8], [1, 14], [0, 20], [1, 26], [0, 29]].forEach(([sp, x]) => use(a, String(sp), x));
  assert.equal(steps(a, SWEEP * 20).done, true);
  assert.equal(steps(attempt(def('bouquet')), SWEEP * 20).done, false);
});

test('glass choir counts only Glass lilies, and needs all three in bloom at once', () => {
  const two = attempt(def('choir'));
  use(two, '4', 4); use(two, '4', 10); use(two, '0', 16); use(two, '1', 22);
  steps(two, SWEEP * 3); // later a lily may self-seed, which is fair play; early on there are only two
  assert.equal(two.result.done, false);
  assert.equal(two.t.maxBloom[4], 2);

  const three = attempt(def('choir'));
  use(three, '4', 4); use(three, '4', 10); use(three, '4', 16);
  assert.equal(steps(three, SWEEP * 15).done, true);
});

test('full chord needs all five voices; four are not enough', () => {
  const four = attempt(def('full-chord'));
  [[0, 2], [1, 8], [2, 14], [4, 26]].forEach(([sp, x]) => use(four, String(sp), x));
  steps(four, SWEEP * 20);
  assert.equal(four.result.done, false);
  assert.ok(four.t.bestVoices <= 4);

  const five = attempt(def('full-chord'));
  [[0, 2], [1, 8], [2, 14], [3, 20], [4, 26]].forEach(([sp, x]) => use(five, String(sp), x));
  const r = steps(five, SWEEP * 20);
  assert.equal(r.done, true);
  assert.equal(r.stars, 3, 'five seeds is the three-star play');
});

test('soak: dragging water across the bed completes it; the dry bed alone does not', () => {
  const a = attempt(def('soak'));
  assert.equal(check(a.def, a.g, a.t).done, false);
  for (let round = 0; round < 12 && !a.result?.done; round++) {
    for (let x = 1; x < COLS; x += 3) use(a, 'water', x);
    steps(a, 2);
  }
  assert.equal(a.result.done, true);
  assert.ok(a.t.waters > 5);
});

test('bonsai: cutting a tall plant to its base and letting it bloom low completes it', () => {
  const a = attempt(def('bonsai'));
  steps(a, 1); // the tracker has to see the plant tall before it is cut
  const p = a.g.plants.find((q) => q.sp === 4 && q.x === 9);
  const cut = p.cells.find((c) => c.kind === 'stem' && c.parent === 1 && c.y === 2);
  use(a, 'prune', cut.x, cut.y);
  const r = steps(a, SWEEP * 12);
  assert.equal(r.done, true);
  assert.ok(a.t.pruned.has(p.id));
});

test('bonsai: trimming a short plant, or a plant nobody pruned, does not count', () => {
  const short = attempt(def('bonsai'));
  steps(short, 1);
  const p = short.g.plants.find((q) => q.x === 6); // already only four rows tall
  const cut = p.cells.find((c) => c.kind === 'stem' && c.y === 2);
  use(short, 'prune', cut.x, cut.y);
  steps(short, SWEEP * 12);
  assert.equal(short.t.bonsai, 0);
  assert.equal(short.t.pruned.size, 0);
});

test('night shift: a busy night sweep completes; the same notes by day do not count', () => {
  const a = attempt(def('night-shift'));
  [[0, 2], [1, 6], [2, 10], [4, 14], [1, 18], [4, 22]].forEach(([sp, x]) => use(a, String(sp), x));
  assert.equal(steps(a, SWEEP * 20).done, true);

  const g = makeStartGarden(def('night-shift'));
  const t = createTracker(def('night-shift'));
  const note = { sp: 0, plant: 1, x: 0, y: 4, kind: 'flower' };
  for (let s = 0; s < SWEEP; s++) observe(t, g, s % 2 ? [note, note] : [], s, { night: s !== 7 }); // one daytime step spoils it
  assert.equal(t.bestSweep, SWEEP, 'the sweep was busy');
  assert.equal(t.nightBest, 0, 'but it was not a night sweep');
});

test('echo: one flower on one column rings six sweeps running', () => {
  const a = attempt(def('echo'));
  use(a, '1', 10);
  const r = steps(a, SWEEP * 20);
  assert.equal(r.done, true);
  assert.equal(r.stars, 3, 'one seed');
});

test('echo: the streak resets the moment a sweep skips that column', () => {
  const g = makeStartGarden(def('echo'));
  const t = createTracker(def('echo'));
  const ring = { sp: 1, plant: 1, x: 7, y: 3, kind: 'flower' };
  let s = 0;
  const sweep = (rings) => { for (let i = 0; i < SWEEP; i++, s++) observe(t, g, i === 7 && rings ? [ring] : [], s, {}); };
  sweep(true); sweep(true); sweep(true);
  assert.equal(t.bestStreak, 3);
  sweep(false);
  assert.equal(t.streak[7], 0);
  sweep(true);
  assert.equal(t.streak[7], 1);
  assert.equal(t.bestStreak, 3, 'the best is kept');
});

test('stack: crowded seeds put three notes on one beat', () => {
  const a = attempt(def('stack'));
  [[1, 10], [0, 11], [4, 12], [2, 13], [1, 12], [0, 11]].forEach(([sp, x]) => use(a, String(sp), x));
  assert.equal(steps(a, SWEEP * 24).done, true);
  assert.ok(a.t.bestStep >= 3);
});

test('turn of the year: two season changes with the plants alive; seasons off earns nothing', () => {
  const a = attempt(def('turn-of-the-year'));
  const r = steps(a, SWEEP * 20);
  assert.equal(r.done, true);
  assert.ok(a.t.steps >= 512, 'two 256 step seasons');
  const off = attempt({ ...def('turn-of-the-year'), start: { ...def('turn-of-the-year').start, seasons: false } });
  assert.equal(steps(off, SWEEP * 20).done, false);
  assert.equal(off.t.seasonChanges, 0);
});

test('the sweep clock ignores a sweep that started before the attempt', () => {
  const a = attempt(def('tiny-tune'), 10); // the light is already at column 10
  use(a, '0', 4); use(a, '1', 8);
  steps(a, SWEEP - 10); // reaches the end of that first, partial sweep
  assert.equal(a.t.sweeps, 0);
  steps(a, SWEEP);
  assert.equal(a.t.sweeps, 1);
});

test('check is pure and monotone: same inputs, same answer, never past the target', () => {
  const a = attempt(def('tiny-tune'));
  [[0, 4], [1, 8], [4, 12], [0, 16]].forEach(([sp, x]) => use(a, String(sp), x));
  let last = 0;
  for (let i = 0; i < SWEEP * 6; i++) {
    steps(a, 1);
    const r = check(a.def, a.g, a.t);
    assert.deepEqual(check(a.def, a.g, a.t), r);
    assert.ok(r.progress >= last - 1e-9 && r.progress <= 1);
    assert.ok(r.value <= r.target);
    last = r.progress;
  }
});

test('the same moves always give the same result', () => {
  const run = () => {
    const a = attempt(def('choir'));
    use(a, '4', 4); use(a, '4', 10); use(a, '4', 16);
    steps(a, SWEEP * 15);
    return [a.result, a.t.steps, snapshot(a.g)];
  };
  assert.deepEqual(run(), run());
});

test('stars: by sweeps faster is better, by seeds fewer is better', () => {
  const t = createTracker();
  const bySweeps = { stars: { by: 'sweeps', three: 4, two: 8 } };
  const bySeeds = { stars: { by: 'seeds', three: 2, two: 4 } };
  t.steps = 4 * SWEEP; assert.equal(starsFor(bySweeps, t), 3);
  t.steps = 4 * SWEEP + 1; assert.equal(starsFor(bySweeps, t), 2);
  t.steps = 9 * SWEEP; assert.equal(starsFor(bySweeps, t), 1);
  t.seeds = 2; assert.equal(starsFor(bySeeds, t), 3);
  t.seeds = 4; assert.equal(starsFor(bySeeds, t), 2);
  t.seeds = 5; assert.equal(starsFor(bySeeds, t), 1);
});

test('noteAction only counts a seed when a plant really appeared', () => {
  const g = makeStartGarden(def('first-bloom'));
  const t = createTracker(def('first-bloom'));
  t.lastId = g.nextId;
  noteAction(t, g, '0');
  assert.equal(t.seeds, 0, 'nothing was planted');
  plant(g, 0, 3);
  noteAction(t, g, '0');
  assert.equal(t.seeds, 1);
  noteAction(t, g, 'water'); noteAction(t, g, 'prune');
  assert.deepEqual([t.seeds, t.waters, t.prunes], [1, 1, 1]);
});

// ---------- the Daily Garden ----------

test('daily number counts local days from the epoch, never below 1', () => {
  const e = new Date(DAILY_EPOCH);
  const d1 = new Date(e.getUTCFullYear(), e.getUTCMonth(), e.getUTCDate(), 0, 5);
  assert.equal(dailyNumber(d1), 1);
  assert.equal(dailyNumber(new Date(d1.getFullYear(), d1.getMonth(), d1.getDate(), 23, 59)), 1, 'same day, any hour');
  assert.equal(dailyNumber(new Date(d1.getFullYear(), d1.getMonth(), d1.getDate() + 11, 12)), 12);
  assert.equal(dailyNumber(new Date(2020, 0, 1)), 1);
});

test('the daily garden is the same for everyone and changes each day', () => {
  assert.deepEqual(dailyFor(12), dailyFor(12));
  assert.notDeepEqual(dailyFor(12).start, dailyFor(13).start);
  assert.equal(snapshot(makeStartGarden(dailyFor(12))), snapshot(makeStartGarden(dailyFor(12))));
  for (let n = 1; n <= 60; n++) {
    const d = dailyFor(n);
    assert.ok(d.budget >= 6 && d.budget <= 7, `budget ${n}`);
    assert.equal(d.start.seed, `daily-${n}`);
    const list = parsePlants(d.start.plants);
    assert.ok(list.length >= 3, `a starting garden on day ${n}`);
  }
  const kinds = new Set(Array.from({ length: 60 }, (_, i) => dailyFor(i + 1).kind));
  assert.ok(kinds.size >= 4, 'the goal varies');
});

test('every daily in the first hundred days can be won within the seed budget', () => {
  const cols = [2, 6, 10, 14, 18, 22, 26, 30, 4, 8, 12, 16, 20, 24, 28, 1, 5, 9, 13, 17, 21, 25, 29, 3, 7, 11, 15, 19, 23, 27, 31];
  for (let n = 1; n <= 100; n++) {
    const d = dailyFor(n);
    const a = attempt(d);
    for (let i = 0, ci = n % 7; a.t.seeds < d.budget && ci < cols.length * 2; ci++) {
      if (use(a, String(d.kind === 'bloomSpecies' ? d.sp : (i + n) % 5), cols[ci % cols.length])) i++;
    }
    assert.ok(a.t.seeds <= d.budget);
    assert.equal(steps(a, SWEEP * 40).done, true, `daily #${n} (${d.kind} ${d.target})`);
  }
});

// ---------- the share card ----------

test('share card: number, stars, the garden as emoji, and the time', () => {
  const d = dailyFor(12);
  const g = makeStartGarden(d);
  const text = shareText(d, 3, g, 47, 'https://example.test/#daily=12');
  const [line, link] = text.split('\n');
  assert.match(line, /^Sound Garden Daily #12 ⭐⭐⭐ \S+ in 0:47$/);
  assert.equal(link, 'https://example.test/#daily=12');
  assert.ok(!text.includes(String.fromCharCode(0x2014)));
  assert.equal(shareText(d, 1, g, 5).split(' ')[4], '⭐');
});

test('emoji line follows the garden left to right and is capped', () => {
  const g = makeStartGarden({ ...def('first-bloom'), setup: null, start: { preset: 'sprout', seed: 'emoji' } });
  const line = emojiLine(g);
  const plants = g.plants.filter((p) => !p.dead).sort((a, b) => a.x - b.x);
  assert.deepEqual([...line], plants.slice(0, 12).map((p) => SPECIES_EMOJI[p.sp]));
  assert.ok(plants.length > 12 && [...line].length === 12);
  assert.equal(SPECIES_EMOJI.length, SPECIES.length);
});

test('time formatting and attempt length follow the tempo', () => {
  assert.equal(formatTime(47), '0:47');
  assert.equal(formatTime(125.4), '2:05');
  assert.equal(formatTime(-3), '0:00');
  const t = createTracker();
  t.steps = 120; // 120 eighth notes at 120 bpm is 30 s
  assert.equal(attemptSeconds(t, 120), 30);
});

// ---------- saved progress ----------

test('saved progress keeps the best stars and survives garbage', () => {
  let s = emptySave();
  s = recordResult(s, 'choir', 2);
  s = recordResult(s, 'choir', 1);
  s = recordResult(s, 'gust', 3);
  assert.equal(s.stars.choir, 2);
  assert.equal(totalStars(s), 5);
  assert.deepEqual(parseSave(JSON.stringify(s)).stars, s.stars);
  for (const junk of ['', 'nope', '{"v":2}', '[]', 'null']) assert.deepEqual(parseSave(junk), emptySave());
});

test('daily results keep the better stars, then the faster time', () => {
  let s = recordDaily(emptySave(), 12, 2, 60);
  s = recordDaily(s, 12, 1, 30);
  assert.deepEqual(s.daily[12], { stars: 2, seconds: 60 });
  s = recordDaily(s, 12, 2, 45);
  assert.deepEqual(s.daily[12], { stars: 2, seconds: 45 });
  s = recordDaily(s, 12, 3, 99);
  assert.deepEqual(s.daily[12], { stars: 3, seconds: 99 });
  assert.equal(recordDaily(s, 13, 1, 10).daily[12].stars, 3, 'other days are untouched');
});
