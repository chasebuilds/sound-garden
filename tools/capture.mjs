// Drive a local headless Edge or Chrome over the DevTools protocol, using only Node
// built-ins (Node 22+ has a global WebSocket). Used to make the README media, render
// the audio sample and check for console errors. Not part of the app or the tests.
//
// node tools/capture.mjs shot <url> <out.png> [width] [height] [scale]
// node tools/capture.mjs frames <url> <outdir> <count> <framesPerShot> [width] [height]
// node tools/capture.mjs sample <url> <out.wav> [seconds]
// node tools/capture.mjs soak <url> [seconds]
// node tools/capture.mjs interact <url> [out.png]
//
// Pages are opened with ?demo=1 for a deterministic clock (see README).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const env = process.env;
const BROWSERS = [
  env.BROWSER,
  ...[env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean).flatMap((root) => [
    join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
  ]),
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch(width, height, gpu) {
  const exe = BROWSERS.find((p) => existsSync(p));
  if (!exe) throw new Error('no Chromium-based browser found; set BROWSER');
  const port = 9300 + Math.floor(Math.random() * 500);
  const profile = mkdtempSync(join(tmpdir(), 'garden-cap-'));
  const args = [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', '--no-first-run', '--no-default-browser-check', `--window-size=${width},${height}`,
    ...(gpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    'about:blank',
  ];
  const proc = spawn(exe, args, { stdio: 'ignore' });
  // never leave a headless browser behind, even if this script dies
  process.on('exit', () => { try { proc.kill(); } catch { /* gone */ } });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(130));
  let ws;
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = page.webSocketDebuggerUrl; break; }
    } catch { /* not up yet */ }
    await sleep(150);
  }
  if (!ws) { proc.kill(); throw new Error('browser did not start'); }
  const sock = new WebSocket(ws);
  await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const errors = [];
  sock.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(`exception: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      errors.push(`console.${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push(`log: ${msg.params.entry.text} ${msg.params.entry.url ?? ''}`);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const mid = ++id;
    const timer = setTimeout(() => { pending.delete(mid); rej(new Error(`${method} timed out`)); }, Number(env.CDP_TIMEOUT ?? 120000));
    pending.set(mid, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
    sock.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Page.enable');
  const close = async () => {
    try { await Promise.race([send('Browser.close'), sleep(3000)]); } catch { /* already gone */ }
    sock.close();
    await sleep(300);
    proc.kill();
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* locked, harmless */ }
  };
  return { send, close, errors };
}

async function open(b, url, width, height, scale = 1) {
  const mobile = width < 600;
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile });
  if (mobile) await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  const features = [];
  if (env.DARK === '1') features.push({ name: 'prefers-color-scheme', value: 'dark' });
  if (env.REDUCED === '1') features.push({ name: 'prefers-reduced-motion', value: 'reduce' });
  if (features.length) await b.send('Emulation.setEmulatedMedia', { features });
  await b.send('Page.navigate', { url });
  for (let i = 0; i < 200; i++) {
    const r = await b.send('Runtime.evaluate', { expression: 'document.documentElement.dataset.ready === "1" || (document.readyState === "complete" && !location.search.includes("demo=1"))', returnByValue: true });
    if (r.result.value) break;
    await sleep(100);
  }
  await sleep(250);
}

