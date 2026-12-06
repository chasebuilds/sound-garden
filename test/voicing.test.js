import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recipe, audibleOscs, droneLevel } from '../docs/js/voicing.js';
import { SPECIES } from '../docs/js/species.js';

const finiteDeep = (o, path = 'r') => {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${path}.${k} = ${v}`);
    else if (v && typeof v === 'object') finiteDeep(v, `${path}.${k}`);
  }
};

test('every species gives a finite recipe with a bounded peak, even from garbage input', () => {
  const inputs = [
    { midi: 60, vel: 0.8, bright: 0.5, sustain: 0.4 },
    { midi: NaN, vel: NaN, bright: NaN, sustain: NaN },
    { midi: 400, vel: 50, bright: -3, sustain: 1e9 },
    { midi: -50, vel: -1, bright: 9, sustain: -2 },
  ];
  SPECIES.forEach((sp, i) => {
    for (const ev of inputs) {
      const r = recipe({ ...ev, sp: i });
      finiteDeep(r);
      assert.ok(r.peak >= 0 && r.peak <= 0.6, `${sp.id} peak ${r.peak}`);
      assert.ok(r.freq >= 30 && r.freq <= 4200);
      assert.ok(r.attack >= 0.002);
      assert.ok(r.oscs.length >= 2);
      for (const o of r.oscs) assert.ok(o.gain >= 0 && o.gain <= 1);
    }
  });
});

test('a NaN pitch is clamped rather than turning into a NaN frequency', () => {
  const r = recipe({ sp: 0, midi: NaN, vel: 0.5 });
  assert.ok(Number.isFinite(r.freq));
});

test('louder velocity means louder notes, high notes are tilted down', () => {
  const soft = recipe({ sp: 0, midi: 72, vel: 0.2 });
  const loud = recipe({ sp: 0, midi: 72, vel: 0.9 });
  assert.ok(loud.peak > soft.peak);
  const low = recipe({ sp: 4, midi: 69, vel: 0.8 });
  const high = recipe({ sp: 4, midi: 96, vel: 0.8 });
  assert.ok(high.peak < low.peak);
});

test('brighter (younger) plants open the filter', () => {
  for (let i = 0; i < SPECIES.length; i++) {
    const dark = recipe({ sp: i, midi: 60, vel: 0.7, bright: 0 });
    const bright = recipe({ sp: i, midi: 60, vel: 0.7, bright: 1 });
    if (dark.filter.type === 'lowpass') assert.ok(bright.filter.freq >= dark.filter.freq, SPECIES[i].id);
  }
});

test('the pad sustains, the bell and chime ring out', () => {
  assert.ok(recipe({ sp: 2, midi: 55, vel: 0.5, sustain: 1 }).sustain > 0);
  assert.equal(recipe({ sp: 0, midi: 72, vel: 0.5 }).sustain, 0);
  assert.equal(recipe({ sp: 4, midi: 84, vel: 0.5 }).sustain, 0);
});

test('partials near Nyquist are dropped so nothing aliases', () => {
  const r = recipe({ sp: 4, midi: 108, vel: 0.5, bright: 1 });
  const kept = audibleOscs(r, 22050);
  for (const o of kept) assert.ok(r.freq * o.ratio < 16000);
  assert.ok(kept.length < r.oscs.length);
  assert.ok(audibleOscs(r, 8000).length <= kept.length);
});

test('drone level grows with roots, is silent without plants and never exceeds its cap', () => {
  assert.equal(droneLevel(50, 0), 0);
  assert.ok(droneLevel(40, 3) > droneLevel(10, 3));
  assert.ok(droneLevel(1e6, 9) <= 0.04 + 1e-12);
  assert.equal(droneLevel(NaN, 2), 0);
});
