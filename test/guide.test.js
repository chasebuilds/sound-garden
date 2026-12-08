import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STEPS, CELEBRATE_MS, initialState, reduce, isActive, shouldShow, emptyHintVisible, pickColumn, TOOL_HINTS, CONTROL_TITLES, DONE_TEXT, doneText, MIN_DWELL_MS } from '../docs/js/guide.js';

const run = (events, t0 = 0) => events.reduce((s, [type, now = t0]) => reduce(s, { type }, now), initialState());

test('the tour has three steps, each ended by doing the thing', () => {
  assert.deepEqual(STEPS.map((s) => s.on), ['plant', 'note', 'gust']);
});

test('start, then plant, note and gust walk through to the celebration', () => {
  let s = run([['start']]);
  assert.equal(s.i, 0);
  s = reduce(s, { type: 'plant' }, 10);
  assert.equal(s.i, 1);
  s = reduce(s, { type: 'note' }, 10 + MIN_DWELL_MS);
  assert.equal(s.i, 2);
  s = reduce(s, { type: 'gust' }, 10 + MIN_DWELL_MS + 5000);
  assert.equal(s.phase, 'celebrate');
});

test('a step cannot be skipped unseen by an event that arrives at once', () => {
  let s = run([['start'], ['plant', 10]]);
  assert.equal(reduce(s, { type: 'note' }, 10 + MIN_DWELL_MS - 1), s);
});

test('events out of order change nothing', () => {
  const s0 = run([['start']]);
  assert.equal(reduce(s0, { type: 'gust' }, 5), s0);
  assert.equal(reduce(s0, { type: 'note' }, 5), s0);
  assert.equal(reduce(initialState(), { type: 'plant' }, 5).phase, 'idle');
});

test('step one waits for the person, however long', () => {
  const s0 = run([['start']]);
  assert.equal(reduce(s0, { type: 'tick' }, 10 * 60 * 1000), s0);
});

test('later steps time out so the tour never blocks, and a timed-out end skips the party', () => {
  let s = run([['start'], ['plant', 1]]);
  s = reduce(s, { type: 'tick' }, 1 + STEPS[1].maxMs);
  assert.equal(s.i, 2);
  s = reduce(s, { type: 'tick' }, 1 + STEPS[1].maxMs + STEPS[2].maxMs);
  assert.equal(s.phase, 'done');
});

test('guided time after the first tap stays under 20 seconds', () => {
  assert.ok(STEPS[1].maxMs + STEPS[2].maxMs + CELEBRATE_MS < 20000);
});

test('celebration ends by itself', () => {
  let s = run([['start'], ['plant', 0], ['note', MIN_DWELL_MS], ['gust', MIN_DWELL_MS + 2000]]);
  const t = MIN_DWELL_MS + 2000;
  assert.equal(reduce(s, { type: 'tick' }, t + CELEBRATE_MS - 1), s);
  assert.equal(reduce(s, { type: 'tick' }, t + CELEBRATE_MS).phase, 'done');
});

test('skip ends the tour from any step and is harmless otherwise', () => {
  for (const evs of [[['start']], [['start'], ['plant']], [['start'], ['plant'], ['note']]]) {
    const s = reduce(run(evs), { type: 'skip' }, 50);
    assert.equal(s.phase, 'done');
    assert.equal(s.how, 'skipped');
    assert.equal(isActive(s), false);
  }
  const idle = initialState();
  assert.equal(reduce(idle, { type: 'skip' }, 1), idle);
});

test('the tour can be replayed after it finished', () => {
  const done = reduce(run([['start']]), { type: 'skip' }, 1);
  assert.equal(reduce(done, { type: 'start' }, 2).i, 0);
});

test('the flag shows the tour once', () => {
  assert.equal(shouldShow(null), true);
  assert.equal(shouldShow('1'), false);
});

test('the empty-bed invitation shows only when awake, empty and not in the tour', () => {
  const idle = initialState();
  assert.equal(emptyHintVisible({ state: idle, plants: 0, awake: true }), true);
  assert.equal(emptyHintVisible({ state: idle, plants: 0, awake: false }), false);
  assert.equal(emptyHintVisible({ state: idle, plants: 3, awake: true }), false);
  assert.equal(emptyHintVisible({ state: run([['start']]), plants: 0, awake: true }), false);
});

test('pickColumn finds the nearest free column and stays in range', () => {
  assert.equal(pickColumn(10, 40, () => true), 10);
  assert.equal(pickColumn(10, 40, (x) => x !== 10), 9);
  assert.equal(pickColumn(10, 40, (x) => x > 11), 12);
  assert.equal(pickColumn(-5, 40, () => true), 0);
  assert.equal(pickColumn(99, 40, () => true), 39);
  assert.equal(pickColumn(3, 6, () => false), 3);
});

test('every tool has a plain hint and no text uses an em dash', () => {
  for (const k of ['0', '1', '2', '3', '4', 'water', 'prune', 'wind']) assert.ok(TOOL_HINTS[k], k);
  const dash = String.fromCharCode(0x2014);
  const all = [...STEPS.flatMap((s) => [s.title, s.sub]), ...Object.values(TOOL_HINTS), ...Object.values(CONTROL_TITLES)];
  for (const t of all) assert.ok(!t.includes(dash), t);
  assert.equal(TOOL_HINTS[3], 'Deeproot: low hum, deep roots');
});

test('the closing line points at wherever Share really is', () => {
  assert.equal(doneText(true), DONE_TEXT);
  assert.match(doneText(false), /sliders/);
  assert.ok(!doneText(false).includes(String.fromCharCode(0x2014)));
});
