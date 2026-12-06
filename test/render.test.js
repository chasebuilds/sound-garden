import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, cellAt, cellCenter, MIN_CELL } from '../docs/js/render.js';
import { createGarden } from '../docs/js/garden.js';

const g = createGarden('layout-1');

test('a wide screen fits the whole bed and ignores the camera', () => {
  const a = layout(1280, 800, g, { top: 70, bottom: 90 });
  const b = layout(1280, 800, g, { top: 70, bottom: 90 }, 20);
  assert.equal(a.pans, false);
  assert.deepEqual(a, b);
  assert.ok(a.x0 >= 0 && a.x0 + a.bedW <= 1280);
});

test('a phone zooms to MIN_CELL and pans with the camera, edges clamped to the screen', () => {
  const pads = { top: 60, bottom: 80 };
  const fit = layout(390, 844, g, pads);
  const L = layout(390, 844, g, pads, 16);
  assert.equal(L.pans, true);
  assert.equal(L.cell, MIN_CELL);
  assert.ok(L.cell > fit.cell * 1.5, 'plants are drawn much larger than the fit-all layout');
  const [cx] = cellCenter(L, 16, 1);
  assert.ok(Math.abs(cx - 195) < 1e-9, 'the camera column sits in the middle');
  const left = layout(390, 844, g, pads, -50);
  const right = layout(390, 844, g, pads, 500);
  assert.ok(Math.abs(left.x0 - L.cell / 2) < 1e-9);
  assert.ok(Math.abs(right.x0 + right.bedW - (390 - L.cell / 2)) < 1e-9);
  assert.deepEqual(layout(390, 844, g, pads, left.camMin).x0, left.x0);
  assert.deepEqual(layout(390, 844, g, pads, right.camMax).x0, right.x0);
});

test('hit testing agrees with drawing while panned', () => {
  const L = layout(390, 844, g, { top: 60, bottom: 80 }, 9.3);
  for (const [x, y] of [[3, 1], [12, 5], [20, -2]]) {
    const [px, py] = cellCenter(L, x, y);
    assert.deepEqual(cellAt(L, px, py), { x, y });
  }
});
