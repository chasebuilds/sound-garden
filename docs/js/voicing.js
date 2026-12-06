// Sound design as data. recipe(event) describes one note: oscillators,
// envelope and filter. The audio engine builds nodes from it; the tests check
// that every number in it is finite and in range.

import { midiToFreq } from './music.js';
import { SPECIES } from './species.js';
import { safeGain } from './voices.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/**
 * event: { sp, midi, vel 0..1, bright 0..1, sustain seconds }
 * returns { freq, peak, attack, decay, sustain, hold, release, oscs, filter, reverb, delay }
 *   oscs: [{ type, ratio, gain, detune, decayScale }]
 *   filter: { type, freq, q, envTo } (envTo: cutoff the filter glides to over the decay)
 */
export function recipe(ev) {
  const sp = SPECIES[ev.sp] ?? SPECIES[0];
  const v = sp.voice;
  const freq = midiToFreq(clamp(Number.isFinite(ev.midi) ? ev.midi : 60, 24, 108));
  const vel = safeGain(ev.vel);
  const bright = clamp(Number.isFinite(ev.bright) ? ev.bright : 0.6, 0, 1);
  const sus = clamp(Number.isFinite(ev.sustain) ? ev.sustain : 0.5, 0.05, 6);
  // keep high notes from poking out: gentle tilt above A4
  const tilt = freq > 660 ? Math.pow(660 / freq, 0.4) : 1;
  const peak = safeGain(v.gain * vel * tilt, 0.6);
  const base = { freq, peak, reverb: v.reverb, delay: v.delay, hold: 0 };
  switch (v.kind) {
    case 'bell':
      return {
        ...base, attack: 0.004, decay: 1.6 + sus * 0.8, sustain: 0, release: 0.3,
        oscs: [
          { type: 'sine', ratio: 1, gain: 1, detune: 0, decayScale: 1 },
          { type: 'sine', ratio: 2.0, gain: 0.28 * (0.5 + bright), detune: 3, decayScale: 0.55 },
          { type: 'sine', ratio: 3.01, gain: 0.12 * bright, detune: -2, decayScale: 0.3 },
        ],
        filter: { type: 'lowpass', freq: clamp(freq * (4 + 8 * bright), 800, 12000), q: 0.5, envTo: clamp(freq * 3, 400, 8000) },
      };
    case 'pluck':
      return {
        ...base, attack: 0.003, decay: 0.9 + sus * 0.5, sustain: 0, release: 0.2,
        oscs: [
          { type: 'triangle', ratio: 1, gain: 1, detune: 0, decayScale: 1 },
          { type: 'sawtooth', ratio: 1, gain: 0.22, detune: 4, decayScale: 0.5 },
          { type: 'sine', ratio: 0.5, gain: 0.3, detune: 0, decayScale: 0.8 },
        ],
        filter: { type: 'lowpass', freq: clamp(freq * (3 + 9 * bright), 600, 9000), q: 1.4, envTo: clamp(freq * 1.6, 200, 4000) },
      };
    case 'pad':
      return {
        ...base, attack: 0.7, decay: 0.8, sustain: 0.7, hold: sus, release: 1.6,
        oscs: [
          { type: 'triangle', ratio: 1, gain: 0.8, detune: -7, decayScale: 1 },
          { type: 'triangle', ratio: 1, gain: 0.8, detune: 7, decayScale: 1 },
          { type: 'sine', ratio: 2, gain: 0.2 * bright, detune: 0, decayScale: 1 },
        ],
        noise: 0.12, // breath
        filter: { type: 'lowpass', freq: clamp(700 + 1600 * bright, 400, 4000), q: 0.7, envTo: clamp(500 + 900 * bright, 300, 3000) },
      };
    case 'root':
      return {
        ...base, attack: 0.25, decay: 0.6, sustain: 0.6, hold: sus, release: 1.2,
        oscs: [
          { type: 'sine', ratio: 1, gain: 1, detune: 0, decayScale: 1 },
          { type: 'triangle', ratio: 2, gain: 0.18, detune: 2, decayScale: 1 },
        ],
        filter: { type: 'lowpass', freq: clamp(freq * 5, 200, 1200), q: 0.6, envTo: clamp(freq * 3, 150, 900) },
      };
    default: // chime: inharmonic partials of a free bar, each decaying faster than the last
      return {
        ...base, attack: 0.002, decay: 2.2 + sus * 0.6, sustain: 0, release: 0.3,
        oscs: [
          { type: 'sine', ratio: 1, gain: 1, detune: 0, decayScale: 1 },
          { type: 'sine', ratio: 2.756, gain: 0.42 * (0.4 + bright), detune: 0, decayScale: 0.5 },
          { type: 'sine', ratio: 5.404, gain: 0.16 * bright, detune: 0, decayScale: 0.25 },
        ],
        filter: { type: 'highpass', freq: clamp(freq * 0.5, 80, 2000), q: 0.5, envTo: clamp(freq * 0.5, 80, 2000) },
      };
  }
}

/** Partials above this are dropped so nothing aliases into a harsh whistle. */
export function audibleOscs(r, nyquist = 22050) {
  return r.oscs.filter((o) => r.freq * o.ratio < Math.min(nyquist * 0.8, 16000));
}

/** The drone under everything, set by how much root the garden has grown. */
export function droneLevel(rootCells, plantsAlive) {
  if (!plantsAlive) return 0;
  return safeGain(Math.sqrt(rootCells / 90), 1) * 0.04;
}
