import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVisitors, stepVisitors, ring, startle, openFlowers, visitorTarget, wingOpen, flowerKey, MAX_VISITORS } from '../docs/js/visitors.js';
import { createGarden, plant, step as growStep } from '../docs/js/garden.js';
import { PRESETS, environment } from '../docs/js/presets.js';
import { parsePlants } from '../docs/js/state.js';

function bed() {
  const g = createGarden('moss-417');
  for (const p of parsePlants(PRESETS.calm.plants)) plant(g, p.sp, p.x);
  for (let i = 0; i < 110; i++) growStep(g, environment(0, PRESETS.calm));
  return g;
}
const run = (v, g, seconds, env = {}) => { for (let i = 0; i < seconds * 60; i++) stepVisitors(v, g, 1 / 60, env); };

test('a garden attracts more visitors as it blooms, up to a cap, and none in heavy rain', () => {
  assert.equal(visitorTarget(0, 0), 0);
  assert.equal(visitorTarget(1, 0), 1);
  assert.equal(visitorTarget(500, 0), MAX_VISITORS);
  assert.equal(visitorTarget(500, 0.75), 0);
});

test('visitors arrive and land on real open flowers, one to a flower', () => {
  const g = bed(), v = createVisitors('a');
  let landed = 0;
  for (let s = 0; s < 40; s++) {
    run(v, g, 1);
    const flowers = openFlowers(g);
    const resting = v.list.filter((b) => b.state === 'rest');
    landed += resting.length;
    for (const b of resting) assert.ok(flowers.has(b.key));
    assert.equal(new Set(resting.map((b) => b.key)).size, resting.length);
    assert.ok(v.list.length <= MAX_VISITORS);
    for (const b of v.list) assert.ok([b.x, b.y, b.vx, b.vy].every(Number.isFinite) && b.y >= 0.8);
  }
  assert.ok(landed > 20, `only ${landed} landings seen`);
});

test('visitors never change the garden', () => {
  const g = bed(), before = JSON.stringify(g), v = createVisitors('a');
  run(v, g, 20, { wind: 0.2 });
  assert.equal(JSON.stringify(g), before);
});

test('the same seed flies the same way', () => {
  const g = bed(), a = createVisitors('a'), b = createVisitors('a');
  run(a, g, 10); run(b, g, 10);
  assert.deepEqual(a.list, b.list);
});

test('a ringing flower calls the nearest free visitor, and lifts one already sitting there', () => {
  const g = bed(), v = createVisitors('a');
  run(v, g, 20);
  for (const b of v.list) b.busy = 0;
  const taken = new Set(v.list.map((b) => b.key));
  const [key, f] = [...openFlowers(g)].find(([k, c]) => !taken.has(k) && v.list.some((b) => Math.hypot(b.x - c.x, b.y - c.y) < 8));
  const called = ring(v, key, f.x, f.y);
  assert.equal(called.key, key);
  assert.equal(ring(v, key, f.x, f.y), null, 'one answer per flower');
  for (let i = 0; i < 600 && called.state !== 'rest'; i++) stepVisitors(v, g, 1 / 60);
  assert.equal(called.key, key);
  assert.equal(called.state, 'rest');
  assert.equal(ring(v, key, f.x, f.y), called);
  assert.equal(called.state, 'fly');
  assert.ok(called.vy > 0);
});

test('a touch startles only those close by', () => {
  const g = bed(), v = createVisitors('a');
  run(v, g, 20);
  const b = v.list[0];
  const near = v.list.filter((o) => Math.hypot(o.x - b.x, o.y - b.y) <= 2.5).length;
  assert.equal(startle(v, b.x, b.y), near);
  assert.equal(b.state, 'fly');
  assert.equal(startle(v, 999, 999), 0);
});

test('a strong gust keeps everyone off the flowers', () => {
  const g = bed(), v = createVisitors('a');
  run(v, g, 20);
  run(v, g, 0.1, { wind: 0.9 });
  assert.ok(v.list.every((b) => b.state !== 'rest'));
});

test('rain sends everyone home, and an empty bed has no visitors', () => {
  const g = bed(), v = createVisitors('a');
  run(v, g, 20);
  assert.ok(v.list.length > 0);
  run(v, g, 30, { rain: 0.75 });
  assert.equal(v.list.length, 0);
  run(v, createGarden('x'), 10);
  assert.equal(v.list.length, 0);
});

test('with reduced motion visitors sit still on flowers', () => {
  const g = bed(), v = createVisitors('a');
  run(v, g, 1, { still: true });
  assert.ok(v.list.length > 0);
  const spots = JSON.stringify(v.list.map((b) => [b.key, b.x, b.y]));
  assert.ok(v.list.every((b) => b.state === 'rest' && openFlowers(g).has(b.key)));
  run(v, g, 5, { still: true });
  assert.equal(JSON.stringify(v.list.map((b) => [b.key, b.x, b.y])), spots);
  assert.equal(wingOpen(v.list[0], true), wingOpen(v.list[0], true));
});

test('wings stay between folded and flat, and keys match the flash keys', () => {
  for (const state of ['rest', 'fly']) for (let age = 0; age < 8; age += 0.03) {
    const w = wingOpen({ state, age, phase: 1 });
    assert.ok(w >= 0 && w <= 1);
  }
  assert.equal(flowerKey(3, 4, 5), '3:4:5');
});
