import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScheduler, stepDuration, swingOffset, playhead, takeDue } from '../docs/js/scheduler.js';

test('step duration is an eighth note and clamps silly tempos', () => {
  assert.equal(stepDuration(60), 0.5);
  assert.equal(stepDuration(120), 0.25);
  assert.equal(stepDuration(120, 4), 0.125);
  assert.equal(stepDuration(10), stepDuration(30));
  assert.equal(stepDuration(1000), stepDuration(240));
  assert.equal(stepDuration(NaN), stepDuration(90));
});

test('swing only delays odd steps, and is clamped', () => {
  assert.equal(swingOffset(0, 0.5, 0.3), 0);
  assert.equal(swingOffset(1, 0.5, 0.2), 0.1);
  assert.equal(swingOffset(3, 0.5, 5), 0.45 * 0.5);
  assert.equal(swingOffset(5, 0.5, -1), 0);
});

test('plan returns every step inside the lookahead window, in order, once', () => {
  const s = createScheduler({ bpm: 100, swing: 0.2, lookahead: 0.1, start: 1 });
  const seen = [];
  for (let now = 0.95; now < 20; now += 0.025) {
    for (const ev of s.plan(now)) {
      assert.ok(ev.time >= now, 'never in the past');
      assert.ok(ev.time < now + 0.1 + 1e-9, 'never beyond the lookahead');
      seen.push(ev);
    }
  }
  for (let i = 1; i < seen.length; i++) {
    assert.equal(seen[i].step, seen[i - 1].step + 1);
    assert.ok(seen[i].time > seen[i - 1].time);
  }
  assert.ok(seen.length > 60);
});

test('jittery timers still never schedule in the past', () => {
  const s = createScheduler({ bpm: 140, swing: 0.33, lookahead: 0.12, start: 0.05 });
  let now = 0;
  let x = 12345;
  const rand = () => ((x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 4000; i++) {
    now += rand() * 0.06;
    for (const ev of s.plan(now)) assert.ok(ev.time >= now + s.minLead - 1e-12);
  }
});

test('step times follow the grid exactly with swing', () => {
  const s = createScheduler({ bpm: 120, swing: 0.25, lookahead: 10, start: 0 });
  const evs = s.plan(-0.01).slice(0, 6);
  const d = 0.25;
  assert.deepEqual(evs.map((e) => +e.time.toFixed(6)), [0, d + 0.25 * d, 2 * d, 3 * d + 0.25 * d, 4 * d, 5 * d + 0.25 * d].map((t) => +t.toFixed(6)));
});

test('straight time is evenly spaced', () => {
  const s = createScheduler({ bpm: 90, swing: 0, lookahead: 5, start: 0 });
  const evs = s.plan(-0.01);
  const d = stepDuration(90);
  for (let i = 1; i < evs.length; i++) assert.ok(Math.abs(evs[i].time - evs[i - 1].time - d) < 1e-9);
});

test('a stalled clock skips missed steps instead of bursting them late', () => {
  const s = createScheduler({ bpm: 120, lookahead: 0.1, start: 0 });
  s.plan(0);
  const evs = s.plan(5); // five seconds of nothing, e.g. a frozen tab
  assert.ok(evs.length <= 1, `burst of ${evs.length}`);
  for (const e of evs) assert.ok(e.time >= 5);
  assert.ok(s.skipped >= 18);
  // and the step counter kept the musical position: step = time / duration
  assert.equal(evs[0]?.step ?? s.step, Math.round((evs[0]?.time ?? s.grid) / 0.25));
});

test('tempo changes take effect from the next step without a jump back', () => {
  const s = createScheduler({ bpm: 60, lookahead: 0.6, start: 0 });
  const a = s.plan(0);
  const last = a.at(-1).time;
  s.setTempo(180);
  const b = s.plan(0.6);
  assert.ok(b[0].time > last);
  assert.ok(Math.abs(b[1].time - b[0].time - stepDuration(180)) < 1e-9);
});

test('reanchor moves the next step to a new clock without losing the step count', () => {
  const s = createScheduler({ bpm: 100, lookahead: 0.2, start: 1000 });
  s.plan(999.9);
  const next = s.step;
  s.reanchor(3);
  const evs = s.plan(2.95);
  assert.equal(evs[0].step, next);
  assert.equal(evs[0].time, 3 + (next % 2 ? s.swing * s.dur() : 0));
});

test('a huge lookahead is bounded', () => {
  const s = createScheduler({ bpm: 240, lookahead: 1e6, start: 0 });
  assert.ok(s.plan(0).length <= 513);
});

test('playhead interpolates between planned steps and never runs backward', () => {
  const marks = [{ step: 4, time: 1, dur: 0.5 }, { step: 5, time: 1.5, dur: 0.5 }, { step: 6, time: 2, dur: 0.5 }];
  assert.equal(playhead(marks, 0.5), 4);
  assert.equal(playhead(marks, 1.25), 4.5);
  assert.equal(playhead(marks, 2.25), 6.5);
  assert.equal(playhead(marks, 9), 7);
  assert.equal(playhead([], 3), 0);
  let prev = -1;
  for (let t = 0; t < 3; t += 0.01) { const p = playhead(marks, t); assert.ok(p >= prev); prev = p; }
});

test('takeDue returns fresh due items and drops a stale backlog unseen', () => {
  const q = [0.1, 0.5, 9.8, 9.95, 10.2].map((time) => ({ time }));
  const due = takeDue(q, 10, 0.3);
  assert.deepEqual(due.map((v) => v.time), [9.8, 9.95]);
  assert.deepEqual(q.map((v) => v.time), [10.2], 'future items stay queued');
  assert.deepEqual(takeDue(q, 10), []);
});

test('a background-tab lookahead never plans a step closer than minLead', () => {
  const s = createScheduler({ bpm: 120, lookahead: 1.6, minLead: 0.03, start: 0 });
  for (let now = 0; now < 30; now += 1 + (now % 0.7)) {
    for (const ev of s.plan(now)) assert.ok(ev.time >= now + 0.03 - 1e-9);
  }
});
