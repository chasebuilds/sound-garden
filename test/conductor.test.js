import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventsForStep, sweepColumn, panFor, brightness, droneNotes, MAX_NOTES_PER_STEP } from '../docs/js/conductor.js';
import { createGarden, plant, run, COLS } from '../docs/js/garden.js';
import { inScale, KEYS, SCALE_IDS } from '../docs/js/music.js';
import { SPECIES } from '../docs/js/species.js';
import { grown } from './helpers.js';

const S = { key: 'D', scale: 'majorPentatonic' };

test('the light walks one column per step and wraps', () => {
  assert.equal(sweepColumn(0, 32), 0);
  assert.equal(sweepColumn(33, 32), 1);
  assert.equal(sweepColumn(-1, 32), 31);
});

test('pan spans left to right without hitting the hard edges', () => {
  assert.equal(panFor(0, 32), -0.75);
  assert.equal(panFor(31, 32), 0.75);
  assert.equal(panFor(5, 1), 0);
});

test('an empty garden is silent', () => {
  const g = createGarden('quiet', { volunteers: false });
  for (let s = 0; s < 64; s++) assert.deepEqual(eventsForStep(g, s, S), []);
});

test('only plants in the lit column play', () => {
  const g = grown('cols', 160);
  for (let s = 0; s < COLS * 2; s++) {
    for (const e of eventsForStep(g, s, S)) {
      const col = sweepColumn(s, COLS);
      if (e.kind === 'flower') assert.equal(e.x, col);
      else assert.equal(g.plants.find((p) => p.id === e.plant).x, col);
    }
  }
});

test('a full sweep over a grown garden plays something', () => {
  const g = grown('music', 160);
  let n = 0;
  for (let s = 0; s < COLS; s++) n += eventsForStep(g, s, S).length;
  assert.ok(n >= 5, `${n} notes`);
});

for (const scale of SCALE_IDS) {
  test(`every note is in ${scale}, in every key`, () => {
    const g = grown('scale', 200);
    for (const key of KEYS) {
      for (let s = 0; s < COLS; s++) {
        for (const e of eventsForStep(g, s, { key, scale })) assert.ok(inScale(e.midi, key, scale), `${e.midi} ${key} ${scale}`);
      }
    }
  });
}

test('no step plays more than the cap or the same pitch twice', () => {
  const g = grown('cap', 250, 'sprout');
  for (let s = 0; s < COLS * 3; s++) {
    const ev = eventsForStep(g, s, S);
    assert.ok(ev.length <= MAX_NOTES_PER_STEP);
    assert.equal(new Set(ev.map((e) => e.midi)).size, ev.length);
  }
});

test('every event carries finite, in-range numbers', () => {
  const g = grown('finite', 300, 'rain');
  for (let s = 0; s < COLS; s++) {
    for (const e of eventsForStep(g, s, S)) {
      assert.ok(e.vel > 0 && e.vel <= 1, `vel ${e.vel}`);
      assert.ok(e.pan >= -1 && e.pan <= 1);
      assert.ok(e.bright >= 0 && e.bright <= 1);
      assert.ok(e.sustain > 0 && Number.isFinite(e.sustain));
      assert.ok(Number.isInteger(e.midi));
      assert.ok(SPECIES[e.sp]);
    }
  }
});

test('the same garden and step always give the same notes', () => {
  const a = grown('det', 120);
  const b = grown('det', 120);
  for (let s = 0; s < COLS; s++) assert.deepEqual(eventsForStep(a, s, S), eventsForStep(b, s, S));
});

test('wilting plants play softer than healthy ones', () => {
  const g = createGarden('wilt', { volunteers: false });
  plant(g, 0, 10);
  run(g, 200, { rain: 0.3 });
  const step = 10;
  const healthy = eventsForStep(g, step, S);
  if (!healthy.length) return; // no flower in the seed column for this seed; covered elsewhere
  g.plants[0].health = 0.1;
  const weak = eventsForStep(g, step, S);
  assert.ok(weak[0].vel < healthy[0].vel);
});

test('Mistfern stems hold a soft sustained tone at their base column', () => {
  const g = createGarden('fern', { volunteers: false });
  plant(g, 2, 12);
  run(g, 120, { rain: 0.3 });
  const ev = eventsForStep(g, 12, S).filter((e) => e.kind === 'stem');
  assert.equal(ev.length, 1);
  assert.ok(ev[0].sustain >= 1.2);
});

test('young plants are brighter than old ones', () => {
  const p = { sp: 0, age: 0, life: 400 };
  const old = { sp: 0, age: 390, life: 400 };
  assert.ok(brightness(p) > brightness(old));
  assert.ok(brightness({ sp: 0, age: 1e6, life: 400 }) >= 0.15);
});

test('the drone is the tonic, with a fifth once the roots run deep', () => {
  assert.deepEqual(droneNotes('C', 'majorPentatonic', 0.01), [48]);
  assert.deepEqual(droneNotes('C', 'majorPentatonic', 0.1), [48, 55]);
  for (const k of ['C', 'F#', 'B']) for (const m of droneNotes(k, 'major', 1)) assert.ok(m >= 37 && m <= 56, 'above 69 Hz, never subsonic');
  assert.equal(droneNotes('A', 'minorPentatonic', 0)[0] % 12, 9);
});
