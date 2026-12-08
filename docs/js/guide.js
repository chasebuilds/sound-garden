// First-run guide, plain-language hints and the empty-bed invitation.
//
// The top half is pure (no DOM) so the step logic can be tested in node:
// reduce() is a state machine, everything else is data. The bottom half,
// createGuide(), is the thin DOM layer app.js talks to through a handful of calls.

export const FLAG_KEY = 'soundGarden.guide.v1';
export const CELEBRATE_MS = 4500;
export const MIN_DWELL_MS = 1400; // a step stays up at least this long, so a note that was already ringing cannot skip it unseen

/** The three coach steps. Each one ends when the person does the thing (`on`), or after `maxMs` so it never blocks. */
export const STEPS = [
  { id: 'plant', title: 'Tap the soil to plant a seed', sub: 'No mouse? Arrow keys to aim, then F.', on: 'plant', maxMs: 0 },
  { id: 'listen', title: 'Watch the light play what grows', sub: 'Flowers ring out as the glow passes.', on: 'note', maxMs: 6000 },
  { id: 'wind', title: 'Try the wind', sub: 'Tap Wind, or press Enter.', on: 'gust', maxMs: 8000 },
];
export const DONE_TEXT = 'Your garden is yours. Share it with the link button.';
/** On a very small screen the link button hides inside the settings panel, so point there instead. */
export const doneText = (shareVisible) => (shareVisible ? DONE_TEXT : 'Your garden is yours. Open the sliders button to find Share.');

export const initialState = () => ({ phase: 'idle', i: -1, t: 0, how: '' });

/** Move to the next step, or to the celebration after the last one. */
function next(s, now, how) {
  const i = s.i + 1;
  if (i < STEPS.length) return { phase: 'step', i, t: now, how: '' };
  return how === 'timeout' ? { phase: 'done', i, t: now, how } : { phase: 'celebrate', i, t: now, how: '' };
}

/**
 * state + event -> state. Events: {type:'start'}, {type:'skip'}, {type:'plant'|'note'|'gust'}, {type:'tick'}.
 * Pure: `now` is milliseconds from any clock. Unknown or out-of-order events leave the state as it was.
 */
export function reduce(s, ev, now) {
  switch (ev.type) {
    case 'start': return { phase: 'step', i: 0, t: now, how: '' };
    case 'skip': return s.phase === 'step' || s.phase === 'celebrate' ? { phase: 'done', i: s.i, t: now, how: 'skipped' } : s;
    case 'tick': {
      if (s.phase === 'celebrate' && now - s.t >= CELEBRATE_MS) return { ...s, phase: 'done', t: now };
      const step = STEPS[s.i];
      if (s.phase === 'step' && step.maxMs && now - s.t >= step.maxMs) return next(s, now, 'timeout');
      return s;
    }
    default:
      return s.phase === 'step' && STEPS[s.i].on === ev.type && (s.i === 0 || now - s.t >= MIN_DWELL_MS) ? next(s, now, '') : s;
  }
}

export const isActive = (s) => s.phase === 'step' || s.phase === 'celebrate';
export const shouldShow = (flag) => flag !== '1';
/** The soft "tap here" invitation: an awake, empty bed with no tour running. */
export const emptyHintVisible = ({ state, plants, awake }) => awake && plants === 0 && !isActive(state);

/** Column nearest `centre` where a seed can go, searching outward. */
export function pickColumn(centre, cols, isFree) {
  const c = Math.max(0, Math.min(cols - 1, Math.round(centre)));
  for (let d = 0; d < cols; d++) {
    for (const x of d ? [c - d, c + d] : [c]) if (x >= 0 && x < cols && isFree(x)) return x;
  }
  return c;
}

/** Friendly one-liners, in tool order (the five seeds, then water, prune, wind). */
export const TOOL_HINTS = {
  0: 'Bellflower: soft bells, bright when young',
  1: 'Harpgrass: plucked strings, quick and sparkly',
  2: 'Mistfern: airy pad, slow and dreamy',
  3: 'Deeproot: low hum, deep roots',
  4: 'Glass lily: glassy chime, high and shimmery',
  water: 'Water: pour it on the soil so roots grow (drag to pour)',
  prune: 'Prune: snip a stem and everything above it',
  wind: 'Wind: flowers ring out and seeds scatter',
};

