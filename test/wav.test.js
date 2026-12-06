import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeWav, decodeWav, floatTo16 } from '../docs/js/wav.js';

const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
const ascii = (u8, o, n) => String.fromCharCode(...u8.subarray(o, o + n));

test('header is a valid 16-bit PCM RIFF/WAVE', () => {
  const ch = [new Float32Array(100), new Float32Array(100)];
  const wav = encodeWav(ch, 48000);
  const v = view(wav);
  assert.equal(ascii(wav, 0, 4), 'RIFF');
  assert.equal(ascii(wav, 8, 4), 'WAVE');
  assert.equal(ascii(wav, 12, 4), 'fmt ');
  assert.equal(v.getUint32(16, true), 16);
  assert.equal(v.getUint16(20, true), 1, 'PCM');
  assert.equal(v.getUint16(22, true), 2, 'channels');
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(28, true), 48000 * 4, 'byte rate');
  assert.equal(v.getUint16(32, true), 4, 'block align');
  assert.equal(v.getUint16(34, true), 16, 'bits');
  assert.equal(ascii(wav, 36, 4), 'data');
});

test('sizes add up: RIFF size, data size, file length', () => {
  for (const [n, chans] of [[0, 1], [1, 1], [1000, 2], [44100, 2], [7, 3]]) {
    const wav = encodeWav(Array.from({ length: chans }, () => new Float32Array(n)), 44100);
    const v = view(wav);
    assert.equal(v.getUint32(40, true), n * chans * 2);
    assert.equal(v.getUint32(4, true), 36 + n * chans * 2);
    assert.equal(wav.length, 44 + n * chans * 2);
  }
});

test('float to 16-bit: endpoints, zero, rounding, clamping, NaN', () => {
  assert.equal(floatTo16(0), 0);
  assert.equal(floatTo16(1), 32767);
  assert.equal(floatTo16(-1), -32768);
  assert.equal(floatTo16(2), 32767);
  assert.equal(floatTo16(-7), -32768);
  assert.equal(floatTo16(NaN), 0);
  assert.equal(floatTo16(0.5), 16384);
  assert.equal(floatTo16(-0.5), -16384);
});

test('samples are little-endian and interleaved left, right', () => {
  const l = Float32Array.from([0.25, -1]);
  const r = Float32Array.from([1, 0]);
  const v = view(encodeWav([l, r], 8000));
  assert.equal(v.getInt16(44, true), floatTo16(0.25));
  assert.equal(v.getInt16(46, true), 32767);
  assert.equal(v.getInt16(48, true), -32768);
  assert.equal(v.getInt16(50, true), 0);
});

test('a sine survives an encode and decode within 16-bit precision', () => {
  const n = 2048;
  const ch = [new Float32Array(n), new Float32Array(n)];
  for (let i = 0; i < n; i++) { ch[0][i] = 0.8 * Math.sin(i * 0.05); ch[1][i] = -0.3 * Math.cos(i * 0.11); }
  const back = decodeWav(encodeWav(ch, 22050));
  assert.equal(back.sampleRate, 22050);
  for (let c = 0; c < 2; c++) for (let i = 0; i < n; i++) assert.ok(Math.abs(back.channels[c][i] - ch[c][i]) < 1 / 16000);
});

test('mismatched or missing channels are refused', () => {
  assert.throws(() => encodeWav([], 44100));
  assert.throws(() => encodeWav([new Float32Array(3), new Float32Array(4)], 44100));
});
