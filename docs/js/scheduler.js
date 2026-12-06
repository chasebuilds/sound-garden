// Lookahead scheduling, after the classic "tale of two clocks" pattern: a
// coarse timer asks for every step that falls inside the next `lookahead`
// seconds of the audio clock and schedules it there, sample accurate.
// Pure: the caller passes the clock reading in.

/** Seconds per step. Steps are eighth notes by default (2 per beat). */
export function stepDuration(bpm, stepsPerBeat = 2) {
  const b = Math.min(240, Math.max(30, Number(bpm) || 90));
  return 60 / b / stepsPerBeat;
}

/** Swing delays every odd step by a fraction of a step. 0 is straight, 0.33 is a triplet shuffle. */
export function swingOffset(step, dur, swing) {
  const s = Math.min(0.45, Math.max(0, Number(swing) || 0));
  return step % 2 === 1 ? s * dur : 0;
}

/**
 * createScheduler({ bpm, swing, lookahead, start })
 *   plan(now)      -> [{ step, time }] every step with time in [now + minLead, now + lookahead)
 *   setTempo(bpm)  -> the next unplanned step keeps its time, later steps use the new tempo
 *   reanchor(t)    -> the next unplanned step will play at t (after a pause or a clock change)
 * Steps that fell behind the clock (a stalled tab) are skipped, never played late in a burst.
 */
export function createScheduler(opts = {}) {
  const s = {
    bpm: opts.bpm ?? 80,
    swing: opts.swing ?? 0,
    lookahead: opts.lookahead ?? 0.12,
    minLead: opts.minLead ?? 0.005,
    stepsPerBeat: opts.stepsPerBeat ?? 2,
    step: opts.step ?? 0,
    grid: opts.start ?? 0, // unswung time of `step`
    skipped: 0,
  };
  s.dur = () => stepDuration(s.bpm, s.stepsPerBeat);
  s.timeOf = () => s.grid + swingOffset(s.step, s.dur(), s.swing);
  s.plan = (now) => {
    const out = [];
    const d = s.dur();
    // fell behind: jump the grid forward to the first step that can still be on time
    if (s.timeOf() < now + s.minLead) {
      const behind = now + s.minLead - s.grid;
      const n = Math.max(1, Math.ceil(behind / d));
      s.step += n;
      s.grid += n * d;
      s.skipped += n;
      while (s.timeOf() < now + s.minLead) { s.step++; s.grid += d; s.skipped++; }
    }
    while (s.timeOf() < now + s.lookahead) {
      out.push({ step: s.step, time: s.timeOf(), dur: d });
      s.step++;
      s.grid += d;
      if (out.length > 512) break; // a huge lookahead must not hang the page
    }
    return out;
  };
  s.setTempo = (bpm) => {
    s.bpm = Math.min(240, Math.max(30, Number(bpm) || s.bpm));
  };
  s.setSwing = (sw) => { s.swing = Math.min(0.45, Math.max(0, Number(sw) || 0)); };
  s.reanchor = (t) => { s.grid = t; };
  return s;
}

/**
 * Where the playhead is between two planned steps, as a fractional step
 * number. `marks` is a list of { step, time } already planned, oldest first.
 */
export function playhead(marks, now) {
  if (!marks.length) return 0;
  let a = marks[0];
  if (now <= a.time) return a.step;
  for (let i = 1; i < marks.length; i++) {
    const b = marks[i];
    if (now < b.time) {
      const f = (now - a.time) / Math.max(1e-6, b.time - a.time);
      return a.step + (b.step - a.step) * Math.min(1, Math.max(0, f));
    }
    a = b;
  }
  return a.step + Math.min(1, Math.max(0, (now - a.time) / Math.max(1e-6, a.dur ?? 0.25)));
}

/**
 * Remove every queued item whose time has come (the queue is sorted by time)
 * and return the ones still fresh. Items older than `staleAfter` seconds are
 * dropped unseen: after a background tab, the backlog must not all burst at once.
 */
export function takeDue(queue, now, staleAfter = 0.3) {
  const fresh = [];
  while (queue.length && queue[0].time <= now) {
    const item = queue.shift();
    if (now - item.time <= staleAfter) fresh.push(item);
  }
  return fresh;
}
