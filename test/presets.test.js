import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, PRESET_IDS, SEASONS, SEASON_STEPS, seasonAt, seasonPhase, environment, activeScale } from '../docs/js/presets.js';
import { SCALES, KEYS } from '../docs/js/music.js';
import { parsePlants } from '../docs/js/state.js';
import { createGarden, plant, MAX_PLANTS } from '../docs/js/garden.js';

test('the four promised presets exist', () => {
  assert.deepEqual(PRESET_IDS, ['calm', 'rain', 'night', 'sprout']);
});

for (const id of PRESET_IDS) {
  test(`preset ${id} is valid and every planting takes`, () => {
    const p = PRESETS[id];
    assert.ok(KEYS.includes(p.key));
    assert.ok(p.scale in SCALES);
    assert.ok(p.bpm >= 40 && p.bpm <= 160);
    assert.ok(p.swing >= 0 && p.swing <= 0.4);
    const list = parsePlants(p.plants);
    assert.equal(list.length, p.plants.split('.').length, 'no dropped plantings');
    assert.ok(list.length <= MAX_PLANTS);
    const g = createGarden('p');
    for (const q of list) assert.ok(plant(g, q.sp, q.x), `${id} ${q.sp}@${q.x}`);
  });
}

test('seasons cycle spring, summer, autumn, winter, and back', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map((k) => seasonAt(k * SEASON_STEPS).id), ['spring', 'summer', 'autumn', 'winter', 'spring']);
  assert.equal(seasonAt(SEASON_STEPS - 1).id, 'spring');
  assert.equal(seasonAt(-50).id, 'spring');
  assert.equal(seasonPhase(SEASON_STEPS / 2), 0.5);
});

test('every season has a real scale and sane weather', () => {
  for (const s of SEASONS) {
    assert.ok(s.scale in SCALES);
    assert.ok(s.growth > 0 && s.sun > 0 && s.heat > 0);
  }
});

test('seasons override the chosen scale only when switched on', () => {
  const st = { scale: 'dorian', seasons: false, rain: 0.1, night: false };
  assert.equal(activeScale(SEASON_STEPS * 3, st), 'dorian');
  assert.equal(activeScale(SEASON_STEPS * 3, { ...st, seasons: true }), 'minorPentatonic');
});

test('environment stays in range for any step and settings', () => {
  for (const night of [false, true]) {
    for (const seasons of [false, true]) {
      for (let step = 0; step < SEASON_STEPS * 5; step += 37) {
        const e = environment(step, { rain: 1, night, seasons });
        assert.ok(e.rain >= 0 && e.rain <= 1);
        assert.ok(e.sun > 0 && e.sun <= 1);
        for (const v of Object.values(e)) assert.ok(Number.isFinite(v));
      }
    }
  }
});
