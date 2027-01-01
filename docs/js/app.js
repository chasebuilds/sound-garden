// UI, input, the clock and the frame loop. Everything musical or botanical is
// in the pure modules; this file wires them to the page.

import { createGarden, plant, step as growStep, prune, water, gust, stats, ownerAt, COLS } from './garden.js';
import { SPECIES } from './species.js';
import { KEYS, SCALES, SCALE_IDS, heightToMidi, degreeToMidi, cycle } from './music.js';
import { createScheduler, playhead as playheadAt, stepDuration, takeDue } from './scheduler.js';
import { eventsForStep, droneNotes } from './conductor.js';
import { droneLevel } from './voicing.js';
import { PRESETS, PRESET_IDS, environment, activeScale, seasonAt } from './presets.js';
import { decodeHash, encodeHash, parsePlants, formatPlants, presetSettings } from './state.js';
import { createRng, randomSeedName } from './rng.js';
import { createRenderer, layout, cellAt, cellCenter } from './render.js';
import { createVisitors, stepVisitors, ring, startle, flowerKey } from './visitors.js';
import { createEngine } from './audio.js';
import { encodeWav } from './wav.js';
import { makeLoop, peakOf } from './dsp.js';
import { createGuide, TOOL_HINTS } from './guide.js'; // first-run guide; hooks marked [guide] below
import { initLab } from './lab.js'; // Game Lab (lab.js, challenges.js, css/lab.css)

export const GROW_EVERY = 2; // garden ticks once every two steps
const RECORD_SECONDS = 30;
const $ = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const DEMO = query.get('demo') === '1';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// ---------- state ----------
let settings = decodeHash(location.hash);
if (DEMO) {
  const p = query.get('preset');
  settings = { ...(PRESETS[p] ? presetSettings(p) : settings), seed: query.get('seed') || settings.seed };
  if (query.get('plants')) settings.plants = formatPlants(parsePlants(query.get('plants')));
  if (query.get('night')) settings.night = query.get('night') === '1';
  if (query.get('ui') === '0') document.documentElement.classList.add('bare');
  if (query.get('ui') === 'og') document.documentElement.classList.add('og');
}

let garden;
let ctx = null;
let engine = null;
let awake = false;
let paused = false;
let tool = '0';
let virtualTime = 0;
let notesPlayed = 0;
let recording = false;
const marks = [];
const visualQueue = [];
const flashes = new Map();
const visitors = createVisitors();
let hover = null;
let kbCursor = null;
let guide = null; // [guide] created at boot

const clock = () => (DEMO ? virtualTime : ctx && awake ? ctx.currentTime : performance.now() / 1000);

/** Build a garden from a seed and a list of plantings, then grow it a little so the first paint is lush. */
function buildGarden(s, pregrow = PRESETS[s.preset]?.pregrow ?? 60) {
  const g = createGarden(s.seed);
  for (const p of parsePlants(s.plants)) plant(g, p.sp, p.x);
  for (let i = 0; i < pregrow; i++) growStep(g, environment(0, s));
  return g;
}

/** A fresh random planting for a new seed. */
function randomPlanting(seed) {
  const r = createRng(`layout:${seed}`);
  const list = [];
  let x = 1 + r.int(3);
  while (x < COLS - 1 && list.length < 12) {
    list.push({ sp: r.int(SPECIES.length), x });
    x += 2 + r.int(3);
  }
  return formatPlants(list);
}

// 30 ms of minimum lead: a step closer than that could reach the audio thread after its start and lose its attack
const scheduler = createScheduler({ bpm: settings.bpm, swing: settings.swing, lookahead: 0.15, minLead: 0.03, start: clock() + 0.1 });

function resetGarden() {
  garden = buildGarden(settings, DEMO && query.has('pregrow') ? Number(query.get('pregrow')) : undefined);
  flashes.clear();
  visualQueue.length = 0;
}
resetGarden();

/** Visual events are flushed in time order; a gust's flourish can be queued ahead of later steps. */
function pushVisual(v) {
  visualQueue.push(v);
  const n = visualQueue.length;
  if (n > 1 && visualQueue[n - 2].time > v.time) visualQueue.sort((a, b) => a.time - b.time);
  if (n > 200) visualQueue.splice(0, n - 200);
}

// ---------- the musical step ----------
function processStep({ step, time, dur }) {
  if (step % GROW_EVERY === 0) {
    const events = growStep(garden, environment(step, settings));
    for (const e of events) if (e.type === 'sprout' || e.type === 'seed') pushVisual({ time, sprout: e });
  }
  const scale = activeScale(step, settings);
  const notes = eventsForStep(garden, step, { key: settings.key, scale });
  if (engine && awake) {
    for (const n of notes) engine.playNote(n, time);
    if (step % 8 === 0) {
      const st = stats(garden);
      const level = droneLevel(st.roots, st.plants);
      engine.setDrone(level, droneNotes(settings.key, scale, level), time);
      engine.setRain(environment(step, settings).rain, time); // seasons bring their own showers
    }
  }
  notesPlayed += notes.length;
  if (notes.length) pushVisual({ time, notes });
  lab?.step(garden, notes, step, settings); // Game Lab: per-step stats
  marks.push({ step, time, dur });
  if (marks.length > 12) marks.shift();
}

