// The Game Lab UI: a button, a bottom sheet of challenges, a live goal pill and the
// celebration. All rules live in challenges.js; this file only shows them and
// talks to the app through the small `api` object app.js hands to initLab().
//
//   api.garden()    the current garden            api.settings()  the live settings
//   api.scale()     the scale being heard         api.load(patch) rebuild the garden from settings
//   api.play(ev, delaySeconds)  sound one note    api.toast(msg)  api.wake()  start audio (a tap)

import {
  CHALLENGES, TIERS, createTracker, observe, noteAction, check, seedsLeft, startSettings, runSetup,
  emptySave, parseSave, recordResult, recordDaily, totalStars, dailyNumber, dailyFor, shareText, attemptSeconds, formatTime,
} from './challenges.js';
import { SPECIES } from './species.js';
import { degreeToMidi } from './music.js';
import { seasonAt } from './presets.js';
import { formatPlants } from './state.js';

const SAVE_KEY = 'sound-garden.lab.v1';
const el = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
const stars = (n, of = 3) => Array.from({ length: of }, (_, i) => `<span class="${i < n ? 'on' : ''}">&#9733;</span>`).join('');
const FLASK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.6 15h8.8" /></svg>';

export function initLab(api) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../css/lab.css', import.meta.url).href;
  document.head.append(css);

  let save = emptySave();
  try { save = parseSave(localStorage.getItem(SAVE_KEY)); } catch { /* private mode: progress lasts this visit */ }
  const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* ignore */ } };

  const linked = Number(/[#&]daily=(\d+)/.exec(location.hash)?.[1]) || 0;
  let cur = null; // { def, t, daily, done, result }
  let backup = null; // the player's own garden, to come back to

  // ---------- elements ----------
  const btn = el('button', 'icon-btn lab-btn', `${FLASK}<span class="sr">Game Lab</span>`);
  btn.type = 'button';
  btn.title = 'Game Lab: goals and the Daily Garden (B)';
  btn.setAttribute('aria-haspopup', 'dialog');
  document.querySelector('#topbar .actions').insertBefore(btn, document.getElementById('panelBtn'));

  const scrim = el('div', 'lab-scrim');
  scrim.hidden = true;
  const sheet = el('section', 'lab-sheet glass');
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Game Lab');
  sheet.hidden = true;
  const pill = el('div', 'lab-pill glass');
  pill.hidden = true;
  const result = el('div', 'lab-result glass');
  result.setAttribute('role', 'dialog');
  result.setAttribute('aria-label', 'Goal complete');
  result.hidden = true;
  document.body.append(scrim, sheet, pill, result);

  // ---------- the sheet ----------
  function card(def, best) {
    const b = el('button', 'lab-card' + (best ? ' done' : ''));
    b.type = 'button';
    b.innerHTML = `<span class="lab-card-top"><strong>${def.title}</strong><span class="lab-stars" aria-label="${best} of 3 stars">${stars(best)}</span></span><span class="lab-card-desc">${def.desc}</span>`;
    b.addEventListener('click', () => start(def));
    return b;
  }

  function dailyCard(n, label = 'Daily Garden') {
    const def = dailyFor(n);
    const best = save.daily[n];
    const b = el('button', 'lab-daily' + (best ? ' done' : ''));
    b.type = 'button';
    b.innerHTML = `<span class="lab-daily-tag">${label} #${n}</span><strong>${def.name}: ${def.target} ${def.unit}</strong>` +
      `<span class="lab-card-desc">Same garden for everyone today. ${def.budget} seeds, one try at a time.</span>` +
      `<span class="lab-daily-foot"><span class="lab-stars">${stars(best?.stars ?? 0)}</span><span>${best ? `best ${formatTime(best.seconds)}` : 'Play today\'s garden'}</span></span>`;
    b.addEventListener('click', () => start(def, true));
    return b;
  }

  function renderSheet() {
    sheet.innerHTML = '';
    const head = el('header', 'lab-head');
    head.append(el('h2', null, 'Game Lab'), el('span', 'lab-total num', `&#9733; ${totalStars(save)} / ${CHALLENGES.length * 3}`));
    const x = el('button', 'icon-btn lab-x', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span class="sr">Close</span>');
    x.type = 'button';
    x.addEventListener('click', () => toggleSheet(false));
    head.append(x);
    const body = el('div', 'lab-scroll');
    const today = dailyNumber();
    if (linked && linked !== today) body.append(dailyCard(linked, 'Shared Daily'));
    body.append(dailyCard(today));
    for (const tier of TIERS) {
      const sec = el('section', 'lab-tier');
      sec.append(el('h3', null, `${tier.label}<small>${tier.blurb}</small>`));
      const grid = el('div', 'lab-grid');
      for (const def of CHALLENGES.filter((c) => c.tier === tier.id)) grid.append(card(def, save.stars[def.id] ?? 0));
      sec.append(grid);
      body.append(sec);
    }
    sheet.append(el('div', 'lab-grab'), head, body);
    if (backup) {
      const back = el('button', 'pill ghost lab-back', 'Back to my garden');
      back.type = 'button';
      back.addEventListener('click', () => { endAttempt(); restore(); toggleSheet(false); });
      sheet.append(back);
    }
  }

  function toggleSheet(show = sheet.hidden, refocus = true) {
    if (show) renderSheet();
    sheet.hidden = !show;
    scrim.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    if (show) sheet.querySelector('.lab-daily, .lab-card')?.focus({ preventScroll: true });
    else if (refocus) btn.focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }
  btn.addEventListener('click', () => toggleSheet());
  scrim.addEventListener('click', () => toggleSheet(false));

  // ---------- an attempt ----------
  function start(def, daily = false) {
    const s = api.settings();
    if (!backup) backup = { ...s, plants: formatPlants(api.garden().plants.filter((p) => !p.dead).map((p) => ({ sp: p.sp, x: p.x }))) };
    api.load({ ...startSettings(def), volume: s.volume });
    runSetup(def, api.garden());
    cur = { def, daily, done: false, t: createTracker(def) };
    cur.t.lastId = api.garden().nextId;
    result.hidden = true;
    toggleSheet(false, false); // keep the keyboard free for the garden
    api.wake();
    renderPill();
  }

  function restore() {
    if (!backup) return;
    api.load({ ...backup });
    backup = null;
  }

  function endAttempt() {
    cur = null;
    pill.hidden = true;
    result.hidden = true;
  }

  function positionPill() {
    const bar = document.getElementById('topbar');
    pill.style.top = `${Math.round(bar.getBoundingClientRect().bottom + 6)}px`;
  }

  function renderPill() {
    if (!cur) return;
    const r = check(cur.def, api.garden(), cur.t);
    const left = seedsLeft(cur.def, cur.t);
    pill.hidden = false;
    pill.classList.toggle('won', cur.done);
    pill.innerHTML = '';
    const main = el('button', 'lab-pill-main');
    main.type = 'button';
    main.setAttribute('aria-label', `${cur.def.title}: ${r.label}. Open the Game Lab`);
    main.innerHTML = `<strong>${cur.def.title}</strong><span class="lab-meter" role="progressbar" aria-valuemin="0" aria-valuemax="${r.target}" aria-valuenow="${r.value}"><i style="width:${Math.round(r.progress * 100)}%"></i></span>` +
      `<span class="lab-pill-val num">${r.value}/${r.target}</span>` + (left == null ? '' : `<span class="lab-pill-seeds num" title="Seeds left">&#127793; ${left}</span>`);
    main.addEventListener('click', () => toggleSheet(true));
    const quit = el('button', 'lab-pill-x', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg><span class="sr">End this goal</span>');
    quit.type = 'button';
    quit.addEventListener('click', () => { endAttempt(); api.toast('Goal ended. The garden keeps growing.'); });
    pill.append(main, quit);
    positionPill();
  }
  window.addEventListener('resize', positionPill);

  let lastShown = '';
  function step(g, notes, stepNo, settings) {
    if (!cur || cur.done) return;
    observe(cur.t, g, notes, stepNo, { night: settings.night, seasons: settings.seasons, season: seasonAt(stepNo).id });
    const r = check(cur.def, g, cur.t);
    const key = `${r.value}|${seedsLeft(cur.def, cur.t)}`;
    if (key !== lastShown) { lastShown = key; renderPill(); }
    if (r.done) complete(r);
  }

  const blocked = (tool) => {
    if (cur && !cur.done && /^\d$/.test(String(tool)) && seedsLeft(cur.def, cur.t) === 0) {
      api.toast('Out of seeds for this goal');
      return true;
    }
    return false;
  };
  const acted = (tool) => { if (cur && !cur.done) { noteAction(cur.t, api.garden(), tool); renderPill(); } };

  // ---------- celebration ----------
  function complete(r) {
    cur.done = true;
    const { def, daily, t } = cur;
    const g = api.garden();
    const seconds = attemptSeconds(t, startSettings(def).bpm); // the challenge's own tempo, so turning the dial cannot beat the clock
    if (daily) save = recordDaily(save, def.n, r.stars, seconds);
    else save = recordResult(save, def.id, r.stars);
    persist();
    renderPill();
    celebrate(r.stars);
    showResult(def, daily, r.stars, seconds, t, g);
  }

  function chord(starCount) {
    const s = api.settings();
    const scale = api.scale();
    const note = (sp, degree, at, vel, pan, kind = 'flower', sustain = 1.4) =>
      api.play({ sp, midi: degreeToMidi(degree, s.key, scale, SPECIES[sp].voice.baseMidi), vel, pan, bright: 0.9, sustain, kind }, at);
    // lean on the fifth, then resolve home: bells and a glass lily over a held fern
    note(0, 4, 0, 0.42, -0.3); note(4, 6, 0.12, 0.34, 0.3);
    note(0, 0, 0.5, 0.5, -0.4); note(0, 2, 0.5, 0.44, 0.1); note(0, 4, 0.5, 0.44, 0.4);
    note(2, 0, 0.5, 0.5, 0, 'stem', 2.6); note(4, 7, 0.62, 0.4, 0.2);
    if (starCount >= 2) note(1, 5, 0.8, 0.4, -0.2, 'flower', 1);
    if (starCount >= 3) { note(4, 9, 0.95, 0.36, 0.5); note(0, 7, 1.1, 0.36, -0.5); note(3, 0, 0.5, 0.45, 0, 'stem', 3); }
  }

  let fx = null;
  function celebrate(starCount) {
    chord(starCount);
    navigator.vibrate?.([18, 40, 18]);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fx) { fx = el('canvas', 'lab-fx'); fx.setAttribute('aria-hidden', 'true'); document.body.append(fx); }
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    fx.width = Math.round(innerWidth * dpr);
    fx.height = Math.round(innerHeight * dpr);
    const c = fx.getContext('2d');
    c.scale(dpr, dpr);
    const ox = innerWidth / 2;
    const oy = innerHeight * 0.46;
    const n = reduce ? 18 : 70 + starCount * 20;
    const parts = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + (i % 3) * 0.17;
      const sp = SPECIES[i % SPECIES.length].colors;
      const speed = (reduce ? 120 : 220 + (i % 7) * 46) * (0.6 + (i % 5) * 0.16);
      return { a, speed, r: 3 + (i % 4) * 1.6, color: [sp.flower, sp.pollen, sp.glow][i % 3], spin: (i % 2 ? 1 : -1) * (1 + (i % 4)) };
    });
    const t0 = performance.now();
    const life = reduce ? 700 : 1900;
    (function frame(now) {
      const k = (now - t0) / life;
      c.clearRect(0, 0, innerWidth, innerHeight);
      if (k >= 1) { c.clearRect(0, 0, innerWidth, innerHeight); return; }
      const ease = 1 - Math.pow(1 - k, 3);
      // a soft bloom of light first, then petals fly out and settle
      const halo = c.createRadialGradient(ox, oy, 0, ox, oy, 60 + ease * 240);
      halo.addColorStop(0, `rgba(255,246,214,${0.55 * (1 - k)})`);
      halo.addColorStop(1, 'rgba(255,246,214,0)');
      c.fillStyle = halo;
      c.fillRect(0, 0, innerWidth, innerHeight);
      c.globalAlpha = Math.min(1, (1 - k) * 1.6);
      for (const p of parts) {
        const d = p.speed * ease;
        const x = ox + Math.cos(p.a) * d;
        const y = oy + Math.sin(p.a) * d * 0.85 + 90 * k * k;
        c.save();
        c.translate(x, y);
        c.rotate(p.a + p.spin * k * 3);
        c.fillStyle = p.color;
        c.beginPath();
        c.ellipse(0, 0, p.r * 1.7 * (1 - k * 0.4), p.r * 0.8, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      c.globalAlpha = 1;
      requestAnimationFrame(frame);
    })(t0);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
  }

  function showResult(def, daily, starCount, seconds, t, g) {
    const link = `${location.origin}${location.pathname}#daily=${def.n}`;
    const text = daily ? shareText(def, starCount, g, seconds, link) : '';
    const idx = CHALLENGES.findIndex((c) => c.id === def.id);
    const next = !daily && idx >= 0 ? CHALLENGES[idx + 1] : null;
    result.innerHTML = `<div class="lab-burst" aria-hidden="true"></div><h2>Bloom!</h2><p class="lab-result-title">${def.title}</p>` +
      `<div class="lab-stars big" aria-label="${starCount} of 3 stars">${stars(starCount)}</div>` +
      `<p class="lab-result-sub num">${formatTime(seconds)} &middot; ${t.seeds} ${t.seeds === 1 ? 'seed' : 'seeds'}</p>`;
    if (daily) {
      const pre = el('pre', 'lab-share num');
      pre.textContent = text;
      result.append(pre);
    }
    const row = el('div', 'lab-result-row');
    const mk = (label, cls, fn) => { const b = el('button', `pill ${cls}`, label); b.type = 'button'; b.addEventListener('click', fn); row.append(b); return b; };
    if (daily) mk('Copy share card', 'primary', async (e) => { e.target.textContent = (await copy(text)) ? 'Copied' : 'Select and copy above'; });
    else if (next) mk(`Next: ${next.title}`, 'primary', () => start(next));
    mk('Play again', 'ghost', () => start(def, daily));
    mk('Keep gardening', 'ghost', () => { result.hidden = true; });
    mk('All goals', 'ghost', () => { result.hidden = true; toggleSheet(true); });
    result.append(row);
    result.hidden = false;
    result.querySelector('button').focus({ preventScroll: true });
    if (daily) copy(text).then((ok) => ok && api.toast('Share card copied'));
  }

  // ---------- keys and links ----------
  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'b' || e.key === 'B') toggleSheet();
    else if (e.key === 'Escape') { if (!sheet.hidden) toggleSheet(false); else result.hidden = true; }
  });
  if (linked) setTimeout(() => toggleSheet(true), 700);

  return { step, blocked, acted, open: () => toggleSheet(true) };
}
