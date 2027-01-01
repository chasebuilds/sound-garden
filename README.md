# Sound Garden

**Plant seeds that grow into music. A band of light sweeps the garden and plays whatever grows.**

[![CI](https://github.com/chasebuilds/sound-garden/actions/workflows/ci.yml/badge.svg)](https://github.com/chasebuilds/sound-garden/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-7a63c9.svg)](https://github.com/chasebuilds/sound-garden/blob/main/LICENSE)
[![No dependencies](https://img.shields.io/badge/dependencies-none-5f7f45.svg)](https://github.com/chasebuilds/sound-garden/blob/main/package.json)

![A painted garden bed growing while a band of light passes over it and flowers burst into pollen](docs/media/hero.gif)

**[Try it: chasebuilds.github.io/sound-garden](https://chasebuilds.github.io/sound-garden/)** (sound on; headphones are nice)

The GIF is silent. **[Listen to 20 seconds of the demo garden](https://chasebuilds.github.io/sound-garden/media/sample.mp3)** (MP3, rendered offline from the same deterministic garden by the app's own audio engine).

Sound Garden is a generative music toy. You plant five kinds of seed in a side-on garden bed. Each plant grows by a handful of simple rules (roots look for water, leaves look for light, flowers open when the plant is strong enough, thirsty or old plants wilt and drop seeds), and each species is a voice. A slow band of light sweeps across the bed in time with the music: flowers it touches ring out, tall flowers sing higher, young plants sound brighter, and the roots under everything hum a drone. Every note is quantized to a scale you choose, pentatonic by default, so the garden never plays a wrong note.

It is written from scratch in plain JavaScript with the Web Audio API and Canvas 2D: no frameworks, no libraries, no samples, no build step.

## Features

- **Five voices that grow.** Bellflower (soft bell), Harpgrass (plucked string), Mistfern (breathy pad whose stems hold long soft tones), Deeproot (low drone, deep roots) and Glass lily (inharmonic glassy chime). Each has its own growth habit: height, spread, branching, thirst, lifespan.
- **A living automaton.** Water seeps and spreads through the soil, the canopy shades what grows below, plants spend energy to grow one cell at a time, bloom, wilt, die, decay and reseed. A planted bed keeps cycling on its own (the tests grow one for over twenty minutes of garden time).
- **Butterflies that follow the music.** A blooming garden attracts up to six. When a flower rings, the nearest free one flies over to land on it, and one already sitting there hops up with the note. Click close to one and it takes off, a gust shakes them all loose, heavy rain sends them home, and at night they turn into pale moths. They only watch: a shared link still grows the same garden.
- **Tools:** plant each species, water (drag to pour), prune (cuts a stem and everything above it), and wind (every flower rings out in a sweep and seeds scatter downwind).
- **Musical controls:** key, eight scales and modes, tempo, swing, plus a **Seasons** mode that slowly moves spring (major pentatonic) through summer (lydian), autumn (suspended) and winter (minor pentatonic), changing the weather and the growth rate with it.
- **Presets:** Calm, Rain, Night and Sprout.
- **Mix:** volume, convolution reverb (impulse response generated in code), tempo-synced ping-pong echo, rain ambience, all behind a compressor and a soft limiter that cannot clip.
- **Record a 30 second loop to WAV.** Captured from the master through an AudioWorklet (ScriptProcessor fallback), then the last 0.6 s is crossfaded into the start so the file loops without a seam (29.4 s of audio), and encoded to 16-bit PCM by the app itself.
- **Shareable gardens:** the seed, the plantings and every setting live in the URL hash. A shared link regrows the same garden.
- **Kind to people and machines:** a "Tap to wake the garden" overlay that respects autoplay rules (and answers the tap with a soft chime), keyboard play for every tool, labelled controls, a status live region, light and dark themes, reduced motion respected, touch friendly with a phone layout in which the bed is drawn large and the view glides along with the light instead of shrinking the whole garden to a strip.

## Controls

| Action | Pointer or touch | Key |
| --- | --- | --- |
| Wake, pause, play | Wake button or tap the overlay | `Space` |
| Choose a seed | Dock buttons | `1` to `5` |
| Plant | Click or tap anywhere above a column | |
| Water, prune, wind tool | Dock buttons | `W`, `P`, `G` |
| Pour water or prune along a path | Drag | |
| A gust of wind now | Wind button | `Enter` |
| Keyboard cursor, then use the tool | | Arrow keys, then `F` |
| Tempo down, up | Tempo slider | `-`, `=` |
| Next key, next scale (Shift goes back) | Key and Scale menus | `K`, `M` |
| Seasons, night | Toggles | `T`, `Y` |
| Record a 30 second WAV | Red dot | `R` |
| Copy a share link | Link button | `L` |
| New seed, regrow, clear | Seed section | `N`, `Backspace`, `C` |
| Show or hide sound settings | Sliders button | `O` |
| Shortcut help, close | ? button | `?`, `Esc` |

## How it works

```
 garden.js (pure)          conductor.js (pure)         audio.js (Web Audio)
 +----------------+  step  +-------------------+ notes +--------------------------------+
 | soil, light,   | -----> | lit column -> who | ----> | voice pool (24) -> filter ->   |
 | plants, rules  |        | plays, pitch, pan |       | envelope -> pan -> mix, sends  |
 +----------------+        +-------------------+       | reverb, echo, drone, rain      |
        ^                          ^                   | compressor -> soft clip -> out |
        | every 2nd step           | every step        +--------------------------------+
        |                          |                                 ^
 +-------------------------------------------+    schedules at       |
 | scheduler.js: 25 ms timer, 150 ms window  | ----------------------+
 | of the audio clock, swing, skip if late   |    audio time t, sample accurate
 +-------------------------------------------+
```

### Growth rules

The bed is a grid 32 columns wide, 18 rows of air and 6 of soil. A cell belongs to at most one plant. Each garden tick (every other musical step) runs, in order:

1. **Weather.** Rain wets the top row of soil, the sun dries it a little. The deepest row drifts toward a damp water table, so deep roots never fully dry out.
2. **Soil.** Water diffuses to its neighbours and seeps downward. The exchange is symmetric, so the soil itself neither creates nor destroys water.
3. **Light.** Sunlight falls down each column and every occupied cell lets through 80% of it, so a canopy shades the plants beneath.
4. **Plants.** Roots drink while the plant is thirsty. Leaves, flowers and growing tips catch light. Every cell costs upkeep. A plant gains energy only while it has water and light, and when it has enough it takes one growth action: grow a root toward wetter soil if it has too few roots for its size, open a flower once it is old enough, add a leaf, start a side branch, or grow a stem tip upward, picking among up, up-left and up-right by how much light each cell gets. Species limits (height, spread, cell counts) bound all of it.
5. **Life.** A plant out of water loses health; past its lifespan (randomized per plant so a garden does not die all at once) it stops recovering. Below a third of its health it wilts and drops flowers. At zero it dies, sheds one cell per tick, gives some water back to the soil and leaves a seed. Ripe flowers sometimes drop seeds nearby, and an empty bed is slowly visited by volunteer seedlings.

All randomness comes from one seeded generator (mulberry32) whose state is part of the garden, so a seed and a list of actions always grow the same garden. The tests check that byte for byte.

### Turning plants into notes

The light moves one column per step (an eighth note). On each step `conductor.js` collects what grows in that column:

- **Flowers** play a note. Height in rows maps to a scale degree in the species' register, so taller flowers sing higher but every species stays in its range. The note is in the current key and scale by construction.
- **Stems** sustain: a longer stem under a flower holds its note longer, and Mistfern sounds a soft pad tone from its whole stem as the light crosses its base.
- **Roots** feed the drone: tonic, an octave above, and a fifth once the garden's roots run deep, breathing on a slow LFO.
- **Age** sets brightness (filter cutoff and upper partials), **health** sets loudness, **column** sets stereo pan.

At most four notes play per step and never the same pitch twice, highest and healthiest first, which keeps a crowded garden clear instead of muddy.

### Scheduling

Timers in a browser jitter by tens of milliseconds, so notes are never played "now". A 25 ms timer asks the scheduler for every step that falls inside the next 150 ms of the **audio clock** and each note is scheduled at its exact time on that clock (the "two clocks" pattern). Swing delays every odd step by a fraction of a step. Every step is planned at least 30 ms ahead, so a note never reaches the audio thread after its own start and loses its attack. If the page stalls, the scheduler skips the steps it missed instead of playing them late in a burst. In a background tab, where timers run about once a second, the window widens to 1.6 seconds so the music keeps going. The visuals read the same planned times, so pollen bursts land exactly on the note; when a hidden tab comes back, the backlog of pollen it missed is dropped rather than fired all at once.

### Sound design

Every voice is synthesized; there are no samples.

| Voice | Recipe |
| --- | --- |
| Bellflower | sine with an octave and a soft twelfth, the upper partials decaying faster, through a lowpass that closes over the note |
| Harpgrass | triangle plus a little detuned saw and a sub, through a resonant lowpass that snaps shut: a plucked string |
| Mistfern | two triangles detuned by 7 cents each way plus band-passed noise for breath, slow attack, held while the stem sustains |
| Deeproot | sine and soft triangle octave, slow swell |
| Glass lily | the inharmonic partials of a free bar (1, 2.756, 5.404), each dying faster than the last |

Clicks and harshness are designed out: every envelope starts and ends at exactly zero, attacks are at least 3 ms, exponential ramps stop at a small positive floor and finish with a short linear fade, partials above 16 kHz (or 80% of Nyquist) are dropped, high notes are tilted down in level, and loudness is scaled by how many voices are sounding. The voice pool holds 24 notes; when it is full it steals the oldest low-priority note with a 30 ms fade on a separate gain stage, so stealing never clicks either. The master runs through a 28 Hz highpass, a DynamicsCompressor and a WaveShaper soft limiter whose curve is linear below 0.6 and approaches but never reaches 0.98. Volume is applied after that and is capped at 1, so the output cannot clip. Pause fades the master out over 80 ms before it suspends the AudioContext and fades back in on resume, so neither cuts a waveform mid-cycle.

Reverb is a ConvolverNode fed a stereo impulse response generated in code: decorrelated noise under an exponential decay with a one-pole lowpass that darkens over time, as a real room loses its highs first. The echo is a ping-pong between two delay lines at a dotted eighth, high-passed and darkened inside the feedback loop.

## Performance and stability

Measured on a desktop with a Ryzen 5 7600X and an RTX 5070.

| Where | What | Result |
| --- | --- | --- |
| Node 24 (`npm run bench`) | one garden tick, 1500 ticks of the Calm preset | 0.03 ms per tick, peak 348 cells |
| Edge, GPU canvas, 1280 x 720 | painting one frame (`data-draw-ms` on the page) | 0.9 to 1.4 ms |
| Edge, GPU canvas, 1280 x 720, audio awake | frame rate, headless and uncapped | 177 to 240 fps |
| Edge, software rendering (no GPU) | frame rate, worst case | 12 to 18 fps, music unaffected |
| Edge, OfflineAudioContext | rendering the 20 second sample | about 3 to 4.5 s |
| ffmpeg on the offline renders of all four presets | peak, loudness, clicks, DC | peak -6.0 to -6.6 dBFS, -19.1 to -19.6 LUFS, no sample over 0.999, no clicks, DC under 0.00001; the MP3 is gained to -14.9 LUFS, -1.4 dBFS peak |
| Edge, realtime soak | 10 min, Sprout + Seasons at 120 bpm: 1503 notes, plants 5 to 15, max 19 voices, 0 steals, heap 2 to 4 MB, 0 console errors | |

- The automaton costs a few hundredths of a millisecond per tick (`npm run bench`). Plant count (22), cells per plant (species limits), notes per step (4), voices (24) and pollen particles (420) are all capped, so a garden left running for hours stays as cheap as it was in the first minute.
- Notes build a handful of short-lived nodes and disconnect them when they end; there is no per-frame allocation in the audio path.
- The background (sky, hills, soil strata, grass) is painted once per size into an offscreen canvas. Wet soil is drawn by upscaling a 40 x 8 pixel image with smoothing, which gives soft painterly blotches for free. Glows and pollen are pre-rendered sprites drawn additively.

## Project structure

```
docs/                     the site GitHub Pages serves
  index.html              markup, controls, help dialog, social tags
  css/app.css             frosted glass UI, responsive, light and dark
  js/rng.js               seeded PRNG and hashing (pure)
  js/music.js             keys, scales, quantization, pitch mapping (pure)
  js/species.js           the five plants: growth habits, voices, colors (data)
  js/garden.js            the growth automaton (pure, runs in Node)
  js/conductor.js         garden + step -> notes (pure)
  js/scheduler.js         lookahead scheduler, swing, playhead (pure)
  js/voices.js            voice pool, envelopes, gain safety (pure)
  js/voicing.js           note recipes for each species (pure)
  js/dsp.js               impulse response, soft clip curve, noise, loop crossfade (pure)
  js/wav.js               16-bit PCM WAV encoder and decoder (pure)
  js/presets.js           presets and seasons (pure)
  js/state.js             URL hash encode and decode (pure)
  js/audio.js             the Web Audio engine, live or offline
  js/recorder-worklet.js  AudioWorklet that captures the master for recording
  js/render.js            Canvas 2D painter
  js/visitors.js          butterflies and moths: where they fly and land (pure)
  js/app.js               UI, input, clock, frame loop
  og.png                  social preview
  media/                  hero GIF and audio sample
test/                     node:test suites
tools/                    static server, growth bench, headless capture (Node built-ins only)
```

## Run it locally

ES modules and AudioWorklets need a web server (browsers block them on `file://`):

```
node tools/serve.mjs 8787
```

then open port 8787 on localhost. Any static server pointed at `docs/` works too.

Add `?demo=1&preset=calm&seed=moss-417&frames=120` for a deterministic, clock-free scene (used to make the media in this README); `&ui=0` hides the interface. `node tools/bench.mjs calm moss-417 1500` grows a garden in Node and prints it as text.

## Tests

```
node --test
```

211 tests, Node 20 or newer, nothing to install. They cover growth determinism (the same seed and actions give a byte-identical garden), occupancy and parent integrity, species and global caps over long runs, drought killing a plant, pruning, wind, light and water; quantization for every key and every scale; the scheduler never scheduling in the past, respecting the lookahead, swing, tempo changes, skipping after a stall, dropping a stale visual backlog; the voice pool never exceeding its limit and stealing the right voice; envelopes starting and ending at zero with no zero exponential target; note recipes finite and bounded even from garbage input; WAV header fields, sizes, sample conversion and a round trip; the impulse response decaying and the limiter curve never reaching 1; the loop crossfade; the phone layout zooming, panning and hit testing where it draws; URL round trips for every key, scale and preset; presets and seasons; butterflies landing on real flowers, answering notes and never changing the garden; the first-run guide steps and when its card may show; Game Lab challenge goals and scoring; held keys not re-firing toggles; Home and End in the tool dock; and repository hygiene. CI runs them on Ubuntu and Windows with Node 20 and 22.

## License

[MIT](https://github.com/chasebuilds/sound-garden/blob/main/LICENSE)