/** The clock changed domain (performance clock to audio clock or back): restart the grid on the new one. */
function resync(lead = 0.06) {
  marks.length = 0;
  visualQueue.length = 0;
  scheduler.reanchor(clock() + lead);
}

function pump() {
  if (paused) return;
  for (const s of scheduler.plan(clock())) processStep(s);
}

// ---------- audio ----------
async function wake() {
  if (awake) { setPaused(false); return; }
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('Web Audio is not available in this browser');
      // iOS: play through the ringer switch, like a music app, instead of as a muted UI sound
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      ctx = new AC({ latencyHint: 'interactive' });
      engine = createEngine(ctx, { volume: settings.volume });
      engine.applySettings(settings, stepDuration(settings.bpm));
      ctx.onstatechange = () => {
        if (ctx.state !== 'running' && awake && !paused) showWake(true);
      };
    }
    unlockIOS();
    await ctx.resume();
    awake = true;
    paused = false;
    engine.unmute();
    resync();
    wakeChime();
    const st = stats(garden);
    const level = droneLevel(st.roots, st.plants);
    engine.setDrone(level, droneNotes(settings.key, activeScale(scheduler.step, settings), level), ctx.currentTime + 0.05);
    showWake(false);
    syncPlay();
    announce('The garden is awake');
    maybeSilentHint();
    guide?.maybeStart(); // [guide]
  } catch (err) {
    toast(`Sound could not start: ${err.message}`);
  }
}

/** iOS Safari only unlocks audio from inside a gesture: resume, then play one silent buffer so the output is really open. */
function unlockIOS() {
  try {
    ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
  } catch { /* the real resume below reports failures */ }
}

const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** The silent switch mutes web audio on older iOS: after the first tap, show a gentle hint once if the context still is not running. */
function maybeSilentHint() {
  if (!IOS || DEMO) return;
  try { if (localStorage.getItem('sg-silent-hint')) return; } catch { /* private mode */ }
  setTimeout(() => {
    if (!awake || paused || !ctx) return;
    const h = $('hint');
    h.hidden = false;
    try { localStorage.setItem('sg-silent-hint', '1'); } catch { /* ignore */ }
    setTimeout(() => { h.hidden = true; }, 6000);
  }, 1400);
}

/** A soft rising chime the moment the garden wakes, so the first second answers the tap. */
function wakeChime() {
  const scale = activeScale(scheduler.step, settings);
  const t = ctx.currentTime + 0.05;
  [0, 2, 4, 2].forEach((degree, i) => {
    const sp = i === 3 ? 4 : 0; // three bellflowers, then a glass lily an octave up
    const midi = degreeToMidi(degree, settings.key, scale, SPECIES[sp].voice.baseMidi);
    engine.playNote({ sp, midi, vel: 0.32 + i * 0.04, pan: -0.3 + i * 0.2, bright: 0.7, sustain: 0.4, kind: 'flower' }, t + i * 0.13);
  });
}

function setPaused(p) {
  if (!awake) return;
  paused = p;
  if (p) {
    // fade out before suspending: cutting the output mid-waveform clicks
    engine.mute();
    setTimeout(() => { if (paused && awake) ctx.suspend(); }, 120);
  } else {
    ctx.resume().then(() => { engine.unmute(); resync(); });
  }
  syncPlay();
}

function showWake(show) {
  $('wake').classList.toggle('gone', !show);
  // the browser suspended our audio (a phone call, a locked screen): fall back to the page clock until the next tap
  if (show && awake && ctx?.state !== 'running') {
    awake = false;
    resync();
    syncPlay();
  }
}

function syncPlay() {
  const on = awake && !paused;
  $('playBtn').setAttribute('aria-pressed', String(on));
  $('playLabel').textContent = !awake ? 'Wake' : paused ? 'Play' : 'Pause';
}

// ---------- tools ----------
const TOOLS = [
  ...SPECIES.map((s, i) => ({ id: String(i), label: s.name.split(' ')[0], name: s.name, key: String(i + 1), hint: TOOL_HINTS[i] })),
  { id: 'water', label: 'Water', name: 'Water', key: 'W', hint: TOOL_HINTS.water },
  { id: 'prune', label: 'Prune', name: 'Prune', key: 'P', hint: TOOL_HINTS.prune },
  { id: 'wind', label: 'Wind', name: 'Wind', key: 'G', hint: TOOL_HINTS.wind },
];

