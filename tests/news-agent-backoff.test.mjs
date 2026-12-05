import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentRegistry} from '../src/agents.mjs';

// A mutable clock so we can advance time past a backoff retryAt without waiting.
const clock=()=>clock.now;
clock.now=1_000_000;
const registry=()=>{
 const m=new Map();
 return new AgentRegistry({get:async k=>m.get(k),put:async(k,v)=>m.set(k,v)},clock);
};

test('first hard failure does not backoff — immediate retry still runs',async()=>{
 const r=registry();clock.now=1_000_000;
 await assert.rejects(r.run('live',()=>{throw Error('outage')}));
 const s1=await r.status();
 assert.equal(s1.live.state,'failed');
 assert.equal(s1.live.consecutiveFailures,1);
 assert.equal(s1.live.recoveryState,'retry-next-scheduled-cycle');
 // Same tick: retryAt == finishedAt, so the agent runs again (no skip).
 let ran=false;
 await r.run('live',()=>{ran=true;return {state:'completed',processedCount:1}});
 assert.equal(ran,true);
 assert.equal((await r.status()).live.state,'completed');
});

test('second consecutive hard failure schedules exponential backoff and skips until retryAt',async()=>{
 const r=registry();clock.now=1_000_000;
 // Two hard failures in a row escalate to backoff (delay = BASE*2^0 = 120s).
 await assert.rejects(r.run('market',()=>{throw Error('outage 1')}));
 await assert.rejects(r.run('market',()=>{throw Error('outage 2')}));
 const s=await r.status();
 assert.equal(s.market.state,'failed');
 assert.equal(s.market.consecutiveFailures,2);
 assert.equal(s.market.recoveryState,'backoff-scheduled');
 const retryAt=Date.parse(s.market.retryAt);
 assert.ok(Number.isFinite(retryAt)&&retryAt>clock.now,'retryAt is in the future');
 // Next run, same tick: backoff is active, work must NOT execute.
 let ran=false;
 const res=await r.run('market',()=>{ran=true;return {state:'completed',processedCount:1}});
 assert.equal(ran,false);
 assert.equal(res.state,'skipped');
 assert.match(res.skipReason,/Backoff/);
 assert.equal((await r.status()).market.state,'skipped');
 // Advance the clock past retryAt: the agent runs again and recovers.
 clock.now=retryAt+1000;
 let ran2=false;
 await r.run('market',()=>{ran2=true;return {state:'completed',processedCount:1}});
 assert.equal(ran2,true);
 const recovered=await r.status();
 assert.equal(recovered.market.state,'completed');
 assert.equal(recovered.market.consecutiveFailures,0);
 assert.equal(recovered.market.recoveryState,'recovered');
 assert.equal(recovered.market.retryAt,null);
});

test('degraded runs do not escalate backoff (they still did useful work)',async()=>{
 const r=registry();clock.now=1_000_000;
 await r.run('archive',()=>({state:'degraded',processedCount:2,failureReason:'one source down'}));
 await r.run('archive',()=>({state:'degraded',processedCount:1,failureReason:'still partial'}));
 const s=await r.status();
 assert.equal(s.archive.consecutiveFailures,2);
 assert.equal(s.archive.recoveryState,'retry-next-scheduled-cycle');
 // No retryAt scheduled for degraded-only streaks.
 assert.equal(s.archive.retryAt,null);
 // A degraded agent still runs on the next tick (no backoff skip).
 let ran=false;
 await r.run('archive',()=>{ran=true;return {state:'completed',processedCount:3}});
 assert.equal(ran,true);
});

test('circuit opens after 8 consecutive hard failures but keeps retrying at the cap',async()=>{
 const r=registry();clock.now=1_000_000;
 // Advance the clock past each scheduled retryAt before the next failure so
 // every attempt actually runs (otherwise backoff would skip the later ones).
 for(let i=0;i<8;i++){
  const s=await r.status();
  if(s.live?.retryAt)clock.now=Date.parse(s.live.retryAt)+1000;
  await assert.rejects(r.run('live',()=>{throw Error('outage')}));
 }
 const s=await r.status();
 assert.equal(s.live.consecutiveFailures,8);
 assert.equal(s.live.recoveryState,'circuit-open');
 assert.ok(Number.isFinite(Date.parse(s.live.retryAt)),'retryAt present');
 // Past the capped retry, the agent runs again (not permanently dead).
 clock.now=Date.parse(s.live.retryAt)+1000;
 let ran=false;
 await r.run('live',()=>{ran=true;return {state:'completed',processedCount:1}});
 assert.equal(ran,true);
});
