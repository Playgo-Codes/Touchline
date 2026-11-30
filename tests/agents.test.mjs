import test from 'node:test';
import assert from 'node:assert/strict';
import {AgentRegistry,agentFreshness} from '../src/agents.mjs';
const registry=()=>{const m=new Map();return new AgentRegistry({get:async k=>m.get(k),put:async(k,v)=>m.set(k,v)},()=>1000000)};
test('active agent reports running and rejects overlapping execution',async()=>{const r=registry();let release;const p=r.run('live',()=>new Promise(resolve=>{release=resolve}));await Promise.resolve();assert.equal((await r.status()).live.state,'running');assert.deepEqual(await r.run('live',()=>{throw Error('duplicate')}),{busy:true});release({state:'online'});await p;assert.equal((await r.status()).live.state,'completed')});
test('failed agent records error and can recover',async()=>{const r=registry();await assert.rejects(r.run('market',()=>{throw Error('outage')}));assert.equal((await r.status()).market.state,'failed');await r.run('market',()=>({ok:true}));assert.equal((await r.status()).market.state,'completed');assert.equal((await r.status()).market.logs.length,2)});
test('undefined result is checked not completed',async()=>{const r=registry();await r.run('fixtures',()=>{});assert.equal((await r.status()).fixtures.state,'checked')});
test('old receipt is stale',()=>assert.equal(agentFreshness({state:'completed',finishedAt:new Date(0).toISOString()},181000).state,'stale'));

test('checked cycle does not clear failure streak',async()=>{const r=registry();await assert.rejects(r.run('live',()=>{throw Error('outage')}));await r.run('live',()=>{});assert.equal((await r.status()).live.consecutiveFailures,1);assert.equal((await r.status()).live.recoveryState,'awaiting-success');await r.run('live',()=>({state:'online'}));assert.equal((await r.status()).live.recoveryState,'recovered');assert.equal((await r.status()).live.consecutiveFailures,0)});
