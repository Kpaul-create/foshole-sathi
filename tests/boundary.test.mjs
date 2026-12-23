import assert from 'node:assert/strict';
import test from 'node:test';
import { areaLabel, draftArea } from '../src/app/boundary.js';

const rectangle = [[22.43,88.51], [22.431,88.51], [22.431,88.511], [22.43,88.511]];
test('live and saved plot measurements agree at server precision', () => {
  assert.equal(draftArea(rectangle), 1.1374);
  assert.equal(draftArea([...rectangle].reverse()), 1.1374);
  assert.equal(draftArea(rectangle.slice(0,3)), 0.5687);
  assert.match(areaLabel(1.1374, 'bn'), /১\.১৩৭৪ হেক্টর/);
  assert.match(areaLabel(1.1374, 'en'), /11,374 m²/);
  assert.ok(draftArea([[22,88],[22.003,88],[22.001,88.001],[22.002,88.003],[22,88.003]]) > 0);
});
test('crossed, identical, retraced, too large and incomplete outlines have no estimate', () => {
  for (const invalid of [
    null, [], rectangle.slice(0,2), [...rectangle,rectangle[2]],
    [[22,88],[22.001,88.002],[22,88.002],[22.002,88]],
    [[22,88],[22.002,88],[22.001,88],[22,88.02]],
    [[22,88],[26,88],[22,88.001]],
    [[22,88],[22.000000001,88],[22,88.001]],
  ]) assert.equal(draftArea(invalid), null);
});