function speciesIcon(s) {
  const c = s.colors;
  const flower = {
    bell: `<path d="M8.5 9c0-3 2-4.5 3.5-4.5S15.5 6 15.5 9c0 2 1 3 2 3.5-2 .5-4 .5-5.5.5s-3.5 0-5.5-.5c1-.5 2-1.5 2-3.5z" fill="${c.flower}" stroke="none"/>`,
    pluck: [0, 72, 144, 216, 288].map((a) => `<ellipse cx="12" cy="5.4" rx="1.8" ry="3" fill="${c.flower}" stroke="none" transform="rotate(${a} 12 8.6)"/>`).join('') + '<circle cx="12" cy="8.6" r="1.3" fill="#8a4f1f" stroke="none"/>',
    pad: `<circle cx="10" cy="9" r="3.4" fill="${c.flower}" opacity=".75" stroke="none"/><circle cx="14" cy="8.4" r="3.2" fill="${c.flower}" opacity=".75" stroke="none"/><circle cx="12" cy="6" r="3.4" fill="${c.flower}" opacity=".75" stroke="none"/>`,
    root: `<circle cx="12" cy="8" r="4" fill="${c.flower}" stroke="none"/><circle cx="12" cy="8" r="1.4" fill="#ffe1b8" stroke="none"/>`,
    chime: `<path d="M12 12c-3-2-3-6 0-9 3 3 3 7 0 9zM12 12c-4-1-6-3-6.5-6 3 0 5 2 6.5 6zM12 12c4-1 6-3 6.5-6-3 0-5 2-6.5 6z" fill="${c.flower}" stroke="${c.stem}" stroke-width=".8"/>`,
  }[s.voice.kind];
  const roots = s.voice.kind === 'root' ? `<path d="M12 20l-3 3M12 20l3 3M12 20v3.5" stroke="${c.stem}" stroke-width="1.2"/>` : '';
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V11" stroke="${c.stem}" stroke-width="1.8"/><path d="M12 16c-2.5-.3-4-1.6-4.3-3.8 2.3.2 3.7 1.5 4.3 3.8z" fill="${c.leaf}" stroke="none"/>${flower}${roots}<path d="M5 20.5h14" stroke="currentColor" stroke-width="1.4" opacity=".5"/></svg>`;
}
const TOOL_ICONS = {
  water: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h9l3-3M5 9v6a3 3 0 0 0 3 3h3a3 3 0 0 0 3-3V9"/><path d="M19 13v1M21 16v1M18 17v1" stroke="#5a8fc4"/></svg>',
  prune: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="2.6"/><circle cx="6" cy="7" r="2.6"/><path d="M8.2 8.4 20 17M8.2 15.6 20 7"/></svg>',
  wind: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/></svg>',
};

const SHORT = { 0: 'Bell', 1: 'Harp', 2: 'Mist', 3: 'Root', 4: 'Lily' };

function buildDock() {
  const dock = $('dock');
  dock.innerHTML = '';
  TOOLS.forEach((t, i) => {
    if (i === SPECIES.length) { const sep = document.createElement('span'); sep.className = 'sep'; sep.setAttribute('aria-hidden', 'true'); dock.append(sep); }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tool';
    b.setAttribute('role', 'radio');
    b.dataset.tool = t.id;
    b.title = `${t.hint} (${t.key})`;
    b.setAttribute('aria-label', `${t.name}. ${t.hint}. Shortcut ${t.key}`);
    b.innerHTML = `<span class="ico">${i < SPECIES.length ? speciesIcon(SPECIES[i]) : TOOL_ICONS[t.id]}</span><span class="lbl">${t.label}</span><span class="lbl-s">${SHORT[t.id] ?? t.label}</span>`;
    b.addEventListener('click', () => {
      setTool(t.id);
      if (t.id === 'wind') doGust(garden.cols / 2);
    });
    dock.append(b);
  });
  dock.addEventListener('scroll', syncDockEdges, { passive: true });
  setTool(tool);
}

/** On a narrow screen the dock scrolls; fade whichever edge hides more tools so they are discoverable. */
function syncDockEdges() {
  const d = $('dock');
  d.classList.toggle('more-left', d.scrollLeft > 2);
  d.classList.toggle('more-right', d.scrollLeft + d.clientWidth < d.scrollWidth - 2);
}

