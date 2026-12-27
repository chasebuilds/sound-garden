// Pitch: scales, keys, quantization. Pure and dependency free.

export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Scale intervals in semitones from the tonic. Pentatonic first: it never clashes. */
export const SCALES = {
  majorPentatonic: { label: 'Major pentatonic', steps: [0, 2, 4, 7, 9] },
  minorPentatonic: { label: 'Minor pentatonic', steps: [0, 3, 5, 7, 10] },
  suspended: { label: 'Suspended', steps: [0, 2, 5, 7, 10] },
  major: { label: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  dorian: { label: 'Dorian', steps: [0, 2, 3, 5, 7, 9, 10] },
  lydian: { label: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  mixolydian: { label: 'Mixolydian', steps: [0, 2, 4, 5, 7, 9, 10] },
  aeolian: { label: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
};
export const SCALE_IDS = Object.keys(SCALES);

export const mod = (n, m) => ((n % m) + m) % m;

export function keyIndex(name) {
  const i = KEYS.indexOf(name);
  return i < 0 ? 0 : i;
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Pitch class membership. */
export function inScale(midi, key, scaleId) {
  const steps = (SCALES[scaleId] ?? SCALES.majorPentatonic).steps;
  return steps.includes(mod(Math.round(midi) - keyIndex(key), 12));
}

/**
 * Scale degree to MIDI note. Degree 0 is the tonic in the octave that starts at
 * `baseMidi` (rounded down to the key), negative degrees go below it.
 */
export function degreeToMidi(degree, key, scaleId, baseMidi = 60) {
  const steps = (SCALES[scaleId] ?? SCALES.majorPentatonic).steps;
  const tonic = baseMidi - mod(baseMidi - keyIndex(key), 12);
  const d = Math.round(degree);
  const oct = Math.floor(d / steps.length);
  return tonic + oct * 12 + steps[mod(d, steps.length)];
}

/** Nearest in-scale MIDI note. Ties resolve downward, which keeps melodies calm. */
export function quantize(midi, key, scaleId) {
  const m = Math.round(midi);
  for (let off = 0; off <= 6; off++) {
    if (inScale(m - off, key, scaleId)) return m - off;
    if (inScale(m + off, key, scaleId)) return m + off;
  }
  return m;
}

/**
 * Height in garden rows to a note. Each species has a base register and a
 * number of rows per scale degree, so tall plants climb but stay in range.
 */
export function heightToMidi(row, voice, key, scaleId) {
  const degree = Math.floor(Math.max(0, row - 1) / voice.rowsPerDegree);
  const span = voice.degreeSpan;
  return degreeToMidi(Math.min(degree, span), key, scaleId, voice.baseMidi);
}

export function noteName(midi) {
  return `${KEYS[mod(midi, 12)]}${Math.floor(midi / 12) - 1}`;
}

// Next (dir 1) or previous (dir -1) item of a list, wrapping at both ends.
export const cycle = (list, cur, dir) => list[(list.indexOf(cur) + dir + list.length) % list.length];