/** Tooltips for the controls whose old wording was jargon. Keyed by element id. */
export const CONTROL_TITLES = {
  playBtn: 'Start or pause the music (Space)',
  recBtn: 'Record 30 seconds of your garden as a looping sound file (R)',
  shareBtn: 'Copy a link that regrows this exact garden (L)',
  helpBtn: 'Help, shortcuts and the quick tour (?)',
  panelBtn: 'Sound settings: key, tempo, reverb and more (O)',
  seasonsBtn: 'Seasons: the mood and the weather slowly change (T)',
  nightBtn: 'Night: a darker, calmer look (Y)',
  newSeedBtn: 'Grow a brand new garden (N)',
  regrowBtn: 'Start over from this seed (Backspace)',
  clearBtn: 'Pull up every plant and start with bare soil (C)',
  shareBtn2: 'Copy a link that regrows this exact garden (L)',
  bpm: 'How fast the light sweeps (- and = keys)',
  swing: 'Loosen the beat so it feels more human',
  volume: 'How loud the garden is',
  reverb: 'Room sound: more makes it feel spacious',
  delay: 'Echo: notes repeat softly',
  rain: 'Rain sound under the music',
  key: 'The home note of the music (K for next)',
  scale: 'Which notes the garden may play. Every choice sounds good (M for next)',
};

// ---------------------------------------------------------------------------
// DOM layer
// ---------------------------------------------------------------------------

const PALETTE = ['#b9a4ff', '#ffd98a', '#9fe0b0', '#ffb4a0', '#a8d8ff'];

function readFlag() { try { return localStorage.getItem(FLAG_KEY); } catch { return null; } }
function writeFlag() { try { localStorage.setItem(FLAG_KEY, '1'); } catch { /* private mode: the tour just shows again */ } }

/**
 * opts: geometry() -> { L, W, H, pads, ph, plants, cols, awake }  (L is render.js layout)
 *       announce(msg), burst(x, y, color, count, speed), isFree(col)
 */
