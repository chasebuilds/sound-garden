// Butterflies by day, moths by night. They live in garden cells, not pixels,
// so they pan and resize with the bed, and they only ever read the garden:
// a shared link still regrows the same plants. Pure, runs in Node.

import { createRng } from './rng.js';

export const MAX_VISITORS = 6;
export const FLOWERS_PER_VISITOR = 5;
export const SHELTER_RAIN = 0.5;
const CRUISE = 4.2; // cells per second
const LAND = 0.22; // close enough to settle, in cells

export const flowerKey = (plantId, x, y) => `${plantId}:${x}:${y}`;

/** Every open flower on a living plant, keyed the way notes and flashes are. */
export function openFlowers(g) {
  const out = new Map();
  for (const p of g.plants) {
    if (p.dead) continue;
    for (const cl of p.cells) if (cl.kind === 'flower') out.set(flowerKey(p.id, cl.x, cl.y), { x: cl.x, y: cl.y });
  }
  return out;
}

/** How many visitors a garden attracts. None fly in heavy rain. */
export function visitorTarget(flowers, rain) {
  return rain > SHELTER_RAIN ? 0 : Math.min(MAX_VISITORS, Math.ceil(flowers / FLOWERS_PER_VISITOR));
}

export function createVisitors(seed = 'visitors') {
  return { list: [], rng: createRng(`visitors:${seed}`), nextId: 1, wait: 0 };
}

const lift = (b, up) => { b.state = 'fly'; b.key = null; b.vy = Math.max(b.vy, up); b.hold = 0.5; };

/** A free flower near the visitor, or any free flower with a little luck, so they do not all crowd one plant. */
function choose(v, b, flowers) {
  const taken = new Set(v.list.filter((o) => o !== b && o.key).map((o) => o.key));
  let best = null, bestCost = Infinity;
  for (const [key, f] of flowers) {
    if (taken.has(key) || key === b.last) continue;
    const cost = Math.hypot(f.x - b.x, f.y - b.y) + v.rng.next() * 8;
    if (cost < bestCost) { best = key; bestCost = cost; }
  }
  return best;
}

/** A flower rang: whoever sits on it hops up, and the nearest visitor free to answer flies over. */
export function ring(v, key, x, y) {
  const sitter = v.list.find((b) => b.state === 'rest' && b.key === key);
  if (sitter) { lift(sitter, 2.6); sitter.last = key; sitter.busy = 1.5; return sitter; }
  if (v.list.some((b) => b.key === key)) return null;
  let best = null, bestD = 9;
  for (const b of v.list) {
    if (b.state === 'leave' || b.busy > 0) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestD) { best = b; bestD = d; }
  }
  if (!best) return null;
  best.state = 'fly';
  best.key = key;
  best.busy = 3.5;
  return best;
}

/** Something moved close by: everyone within r cells takes off, away from it. */
export function startle(v, x, y, r = 2.5) {
  let n = 0;
  for (const b of v.list) {
    if (b.state === 'leave' || Math.hypot(b.x - x, b.y - y) > r) continue;
    b.last = b.key;
    lift(b, 3.5);
    b.vx += (Math.sign(b.x - x) || 1) * 3;
    b.busy = 2;
    n++;
  }
  return n;
}

/** env: { rain, wind, still }. With still set nobody flies: visitors simply sit on flowers. */
export function stepVisitors(v, g, dt, { rain = 0, wind = 0, still = false } = {}) {
  const flowers = openFlowers(g);
  const want = visitorTarget(flowers.size, rain);
  const staying = v.list.filter((b) => b.state !== 'leave');
  v.wait -= dt;
  if (staying.length < want && (still || v.wait <= 0)) {
    const fromLeft = v.rng.next() < 0.5;
    const b = {
      id: v.nextId++, x: fromLeft ? -3 : g.cols + 2, y: 4 + v.rng.next() * 7, vx: 0, vy: 0, state: 'fly', key: null, last: null,
      hold: 0, busy: 0, rest: 0, age: 0, settle: 0, morph: v.nextId % 4, phase: v.rng.next() * 6.28,
    };
    v.list.push(b);
    v.wait = 0.7 + v.rng.next() * 1.4;
  } else if (staying.length > want) {
    const b = staying.at(-1);
    b.state = 'leave';
    b.key = null;
  }

  for (const b of v.list) {
    b.age += dt;
    b.busy = Math.max(0, b.busy - dt);
    b.hold = Math.max(0, b.hold - dt);
    if (b.key && !flowers.has(b.key)) { b.key = null; if (b.state === 'rest') b.state = 'fly'; }
    if (still) {
      if (b.state === 'leave') { b.gone = true; continue; }
      b.key ??= choose(v, b, flowers);
      const f = flowers.get(b.key);
      if (f) Object.assign(b, { x: f.x, y: f.y, vx: 0, vy: 0, state: 'rest', settle: 1, rest: 5 });
      continue;
    }
    if (b.state === 'rest') {
      const f = flowers.get(b.key);
      b.x = f.x; b.y = f.y;
      b.vx = b.vy = 0;
      b.settle = Math.min(1, b.settle + dt * 4);
      b.rest -= dt;
      if (b.rest <= 0 || Math.abs(wind) > 0.35) { b.last = b.key; lift(b, 2); }
      continue;
    }
    b.settle = Math.max(0, b.settle - dt * 5);
    if (b.state === 'fly' && !b.key && b.hold <= 0) b.key = choose(v, b, flowers);
    const f = flowers.get(b.key);
    // nothing to visit: idle above the middle of the bed. Leaving: up and away
    const tx = f ? f.x : b.state === 'leave' ? b.x + (b.x < g.cols / 2 ? -4 : 4) : g.cols * (0.5 + 0.3 * Math.sin(b.age * 0.3 + b.phase));
    const ty = f ? f.y : b.state === 'leave' ? b.y + 4 : 8;
    const dx = tx - b.x, dy = ty - b.y;
    const d = Math.hypot(dx, dy) || 1e-6;
    if (f && d < LAND && Math.abs(wind) <= 0.35) {
      b.state = 'rest';
      b.rest = 3 + v.rng.next() * 5;
      continue;
    }
    // the wobble fades near the flower, so a landing is a landing and not an orbit
    const loose = Math.min(1, d / 2.5);
    const speed = CRUISE * Math.min(1, 0.25 + d / 2);
    const gx = (dx / d) * speed + Math.sin(b.age * 2.3 + b.phase) * 1.3 * loose + wind * 7;
    const gy = (dy / d) * speed + (Math.sin(b.age * 5.1 + b.phase * 2) * 2 + 0.5) * loose;
    const ease = 1 - Math.exp(-dt * (b.hold > 0 ? 1.2 : 5));
    b.vx += (gx - b.vx) * ease;
    b.vy += (gy - b.vy) * ease;
    b.x += b.vx * dt;
    b.y = Math.max(0.8, b.y + b.vy * dt);
    if (b.state === 'leave' && (b.x < -3 || b.x > g.cols + 2 || b.y > g.sky + 3)) b.gone = true;
  }
  v.list = v.list.filter((b) => !b.gone);
  return v;
}

/** How open the wings are, 0 folded to 1 flat: quick beats in flight, slow breaths at rest. */
export function wingOpen(b, still = false) {
  if (still) return 0.85;
  return b.state === 'rest' ? 0.55 + 0.4 * Math.sin(b.age * 1.8 + b.phase) : 0.55 + 0.45 * Math.sin(b.age * 26 + b.phase);
}
