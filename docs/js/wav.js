// RIFF/WAVE encoder: 16-bit PCM, any channel count. No dependencies.

/** Float sample in [-1, 1] to signed 16-bit, clamped, symmetric rounding. */
export function floatTo16(x) {
  const v = Number.isFinite(x) ? Math.max(-1, Math.min(1, x)) : 0;
  return v < 0 ? Math.round(v * 32768) : Math.round(v * 32767);
}

/**
 * channels: Float32Array[] of equal length. Returns a Uint8Array holding a
 * complete .wav file (44-byte header, then interleaved little-endian samples).
 */
export function encodeWav(channels, sampleRate) {
  const nch = channels.length;
  if (!nch) throw new Error('no channels');
  const frames = channels[0].length;
  for (const ch of channels) if (ch.length !== frames) throw new Error('channel lengths differ');
  const sr = Math.round(sampleRate);
  const blockAlign = nch * 2;
  const dataBytes = frames * blockAlign;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); // PCM fmt chunk size
  v.setUint16(20, 1, true); // format: PCM
  v.setUint16(22, nch, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * blockAlign, true); // byte rate
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, 16, true); // bits per sample
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      v.setInt16(o, floatTo16(channels[c][i]), true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

/** Read back a 16-bit PCM file made by encodeWav (used by the tests and tools). */
export function decodeWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const nch = v.getUint16(22, true);
  const sampleRate = v.getUint32(24, true);
  const dataBytes = v.getUint32(40, true);
  const frames = dataBytes / (nch * 2);
  const channels = Array.from({ length: nch }, () => new Float32Array(frames));
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) { channels[c][i] = v.getInt16(o, true) / 32768; o += 2; }
  }
  return { sampleRate, channels };
}
