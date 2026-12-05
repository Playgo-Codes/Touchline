import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeRankRun,rankSlot,RANK_SLOT_MS} from '../src/rank-run.mjs';

const now=Date.parse('2026-12-04T08:30:00Z');
const ok=(name)=>({name,receipt:{state:'completed',checkedAt:new Date(now).toISOString()}});
const awaiting=(name)=>({name,receipt:{state:'insufficient evidence',checkedAt:new Date(now).toISOString()}});
const cached=(name)=>({name,receipt:{state:'completed',checkedAt:new Date(now-60000).toISOString()}});

test('missing history is awaiting evidence, not a degraded fault', () => {
  const r=summarizeRankRun([awaiting('Teams'),ok('Players'),ok('Competitions')],now);
  assert.equal(r.state,'completed');
  assert.equal(r.failureReason,null);
  assert.equal(r.leaguesAwaitingEvidence,1);
  assert.match(r.awaitingReason,/Teams: awaiting verified evidence/);
  assert.equal(r.processedCount,3);
});

test('a thrown monitor error degrades the agent and names the monitor', () => {
  const r=summarizeRankRun([{name:'Players',error:'timeout'},ok('Teams'),ok('Competitions')],now);
  assert.equal(r.state,'degraded');
  assert.match(r.failureReason,/Players: timeout/);
});

test('a failed provider collection is a real fault', () => {
  const r=summarizeRankRun([{name:'Players',receipt:{state:'failed',checkedAt:new Date(now).toISOString(),collection:{state:'failed'}}},ok('Teams'),ok('Competitions')],now);
  assert.equal(r.state,'degraded');
  assert.match(r.failureReason,/Players: provider collection failed/);
});

test('every monitor failing is failed, not degraded', () => {
  const r=summarizeRankRun([{name:'Teams',error:'x'},{name:'Players',error:'y'},{name:'Competitions',error:'z'}],now);
  assert.equal(r.state,'failed');
});

test('cached receipts from the same slot are skipped with a next-run time', () => {
  const r=summarizeRankRun([cached('Teams'),cached('Players'),cached('Competitions')],now);
  assert.equal(r.state,'skipped');
  assert.equal(r.processedCount,0);
  assert.match(r.skipReason,/^Next evaluation at /);
});

test('slot is two minutes so all leagues refresh well inside an hour', () => {
  assert.equal(RANK_SLOT_MS,120000);
  assert.equal(rankSlot(now),Math.floor(now/120000));
  assert.ok(24*RANK_SLOT_MS<=60*60*1000);
});
