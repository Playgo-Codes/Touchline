import test from 'node:test';
import assert from 'node:assert/strict';
import {liveCoverageState} from '../src/live.mjs';

test('a few offline leagues do not mark the live feed degraded', () => {
  assert.equal(liveCoverageState(22,23),'online');   // one offline of 23
  assert.equal(liveCoverageState(19,23),'online');   // 83%
});
test('below the threshold the feed is degraded, not online', () => {
  assert.equal(liveCoverageState(18,23),'degraded');   // 78%
  assert.equal(liveCoverageState(17,23),'degraded');
  assert.equal(liveCoverageState(1,23),'degraded');
});
test('no reachable league is offline', () => {
  assert.equal(liveCoverageState(0,23),'offline');
  assert.equal(liveCoverageState(0,0),'offline');
});
