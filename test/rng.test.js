import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, hashString, seedState, randomSeedName } from '../docs/js/rng.js';

test('same seed, same stream; different seeds, different streams', () => {
  const a = createRng('moss'), b = createRng('moss'), c = createRng('fern');
  const sa = Array.from({ length: 20 }, a.next);
  assert.deepEqual(sa, Array.from({ length: 20 }, b.next));
  assert.notDeepEqual(sa, Array.from({ length: 20 }, c.next));
});

test('values are in [0, 1) and roughly uniform', () => {
  const r = createRng(42);
  const bins = new Array(10).fill(0);
  for (let i = 0; i < 20000; i++) {
    const v = r.next();
    assert.ok(v >= 0 && v < 1);
    bins[Math.floor(v * 10)]++;
  }
  for (const b of bins) assert.ok(b > 1700 && b < 2300);
});

test('the state can be saved and resumed mid-stream', () => {
  const a = createRng('x');
  a.next(); a.next();
  const b = createRng('y');
  b.state = a.state;
  assert.equal(a.next(), b.next());
});

test('helpers: int, pick, chance stay in range', () => {
  const r = createRng(1);
  for (let i = 0; i < 1000; i++) {
    const n = r.int(7);
    assert.ok(Number.isInteger(n) && n >= 0 && n < 7);
    assert.ok(['a', 'b'].includes(r.pick(['a', 'b'])));
    assert.equal(typeof r.chance(0.5), 'boolean');
  }
  assert.equal(r.chance(0), false);
});

test('seed states are never zero and hashing is stable', () => {
  assert.notEqual(seedState(0), 0);
  assert.equal(hashString('garden'), hashString('garden'));
  assert.notEqual(hashString('garden'), hashString('gardem'));
  assert.equal(seedState(''), hashString(''));
});

test('random seed names are short and URL safe', () => {
  for (let i = 0; i < 50; i++) assert.match(randomSeedName(), /^[a-z]+-\d{3}$/);
});
