// Polyphony and envelopes, as numbers. The audio engine turns these into
// AudioParam automation; keeping the maths here lets the tests check it.

export const MAX_VOICES = 24;
export const SILENCE = 0.0001; // exponential ramps cannot reach 0, so they stop here

/** Any non-finite or negative value becomes 0; everything is capped. */
export function safeGain(x, max = 1) {
  return Number.isFinite(x) ? Math.min(max, Math.max(0, x)) : 0;
}

/**
 * A voice pool that tracks sounding notes. allocate() returns the slot to use
 * and, when the pool is full, the note it had to steal: the one that started
 * earliest among the lowest priority, so a held drone outlives a passing pluck.
 */
export function createVoicePool(max = MAX_VOICES) {
  const pool = { max, voices: [], stolen: 0 };
  pool.release = (now) => {
    pool.voices = pool.voices.filter((v) => v.end > now);
  };
  pool.allocate = (start, end, priority = 0, data = null) => {
    pool.release(start);
    let victim = null;
    if (pool.voices.length >= pool.max) {
      for (const v of pool.voices) {
        if (!victim || v.priority < victim.priority || (v.priority === victim.priority && v.start < victim.start)) victim = v;
      }
      pool.voices.splice(pool.voices.indexOf(victim), 1);
      pool.stolen++;
    }
    const voice = { start, end, priority, data };
    pool.voices.push(voice);
    return { voice, victim };
  };
  pool.active = (now) => pool.voices.filter((v) => v.start <= now && v.end > now).length;
  return pool;
}

/**
 * Attack, decay to sustain, hold, release, as a list of AudioParam events.
 * Every note starts and ends at exactly 0, so nothing clicks.
 *   { t0, peak, attack, decay, sustain (0..1 of peak), hold, release }
 * Returns { events: [[method, value, time]], end }.
 */
export function envelope({ t0, peak, attack = 0.005, decay = 0.3, sustain = 0, hold = 0, release = 0.2 }) {
  const p = safeGain(peak);
  const a = Math.max(0.003, attack);
  const r = Math.max(0.02, release);
  const s = Math.max(SILENCE, p * safeGain(sustain));
  const ev = [['setValueAtTime', 0, t0], ['linearRampToValueAtTime', Math.max(SILENCE, p), t0 + a]];
  let t = t0 + a;
  if (sustain > 0) {
    ev.push(['exponentialRampToValueAtTime', s, t + Math.max(0.01, decay)]);
    t += Math.max(0.01, decay) + Math.max(0, hold);
    ev.push(['setValueAtTime', s, t]);
    ev.push(['exponentialRampToValueAtTime', SILENCE, t + r]);
    t += r;
  } else {
    // percussive: one long exponential fall
    t += Math.max(0.02, decay);
    ev.push(['exponentialRampToValueAtTime', SILENCE, t]);
  }
  ev.push(['linearRampToValueAtTime', 0, t + 0.01]);
  return { events: ev, end: t + 0.01 };
}

/** Equal-power-ish loudness compensation: more notes at once, each a bit softer. */
export function densityGain(active) {
  return 1 / Math.sqrt(1 + Math.max(0, active) * 0.35);
}