function setTool(id) {
  tool = id;
  guide?.toolPicked(id); // [guide]
  for (const b of $('dock').querySelectorAll('.tool')) {
    const on = b.dataset.tool === id;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function previewNote(sp, y = 4) {
  if (!engine || !awake || paused) return;
  const midi = heightToMidi(y, SPECIES[sp].voice, settings.key, activeScale(scheduler.step, settings));
  engine.playNote({ sp, midi, vel: 0.5, pan: 0, bright: 1, sustain: 0.3, kind: 'flower' }, ctx.currentTime + 0.01);
}

function act(cell, dragging = false) {
  if (!cell || cell.x < 0 || cell.x >= garden.cols) return;
  if (lab?.blocked(tool)) return; // Game Lab: out of seeds
  const L = currentLayout();
  if (tool === 'water') {
    water(garden, cell.x, 2, dragging ? 0.18 : 0.5);
    const [px] = cellCenter(L, cell.x, 1);
    renderer.burst(px, L.groundY - L.cell * 0.4, 'rgb(150,195,255)', dragging ? 3 : 10, 0.6);
    if (!dragging) announce(`Watered around column ${cell.x + 1}`);
  } else if (tool === 'prune') {
    let n = 0;
    for (const [dx, dy] of [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const y = cell.y + dy === 0 ? 1 : cell.y + dy;
      if (y > 0 && ownerAt(garden, cell.x + dx, y) >= 0) { n = prune(garden, cell.x + dx, y); break; }
    }
    if (n) {
      const [px, py] = cellCenter(L, cell.x, Math.max(1, cell.y));
      renderer.burst(px, py, 'rgb(200,230,150)', 8, 0.5);
      announce(`Pruned ${n} ${n === 1 ? 'cell' : 'cells'}`);
    }
  } else if (tool === 'wind') {
    if (!dragging) doGust(cell.x);
  } else if (!dragging) {
    const sp = Number(tool);
    const p = plant(garden, sp, cell.x);
    if (p) {
      const [px] = cellCenter(L, cell.x, 1);
      renderer.burst(px, L.groundY, SPECIES[sp].colors.pollen, 12, 0.8);
      previewNote(sp);
      seedPop(SPECIES[sp].colors.pollen);
      announce(`Planted ${SPECIES[sp].name} in column ${cell.x + 1}`);
      guide?.event('plant'); // [guide]
    } else {
      toast(garden.plants.length >= 22 ? 'The bed is full. Prune a plant or clear the bed to make room.' : 'That spot is taken. Try a patch of bare soil.');
    }
  }
  lab?.acted(tool); // Game Lab: count seeds, water, prunes
  scheduleHash();
}

let lastPoint = null;
/** Instant DOM feedback at the fingertip: it shows on the frame of the tap, even if audio has not caught up. */
function seedPop(color) {
  if (!lastPoint || reducedMotion.matches) return;
  const el = document.createElement('div');
  el.className = 'pop';
  el.style.cssText = `left:${lastPoint.x}px;top:${lastPoint.y}px;--c:${color}`;
  document.body.append(el);
  setTimeout(() => el.remove(), 650);
}

function doGust(x = garden.cols / 2) {
  guide?.event('gust'); // [guide]
  const dir = x < garden.cols / 2 ? 1 : -1;
  const shaken = gust(garden, 1, dir);
  const L = currentLayout();
  const now = clock();
  if (engine && awake && !paused) engine.gust(ctx.currentTime + 0.02, 1);
  const flourish = shaken.slice(0, 9);
  if (dir < 0) flourish.reverse();
  flourish.forEach((f, i) => {
    const t = now + 0.12 + i * 0.11;
    const ev = { sp: f.sp, plant: f.id, x: f.x, y: f.y, midi: heightToMidi(f.y, SPECIES[f.sp].voice, settings.key, activeScale(scheduler.step, settings)), vel: 0.45, pan: 0, bright: 1, sustain: 0.2, kind: 'flower' };
    if (engine && awake && !paused) engine.playNote(ev, ctx.currentTime + 0.12 + i * 0.11);
    pushVisual({ time: t, notes: [ev], big: true });
  });
  for (let i = 0; i < 6; i++) renderer.burst(L.x0 + (dir > 0 ? 0 : L.bedW), L.groundY - L.cell * (3 + i * 2), 'rgb(255,250,230)', 3, 1.4);
  announce(shaken.length ? `A gust shook ${shaken.length} flowers` : 'A gust of wind');
}

// ---------- recording ----------
async function record() {
  if (recording) return;
  if (!awake) { await wake(); if (!awake) return; }
  if (paused) setPaused(false); // a suspended context would never fill the buffer
  recording = true;
  const btn = $('recBtn');
  btn.setAttribute('aria-busy', 'true');
  $('recLabel').textContent = 'Recording';
  toast('Recording 30 seconds');
  try {
    const res = await engine.record(RECORD_SECONDS, (f) => btn.style.setProperty('--p', f.toFixed(3)));
    const loop = makeLoop(res.channels, res.sampleRate, 0.6);
    const wav = encodeWav(loop, res.sampleRate);
    const url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `sound-garden-${settings.seed}.wav`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(`Saved ${a.download}, a ${(loop[0].length / res.sampleRate).toFixed(1)} s seamless loop`);
  } catch (err) {
    toast(`Recording failed: ${err.message}`);
  } finally {
    recording = false;
    btn.removeAttribute('aria-busy');
    btn.style.setProperty('--p', '0');
    $('recLabel').textContent = 'Record a 30 second loop';
  }
}

// ---------- settings UI ----------
const SLIDERS = {
  bpm: (v) => `${Math.round(v)} bpm`,
  swing: (v) => `${Math.round(v * 100)}%`,
  volume: (v) => `${Math.round(v * 100)}%`,
  reverb: (v) => `${Math.round(v * 100)}%`,
  delay: (v) => `${Math.round(v * 100)}%`,
  rain: (v) => `${Math.round(v * 100)}%`,
};

function paintSlider(el) {
  const pct = ((el.value - el.min) / (el.max - el.min)) * 100;
  el.style.setProperty('--pct', `${pct}%`);
}

function syncUI() {
  for (const [id, fmt] of Object.entries(SLIDERS)) {
    const el = $(id);
    el.value = settings[id];
    $(`${id}Out`).textContent = fmt(settings[id]);
    paintSlider(el);
  }
  $('key').value = settings.key;
  $('scale').value = settings.scale;
  $('scale').disabled = settings.seasons;
  $('seed').value = settings.seed;
  $('seasonsBtn').setAttribute('aria-pressed', String(settings.seasons));
  $('nightBtn').setAttribute('aria-pressed', String(settings.night));
  // a night garden gets night glass; by day the interface follows the system theme
  if (settings.night) document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  for (const b of $('presets').querySelectorAll('.chip')) b.setAttribute('aria-pressed', String(b.dataset.preset === settings.preset));
  syncNowPlaying();
}

function syncNowPlaying() {
  if (document.documentElement.classList.contains('og')) { $('nowPlaying').textContent = 'Seeds that grow into music'; return; }
  const scale = activeScale(scheduler.step, settings);
  const season = settings.seasons ? `${seasonAt(scheduler.step).label}, ` : '';
  $('nowPlaying').textContent = `${season}${settings.key} ${SCALES[scale].label.toLowerCase()}, ${Math.round(settings.bpm)} bpm`;
}

function applyAudio() {
  scheduler.setTempo(settings.bpm);
  scheduler.setSwing(settings.swing);
  engine?.applySettings(settings, stepDuration(settings.bpm));
}

let hashTimer = 0;
function scheduleHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    if (DEMO) return;
    settings.plants = formatPlants(garden.plants.filter((p) => !p.dead).map((p) => ({ sp: p.sp, x: p.x })));
    history.replaceState(null, '', encodeHash(settings));
  }, 400);
}

