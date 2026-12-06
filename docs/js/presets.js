// Presets and seasons. Pure data plus two small lookups.

export const PRESETS = {
  calm: {
    label: 'Calm', key: 'D', scale: 'majorPentatonic', bpm: 76, swing: 0.14, rain: 0.08, night: false,
    reverb: 0.5, delay: 0.32, pregrow: 110,
    plants: 'm3.b6.g9.h12.r15.b18.m21.g24.h27.b29',
  },
  rain: {
    label: 'Rain', key: 'A', scale: 'minorPentatonic', bpm: 84, swing: 0.1, rain: 0.75, night: false,
    reverb: 0.6, delay: 0.38, pregrow: 90,
    plants: 'h2.h5.b8.m11.r14.h17.g20.b23.m26.h29',
  },
  night: {
    label: 'Night', key: 'F', scale: 'suspended', bpm: 64, swing: 0.18, rain: 0.05, night: true,
    reverb: 0.75, delay: 0.42, pregrow: 110,
    plants: 'g3.m6.g10.r14.m17.g21.b25.m28',
  },
  sprout: {
    label: 'Sprout', key: 'C', scale: 'majorPentatonic', bpm: 96, swing: 0.2, rain: 0.25, night: false,
    reverb: 0.4, delay: 0.28, pregrow: 46,
    plants: 'b2.h4.g6.m8.b10.h12.r14.g16.b18.h20.m22.b24.g26.h28.b30',
  },
};
export const PRESET_IDS = Object.keys(PRESETS);

export const SEASON_STEPS = 256;

export const SEASONS = [
  { id: 'spring', label: 'Spring', scale: 'majorPentatonic', growth: 1.25, rain: 0.15, heat: 0.9, sun: 1 },
  { id: 'summer', label: 'Summer', scale: 'lydian', growth: 1.1, rain: 0, heat: 1.3, sun: 1 },
  { id: 'autumn', label: 'Autumn', scale: 'suspended', growth: 0.8, rain: 0.1, heat: 1, sun: 0.85 },
  { id: 'winter', label: 'Winter', scale: 'minorPentatonic', growth: 0.45, rain: 0.05, heat: 0.7, sun: 0.7 },
];

export function seasonAt(step) {
  const n = Math.floor(Math.max(0, step) / SEASON_STEPS);
  return SEASONS[n % SEASONS.length];
}

/** Fraction of the way through the current season, 0..1. */
export function seasonPhase(step) {
  return (Math.max(0, step) % SEASON_STEPS) / SEASON_STEPS;
}

/** The environment the garden grows in for a given step and settings. */
export function environment(step, settings) {
  const s = settings.seasons ? seasonAt(step) : null;
  return {
    rain: Math.min(1, settings.rain + (s?.rain ?? 0)),
    sun: (settings.night ? 0.75 : 1) * (s?.sun ?? 1),
    growth: s?.growth ?? 1,
    heat: s?.heat ?? 1,
    evaporation: 0.002 * (s?.heat ?? 1),
  };
}

/** The scale actually heard: seasons override the chosen scale when on. */
export function activeScale(step, settings) {
  return settings.seasons ? seasonAt(step).scale : settings.scale;
}
