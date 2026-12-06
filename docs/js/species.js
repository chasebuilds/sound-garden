// The five plants. Each one is a growth habit and a voice. Pure data.
//
// growth fields:
//   maxHeight   tallest stem cell, in rows above the soil
//   maxCells    cells above ground (stem, leaf, flower)
//   maxRoots    root cells below ground
//   branch      chance per growth action to start a side branch
//   leafy       chance per growth action to add a leaf instead of growing
//   bloomAge    ticks before flowers can open
//   maxFlowers  open flowers at once
//   lifespan    ticks before the plant starts to fade on its own
//   thirst      water used per tick per cell
//   lean        how much stem tips wander sideways (0 straight up, 1 a lot)
//   spread      widest a plant gets, in columns either side of its seed
//
// voice fields:
//   baseMidi       register: degree 0 sits in the octave starting here
//   rowsPerDegree  garden rows per scale step (bigger = narrower range)
//   degreeSpan     highest degree a plant can reach
//   gain           level before the mix
//   reverb, delay  send levels

export const SPECIES = [
  {
    id: 'bell', letter: 'b', name: 'Bellflower', sound: 'soft bell',
    growth: { maxHeight: 12, maxCells: 24, maxRoots: 10, branch: 0.16, leafy: 0.28, bloomAge: 16, maxFlowers: 7, lifespan: 420, thirst: 0.00016, lean: 0.35, spread: 2 },
    voice: { kind: 'bell', baseMidi: 74, rowsPerDegree: 1.6, degreeSpan: 9, gain: 0.34, reverb: 0.38, delay: 0.22 },
    colors: { stem: '#5f7f45', leaf: '#7fa25a', flower: '#8f7fd6', glow: '#c9bdff', pollen: '#b9a4ff' },
  },
  {
    id: 'harp', letter: 'h', name: 'Harpgrass', sound: 'plucked string',
    growth: { maxHeight: 9, maxCells: 17, maxRoots: 8, branch: 0.28, leafy: 0.18, bloomAge: 12, maxFlowers: 8, lifespan: 360, thirst: 0.00013, lean: 0.6, spread: 2 },
    voice: { kind: 'pluck', baseMidi: 62, rowsPerDegree: 1.1, degreeSpan: 10, gain: 0.3, reverb: 0.26, delay: 0.32 },
    colors: { stem: '#8a8a3c', leaf: '#b3b05a', flower: '#f2b84b', glow: '#ffe2a0', pollen: '#ffd36b' },
  },
  {
    id: 'moss', letter: 'm', name: 'Mistfern', sound: 'breathy pad',
    growth: { maxHeight: 7, maxCells: 18, maxRoots: 9, branch: 0.34, leafy: 0.42, bloomAge: 20, maxFlowers: 4, lifespan: 520, thirst: 0.00011, lean: 0.75, spread: 2 },
    voice: { kind: 'pad', baseMidi: 55, rowsPerDegree: 1.4, degreeSpan: 6, gain: 0.2, reverb: 0.55, delay: 0.05 },
    colors: { stem: '#3f7a64', leaf: '#5fa38a', flower: '#9fd8c4', glow: '#d0fff0', pollen: '#8fe3c6' },
  },
  {
    id: 'root', letter: 'r', name: 'Deeproot', sound: 'low drone',
    growth: { maxHeight: 5, maxCells: 10, maxRoots: 26, branch: 0.2, leafy: 0.5, bloomAge: 28, maxFlowers: 3, lifespan: 640, thirst: 0.00009, lean: 0.5, spread: 1 },
    voice: { kind: 'root', baseMidi: 43, rowsPerDegree: 2, degreeSpan: 3, gain: 0.24, reverb: 0.22, delay: 0 },
    colors: { stem: '#7a5a3a', leaf: '#9c7a4c', flower: '#d9825b', glow: '#ffc0a0', pollen: '#ffab7d' },
  },
  {
    id: 'glass', letter: 'g', name: 'Glass lily', sound: 'glassy chime',
    growth: { maxHeight: 15, maxCells: 14, maxRoots: 8, branch: 0.1, leafy: 0.2, bloomAge: 22, maxFlowers: 4, lifespan: 380, thirst: 0.00018, lean: 0.2, spread: 1 },
    voice: { kind: 'chime', baseMidi: 84, rowsPerDegree: 1.8, degreeSpan: 8, gain: 0.2, reverb: 0.5, delay: 0.26 },
    colors: { stem: '#6c9aa0', leaf: '#8fbcc2', flower: '#e6f4ff', glow: '#ffffff', pollen: '#bfeaff' },
  },
];

export const SPECIES_BY_LETTER = Object.fromEntries(SPECIES.map((s, i) => [s.letter, i]));
export const SPECIES_BY_ID = Object.fromEntries(SPECIES.map((s, i) => [s.id, i]));
