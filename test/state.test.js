import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeHash, encodeHash, parsePlants, formatPlants, presetSettings, DEFAULTS } from '../docs/js/state.js';
import { PRESET_IDS } from '../docs/js/presets.js';
import { KEYS, SCALE_IDS } from '../docs/js/music.js';

test('an empty hash gives the default calm garden', () => {
  const s = decodeHash('');
  assert.equal(s.preset, 'calm');
  assert.equal(s.seed, DEFAULTS.seed);
  assert.equal(s.scale, 'majorPentatonic');
  assert.equal(s.seasons, false);
});

test('encode then decode round-trips every field', () => {
  const s = { ...presetSettings('night', 'fern-123'), key: 'Ab', scale: 'dorian', bpm: 101, swing: 0.27, rain: 0.4, reverb: 0.66, delay: 0.12, volume: 0.5, night: false, seasons: true, plants: 'b1.h5.g30' };
  assert.deepEqual(decodeHash(encodeHash(s)), s);
});

test('round trip holds for every key, scale and preset', () => {
  for (const preset of PRESET_IDS) {
    for (const key of KEYS) {
      for (const scale of SCALE_IDS) {
        const s = { ...presetSettings(preset, 'k-1'), key, scale };
        assert.deepEqual(decodeHash(encodeHash(s)), s);
      }
    }
  }
});

test('decode is idempotent through encode', () => {
  const h = '#seed=x&bpm=999&swing=-2&key=Q&plants=b3.b3.z4.h99.m7';
  const once = decodeHash(h);
  assert.deepEqual(decodeHash(encodeHash(once)), once);
});

test('garbage falls back to safe values and clamps numbers', () => {
  const s = decodeHash('#seed=%3Cscript%3E&preset=evil&key=H&scale=nope&bpm=9999&swing=abc&vol=-3&reverb=NaN&rain=7');
  assert.equal(s.seed, 'script');
  assert.equal(s.preset, 'calm');
  assert.equal(s.key, 'D');
  assert.equal(s.scale, 'majorPentatonic');
  assert.equal(s.bpm, 160);
  assert.equal(s.swing, 0.14);
  assert.equal(s.volume, 0);
  assert.equal(s.reverb, 0.5);
  assert.equal(s.rain, 1);
});

test('an empty or punctuation-only seed falls back to the default', () => {
  assert.equal(decodeHash('#seed=').seed, DEFAULTS.seed);
  assert.equal(decodeHash('#seed=!!!').seed, DEFAULTS.seed);
  assert.equal(decodeHash('#seed=' + 'a'.repeat(80)).seed.length, 32);
});

test('plants parse species letter plus column, dropping junk and duplicates', () => {
  assert.deepEqual(parsePlants('b4.h9.m14'), [{ sp: 0, x: 4 }, { sp: 1, x: 9 }, { sp: 2, x: 14 }]);
  assert.deepEqual(parsePlants('b4.g4.x5.r.12.h32.r31'), [{ sp: 0, x: 4 }, { sp: 3, x: 31 }]);
  assert.deepEqual(parsePlants(''), []);
  assert.deepEqual(parsePlants(null), []);
  assert.equal(parsePlants(Array.from({ length: 40 }, (_, i) => `b${i % 32}`).join('.')).length, 24);
});

test('plants format and parse back unchanged', () => {
  const list = [{ sp: 4, x: 0 }, { sp: 3, x: 17 }, { sp: 1, x: 31 }];
  assert.deepEqual(parsePlants(formatPlants(list)), list);
});

test('an explicit empty plant list stays empty (a cleared garden is shareable)', () => {
  assert.equal(decodeHash('#plants=').plants, '');
});

test('night can be turned off explicitly even on the night preset', () => {
  assert.equal(decodeHash('#preset=night').night, true);
  assert.equal(decodeHash('#preset=night&night=0').night, false);
});

test('the hash holds only plain safe characters', () => {
  const h = encodeHash(decodeHash('#seed=moss-417&plants=b1.h2'));
  assert.match(h, /^#[A-Za-z0-9=&._%-]+$/);
  assert.ok(h.length < 220);
});
