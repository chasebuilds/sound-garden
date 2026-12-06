import { test } from 'node:test';
import assert from 'node:assert/strict';
import { impulseResponse, softClipCurve, noise, makeLoop, peakOf } from '../docs/js/dsp.js';

const energy = (a, from, to) => { let e = 0; for (let i = from; i < to; i++) e += a[i] * a[i]; return e; };

test('impulse response: stereo, right length, finite, peak 0.9', () => {
  const ir = impulseResponse(22050, 2);
  assert.equal(ir.length, 2);
  assert.equal(ir[0].length, 44100);
  for (const ch of ir) for (const v of ch) assert.ok(Number.isFinite(v));
  assert.ok(Math.abs(peakOf(ir) - 0.9) < 1e-6);
});

test('impulse response decays: the last tenth holds a tiny share of the energy', () => {
  const [l] = impulseResponse(22050, 3);
  const n = l.length;
  assert.ok(energy(l, Math.floor(n * 0.9), n) < energy(l, 0, Math.floor(n * 0.1)) * 0.02);
});

test('impulse response has a silent pre-delay and decorrelated channels', () => {
  const [l, r] = impulseResponse(44100, 1, { preDelay: 0.02 });
  for (let i = 0; i < 880; i++) assert.equal(l[i], 0);
  let dot = 0;
  for (let i = 0; i < l.length; i++) dot += l[i] * r[i];
  assert.ok(Math.abs(dot) / Math.sqrt(energy(l, 0, l.length) * energy(r, 0, r.length)) < 0.2);
});

test('impulse response is deterministic for a seed', () => {
  assert.deepEqual(impulseResponse(8000, 0.5, { seed: 'a' })[1], impulseResponse(8000, 0.5, { seed: 'a' })[1]);
  assert.notDeepEqual(impulseResponse(8000, 0.5, { seed: 'a' })[1], impulseResponse(8000, 0.5, { seed: 'b' })[1]);
});

test('the soft clip curve is odd, monotonic, transparent below the knee and never reaches 1', () => {
  const c = softClipCurve(4097, 0.6, 0.98);
  const n = c.length;
  for (let i = 0; i < n; i++) {
    assert.ok(Math.abs(c[i] + c[n - 1 - i]) < 1e-6, 'odd');
    if (i) assert.ok(c[i] >= c[i - 1], 'monotonic');
    assert.ok(Math.abs(c[i]) <= 0.98);
    const x = (i / (n - 1)) * 2 - 1;
    if (Math.abs(x) <= 0.6) assert.ok(Math.abs(c[i] - x) < 1e-6, 'linear below the knee');
  }
});

test('seeded noise is white-ish: mean near zero, bounded, repeatable', () => {
  const a = noise(50000, 'x');
  let m = 0;
  for (const v of a) { m += v; assert.ok(v >= -1 && v < 1); }
  assert.ok(Math.abs(m / a.length) < 0.02);
  assert.deepEqual(noise(10, 'x'), a.slice(0, 10));
});

test('makeLoop crossfades the tail into the head so the seam is continuous', () => {
  const sr = 1000;
  const n = 5000;
  const ch = new Float32Array(n);
  for (let i = 0; i < n; i++) ch[i] = Math.sin(i * 0.0371) * 0.5; // does not loop on its own
  const [out] = makeLoop([ch], sr, 0.5);
  assert.equal(out.length, n - 500);
  // across the wrap point the jump is no bigger than an ordinary step of the signal
  const wrapJump = Math.abs(out[0] - out[out.length - 1]);
  assert.ok(wrapJump < 0.05, `jump ${wrapJump}`);
  assert.ok(peakOf([out]) <= 0.5 * Math.SQRT2 + 1e-6);
});

test('makeLoop keeps every channel the same length and copes with tiny inputs', () => {
  const out = makeLoop([new Float32Array(10), new Float32Array(10)], 44100, 1);
  assert.equal(out[0].length, out[1].length);
  assert.ok(out[0].length >= 7);
});
