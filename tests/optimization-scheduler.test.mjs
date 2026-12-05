import test from 'node:test';
import assert from 'node:assert/strict';
import {runOptimizationCycle} from '../src/optimization-scheduler.mjs';
const now=Date.parse('2026-12-05T00:00:00Z'),fingerprint='a'.repeat(64);
function setup(rows=[]){
 const map=new Map();let queries=0;
 const storage={get:async k=>structuredClone(map.get(k)),put:async(k,v)=>{map.set(k,structuredClone(v));}};
 const sql={exec(){queries++;return {toArray:()=>rows};}};
 return {storage,sql,map,queries:()=>queries};
}
const row=(league='Premier League',recordedAt=now-7200000)=>({forecast:JSON.stringify({id:league,league,recordedAt:new Date(recordedAt).toISOString(),kickoff:new Date(now-3600000).toISOString(),probs:[.6,.25,.15]}),result:JSON.stringify({actual:0,settledAt:new Date(now-1000).toISOString(),secondary:{state:'corroborated'}})});
test('scheduler persists research and enforces 15 minute interval',async()=>{
 const x=setup([row()]);
 const h=await runOptimizationCycle(x.storage,x.sql,fingerprint,now);
 assert.equal(h.execution?.state,'completed',JSON.stringify(h));
 assert.equal(h.automaticPromotion,false);
 assert.deepEqual(await x.storage.get('optimization-health'),h);
 const result=await x.storage.get('optimization-result:'+h.execution.id);
 assert.equal(result.evidence.settled,1);
 assert.equal(result.automaticPromotion,false);
 assert.deepEqual(await runOptimizationCycle(x.storage,x.sql,fingerprint,now+899999),{state:'not-due'});
 assert.equal(x.queries(),1);
 const next=await runOptimizationCycle(x.storage,x.sql,fingerprint,now+900000);
 assert.equal(next.execution?.state,'idle');
 assert.equal(x.queries(),2);
});
test('empty and late-recorded evidence cannot create research tasks',async()=>{
 const x=setup([row('Late',now)]);
 const h=await runOptimizationCycle(x.storage,x.sql,fingerprint,now);
 assert.equal(h.execution?.state,'idle');
 assert.equal((await x.storage.get('optimization-queue:v1')).tasks.length,0);
});
test('database failure is persisted and next due cycle recovers',async()=>{
 const x=setup([row()]);
 const failed=await runOptimizationCycle(x.storage,{exec(){throw Error('database unavailable');}},fingerprint,now);
 assert.equal(failed.state,'failed');
 assert.equal(failed.automaticPromotion,false);
 assert.deepEqual(await x.storage.get('optimization-health'),failed);
 const recovered=await runOptimizationCycle(x.storage,x.sql,fingerprint,now+900000);
 assert.equal(recovered.execution?.state,'completed',JSON.stringify(recovered));
});
