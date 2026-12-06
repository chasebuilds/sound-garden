// Sample-level helpers that do not need an AudioContext.

import { createRng } from './rng.js';

/**
 * A stereo reverb impulse response: decorrelated noise under an exponential
 * decay, darkened over time by a one-pole lowpass whose cutoff falls (real rooms
 * lose their highs first), with a short pre-delay and a soft fade-in.
 */
export function impulseResponse(sampleRate, seconds = 3, opts = {}) {
  const decay = opts.decay ?? 3.2;
  const pre = Math.floor((opts.preDelay ?? 0.018) * sampleRate);
  const len = Math.max(pre + 16, Math.floor(seconds * sampleRate));
  const rng = createRng(opts.seed ?? 'garden-hall');
  const chans = [new Float32Array(len), new Float32Array(len)];
  for (const ch of chans) {
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / (len - pre);
      const env = Math.exp(-decay * t * seconds / 1.2) * Math.min(1, (i - pre) / (0.004 * sampleRate));
      const a = 0.65 - 0.55 * t; // one-pole coefficient: bright early, dark late
      lp += a * ((rng.next() * 2 - 1) - lp);
      ch[i] = lp * env;
    }
  }
  // normalize so the louder channel peaks at 0.9
  let peak = 0;
  for (const ch of chans) for (const v of ch) peak = Math.max(peak, Math.abs(v));
  const k = peak > 0 ? 0.9 / peak : 0;
  for (const ch of chans) for (let i = 0; i < ch.length; i++) ch[i] *= k;
  return chans;
}

/**
 * Soft limiter transfer curve for a WaveShaperNode: linear below `knee`, then
 * a tanh shoulder that approaches but never reaches `ceiling`.
 */
export function softClipCurve(n = 2048, knee = 0.6, ceiling = 0.98) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
    c[i] = Math.sign(x) * Math.min(y, ceiling);
  }
  return c;
}

/** Seeded white noise, for breath, rain and wind. */
export function noise(length, seed = 'noise') {
  const rng = createRng(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rng.next() * 2 - 1;
  return out;
}

/**
 * Make a recording loop cleanly: the last `fade` seconds are crossfaded
 * (equal power) into the start and then cut, so the file repeats without a seam.
 */
export function makeLoop(channels, sampleRate, fade = 0.5) {
  const len = channels[0].length;
  const f = Math.min(Math.floor(fade * sampleRate), Math.floor(len / 4));
  return channels.map((ch) => {
    const out = ch.slice(0, len - f);
    for (let i = 0; i < f; i++) {
      const t = (i + 0.5) / f;
      out[i] = ch[i] * Math.sin(t * Math.PI / 2) + ch[len - f + i] * Math.cos(t * Math.PI / 2);
    }
    return out;
  });
}

export function peakOf(channels) {
  let p = 0;
  for (const ch of channels) for (const v of ch) { const a = Math.abs(v); if (a > p) p = a; }
  return p;
}