const evaluate = async (b, expression) => (await b.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;

async function shot(b, out) {
  // let the page present a frame at the emulated size first; otherwise a stale surface can tile
  await b.send('Runtime.evaluate', { expression: 'new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 500); })', awaitPromise: true });
  const r = await b.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(out, Buffer.from(r.data, 'base64'));
}

const [mode, url, ...rest] = process.argv.slice(2);
const gpu = process.env.GPU === '1';
if (mode === 'shot') {
  const [out, w = '1280', h = '720', scale = '1'] = rest;
  const b = await launch(Number(w), Number(h), gpu);
  await open(b, url, Number(w), Number(h), Number(scale));
  if (env.SETUP) { await evaluate(b, env.SETUP); await sleep(200); }
  await shot(b, out);
  if (env.EVAL) console.log('eval:', await evaluate(b, env.EVAL));
  console.log(b.errors.length ? b.errors.join('\n') : 'no console errors');
  await b.close();
} else if (mode === 'frames') {
  const [outdir, count = '60', per = '10', w = '1280', h = '720'] = rest;
  mkdirSync(outdir, { recursive: true });
  const b = await launch(Number(w), Number(h), gpu);
  await open(b, url, Number(w), Number(h));
  if (env.SETUP) await evaluate(b, env.SETUP);
  for (let k = 0; k < Number(count); k++) {
    if (k > 0) await evaluate(b, `window.__garden.advance(${Number(per)})`);
    if (env.EACH) await evaluate(b, env.EACH.replace('$K', String(k)));
    await shot(b, join(outdir, `f${String(k).padStart(4, '0')}.png`));
  }
  console.log(b.errors.length ? b.errors.join('\n') : 'no console errors');
  await b.close();
} else if (mode === 'sample') {
  // offline render through the real engine, returned as a base64 WAV
  const [out, seconds = '20'] = rest;
  const b = await launch(800, 600, gpu);
  await open(b, url, 800, 600);
  const t0 = Date.now();
  // big strings over the protocol can stall, so fetch the result in 512 KB slices
  const meta = JSON.parse(await evaluate(b, `window.__garden.renderSample(${Number(seconds)}).then((r) => { window.__sample = r.base64; return JSON.stringify({ ...r, base64: r.base64.length }); })`));
  let b64 = '';
  for (let at = 0; at < meta.base64; at += 524288) b64 += await evaluate(b, `window.__sample.slice(${at}, ${at + 524288})`);
  const r = { ...meta };
  writeFileSync(out, Buffer.from(b64, 'base64'));
  console.log(`rendered ${seconds} s in ${Date.now() - t0} ms, ${r.notes} notes, peak ${r.peak.toFixed(3)}, stolen ${r.stolen}`);
  console.log(b.errors.length ? b.errors.join('\n') : 'no console errors');
  await b.close();
} else if (mode === 'soak') {
  // real time, audio awake: watch memory, voices, plants and frame rate
  const [seconds = '60'] = rest;
  const b = await launch(1280, 720, gpu);
  await open(b, url, 1280, 720);
  await evaluate(b, 'window.__garden.wake()');
  const probe = `(() => { const g = window.__garden.garden; const e = window.__garden.engine; let cells = 0; for (const p of g.plants) cells += p.cells.length;
    return JSON.stringify({ t: Math.round(e.ctx.currentTime), state: e.ctx.state, plants: g.plants.length, cells, voices: e.pool.voices.length, stolen: e.pool.stolen, notes: e.notes,
      fps: document.documentElement.dataset.fps, drawMs: document.documentElement.dataset.drawMs, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null }); })()`;
  const n = Math.max(1, Math.round(Number(seconds) / 10));
  for (let i = 0; i < n; i++) { await sleep(10000); console.log(await evaluate(b, probe)); }
  console.log(b.errors.length ? b.errors.join('\n') : 'no console errors');
  await b.close();
} else if (mode === 'interact') {
  // smoke test: real pointer and keyboard input through every tool, then check health
  const [out] = rest;
  const b = await launch(1280, 720, gpu);
  await open(b, url, 1280, 720);
  const mouse = (type, x, y) => b.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  const click = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await sleep(60); };
  const key = async (k) => {
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k.length === 1 ? k : undefined });
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k });
    await sleep(40);
  };
  await click(640, 360); // wake
  await sleep(800);
  const L = JSON.parse(await evaluate(b, `JSON.stringify((() => { const c = document.getElementById('garden'); return { w: c.clientWidth, h: c.clientHeight }; })())`));
  for (const [k, fx] of [['1', 0.2], ['2', 0.3], ['3', 0.4], ['4', 0.5], ['5', 0.6]]) { await key(k); await click(L.w * fx, L.h * 0.5); }
  await key('w'); await mouse('mousePressed', L.w * 0.2, L.h * 0.8); for (let i = 0; i < 10; i++) { await mouse('mouseMoved', L.w * (0.2 + i * 0.04), L.h * 0.8); await sleep(100); } await mouse('mouseReleased', L.w * 0.6, L.h * 0.8);
  await key('p'); await click(L.w * 0.35, L.h * 0.55);
  await key('g'); await click(L.w * 0.5, L.h * 0.4);
  await key('Enter');
  for (const k of ['=', '=', '-', 'k', 'm', 't', 'y', 'y', 'ArrowLeft', 'ArrowUp', 'f']) await key(k);
  await evaluate(b, `for (const [id, v] of [['volume', 1], ['reverb', 1], ['delay', 1], ['rain', 1], ['bpm', 160], ['swing', 0.4]]) { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); }`);
  await sleep(5000);
  await key('n'); await sleep(500); await key(' '); await sleep(300); await key(' ');
  await sleep(1500);
  const health = await evaluate(b, `JSON.stringify({ hash: location.hash.slice(0, 80), ctx: window.__garden.engine?.ctx.state, notes: window.__garden.engine?.notes, plants: window.__garden.garden.plants.length, fps: document.documentElement.dataset.fps })`);
  console.log('state:', health);
  if (out) await shot(b, out);
  console.log(b.errors.length ? b.errors.join(String.fromCharCode(10)) : 'no console errors');
  await b.close();
} else {
  console.error('usage: capture.mjs shot|frames|sample|soak|interact <url> ...');
  process.exit(2);
}