function update(patch, rebuild = false) {
  Object.assign(settings, patch);
  if (rebuild) resetGarden();
  applyAudio();
  syncUI();
  scheduleHash();
}

function buildPanel() {
  $('key').innerHTML = KEYS.map((k) => `<option value="${k}">${k}</option>`).join('');
  $('scale').innerHTML = SCALE_IDS.map((s) => `<option value="${s}">${SCALES[s].label}</option>`).join('');
  $('presets').innerHTML = PRESET_IDS.map((id) => `<button type="button" class="chip" data-preset="${id}" aria-pressed="false">${PRESETS[id].label}</button>`).join('');
  for (const b of $('presets').querySelectorAll('.chip')) {
    b.addEventListener('click', () => {
      const s = presetSettings(b.dataset.preset, settings.seed);
      update({ ...s, volume: settings.volume, seasons: settings.seasons }, true);
      toast(`${PRESETS[b.dataset.preset].label} garden`);
    });
  }
  for (const id of Object.keys(SLIDERS)) {
    $(id).addEventListener('input', (e) => update({ [id]: Number(e.target.value) }));
  }
  $('key').addEventListener('change', (e) => update({ key: e.target.value }));
  $('scale').addEventListener('change', (e) => update({ scale: e.target.value }));
  $('seasonsBtn').addEventListener('click', () => update({ seasons: !settings.seasons }));
  $('nightBtn').addEventListener('click', () => update({ night: !settings.night }));
  $('seed').addEventListener('change', (e) => {
    const seed = e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || settings.seed;
    update({ seed }, true);
  });
  $('newSeedBtn').addEventListener('click', newSeed);
  $('regrowBtn').addEventListener('click', () => { update({}, true); toast('Regrown from its seeds'); });
  $('clearBtn').addEventListener('click', clearGarden);
}

function newSeed() {
  const seed = randomSeedName();
  update({ seed, plants: randomPlanting(seed) }, true);
  toast(`New seed: ${seed}`);
}

function clearGarden() {
  for (const p of garden.plants.slice()) prune(garden, p.x, 1);
  scheduleHash();
  toast('Cleared. Plant something, or wait: seeds drift in.');
}

// ---------- rendering and input ----------
const canvas = $('garden');
const renderer = createRenderer(canvas);
let W = 0, H = 0, dpr = 1, pads = { top: 0, bottom: 0, right: 0 };

function measure() {
  dpr = DEMO ? Number(query.get('dpr') || 1) : Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const bare = document.documentElement.classList.contains('bare') || document.documentElement.classList.contains('og');
  const top = bare ? 0 : $('topbar').getBoundingClientRect().bottom + 8;
  const bottom = bare ? 8 : H - $('dock').getBoundingClientRect().top + 6;
  const panel = $('panel');
  const wide = W > 760;
  const right = !bare && wide && !panel.hidden ? W - panel.getBoundingClientRect().left + 4 : 0;
  pads = { top, bottom, right };
  syncDockEdges();
}

// on a phone the bed is wider than the screen: the view follows the light (a still view when motion is reduced)
let camera = null;
const cameraArg = () => (reducedMotion.matches || camera === null ? undefined : camera);

function currentLayout() {
  return layout(W, H, garden, pads, cameraArg());
}

function followLight(ph, dt) {
  if (reducedMotion.matches) return;
  const L = layout(W, H, garden, pads, camera ?? 0);
  if (!L.pans) { camera = 0; return; }
  const col = ((ph % garden.cols) + garden.cols) % garden.cols;
  const target = Math.min(L.camMax, Math.max(L.camMin, col));
  // ease rather than lock on, so the wrap from the last column to the first is a quick glide, not a cut
  camera = camera === null ? target : camera + (target - camera) * (1 - Math.exp(-dt * 4));
}

function pointerCell(e) {
  const r = canvas.getBoundingClientRect();
  return cellAt(currentLayout(), e.clientX - r.left, e.clientY - r.top);
}

