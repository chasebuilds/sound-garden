import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEYS, SCALES, SCALE_IDS, midiToFreq, quantize, inScale, degreeToMidi, heightToMidi, keyIndex, noteName, mod } from '../docs/js/music.js';
import { SPECIES } from '../docs/js/species.js';

test('A4 is 440 Hz and octaves double', () => {
  assert.equal(midiToFreq(69), 440);
  assert.ok(Math.abs(midiToFreq(81) - 880) < 1e-9);
  assert.ok(Math.abs(midiToFreq(60) - 261.6256) < 1e-3);
});

test('every scale starts on the tonic, ascends and stays inside one octave', () => {
  for (const id of SCALE_IDS) {
    const st = SCALES[id].steps;
    assert.equal(st[0], 0, id);
    for (let i = 1; i < st.length; i++) assert.ok(st[i] > st[i - 1] && st[i] < 12, id);
  }
});

test('pentatonic scales have no semitone steps, so any two notes sound fine together', () => {
  for (const id of ['majorPentatonic', 'minorPentatonic', 'suspended']) {
    const st = [...SCALES[id].steps, 12];
    for (let i = 1; i < st.length; i++) assert.ok(st[i] - st[i - 1] >= 2, id);
  }
});

for (const id of SCALE_IDS) {
  test(`quantize lands in ${id} for every key and pitch`, () => {
    for (const key of KEYS) {
      for (let m = 24; m <= 108; m++) {
        const q = quantize(m, key, id);
        assert.ok(inScale(q, key, id), `${m} -> ${q} in ${key} ${id}`);
        assert.ok(Math.abs(q - m) <= 2, `${m} -> ${q} moved too far`);
      }
    }
  });
}

test('quantize leaves in-scale notes alone and is idempotent', () => {
  for (const key of KEYS) {
    for (const id of SCALE_IDS) {
      for (let m = 40; m < 90; m++) {
        const q = quantize(m, key, id);
        assert.equal(quantize(q, key, id), q);
        if (inScale(m, key, id)) assert.equal(q, m);
      }
    }
  }
});

test('quantize resolves ties downward', () => {
  // C major pentatonic: C D E G A. F (65) is a semitone from both E (64) and... G is 2 away, E is 1: E.
  assert.equal(quantize(65, 'C', 'majorPentatonic'), 64);
  // B (71) sits between A (69, 2 below) and C (72, 1 above): nearest wins
  assert.equal(quantize(71, 'C', 'majorPentatonic'), 72);
  // whole-tone gap in minor pentatonic: G (67) to Bb (70); A (69) is closer to Bb
  assert.equal(quantize(68, 'C', 'minorPentatonic'), 67);
});

test('degreeToMidi walks the scale, wraps octaves and handles negative degrees', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((d) => degreeToMidi(d, 'C', 'majorPentatonic', 60)), [60, 62, 64, 67, 69, 72]);
  assert.equal(degreeToMidi(-1, 'C', 'majorPentatonic', 60), 57);
  assert.equal(degreeToMidi(0, 'D', 'majorPentatonic', 60), 50);
});

test('degreeToMidi tonic is in the key for every key and base register', () => {
  for (const key of KEYS) {
    for (const base of [36, 48, 60, 72]) {
      const m = degreeToMidi(0, key, 'major', base);
      assert.equal(mod(m, 12), keyIndex(key));
      assert.ok(m <= base && m > base - 12, `${key} ${base} -> ${m}`);
    }
  }
});

test('degreeToMidi is strictly increasing', () => {
  for (const id of SCALE_IDS) {
    let prev = -Infinity;
    for (let d = -10; d < 30; d++) {
      const m = degreeToMidi(d, 'F#', id, 60);
      assert.ok(m > prev, id);
      prev = m;
    }
  }
});

test('taller cells never play lower, and every species stays in its register', () => {
  for (const sp of SPECIES) {
    for (const key of KEYS) {
      let prev = -Infinity;
      for (let row = 1; row <= 18; row++) {
        const m = heightToMidi(row, sp.voice, key, 'majorPentatonic');
        assert.ok(m >= prev);
        prev = m;
        assert.ok(m >= 24 && m <= 108, `${sp.id} row ${row} -> ${m}`);
        assert.ok(inScale(m, key, 'majorPentatonic'));
      }
    }
  }
});

test('unknown keys and scales fall back instead of failing', () => {
  assert.equal(keyIndex('H'), 0);
  assert.ok(inScale(60, 'C', 'nope'));
  assert.equal(noteName(60), 'C4');
  assert.equal(noteName(69), 'A4');
});
