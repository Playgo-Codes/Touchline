import test from 'node:test';
import assert from 'node:assert/strict';
import {isUnsupportedProvider,liveCoverageState} from '../src/live.mjs';
import {fixtureURL} from '../src/fixtures.mjs';

test('400 and 404 are unsupported endpoints, not outages',()=>{
  assert.equal(isUnsupportedProvider({ok:false,status:400}),true);
  assert.equal(isUnsupportedProvider({ok:false,status:404}),true);
  assert.equal(isUnsupportedProvider({ok:false,status:503}),false);
  assert.equal(isUnsupportedProvider({ok:false,status:429}),false);
  assert.equal(isUnsupportedProvider({ok:true,games:[]}),false);
});
test('unsupported leagues do not drag live coverage down',()=>{
  // 20 leagues answer, 3 are unsupported (400), 0 real outages -> online
  assert.equal(liveCoverageState(20,23-3),'online');
});
test('fixture request can drop the limit parameter for a retry',()=>{
  const now=Date.parse('2026-12-04T08:00:00Z');
  assert.match(fixtureURL('eng.1',now),/&limit=200$/);
  assert.doesNotMatch(fixtureURL('eng.1',now,false),/limit=/);
  assert.match(fixtureURL('eng.1',now,false),/dates=20261204$/);
});
