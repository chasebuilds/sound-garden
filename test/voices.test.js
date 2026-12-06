import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoicePool, envelope, safeGain, densityGain, SILENCE, MAX_VOICES } from '../docs/js/voices.js';

test('safeGain turns NaN, Infinity and negatives into silence and caps the rest', () => {
  assert.equal(safeGain(NaN), 0);
  assert.equal(safeGain(Infinity), 0);
  assert.equal(safeGain(-1), 0);
  assert.equal(safeGain(3), 1);
  assert.equal(safeGain(0.5, 0.4), 0.4);
  assert.equal(safeGain(undefined), 0);
});

test('the pool never holds more than its maximum', () => {
  const pool = createVoicePool(8);
  for (let i = 0; i < 500; i++) {
    const t = i * 0.05;
    pool.allocate(t, t + 0.3 + (i % 7) * 0.4, i % 3 === 0 ? 1 : 0);
    assert.ok(pool.voices.length <= 8);
  }
});

test('finished voices are released before anything is stolen', () => {
  const pool = createVoicePool(2);
  pool.allocate(0, 1);
  pool.allocate(0, 1);
  const { victim } = pool.allocate(2, 3);
  assert.equal(victim, null);
  assert.equal(pool.stolen, 0);
});

test('when full, the oldest low-priority voice is stolen and reported', () => {
  const pool = createVoicePool(3);
  pool.allocate(0, 10, 1, 'drone');
  pool.allocate(1, 10, 0, 'old pluck');
  pool.allocate(2, 10, 0, 'new pluck');
  const { victim } = pool.allocate(3, 4, 0, 'bell');
  assert.equal(victim.data, 'old pluck');
  assert.equal(pool.stolen, 1);
  assert.ok(pool.voices.some((v) => v.data === 'drone'));
});

test('high priority voices are stolen only when nothing else is left', () => {
  const pool = createVoicePool(2);
  pool.allocate(0, 10, 1, 'a');
  pool.allocate(1, 10, 1, 'b');
  assert.equal(pool.allocate(2, 4, 0, 'c').victim.data, 'a');
});

test('active counts only voices sounding right now', () => {
  const pool = createVoicePool(MAX_VOICES);
  pool.allocate(0, 1);
  pool.allocate(0.5, 2);
  pool.allocate(0.6, 6);
  assert.equal(pool.active(0.7), 3);
  assert.equal(pool.active(1.5), 2);
  assert.equal(pool.active(5.5), 1);
  assert.equal(pool.active(0.55), 2, 'not yet started');
});

function check(env, t0) {
  const ev = env.events;
  assert.deepEqual(ev[0], ['setValueAtTime', 0, t0], 'starts from silence');
  assert.equal(ev.at(-1)[0], 'linearRampToValueAtTime');
  assert.equal(ev.at(-1)[1], 0, 'ends at exactly zero');
  let t = -Infinity;
  for (const [method, value, time] of ev) {
    assert.ok(Number.isFinite(value) && Number.isFinite(time));
    assert.ok(time >= t, 'events in time order');
    t = time;
    if (method === 'exponentialRampToValueAtTime') assert.ok(value >= SILENCE, 'exponential ramps need a positive target');
  }
  assert.ok(env.end >= t);
}

test('percussive envelopes start and end at zero with no zero exponential target', () => {
  check(envelope({ t0: 2, peak: 0.4, attack: 0.002, decay: 1.5 }), 2);
});

test('sustained envelopes hold, then release to zero', () => {
  const e = envelope({ t0: 1, peak: 0.3, attack: 0.5, decay: 0.4, sustain: 0.6, hold: 2, release: 1 });
  check(e, 1);
  assert.ok(Math.abs(e.end - (1 + 0.5 + 0.4 + 2 + 1 + 0.01)) < 1e-9);
});

test('attack never drops below 3 ms, so no note can click on', () => {
  const e = envelope({ t0: 0, peak: 1, attack: 0, decay: 0.1 });
  assert.equal(e.events[1][2], 0.003);
});

test('a NaN peak gives a silent but valid envelope', () => {
  const e = envelope({ t0: 0, peak: NaN, decay: 0.2 });
  check(e, 0);
  for (const [, v] of e.events) assert.ok(v <= SILENCE);
});

test('density gain falls as notes pile up and stays positive', () => {
  assert.equal(densityGain(0), 1);
  let prev = 1;
  for (let n = 1; n < 100; n++) {
    const g = densityGain(n);
    assert.ok(g < prev && g > 0);
    prev = g;
  }
  assert.equal(densityGain(-5), 1);
});
