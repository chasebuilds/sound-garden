// Canvas 2D painter. A side-on garden bed: painted sky and hills, a soil
// cross-section that darkens where it is wet, plants drawn as tapered strokes,
// leaves and species-shaped flowers, a sweeping band of light and pollen.
// The background is painted once per size or palette into an offscreen canvas.

import { createRng } from './rng.js';
import { SPECIES } from './species.js';
import { wingOpen, flowerKey } from './visitors.js';

export const MAX_PARTICLES = 420;

const PALETTES = {
  day: { skyTop: '#f7d9bd', skyMid: '#f9e8d4', skyLow: '#efe3cf', sun: '#fff4dc', sunGlow: 'rgba(255,214,160,0.55)', hills: ['#d9c3a5', '#c4b08e', '#a9a077'], soilTop: '#8a6446', soilBot: '#4e3527', grass: '#8ea05a', wet: [40, 52, 70], beam: [255, 226, 160], beamA: 0.2, dry: '#b49a6a' },
  overcast: { skyTop: '#c9cdd3', skyMid: '#dcdcd8', skyLow: '#e4ddd0', sun: '#f4f1ea', sunGlow: 'rgba(255,250,240,0.35)', hills: ['#b9bcb2', '#a3a898', '#8c937c'], soilTop: '#7a5a42', soilBot: '#45302a', grass: '#7f9658', wet: [34, 46, 66], beam: [255, 236, 190], beamA: 0.18, dry: '#a8946c' },
  night: { skyTop: '#141b33', skyMid: '#26294a', skyLow: '#3b3555', sun: '#f3efe0', sunGlow: 'rgba(190,200,255,0.28)', hills: ['#2c2d47', '#25263c', '#1d1e30'], soilTop: '#3a2a26', soilBot: '#1d1514', grass: '#3d5040', wet: [20, 30, 60], beam: [170, 200, 255], beamA: 0.16, dry: '#6d6150' },
};
// wing, edge, spot. Butterflies by day, moths that catch the moonlight by night
const BUTTERFLIES = [['#f08a3c', '#4a2413', '#fff3dc'], ['#4f8fe0', '#1d2f5c', '#e4f1ff'], ['#f6d34a', '#7a5a1c', '#fff8d8'], ['#e9779b', '#5c2140', '#ffe6ee']];
const MOTHS = [['#c9f0c4', '#6d9a86', '#fff6c9'], ['#e6dcf7', '#8b7bb5', '#ffe9c4'], ['#f3e3c2', '#a58a62', '#fffbe8'], ['#bfe3f2', '#6a91ad', '#fff3d0']];
const SEASON_TINT = { spring: null, summer: 'rgba(255,190,90,0.10)', autumn: 'rgba(214,120,60,0.14)', winter: 'rgba(170,200,235,0.18)' };