export function createGuide(opts) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, parent, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    parent?.append(n);
    return n;
  };

  const css = el('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/guide.css', import.meta.url).href;
  document.head.append(css);

  const root = el('div', 'sg-root', document.body);
  const band = el('div', 'sg-band', root);
  const ring = el('div', 'sg-ring', root);
  el('i', '', ring);
  const ringLabel = el('div', 'sg-ring-label', root);
  const card = el('div', 'sg-card glass', root);
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Quick tour');
  const pips = el('div', 'sg-pips', card);
  pips.setAttribute('aria-hidden', 'true');
  STEPS.forEach(() => el('i', '', pips));
  const textBox = el('div', 'sg-text', card);
  const title = el('strong', '', textBox);
  const sub = el('span', 'sg-sub', textBox);
  const skipBtn = el('button', 'sg-skip', card, 'Skip');
  skipBtn.type = 'button';
  skipBtn.title = 'Skip the quick tour';
  const hint = el('div', 'sg-hint', root);
  hint.setAttribute('aria-hidden', 'true');

  let state = initialState();
  let hintTimer = 0;
  let placed = '';
  let ringCol = -1;
  let started = false; // a tool pick only earns a hint once the person has had a chance to choose

  // friendlier tooltips for the controls, from the single table above
  for (const [id, text] of Object.entries(CONTROL_TITLES)) if ($(id)) $(id).title = text;

  // replay from the help dialog
  const help = $('help');
  if (help) {
    const replay = el('button', 'pill ghost sg-replay', null, 'Replay the quick tour');
    replay.type = 'button';
    replay.addEventListener('click', () => { help.close(); start(); });
    help.querySelector('form')?.before(replay);
  }
  skipBtn.addEventListener('click', () => dispatch({ type: 'skip' }));

  function pulse(node, on) { node?.classList.toggle('sg-pulse', on); }

  function render(prev) {
    const s = state;
    const showCard = isActive(s) && !!document.getElementById('wake')?.classList.contains('gone'); // never behind the wake overlay
    card.classList.toggle('show', showCard);
    root.classList.toggle('sg-active', showCard);
    document.documentElement.classList.toggle('sg-on', showCard); // lets guide.css nudge the toast below the card
    if (s.phase === 'step') {
      const st = STEPS[s.i];
      if (!prev || prev.i !== s.i || prev.phase !== 'step') {
        title.textContent = st.title;
        sub.textContent = st.sub;
        opts.announce(st.title);
        const dock = $('dock');
        const wind = dock?.querySelector('[data-tool="wind"]');
        pulse(wind, st.id === 'wind');
        if (st.id === 'wind') wind?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: reduced.matches ? 'auto' : 'smooth' });
      }
    } else if (s.phase === 'celebrate') {
      const shareShown = !!$('shareBtn')?.offsetParent;
      title.textContent = doneText(shareShown);
      sub.textContent = '';
      skipBtn.textContent = 'Close';
      opts.announce(title.textContent);
      pulse(dock()?.querySelector('[data-tool="wind"]'), false);
      pulse(shareShown ? $('shareBtn') : $('panelBtn'), true);
      celebrate();
    } else {
      pulse(dock()?.querySelector('[data-tool="wind"]'), false);
      pulse($('shareBtn'), false);
      pulse($('panelBtn'), false);
      if (prev && prev.phase !== 'done' && prev.phase !== 'idle') writeFlag();
    }
    [...pips.children].forEach((p, i) => {
      p.classList.toggle('on', s.phase === 'celebrate' || s.phase === 'done' ? true : i < s.i);
      p.classList.toggle('now', s.phase === 'step' && i === s.i);
    });
    card.classList.toggle('done', s.phase === 'celebrate');
  }
  const dock = () => $('dock');

  /** A tiny pollen burst across the bed: the whole garden says thank you. */
  function celebrate() {
    const g = opts.geometry();
    const n = reduced.matches ? 1 : 5;
    for (let i = 0; i < n; i++) {
      const fx = (i + 0.5) / n;
      const x = g.L.x0 + Math.max(0, Math.min(1, fx)) * Math.min(g.L.bedW, g.W);
      opts.burst(Math.max(24, Math.min(g.W - 24, x)), g.L.groundY - g.L.cell * (1.5 + (i % 2) * 2), PALETTE[i % PALETTE.length], reduced.matches ? 8 : 18, 1.2);
    }
  }

  function dispatch(ev) {
    const prev = state;
    state = reduce(state, ev, performance.now());
    if (state !== prev) render(prev);
  }

  function start() {
    started = true;
    ringCol = -1;
    skipBtn.textContent = 'Skip';
    state = initialState();
    dispatch({ type: 'start' });
  }

  /** Show the tour once per browser; `?guide=1` forces it for demos and screenshots. */
  function maybeStart() {
    if (isActive(state)) return;
    if (new URLSearchParams(location.search).get('guide') === '1' || shouldShow(readFlag())) setTimeout(start, 1100); // let the wake chime finish first
    else started = true;
  }

  function toolPicked(id) {
    if (!started || !TOOL_HINTS[id]) return;
    const seen = (toolPicked.seen ??= new Set());
    if (seen.has(id)) return;
    seen.add(id);
    const d = dock()?.getBoundingClientRect();
    if (d) hint.style.bottom = `${window.innerHeight - d.top + 12}px`;
    hint.textContent = TOOL_HINTS[id];
    hint.classList.add('show');
    opts.announce(TOOL_HINTS[id]);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.remove('show'), 2000);
  }

  /** Per frame: follow the layout (it changes with the camera, resizes and the phone dock). Writes only on change. */
  function place() {
    const g = opts.geometry();
    const s = state;
    const showRing = (s.phase === 'step' && s.i === 0) || emptyHintVisible({ state: s, plants: g.plants, awake: g.awake });
    const showBand = s.phase === 'step' && s.i === 1;
    const top = $('topbar')?.getBoundingClientRect().bottom ?? 0;
    card.style.top = `${Math.round(top + 10)}px`;
    document.documentElement.style.setProperty('--sg-top', `${Math.round(top + 10)}px`);
    let key = `${showRing}|${showBand}`;
    if (showRing) {
      const { L } = g;
      // a free patch near the middle of the screen. Kept while it stays free and central (the view glides on a phone),
      // then it hops to the next free patch, so the ring is a steady target and not a flicker.
      const usable = g.W - (g.pads.right || 0);
      const central = (c) => { const x = L.x0 + (c + 0.5) * L.cell; return x > usable * 0.2 && x < usable * 0.8; };
      if (ringCol < 0 || !opts.isFree(ringCol) || !central(ringCol)) ringCol = pickColumn(usable / 2 / L.cell - L.x0 / L.cell - 0.5, g.cols, opts.isFree);
      const col = ringCol;
      const r = Math.max(30, Math.min(54, L.cell * 1.5));
      const cx = L.x0 + (col + 0.5) * L.cell;
      const cy = L.groundY + Math.max(r * 0.9, L.cell * 1.1);
      key += `|${cx.toFixed(0)},${cy.toFixed(0)},${r.toFixed(0)}`;
      if (key !== placed) {
        ring.style.cssText = `left:${cx}px;top:${cy}px;--r:${r}px`;
        ringLabel.style.cssText = `left:${cx}px;top:${cy - r - 12}px`;
        ringLabel.textContent = s.phase === 'step' ? '' : 'Tap the soil to plant a seed';
      }
    }
    if (showBand) {
      const { L } = g;
      const w = Math.max(70, L.cell * 2.6);
      const x = L.x0 + (g.ph + 0.5) * L.cell - w / 2;
      band.style.cssText = `left:${x.toFixed(1)}px;width:${w}px;top:${top}px;height:${Math.max(0, L.groundY + L.cell * 3 - top)}px`;
    }
    if (key !== placed) {
      placed = key;
      ring.classList.toggle('show', showRing);
      ringLabel.classList.toggle('show', showRing && s.phase !== 'step');
      band.classList.toggle('show', showBand);
    }
  }

  function loop() {
    dispatch({ type: 'tick' });
    place();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  return {
    start, maybeStart, toolPicked,
    event: (type) => dispatch({ type }),
    skip: () => dispatch({ type: 'skip' }),
    get active() { return isActive(state); },
  };
}