let dragging = false;
let lastDrag = 0;
let lastCell = null;
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  canvas.setPointerCapture(e.pointerId);
  dragging = true;
  kbCursor = null;
  lastPoint = { x: e.clientX, y: e.clientY };
  lastCell = pointerCell(e);
  if (lastCell) startle(visitors, lastCell.x, lastCell.y);
  act(lastCell);
});
canvas.addEventListener('pointermove', (e) => {
  hover = pointerCell(e);
  if (dragging && (tool === 'water' || tool === 'prune')) {
    // a fast thumb skips columns between events: walk every column along the path so the pour is continuous
    const pts = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const pe of pts.length ? pts : [e]) {
      const c = pointerCell(pe);
      if (!c) continue;
      if (lastCell && c.x !== lastCell.x) {
        const n = Math.abs(c.x - lastCell.x), dir = Math.sign(c.x - lastCell.x);
        for (let i = 1; i <= n; i++) act({ x: lastCell.x + dir * i, y: Math.round(lastCell.y + (c.y - lastCell.y) * (i / n)) }, true);
      } else if (performance.now() - lastDrag > 90) act(c, true);
      lastDrag = performance.now();
      lastCell = c;
    }
  }
});
canvas.addEventListener('pointerup', () => { dragging = false; lastCell = null; });
canvas.addEventListener('pointercancel', () => { dragging = false; lastCell = null; });
canvas.addEventListener('pointerleave', () => { if (!dragging) hover = null; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

function flushVisuals(now) {
  if (!visualQueue.length) return;
  const L = currentLayout();
  for (const v of takeDue(visualQueue, now)) {
    if (v.sprout) {
      const [px] = cellCenter(L, v.sprout.x, 1);
      renderer.burst(px, L.groundY - 2, SPECIES[v.sprout.sp].colors.pollen, 6, 0.5);
      continue;
    }
    guide?.event('note'); // [guide]
    for (const n of v.notes) {
      const key = flowerKey(n.plant, n.x, n.y);
      flashes.set(key, 1);
      if (n.kind !== 'stem' && !reducedMotion.matches) ring(visitors, key, n.x, n.y);
      const [px, py] = cellCenter(L, n.x, n.y);
      const count = reducedMotion.matches ? 3 : v.big ? 16 : n.kind === 'stem' ? 6 : 11;
      renderer.burst(px, py, SPECIES[n.sp].colors.pollen, count, v.big ? 1.3 : 1);
    }
  }
}

let lastFrame = 0;
let fps = 60;
let drawMs = 0;
let statTimer = 0;
function frame(dtOverride) {
  const nowPerf = performance.now();
  const dt = dtOverride ?? Math.min(0.1, (nowPerf - (lastFrame || nowPerf)) / 1000);
  lastFrame = nowPerf;
  if (!DEMO) pump();
  const now = clock();
  flushVisuals(now);
  const decay = Math.exp(-dt * 2.6);
  for (const [k, v] of flashes) {
    if (v * decay < 0.02) flashes.delete(k);
    else flashes.set(k, v * decay);
  }
  const ph = paused ? (marks.at(-1)?.step ?? 0) : playheadAt(marks, now);
  followLight(ph, dt);
  const t0 = performance.now();
  const { rain } = environment(scheduler.step, settings);
  stepVisitors(visitors, garden, dt, { rain, wind: garden.gust, still: reducedMotion.matches });
  renderer.draw({
    g: garden, dpr, W, H, pads, camera: cameraArg(), time: DEMO ? virtualTime : nowPerf / 1000, dt, playhead: ph,
    night: settings.night, season: settings.seasons ? seasonAt(scheduler.step).id : 'spring',
    flashes, hover: kbCursor ?? hover, tool, reduced: reducedMotion.matches, rain,
    wind: garden.gust, visitors: visitors.list,
  });
  drawMs = drawMs * 0.95 + (performance.now() - t0) * 0.05;
  if (dt > 0) fps = fps * 0.95 + (1 / dt) * 0.05;
  statTimer += dt;
  if (statTimer > 0.5) { statTimer = 0; refreshStats(); }
}

let lastSeason = '';
function refreshStats() {
  const st = stats(garden);
  $('stPlants').textContent = st.plants;
  $('stFlowers').textContent = st.flowers;
  $('stVoices').textContent = engine && awake ? engine.pool.active(ctx.currentTime) : 0;
  const season = settings.seasons ? seasonAt(scheduler.step).label : 'Off';
  $('stSeason').textContent = season;
  if (season !== lastSeason) { lastSeason = season; syncNowPlaying(); }
  canvas.setAttribute('aria-label', `A garden bed with ${st.plants} plants and ${st.flowers} flowers. The light is at column ${(marks.at(-1)?.step ?? 0) % garden.cols + 1} of ${garden.cols}.`);
  document.documentElement.dataset.fps = Math.round(fps);
  document.documentElement.dataset.drawMs = drawMs.toFixed(2);
  document.documentElement.dataset.notes = notesPlayed;
}

function loop() {
  frame();
  requestAnimationFrame(loop);
}

// ---------- small UI helpers ----------
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
function announce(msg) {
  $('live').textContent = msg;
}

async function share() {
  settings.plants = formatPlants(garden.plants.filter((p) => !p.dead).map((p) => ({ sp: p.sp, x: p.x })));
  const url = location.href.split('#')[0] + encodeHash(settings);
  history.replaceState(null, '', encodeHash(settings));
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied: it regrows this garden');
  } catch {
    toast('Link is in the address bar');
  }
}

const panel_hidden = () => $('panel').hidden;
const isPhone = () => window.matchMedia('(max-width: 760px)').matches;
function togglePanel(force) {
  const panel = $('panel');
  const show = force ?? panel.hidden;
  panel.hidden = !show;
  $('scrim').hidden = !(show && isPhone());
  panel.style.transform = '';
  panel.classList.remove('dragging');
  $('panelBtn').setAttribute('aria-expanded', String(show));
  measure();
}

// ---------- keyboard ----------
function moveCursor(dx, dy) {
  kbCursor = kbCursor ?? { x: Math.floor(garden.cols / 2), y: 1 };
  kbCursor = { x: Math.max(0, Math.min(garden.cols - 1, kbCursor.x + dx)), y: Math.max(-garden.soil, Math.min(garden.sky, kbCursor.y + dy)) };
  if (kbCursor.y === 0) kbCursor.y = dy < 0 ? -1 : 1;
}

const HOLD_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'f', 'F', 'Enter', '-', '_', '=', '+']);
window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('help').open && e.key !== 'Escape') return;
  const k = e.key;
  const handled = () => e.preventDefault();
  // Holding a toggle or one-shot key must not flicker or repeat it; cursor moves, planting, gusts and tempo may repeat.
  if (e.repeat && !HOLD_KEYS.has(k)) { if (k === ' ') handled(); return; }
  // arrow keys inside the tool dock move between tools, as a radio group should
  const toolBtn = e.target.closest?.('.tool');
  if (toolBtn && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Home' || k === 'End')) {
    handled();
    const i = k === 'Home' ? 0 : k === 'End' ? TOOLS.length - 1
      : (TOOLS.findIndex((t) => t.id === tool) + (k === 'ArrowRight' ? 1 : -1) + TOOLS.length) % TOOLS.length;
    setTool(TOOLS[i].id);
    $('dock').querySelector(`[data-tool="${TOOLS[i].id}"]`).focus();
    return;
  }
  // Space plays and pauses, except on a focused button, where it presses the button as it should
  if (k === ' ' && e.target.closest?.('button')) return;
  if (k === ' ') { handled(); if (!awake) wake(); else setPaused(!paused); }
  else if (k >= '1' && k <= String(SPECIES.length)) setTool(String(Number(k) - 1));
  else if (k === 'w' || k === 'W') setTool('water');
  else if (k === 'p' || k === 'P') setTool('prune');
  else if (k === 'g' || k === 'G') setTool('wind');
  else if (k === 'Enter' && e.target === document.body) { handled(); doGust(kbCursor?.x ?? garden.cols / 2); }
  else if (k === 'ArrowLeft') { handled(); moveCursor(-1, 0); }
  else if (k === 'ArrowRight') { handled(); moveCursor(1, 0); }
  else if (k === 'ArrowUp') { handled(); moveCursor(0, 1); }
  else if (k === 'ArrowDown') { handled(); moveCursor(0, -1); }
  else if (k === 'f' || k === 'F') { if (kbCursor) act(kbCursor); }
  else if (k === '-' || k === '_') update({ bpm: Math.max(40, settings.bpm - 4) });
  else if (k === '=' || k === '+') update({ bpm: Math.min(160, settings.bpm + 4) });
  else if (k === 'k' || k === 'K') update({ key: cycle(KEYS, settings.key, e.shiftKey ? -1 : 1) });
  else if (k === 'm' || k === 'M') update({ scale: cycle(SCALE_IDS, settings.scale, e.shiftKey ? -1 : 1) });
  else if (k === 't' || k === 'T') update({ seasons: !settings.seasons });
  else if (k === 'y' || k === 'Y') update({ night: !settings.night });
  else if (k === 'r' || k === 'R') record();
  else if (k === 'l' || k === 'L') share();
  else if (k === 'n' || k === 'N') newSeed();
  else if (k === 'c' || k === 'C') clearGarden();
  else if (k === 'Backspace') { handled(); update({}, true); toast('Regrown from its seeds'); }
  else if (k === 'o' || k === 'O') togglePanel();
  else if (k === '?' || k === '/') { handled(); $('help').showModal(); }
  else if (k === 'Escape') { kbCursor = null; if (isPhone() && !panel_hidden()) togglePanel(false); }
});

