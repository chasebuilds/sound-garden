// Seeded randomness. Everything that must replay the same way (growth, impulse
// responses, the demo) draws from these and never from Math.random.

/** FNV-1a hash of a string to an unsigned 32-bit integer. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Turn a seed (number or string) into a non-zero 32-bit state. */
export function seedState(seed) {
  const n = typeof seed === 'number' && Number.isFinite(seed) ? seed >>> 0 : hashString(String(seed));
  return n || 0x9e3779b9;
}

/**
 * mulberry32 with its state exposed, so a garden can serialize where its
 * random stream is and resume from exactly there.
 */
export function createRng(seed) {
  const rng = { state: seedState(seed) };
  rng.next = () => {
    rng.state = (rng.state + 0x6d2b79f5) >>> 0;
    let t = rng.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + (b - a) * rng.next();
  rng.int = (n) => Math.floor(rng.next() * n);
  rng.chance = (p) => rng.next() < p;
  rng.pick = (arr) => arr[Math.floor(rng.next() * arr.length)];
  return rng;
}

/** A short friendly seed like "moss-417". */
export function randomSeedName(rand = Math.random) {
  const words = ['moss', 'fern', 'reed', 'dew', 'lark', 'clover', 'willow', 'thyme', 'ember', 'rain', 'hush', 'bloom', 'brook', 'petal', 'sorrel', 'tansy'];
  return `${words[Math.floor(rand() * words.length)]}-${100 + Math.floor(rand() * 900)}`;
}
