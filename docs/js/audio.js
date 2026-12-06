// The Web Audio engine. Works on a live AudioContext or an OfflineAudioContext
// (the README sample is rendered offline from the same code).
//
//   notes ─► filter ─► envelope ─► steal fade ─► pan ─┬─► mix ────────────────┐
//                                                     ├─► reverb send ─► convolver ─► return ─┤
//                                                     └─► delay send ─► ping-pong delay ─► return ─┤
//   drone, rain, wind ───────────────────────────────────────────────────────────┤
//                                                                                ▼
//                     sum ─► highpass 28 Hz ─► compressor ─► soft clip ─► tap ─► volume ─► fader ─► out
//
// The soft clip curve never exceeds 0.98 and the volume never exceeds 1, so
// the output cannot clip whatever the garden does.

import { impulseResponse, softClipCurve, noise } from './dsp.js';
import { recipe, audibleOscs } from './voicing.js';
import { createVoicePool, envelope, safeGain, densityGain, SILENCE, MAX_VOICES } from './voices.js';
import { midiToFreq } from './music.js';

const ramp = (param, value, t, tc = 0.05) => param.setTargetAtTime(value, t, tc);

export function createEngine(ctx, opts = {}) {
  const sr = ctx.sampleRate;
  const nyquist = sr / 2;
  const pool = createVoicePool(opts.maxVoices ?? MAX_VOICES);
  const gainNode = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const t0 = ctx.currentTime;

  // master chain
  const mix = gainNode(0.85);
  const sum = gainNode(1);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 28; hp.Q.value = 0.6;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 4;
  comp.attack.value = 0.006; comp.release.value = 0.3;
  const shaper = ctx.createWaveShaper();
  shaper.curve = softClipCurve();
  shaper.oversample = '2x';
  const tap = gainNode(1);
  const volume = gainNode(safeGain(opts.volume ?? 0.8));
  const fader = gainNode(1); // pause and resume fade here, so the context never stops mid-waveform
  mix.connect(sum);
  sum.connect(hp).connect(comp).connect(shaper).connect(tap).connect(volume).connect(fader).connect(ctx.destination);

  // reverb: a convolver over a generated impulse response
  const revSend = gainNode(1);
  const conv = ctx.createConvolver();
  const ir = impulseResponse(sr, 3.4, { decay: 2.6, seed: 'garden-hall' });
  const irBuf = ctx.createBuffer(2, ir[0].length, sr);
  irBuf.copyToChannel(ir[0], 0);
  irBuf.copyToChannel(ir[1], 1);
  conv.normalize = true;
  conv.buffer = irBuf;
  const revReturn = gainNode(0.5);
  revSend.connect(conv).connect(revReturn).connect(sum);

  // delay: ping-pong between two delay lines, darkened and thinned in the loop
  const delSend = gainNode(1);
  const delIn = ctx.createBiquadFilter();
  delIn.type = 'highpass'; delIn.frequency.value = 260;
  const dl = ctx.createDelay(3);
  const dr = ctx.createDelay(3);
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass'; damp.frequency.value = 2600;
  const fbL = gainNode(0.42);
  const fbR = gainNode(0.42);
  const merge = ctx.createChannelMerger(2);
  const delReturn = gainNode(0.3);
  delSend.connect(delIn).connect(damp).connect(dl);
  dl.connect(fbL).connect(dr);
  dr.connect(fbR).connect(dl);
  dl.connect(merge, 0, 0);
  dr.connect(merge, 0, 1);
  merge.connect(delReturn).connect(sum);
  delReturn.connect(revSend); // echoes sit in the same room

  // shared noise for breath, rain and wind
  const noiseBuf = ctx.createBuffer(1, sr * 2, sr);
  noiseBuf.copyToChannel(noise(sr * 2, 'garden-noise'), 0);
  const noiseSource = () => {
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    n.loop = true;
    return n;
  };

  // drone: tonic and fifth, breathing slowly
  const droneOut = gainNode(0);
  const droneLp = ctx.createBiquadFilter();
  droneLp.type = 'lowpass'; droneLp.frequency.value = 420; droneLp.Q.value = 0.5;
  const droneOscs = [0, 1, 2].map((i) => {
    const o = ctx.createOscillator();
    o.type = i === 2 ? 'triangle' : 'sine';
    o.frequency.value = midiToFreq(38 + (i === 1 ? 7 : i === 2 ? 12 : 0));
    o.detune.value = i === 2 ? 4 : 0;
    const g = gainNode(i === 0 ? 1 : 0);
    o.connect(g).connect(droneLp);
    o.start(t0);
    return { o, g };
  });
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.07;
  const lfoDepth = gainNode(0.25);
  const droneBreath = gainNode(0.75);
  lfo.connect(lfoDepth).connect(droneBreath.gain);
  lfo.start(t0);
  droneLp.connect(droneBreath).connect(droneOut);
  droneOut.connect(mix);
  const droneSend = gainNode(0.4);
  droneOut.connect(droneSend).connect(revSend);

  // rain: soft filtered noise, level set by the weather
  const rainSrc = noiseSource();
  const rainHp = ctx.createBiquadFilter();
  rainHp.type = 'highpass'; rainHp.frequency.value = 900;
  const rainLp = ctx.createBiquadFilter();
  rainLp.type = 'lowpass'; rainLp.frequency.value = 4800;
  const rainGain = gainNode(0);
  rainSrc.connect(rainHp).connect(rainLp).connect(rainGain).connect(mix);
  rainSrc.start(t0);

  const engine = { ctx, pool, notes: 0, out: fader, tap };

  const fade = (to, seconds) => {
    const now = ctx.currentTime;
    fader.gain.cancelScheduledValues(now);
    fader.gain.setValueAtTime(fader.gain.value, now);
    fader.gain.linearRampToValueAtTime(to, now + seconds);
  };
  engine.mute = () => fade(0, 0.08);
  engine.unmute = () => fade(1, 0.12);

  engine.setVolume = (v, t = ctx.currentTime) => ramp(volume.gain, safeGain(v), t, 0.04);
  engine.setReverb = (x, t = ctx.currentTime) => ramp(revReturn.gain, safeGain(x) * 0.9, t, 0.1);
  engine.setDelay = (x, t = ctx.currentTime) => ramp(delReturn.gain, safeGain(x) * 0.55, t, 0.1);
  engine.setRain = (x, t = ctx.currentTime) => ramp(rainGain.gain, safeGain(x) * 0.03, t, 0.8);
  engine.setStep = (stepDur, t = ctx.currentTime) => {
    const d = Math.min(2.5, Math.max(0.05, stepDur * 1.5)); // dotted eighth echoes
    ramp(dl.delayTime, d, t, 0.2);
    ramp(dr.delayTime, d, t, 0.2);
  };
  engine.setDrone = (level, midis, t = ctx.currentTime) => {
    ramp(droneOut.gain, safeGain(level, 0.2), t, 2.5);
    const [root, fifth] = midis;
    ramp(droneOscs[0].o.frequency, midiToFreq(root), t, 0.6);
    ramp(droneOscs[2].o.frequency, midiToFreq(root + 12), t, 0.6);
    if (fifth) ramp(droneOscs[1].o.frequency, midiToFreq(fifth), t, 0.6);
    ramp(droneOscs[1].g.gain, fifth ? 0.55 : 0, t, 2);
    ramp(droneOscs[2].g.gain, 0.12, t, 2);
  };

  /** Schedule one note at audio time t. Returns the time it ends. */
  engine.playNote = (ev, t) => {
    const r = recipe(ev);
    const oscs = audibleOscs(r, nyquist);
    if (!oscs.length || r.peak <= SILENCE) return t;
    const env = envelope({ t0: t, peak: 1, attack: r.attack, decay: r.decay, sustain: r.sustain, hold: r.hold, release: r.release });
    const priority = ev.kind === 'stem' ? 1 : 0;
    const { voice, victim } = pool.allocate(t, env.end, priority);
    if (victim?.data) victim.data.steal(t);
    const peak = safeGain(r.peak * densityGain(pool.active(t) - 1), 0.6);

    const amp = gainNode(0);
    for (const [method, value, time] of env.events) amp.gain[method](value * (value > SILENCE ? peak : 1), time);
    const steal = gainNode(1);
    const filter = ctx.createBiquadFilter();
    filter.type = r.filter.type;
    filter.frequency.setValueAtTime(r.filter.freq, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(20, r.filter.envTo), t + Math.max(0.05, r.decay));
    filter.Q.value = r.filter.q;
    let out = steal;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-1, Math.min(1, ev.pan || 0));
      steal.connect(pan);
      out = pan;
    }
    filter.connect(amp).connect(steal);
    out.connect(mix);
    const rs = gainNode(safeGain(r.reverb));
    const ds = gainNode(safeGain(r.delay));
    out.connect(rs).connect(revSend);
    out.connect(ds).connect(delSend);

    const sources = [];
    const stopAt = env.end + 0.05;
    for (const o of oscs) {
      const osc = ctx.createOscillator();
      osc.type = o.type;
      osc.frequency.value = r.freq * o.ratio;
      osc.detune.value = o.detune;
      const g = gainNode(0);
      g.gain.setValueAtTime(o.gain, t);
      if (o.decayScale < 1) g.gain.exponentialRampToValueAtTime(Math.max(SILENCE, o.gain * 0.01), t + r.decay * o.decayScale);
      osc.connect(g).connect(filter);
      osc.start(t);
      osc.stop(stopAt);
      sources.push(osc);
    }
    if (r.noise) {
      const n = noiseSource();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = Math.min(6000, r.freq * 4); bp.Q.value = 0.8;
      const ng = gainNode(r.noise);
      n.connect(bp).connect(ng).connect(filter);
      n.start(t, (t * 7.3) % 1.5);
      n.stop(stopAt);
      sources.push(n);
    }
    sources[0].onended = () => {
      for (const s of sources) s.disconnect();
      filter.disconnect(); amp.disconnect(); steal.disconnect(); out.disconnect(); rs.disconnect(); ds.disconnect();
    };
    voice.data = {
      steal(at) {
        const when = Math.max(at, ctx.currentTime);
        steal.gain.setValueAtTime(1, when);
        steal.gain.linearRampToValueAtTime(0, when + 0.03);
        for (const s of sources) { try { s.stop(when + 0.04); } catch { /* already stopped */ } }
      },
    };
    engine.notes++;
    return env.end;
  };

  /** A breath of wind sweeping across the stereo field. */
  engine.gust = (t, strength = 1) => {
    const n = noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(240, t);
    bp.frequency.exponentialRampToValueAtTime(900, t + 1.1);
    bp.frequency.exponentialRampToValueAtTime(300, t + 2.4);
    const g = gainNode(0);
    const peak = safeGain(0.07 * strength, 0.1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.9);
    g.gain.exponentialRampToValueAtTime(SILENCE, t + 2.5);
    g.gain.linearRampToValueAtTime(0, t + 2.55);
    let last = g;
    n.connect(bp).connect(g);
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(-0.7, t);
      pan.pan.linearRampToValueAtTime(0.7, t + 2.5);
      g.connect(pan);
      last = pan;
    }
    last.connect(mix);
    last.connect(revSend);
    n.start(t);
    n.stop(t + 2.6);
    n.onended = () => { n.disconnect(); bp.disconnect(); g.disconnect(); last.disconnect(); };
  };

  engine.applySettings = (s, stepDur) => {
    engine.setVolume(s.volume);
    engine.setReverb(s.reverb);
    engine.setDelay(s.delay);
    engine.setRain(s.rain);
    engine.setStep(stepDur);
  };

  /**
   * Record `seconds` of the master (after the limiter, before the volume knob).
   * Uses an AudioWorklet where available, else a ScriptProcessorNode.
   * Resolves to { channels: [Float32Array, Float32Array], sampleRate }.
   */
  engine.record = async (seconds, onProgress = () => {}) => {
    const frames = Math.round(seconds * sr);
    const sink = gainNode(0);
    sink.connect(ctx.destination);
    if (ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
      try {
        if (!engine.workletReady) {
          await ctx.audioWorklet.addModule(new URL('./recorder-worklet.js', import.meta.url));
          engine.workletReady = true;
        }
        const node = new AudioWorkletNode(ctx, 'garden-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        tap.connect(node).connect(sink);
        return await new Promise((resolve) => {
          node.port.onmessage = (e) => {
            if (e.data.type === 'progress') onProgress(e.data.frames / frames);
            else if (e.data.type === 'done') {
              tap.disconnect(node); node.disconnect(); sink.disconnect();
              resolve({ channels: e.data.channels, sampleRate: sr, method: 'AudioWorklet' });
            }
          };
          node.port.postMessage({ type: 'start', frames });
        });
      } catch { /* fall through to the ScriptProcessor path */ }
    }
    const proc = ctx.createScriptProcessor(4096, 2, 2);
    const chans = [new Float32Array(frames), new Float32Array(frames)];
    let at = 0;
    tap.connect(proc).connect(sink);
    return new Promise((resolve) => {
      proc.onaudioprocess = (e) => {
        if (at >= frames) return;
        const n = Math.min(e.inputBuffer.length, frames - at);
        for (let c = 0; c < 2; c++) chans[c].set(e.inputBuffer.getChannelData(Math.min(c, e.inputBuffer.numberOfChannels - 1)).subarray(0, n), at);
        at += n;
        onProgress(at / frames);
        if (at >= frames) {
          tap.disconnect(proc); proc.disconnect(); sink.disconnect();
          resolve({ channels: chans, sampleRate: sr, method: 'ScriptProcessor' });
        }
      };
    });
  };

  return engine;
}