// ---------- Game Lab hook: a Lab button, a goal pill, challenges (everything else is in lab.js) ----------
let lab = null;
if (!DEMO) {
  lab = initLab({
    garden: () => garden, settings: () => settings, scale: () => activeScale(scheduler.step, settings),
    load: (patch) => update(patch, true), wake, toast,
    play: (ev, delay = 0) => { if (engine && awake && !paused) engine.playNote(ev, ctx.currentTime + 0.02 + delay); },
  });
}

// ---------- boot ----------
buildDock();
buildPanel();
syncUI();
// [guide] one object of getters: layout, light position, bed state. Off in the scripted demo captures.
if (!DEMO) guide = createGuide({
  geometry: () => ({ L: currentLayout(), W, H, pads, cols: garden.cols, ph: playheadAt(marks, clock()), awake: awake && !paused, plants: garden.plants.filter((p) => !p.dead).length }),
  announce, burst: (...a) => renderer.burst(...a), isFree: (x) => ownerAt(garden, x, 1) === -1 && ownerAt(garden, x, -1) === -1,
});
$('playBtn').addEventListener('click', () => { if (!awake) wake(); else setPaused(!paused); });
$('wakeBtn').addEventListener('click', wake);
$('wake').addEventListener('click', (e) => { if (e.target.id === 'wake') wake(); });
$('recBtn').addEventListener('click', record);
$('shareBtn').addEventListener('click', share);
$('shareBtn2').addEventListener('click', share);
$('helpBtn').addEventListener('click', () => $('help').showModal());
$('panelBtn').addEventListener('click', () => togglePanel());
$('scrim').addEventListener('click', () => togglePanel(false));
// swipe the sheet down to dismiss: from the grip, or from anywhere once the content is scrolled to the top
{
  const panel = $('panel');
  let y0 = null, dy = 0;
  panel.addEventListener('pointerdown', (e) => {
    if (!isPhone() || e.pointerType === 'mouse') return;
    if (e.target.closest('.grip') || (panel.scrollTop <= 0 && !e.target.closest('input, select'))) { y0 = e.clientY; dy = 0; }
  });
  panel.addEventListener('pointermove', (e) => {
    if (y0 === null) return;
    dy = e.clientY - y0;
    if (dy > 8) { panel.classList.add('dragging'); panel.style.transform = `translateY(${dy}px)`; }
  });
  const end = () => {
    if (y0 === null) return;
    const close = dy > 90;
    y0 = null;
    panel.classList.remove('dragging');
    panel.style.transform = '';
    if (close) togglePanel(false);
  };
  panel.addEventListener('pointerup', end);
  panel.addEventListener('pointercancel', end);
}
window.addEventListener('resize', measure);
window.addEventListener('hashchange', () => {
  const next = decodeHash(location.hash);
  if (encodeHash(next) === encodeHash(settings)) return;
  settings = next;
  update({}, true);
});
// background tabs run timers about once a second, so look further ahead there
document.addEventListener('visibilitychange', () => {
  scheduler.lookahead = document.hidden ? 1.6 : 0.15;
  // iOS suspends or 'interrupts' the context in the background: bring it back when we return
  if (!document.hidden && ctx && awake && !paused && ctx.state !== 'running') {
    ctx.resume().then(() => { engine.unmute(); resync(); }).catch(() => showWake(true));
  }
});
window.addEventListener('pageshow', () => { if (ctx && awake && !paused && ctx.state !== 'running') ctx.resume().catch(() => showWake(true)); });
if ((window.innerWidth < 760 && !DEMO) || query.get('panel') === '0') togglePanel(false);
measure();