/** A cheap integer hash to [0, 1), used for stable per-cell jitter. */
export function hash01(n) {
  let h = Math.imul(n | 0, 0x9e3779b1) ^ 0x85ebca6b;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mixHex = (a, b, t) => {
  const A = hex(a), B = hex(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',')})`;
};

/** Smallest cell, in CSS pixels, a narrow screen may shrink to before it pans instead. */
export const MIN_CELL = 22;

/**
 * pads: screen space taken by the UI, { top, bottom, right } in CSS pixels.
 * camera: the column to centre on, or undefined. With a camera, a screen too
 * narrow to show the whole bed at MIN_CELL zooms in and pans across it instead
 * of shrinking every plant to a sliver. camMin and camMax are the camera
 * columns at which the bed's edges meet the screen's.
 */
export function layout(W, H, g, pads = {}, camera) {
  const top = pads.top ?? 0, bottom = pads.bottom ?? 0, right = pads.right ?? 0;
  const usableW = Math.max(160, W - right);
  const usableH = Math.max(120, H - bottom - top);
  const fitW = (usableW * 0.96) / g.cols;
  // the top rows of sky are rarely reached, so they may tuck under the top bar
  const fitH = usableH / (g.sky * 0.78 + g.soil + 0.4);
  const pans = camera !== undefined && fitW < MIN_CELL && fitW < fitH;
  const cell = Math.max(6, pans ? Math.min(fitH, MIN_CELL) : Math.min(fitW, fitH));
  const bedW = cell * g.cols;
  const half = usableW / (2 * cell);
  const camMin = half - 1, camMax = g.cols - half;
  let x0 = (usableW - bedW) / 2;
  if (pans) x0 = usableW / 2 - (Math.min(camMax, Math.max(camMin, camera)) + 0.5) * cell;
  const groundY = H - bottom - g.soil * cell - cell * 0.2;
  return { W, H, cell, x0, groundY, bedW, usableW, pans, camMin, camMax };
}

/** Pixel to garden cell. */
export function cellAt(L, px, py) {
  const x = Math.floor((px - L.x0) / L.cell);
  const yf = (L.groundY - py) / L.cell;
  return { x, y: yf >= 0 ? Math.floor(yf) + 1 : Math.floor(yf) };
}

export const cellCenter = (L, x, y) => [L.x0 + (x + 0.5) * L.cell, y > 0 ? L.groundY - (y - 0.5) * L.cell : L.groundY + (-y - 0.5) * L.cell];

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const bg = document.createElement('canvas');
  const wetCanvas = document.createElement('canvas');
  const sprites = new Map();
  const particles = [];
  const prng = createRng('pollen');
  let bgKey = '';
  let grain = null;
  let lastX0 = null;

  // per-plant lookups, rebuilt only when the plant's cells change
  const structures = new WeakMap();
  function structure(p) {
    const key = `${p.cells.length}:${p.nextCell}`;
    let st = structures.get(p);
    if (st && st.key === key) return st;
    const byId = new Map(p.cells.map((cl) => [cl.id, cl]));
    // how much grows beyond each cell sets stem thickness
    const load = new Map();
    for (const cl of p.cells) {
      if (cl.kind === 'root' || cl.kind === 'leaf') continue;
      let id = cl.parent;
      let guard = 0;
      while (id && byId.has(id) && guard++ < 40) { load.set(id, (load.get(id) ?? 0) + 1); id = byId.get(id).parent; }
    }
    st = { key, byId, load };
    structures.set(p, st);
    return st;
  }

  function sprite(color) {
    let s = sprites.get(color);
    if (s) return s;
    s = document.createElement('canvas');
    s.width = s.height = 64;
    const c = s.getContext('2d');
    const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    // fade to the same color at zero alpha: fading to transparent black leaves a grey ring
    const [r, g2, b] = color.startsWith('#') ? hex(color) : color.match(/\d+/g).map(Number);
    gr.addColorStop(0, `rgba(${r},${g2},${b},1)`);
    gr.addColorStop(0.25, `rgba(${r},${g2},${b},0.85)`);
    gr.addColorStop(1, `rgba(${r},${g2},${b},0)`);
    c.fillStyle = gr;
    c.globalAlpha = 1;
    c.fillRect(0, 0, 64, 64);
    // a brighter core
    c.globalCompositeOperation = 'lighter';
    const core = c.createRadialGradient(32, 32, 0, 32, 32, 7);
    core.addColorStop(0, 'rgba(255,255,255,0.7)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = core;
    c.fillRect(0, 0, 64, 64);
    sprites.set(color, s);
    return s;
  }

  function makeGrain() {
    const n = document.createElement('canvas');
    n.width = n.height = 160;
    const c = n.getContext('2d');
    const img = c.createImageData(160, 160);
    const r = createRng('grain');
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 128 + (r.next() - 0.5) * 90;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    return ctx.createPattern(n, 'repeat');
  }

  function paintBackground(L, g, pal, dpr, seasonId, night) {
    bg.width = Math.round(L.W * dpr);
    bg.height = Math.round(L.H * dpr);
    const c = bg.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { W, H, groundY, cell } = L;
    const sky = c.createLinearGradient(0, 0, 0, groundY);
    sky.addColorStop(0, pal.skyTop);
    sky.addColorStop(0.55, pal.skyMid);
    sky.addColorStop(1, pal.skyLow);
    c.fillStyle = sky;
    c.fillRect(0, 0, W, groundY + 2);
    const r = createRng('sky');
    if (night) {
      for (let i = 0; i < 160; i++) {
        const x = r.next() * W, y = r.next() * groundY * 0.8, s = r.next();
        c.fillStyle = `rgba(255,250,235,${0.25 + s * 0.6})`;
        c.beginPath(); c.arc(x, y, 0.4 + s * 1.1, 0, Math.PI * 2); c.fill();
      }
    }
    // sun or moon, low and soft
    const sx = L.usableW / 2 + Math.min(L.bedW, L.usableW) * 0.32, sy = Math.max(cell * 3, groundY - cell * (g.sky + 1)) + cell * 1.5, sr = Math.max(18, Math.min(W, H) * 0.045);
    const glow = c.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 7);
    glow.addColorStop(0, pal.sunGlow);
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, groundY);
    if (night) {
      // a crescent cut out of the disc on its own canvas, so no sky-coloured patch shows against the glow
      const m = document.createElement('canvas');
      const d = Math.ceil(sr * 2 * dpr) + 2;
      m.width = m.height = d;
      const mc = m.getContext('2d');
      mc.scale(dpr, dpr);
      mc.fillStyle = pal.sun;
      mc.beginPath(); mc.arc(sr + 1 / dpr, sr + 1 / dpr, sr, 0, Math.PI * 2); mc.fill();
      mc.globalCompositeOperation = 'destination-out';
      mc.beginPath(); mc.arc(sr + 1 / dpr + sr * 0.42, sr + 1 / dpr - sr * 0.18, sr * 0.86, 0, Math.PI * 2); mc.fill();
      c.drawImage(m, sx - sr - 1 / dpr, sy - sr - 1 / dpr, d / dpr, d / dpr);
    } else {
      c.fillStyle = pal.sun;
      c.beginPath(); c.arc(sx, sy, sr, 0, Math.PI * 2); c.fill();
    }
    // soft clouds
    for (let i = 0; i < 5; i++) {
      const cx = r.next() * W, cy = groundY * (0.12 + r.next() * 0.35), w = W * (0.12 + r.next() * 0.16);
      const cg = c.createRadialGradient(cx, cy, 0, cx, cy, w);
      cg.addColorStop(0, night ? 'rgba(120,120,170,0.12)' : 'rgba(255,255,255,0.42)');
      cg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = cg;
      c.save(); c.translate(cx, cy); c.scale(1, 0.28); c.translate(-cx, -cy);
      c.fillRect(cx - w, cy - w, w * 2, w * 2);
      c.restore();
    }
    // three ranges of rolling hills, nearer ones darker
    pal.hills.forEach((col, k) => {
      const base = groundY - cell * (5 - k * 1.6);
      const amp = cell * (2.6 - k * 0.6);
      const ph = r.next() * 10;
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, groundY + 1);
      for (let x = 0; x <= W + 8; x += 8) {
        const u = x / W;
        const y = base - amp * (0.55 * Math.sin(u * 5.1 + ph) + 0.3 * Math.sin(u * 11.7 + ph * 2) + 0.15 * Math.sin(u * 23 + ph * 3));
        c.lineTo(x, y);
      }
      c.lineTo(W, groundY + 1);
      c.closePath();
      c.fill();
    });
    // a haze between hills and the bed
    const haze = c.createLinearGradient(0, groundY - cell * 6, 0, groundY);
    haze.addColorStop(0, 'rgba(255,255,255,0)');
    haze.addColorStop(1, night ? 'rgba(70,70,110,0.35)' : 'rgba(255,245,230,0.45)');
    c.fillStyle = haze;
    c.fillRect(0, groundY - cell * 6, W, cell * 6);
    // soil cross-section with soft strata
    const soil = c.createLinearGradient(0, groundY, 0, H);
    soil.addColorStop(0, pal.soilTop);
    soil.addColorStop(1, pal.soilBot);
    c.fillStyle = soil;
    c.fillRect(0, groundY, W, H - groundY);
    for (let i = 0; i < 7; i++) {
      const y = groundY + (H - groundY) * (0.12 + i * 0.13) + (r.next() - 0.5) * cell;
      c.strokeStyle = `rgba(0,0,0,${0.05 + r.next() * 0.05})`;
      c.lineWidth = cell * (0.2 + r.next() * 0.5);
      c.beginPath();
      for (let x = -10; x <= W + 10; x += 20) c.lineTo(x, y + Math.sin(x * 0.013 + i) * cell * 0.3);
      c.stroke();
    }
    // pebbles
    for (let i = 0; i < Math.round(W / 9); i++) {
      const x = r.next() * W, y = groundY + cell * 0.6 + r.next() * (H - groundY);
      const s = cell * (0.06 + r.next() * 0.14);
      c.fillStyle = `rgba(${night ? '200,190,200' : '240,220,190'},${0.08 + r.next() * 0.14})`;
      c.beginPath(); c.ellipse(x, y, s * 1.4, s, r.next() * 3, 0, Math.PI * 2); c.fill();
    }
    // grass lip along the soil line
    c.fillStyle = pal.grass;
    c.fillRect(0, groundY - cell * 0.12, W, cell * 0.24);
    c.strokeStyle = pal.grass;
    c.lineWidth = Math.max(1, cell * 0.07);
    for (let x = 0; x < W; x += cell * 0.32) {
      const h = cell * (0.2 + r.next() * 0.45);
      c.beginPath(); c.moveTo(x, groundY); c.quadraticCurveTo(x + cell * 0.05, groundY - h * 0.6, x + (r.next() - 0.5) * cell * 0.3, groundY - h); c.stroke();
    }
    if (SEASON_TINT[seasonId]) {
      c.fillStyle = SEASON_TINT[seasonId];
      c.fillRect(0, 0, W, H);
    }
    // vignette
    const v = c.createRadialGradient(W / 2, H * 0.55, Math.min(W, H) * 0.35, W / 2, H * 0.55, Math.max(W, H) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, night ? 'rgba(0,0,10,0.45)' : 'rgba(80,40,20,0.22)');
    c.fillStyle = v;
    c.fillRect(0, 0, W, H);
  }

  /** Emit pollen at a pixel position. */
  function burst(x, y, color, n, energy = 1) {
    for (let i = 0; i < n; i++) {
      if (particles.length >= MAX_PARTICLES) particles.shift();
      const a = -Math.PI / 2 + (prng.next() - 0.5) * 2.4;
      const sp = (14 + prng.next() * 40) * energy;
      particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0, max: 1.4 + prng.next() * 1.8, size: 0.6 + prng.next() * 0.9, color, ph: prng.next() * 6.28 });
    }
  }

  function updateParticles(dt, wind, reduced) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.max) { particles.splice(i, 1); continue; }
      const drag = Math.pow(0.35, dt);
      p.vx = p.vx * drag + (wind * 90 + Math.sin(p.ph + p.life * 2.2) * (reduced ? 0 : 8)) * dt;
      p.vy = p.vy * drag - 9 * dt; // pollen floats up
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  function drawFlower(c, kind, x, y, s, col, glowCol, flash, t, wilt) {
    c.save();
    c.translate(x, y);
    const k = 1 + flash * 0.18;
    c.scale(k, k);
    c.fillStyle = col;
    switch (kind) {
      case 'bell': {
        // a drooping bell: cup opening downward, slight flare
        c.rotate(0.25 + Math.sin(t * 1.3 + x) * 0.05);
        c.beginPath();
        c.moveTo(-s * 0.08, -s * 0.42);
        c.bezierCurveTo(s * 0.38, -s * 0.42, s * 0.34, s * 0.1, s * 0.48, s * 0.34);
        c.quadraticCurveTo(s * 0.2, s * 0.22, 0, s * 0.36);
        c.quadraticCurveTo(-s * 0.2, s * 0.22, -s * 0.48, s * 0.34);
        c.bezierCurveTo(-s * 0.34, s * 0.1, -s * 0.38, -s * 0.42, -s * 0.08, -s * 0.42);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,0.35)';
        c.beginPath(); c.ellipse(-s * 0.12, -s * 0.12, s * 0.07, s * 0.2, 0.3, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'pluck': {
        for (let i = 0; i < 5; i++) {
          c.rotate((Math.PI * 2) / 5);
          c.beginPath(); c.ellipse(0, -s * 0.24, s * 0.13, s * 0.26, 0, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = '#8a4f1f';
        c.beginPath(); c.arc(0, 0, s * 0.11, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'pad': {
        c.globalAlpha = 0.55;
        for (const [dx, dy, r] of [[-0.16, 0.05, 0.28], [0.16, 0.02, 0.26], [0, -0.16, 0.3]]) {
          c.beginPath(); c.arc(dx * s, dy * s, r * s, 0, Math.PI * 2); c.fill();
        }
        c.globalAlpha = 1;
        c.fillStyle = 'rgba(255,255,255,0.5)';
        c.beginPath(); c.arc(-s * 0.06, -s * 0.12, s * 0.07, 0, Math.PI * 2); c.fill();
        break;
      }
      case 'root': {
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + 0.3;
          c.beginPath(); c.arc(Math.cos(a) * s * 0.18, Math.sin(a) * s * 0.18, s * 0.14, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = '#ffe1b8';
        c.beginPath(); c.arc(0, 0, s * 0.1, 0, Math.PI * 2); c.fill();
        break;
      }
      default: {
        // glass lily: three translucent pointed petals with a bright rim
        c.globalAlpha = 0.72;
        for (const a of [-0.55, 0, 0.55]) {
          c.save(); c.rotate(a);
          c.beginPath();
          c.moveTo(0, s * 0.12);
          c.quadraticCurveTo(s * 0.2, -s * 0.12, 0, -s * 0.5);
          c.quadraticCurveTo(-s * 0.2, -s * 0.12, 0, s * 0.12);
          c.fill();
          c.globalAlpha = 0.9;
          c.strokeStyle = glowCol; c.lineWidth = Math.max(0.8, s * 0.035); c.stroke();
          c.globalAlpha = 0.72;
          c.restore();
        }
        c.globalAlpha = 1;
      }
    }
    if (wilt > 0) {
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(150,120,80,${wilt * 0.6})`;
      c.fillRect(-s, -s, s * 2, s * 2);
    }
    c.restore();
  }

  /** A butterfly seen from above, tipped to one side. open: 0 wings folded, 1 flat. */
  function drawVisitor(c, x, y, s, [wing, edge, spot], open, tilt) {
    c.save();
    c.translate(x, y);
    c.rotate(tilt);
    c.lineJoin = 'round';
    c.strokeStyle = edge;
    c.lineWidth = Math.max(0.8, s * 0.07);
    for (const side of [-1, 1]) {
      c.save();
      c.scale(side * (0.18 + 0.82 * open), 1);
      c.fillStyle = wing;
      // hind wing, then the larger fore wing over it
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(s * 0.5, -s * 0.02, s * 0.58, s * 0.3, s * 0.34, s * 0.46);
      c.bezierCurveTo(s * 0.2, s * 0.52, s * 0.06, s * 0.3, 0, s * 0.08);
      c.fill(); c.stroke();
      c.beginPath();
      c.moveTo(0, s * 0.04);
      c.bezierCurveTo(s * 0.12, -s * 0.4, s * 0.5, -s * 0.66, s * 0.72, -s * 0.5);
      c.bezierCurveTo(s * 0.84, -s * 0.34, s * 0.6, s * 0.04, 0, s * 0.08);
      c.fill(); c.stroke();
      c.fillStyle = spot;
      c.beginPath(); c.arc(s * 0.54, -s * 0.34, s * 0.08, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(s * 0.32, s * 0.28, s * 0.06, 0, Math.PI * 2); c.fill();
      c.restore();
    }
    c.fillStyle = edge;
    c.beginPath(); c.ellipse(0, 0, s * 0.06, s * 0.3, 0, 0, Math.PI * 2); c.fill();
    c.lineWidth = Math.max(0.6, s * 0.03);
    c.beginPath(); c.moveTo(0, -s * 0.26); c.quadraticCurveTo(-s * 0.04, -s * 0.46, -s * 0.16, -s * 0.54);
    c.moveTo(0, -s * 0.26); c.quadraticCurveTo(s * 0.04, -s * 0.46, s * 0.16, -s * 0.54); c.stroke();
    c.restore();
  }

  /**
   * Draw a frame. view: { g, dpr, W, H, pads, time, dt, playhead,
   * night, season, flashes (Map key -> 0..1), hover, tool, reduced, rain, wind, visitors }
   */
  function draw(view) {
    const { g, dpr, time: t, reduced } = view;
    const L = layout(view.W, view.H, g, view.pads, view.camera);
    // pollen lives in screen space: when the bed pans, carry it along
    if (lastX0 !== null && L.x0 !== lastX0) for (const p of particles) p.x += L.x0 - lastX0;
    lastX0 = L.x0;
    const mood = view.night ? 'night' : view.rain > 0.5 ? 'overcast' : 'day';
    const pal = PALETTES[mood];
    const key = `${view.W}x${view.H}@${dpr}|${mood}|${view.season}|${JSON.stringify(view.pads)}`;
    if (key !== bgKey) { paintBackground(L, g, pal, dpr, view.season, view.night); bgKey = key; }
    if (!grain) grain = makeGrain();
    const c = ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(bg, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const { cell, x0, groundY } = L;
    // additive light only works on a dark sky; by day it would bleach every glow to white
    const glowMode = view.night ? 'lighter' : 'source-over';

    // wet soil, painted from a tiny canvas scaled up smoothly
    // padded by two empty cells on every side so the smooth upscale feathers the edges
    const PADW = 4;
    const ww = g.cols + PADW * 2, wh = g.soil + 2;
    if (wetCanvas.width !== ww || wetCanvas.height !== wh) { wetCanvas.width = ww; wetCanvas.height = wh; }
    const wc = wetCanvas.getContext('2d');
    const img = wc.createImageData(ww, wh);
    for (let d = 0; d < g.soil; d++) {
      for (let px = 0; px < ww; px++) {
        // beyond the bed, the edge column's wetness fades out over a few cells
        const x = Math.min(g.cols - 1, Math.max(0, px - PADW));
        const fade = px < PADW ? px / PADW : px >= PADW + g.cols ? (ww - 1 - px) / PADW : 1;
        const o = (d * ww + px) * 4;
        img.data[o] = pal.wet[0]; img.data[o + 1] = pal.wet[1]; img.data[o + 2] = pal.wet[2];
        img.data[o + 3] = Math.round(Math.min(1, g.moisture[d * g.cols + x]) * 120 * fade);
      }
    }
    wc.putImageData(img, 0, 0);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(wetCanvas, x0 - PADW * cell, groundY, ww * cell, wh * cell);

    // the band of light
    const cols = g.cols;
    const ph = ((view.playhead % cols) + cols) % cols;
    const bx = x0 + (ph + 0.5) * cell;
    const bw = cell * 2.4;
    const [br, bgc, bb] = pal.beam;
    const beam = c.createLinearGradient(bx - bw, 0, bx + bw, 0);
    beam.addColorStop(0, `rgba(${br},${bgc},${bb},0)`);
    beam.addColorStop(0.5, `rgba(${br},${bgc},${bb},${pal.beamA})`);
    beam.addColorStop(1, `rgba(${br},${bgc},${bb},0)`);
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = beam;
    const top = Math.max(0, groundY - (g.sky + 1.5) * cell);
    c.fillRect(bx - bw, top, bw * 2, groundY - top + cell * 0.2);
    c.globalCompositeOperation = 'source-over';
    // a glint where the light meets the soil
    c.globalCompositeOperation = 'lighter';
    c.globalAlpha = 0.5;
    c.drawImage(sprite(`rgb(${br},${bgc},${bb})`), bx - cell * 1.2, groundY - cell * 1.2, cell * 2.4, cell * 2.4);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // plants
    const gustSway = g.gust;
    const perches = new Map(); // where each flower is really drawn, sway and all
    for (const p of g.plants) {
      const sp = SPECIES[p.sp];
      const wilt = p.dead ? 1 : Math.max(0, Math.min(1, (0.6 - p.health) / 0.6));
      const stemCol = wilt ? mixHex(sp.colors.stem, pal.dry, wilt) : sp.colors.stem;
      const leafCol = wilt ? mixHex(sp.colors.leaf, pal.dry, wilt) : sp.colors.leaf;
      const flowerCol = wilt ? mixHex(sp.colors.flower, pal.dry, wilt * 0.8) : sp.colors.flower;
      const phase = p.id * 1.7;
      const sway = reduced ? 0 : Math.sin(t * 0.8 + phase) * 0.035 + gustSway * 0.16 * (0.6 + 0.4 * Math.sin(t * 6 + phase));
      const droop = wilt * 0.25;
      const pos = new Map();
      const { byId, load } = structure(p);
      // each cell sits a little off its grid point (a fixed hash of plant and cell), so stems wander like real ones
      const at = (cl) => {
        let v = pos.get(cl.id);
        if (v) return v;
        const [cx, cy] = cellCenter(L, cl.x, cl.y);
        const jx = (hash01(p.id * 131 + cl.id * 17) - 0.5) * cell * 0.36;
        const jy = (hash01(p.id * 71 + cl.id * 29) - 0.5) * cell * 0.3;
        const h = Math.max(0, cl.y - 0.5);
        v = cl.y > 0
          ? [cx + jx + sway * h * h * cell * 0.12 + droop * h * cell * 0.15 * Math.sign(cl.x - p.x || 1), cy + jy + droop * h * h * cell * 0.02]
          : [cx + jx, cy + jy * 0.6];
        pos.set(cl.id, v);
        return v;
      };
      const base = p.cells.find((cl) => cl.parent === 0);
      const anchor = base ? [cellCenter(L, base.x, 1)[0], groundY] : [0, groundY];
      // a smooth curve from parent to child: the control point continues the parent's own direction
      const segment = (cl, a, b, pa) => {
        const dx = a[0] - pa[0], dy = a[1] - pa[1];
        c.beginPath();
        c.moveTo(a[0], a[1]);
        c.quadraticCurveTo(a[0] + dx * 0.45, a[1] + dy * 0.45, b[0], b[1]);
        c.stroke();
      };
      const parentPos = (cl, kind, root) => {
        const par = byId.get(cl.parent);
        return par && (par.kind === kind || (kind === 'stem' && par.kind === 'stem')) ? at(par) : root;
      };
      const grandPos = (cl, kind, a) => {
        const par = byId.get(cl.parent);
        const gp = par && byId.get(par.parent);
        return gp && gp.kind === kind ? at(gp) : kind === 'root' ? [a[0], a[1] - cell * 0.5] : [a[0], a[1] + cell * 0.5];
      };

      // roots: fine and pale, thinner as they go deeper
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.strokeStyle = view.night ? 'rgba(210,190,160,0.38)' : 'rgba(240,222,190,0.62)';
      for (const cl of p.cells) {
        if (cl.kind !== 'root') continue;
        const a = parentPos(cl, 'root', anchor);
        c.lineWidth = Math.max(0.7, cell * (0.1 - Math.min(0.07, -cl.y * 0.012)));
        segment(cl, a, at(cl), grandPos(cl, 'root', a));
      }
      // stems: a soft shadow pass, then the stem, then a light edge
      for (const pass of [0, 1, 2]) {
        c.strokeStyle = pass === 0 ? 'rgba(20,30,10,0.22)' : pass === 1 ? stemCol : 'rgba(255,255,255,0.16)';
        for (const cl of p.cells) {
          if (cl.kind !== 'stem') continue;
          const a = parentPos(cl, 'stem', anchor);
          const b = at(cl);
          const w = cell * (0.07 + 0.028 * Math.sqrt(load.get(cl.id) ?? 0)) * (sp.voice.kind === 'chime' ? 0.8 : 1);
          c.lineWidth = pass === 0 ? w + cell * 0.07 : pass === 1 ? w : Math.max(0.6, w * 0.3);
          const off = pass === 0 ? cell * 0.05 : pass === 2 ? -w * 0.22 : 0;
          const pa = grandPos(cl, 'stem', a);
          segment(cl, [a[0] + off, a[1]], [b[0] + off, b[1]], [pa[0] + off, pa[1]]);
        }
      }
      // buds on growing tips
      c.fillStyle = leafCol;
      for (const cl of p.cells) {
        if (cl.kind !== 'stem' || !cl.tip || cl.y < 2) continue;
        const [bx2, by2] = at(cl);
        c.beginPath(); c.ellipse(bx2, by2 - cell * 0.08, cell * 0.11, cell * 0.17, 0, 0, Math.PI * 2); c.fill();
      }
      // leaves
      for (const cl of p.cells) {
        if (cl.kind !== 'leaf') continue;
        const par = byId.get(cl.parent);
        const a = par ? at(par) : anchor;
        const b = at(cl);
        const dir = Math.sign(b[0] - a[0]) || 1;
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]) - dir * (0.45 + droop * 2) + (reduced ? 0 : Math.sin(t * 1.4 + cl.id) * 0.06);
        const len = cell * (sp.voice.kind === 'pad' ? 1.05 : 0.9) * Math.min(1, 0.4 + cl.age / 12);
        c.save();
        c.translate(a[0], a[1]);
        c.rotate(ang);
        const lg = c.createLinearGradient(0, 0, len, 0);
        lg.addColorStop(0, stemCol);
        lg.addColorStop(1, leafCol);
        c.fillStyle = lg;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(len * 0.5, -len * 0.36, len, 0);
        c.quadraticCurveTo(len * 0.5, len * 0.3, 0, 0);
        c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.22)';
        c.lineWidth = Math.max(0.6, cell * 0.03);
        c.beginPath(); c.moveTo(len * 0.1, 0); c.lineTo(len * 0.85, 0); c.stroke();
        c.restore();
      }
      // flowers
      for (const cl of p.cells) {
        if (cl.kind !== 'flower') continue;
        const [fx, fy] = at(cl);
        const fkey = flowerKey(p.id, cl.x, cl.y);
        perches.set(fkey, [fx, fy]);
        const flash = view.flashes.get(fkey) ?? 0;
        const open = Math.min(1, 0.35 + cl.age / 10);
        if (flash > 0.02) {
          c.globalCompositeOperation = glowMode;
          c.globalAlpha = flash * (view.night ? 0.55 : 0.4);
          const gs = cell * (0.9 + flash * 1.1);
          c.drawImage(sprite(sp.colors.glow), fx - gs, fy - gs, gs * 2, gs * 2);
          c.globalAlpha = 1;
          c.globalCompositeOperation = 'source-over';
        }
        drawFlower(c, sp.voice.kind, fx, fy, cell * (sp.voice.kind === 'chime' ? 1.4 : 1.05) * open, flowerCol, sp.colors.glow, flash, t, wilt);
      }
    }

    for (const b of view.visitors ?? []) {
      const open = wingOpen(b, reduced);
      let vx = x0 + (b.x + 0.5) * cell, vy = groundY - (b.y - 0.5) * cell;
      const perch = perches.get(b.key);
      // ease from the flight path onto the swaying flower
      if (perch) { vx += (perch[0] - vx) * b.settle; vy += (perch[1] - cell * 0.3 - vy) * b.settle; }
      if (view.night) {
        const gs = cell * 1.3;
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = 0.2;
        c.drawImage(sprite(MOTHS[b.morph][0]), vx - gs, vy - gs, gs * 2, gs * 2);
        c.globalAlpha = 1;
        c.globalCompositeOperation = 'source-over';
      }
      const lean = Math.max(-0.9, Math.min(0.9, b.vx * 0.22)) * (1 - b.settle) + (b.morph % 2 ? 0.35 : -0.35) * b.settle;
      drawVisitor(c, vx, vy, Math.max(15, cell * 0.95), (view.night ? MOTHS : BUTTERFLIES)[b.morph], open, lean);
    }

    // rain streaks, stateless so they cost nothing to keep
    if (view.rain > 0.15) {
      const n = Math.round(view.rain * (reduced ? 50 : 170));
      c.strokeStyle = view.night ? 'rgba(180,200,255,0.3)' : 'rgba(110,130,160,0.4)';
      c.lineWidth = 1.2;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const sx = ((i * 0.6180339) % 1) * (view.W + 60) - 30;
        const speed = reduced ? 0.25 : 0.9 + ((i * 0.37) % 0.4);
        const yy = ((((i * 0.414) % 1) + t * speed) % 1) * groundY;
        const len = reduced ? 3 : 10 + (i % 5) * 2;
        c.moveTo(sx + yy * 0.08, yy);
        c.lineTo(sx + (yy + len) * 0.08, yy + len);
      }
      c.stroke();
    }

    // fireflies at night: a stateless drift
    if (view.night) {
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 14; i++) {
        const fx = x0 + (((i * 0.618 + (reduced ? 0 : Math.sin(t * 0.13 + i) * 0.05)) % 1) * L.bedW);
        const fy = groundY - cell * (2 + (i * 1.7) % 9) + (reduced ? 0 : Math.sin(t * 0.7 + i * 2) * cell);
        const a = 0.35 + 0.35 * Math.sin(t * 2.1 + i * 1.3);
        c.globalAlpha = Math.max(0, a);
        c.drawImage(sprite('rgb(220,255,170)'), fx - cell * 0.5, fy - cell * 0.5, cell, cell);
      }
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
    }

    // pollen
    updateParticles(view.dt, view.wind, reduced);
    c.globalCompositeOperation = glowMode;
    for (const p of particles) {
      const life = 1 - p.life / p.max;
      c.globalAlpha = Math.min(1, life * 1.4) * (0.45 + 0.3 * Math.sin(p.ph + p.life * 9));
      const s = cell * 0.3 * p.size * (0.6 + 0.4 * life);
      c.drawImage(sprite(p.color), p.x - s, p.y - s, s * 2, s * 2);
    }
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';

    // tool ghost under the pointer
    if (view.hover && view.hover.x >= 0 && view.hover.x < g.cols) {
      const h = view.hover;
      c.strokeStyle = view.night ? 'rgba(255,255,255,0.6)' : 'rgba(42,32,25,0.55)';
      c.fillStyle = view.night ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.28)';
      c.lineWidth = 1.5;
      c.setLineDash([4, 4]);
      if (view.tool === 'water') {
        c.beginPath(); c.ellipse(x0 + (h.x + 0.5) * cell, groundY + cell * 1.5, cell * 2.5, cell * 1.4, 0, 0, Math.PI * 2); c.fill(); c.stroke();
      } else if (view.tool === 'prune') {
        const [px, py] = cellCenter(L, h.x, h.y === 0 ? 1 : h.y);
        c.beginPath(); c.arc(px, py, cell * 0.7, 0, Math.PI * 2); c.stroke();
      } else if (view.tool === 'wind') {
        c.beginPath();
        for (let k = 0; k < 3; k++) {
          const yy = groundY - cell * (4 + k * 3);
          c.moveTo(x0 + (h.x - 2) * cell, yy); c.bezierCurveTo(x0 + h.x * cell, yy - cell, x0 + (h.x + 1) * cell, yy + cell, x0 + (h.x + 3) * cell, yy);
        }
        c.stroke();
      } else {
        const col = SPECIES[Number(view.tool)]?.colors.flower ?? '#fff';
        c.beginPath(); c.rect(x0 + h.x * cell, groundY - g.sky * cell, cell, g.sky * cell); c.fill();
        c.setLineDash([]);
        c.fillStyle = col;
        c.beginPath(); c.ellipse(x0 + (h.x + 0.5) * cell, groundY - cell * 0.15, cell * 0.22, cell * 0.16, 0, 0, Math.PI * 2); c.fill();
      }
      c.setLineDash([]);
    }

    // painterly grain over everything
    c.globalCompositeOperation = 'soft-light';
    c.globalAlpha = 0.35;
    c.fillStyle = grain;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    return L;
  }

  return { draw, burst, particles };
}
