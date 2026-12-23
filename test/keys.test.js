// Holding a key should not re-fire toggles (Space, T, Y, O) or one-shot actions (R records, N reseeds, C clears).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'js', 'app.js'), 'utf8');
const hold = new Set(JSON.parse(app.match(/const HOLD_KEYS = new Set\((\[.*?\])\);/)[1].replace(/'/g, '"')));

test('auto-repeat is dropped before any key action runs', () => {
  const body = app.slice(app.indexOf("window.addEventListener('keydown'"));
  assert.ok(body.indexOf('e.repeat && !HOLD_KEYS.has(k)') < body.indexOf('setPaused('));
});

test('only cursor, plant, gust and tempo keys may repeat', () => {
  for (const k of ['ArrowLeft', 'ArrowUp', 'f', 'Enter', '-', '=']) assert.ok(hold.has(k), k);
  for (const k of [' ', 'r', 'R', 't', 'y', 'n', 'c', 'o', 'l', 'k', 'm', 'Backspace', '1']) assert.ok(!hold.has(k), k);
});