/** Render the deterministic demo offline to a WAV, for the README sample. */
async function renderSample(seconds = 20, sampleRate = 44100) {
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const octx = new OAC(2, Math.round(seconds * sampleRate), sampleRate);
  const eng = createEngine(octx, { volume: settings.volume });
  eng.applySettings(settings, stepDuration(settings.bpm));
  const g = buildGarden(settings);
  const sch = createScheduler({ bpm: settings.bpm, swing: settings.swing, lookahead: 0.5, start: 0.15 });
  let notes = 0;
  for (let now = 0; now < seconds - 0.5; now += 0.25) {
    for (const s of sch.plan(now)) {
      if (s.time > seconds - 3) continue; // let the last notes ring out
      if (s.step % GROW_EVERY === 0) growStep(g, environment(s.step, settings));
      const scale = activeScale(s.step, settings);
      for (const n of eventsForStep(g, s.step, { key: settings.key, scale })) { eng.playNote(n, s.time); notes++; }
      if (s.step % 8 === 0) {
        const st = stats(g);
        const level = droneLevel(st.roots, st.plants);
        eng.setDrone(level, droneNotes(settings.key, scale, level), s.time);
      }
    }
  }
  const buf = await octx.startRendering();
  const chans = [buf.getChannelData(0), buf.getChannelData(1)];
  const wav = encodeWav(chans, sampleRate);
  let bin = '';
  for (let i = 0; i < wav.length; i += 0x8000) bin += String.fromCharCode.apply(null, wav.subarray(i, i + 0x8000));
  return { base64: btoa(bin), peak: peakOf(chans), notes, stolen: eng.pool.stolen };
}

if (DEMO) {
  showWake(false);
  const advance = (n) => {
    for (let i = 0; i < n; i++) {
      virtualTime += 1 / 30;
      for (const s of scheduler.plan(virtualTime)) processStep(s);
      frame(1 / 30);
    }
    return garden.tick;
  };
  window.__garden = { advance, renderSample, get garden() { return garden; }, settings, gust: (x) => doGust(x) };
  advance(Number(query.get('frames') || 1));
  // keep presenting frames (without advancing time) so the compositor always has a fresh one
  const still = () => { frame(0); requestAnimationFrame(still); };
  requestAnimationFrame(still);
  document.documentElement.dataset.ready = '1';
} else {
  window.__garden = { get garden() { return garden; }, visitors, settings, get engine() { return engine; }, wake, renderSample };
  requestAnimationFrame(loop);
  setInterval(pump, 25);
  document.documentElement.dataset.ready = '1';
}
