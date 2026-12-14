import test from 'node:test';import assert from 'node:assert/strict';import {createRegistryEntry} from '../src/competition-registry.mjs';import {dynamicCandidates,dynamicHistoryKey,updateDynamicEvidence} from '../src/dynamic-history.mjs';
const now=Date.UTC(2026,11,5);
const entry=(slug='test.1',gender='men')=>({...createRegistryEntry({name:'Test league',providerSlug:slug,gender,age:'senior'},now),state:'researching'});
test('isolated keys use provider identity rather than display name',()=>{assert.notEqual(dynamicHistoryKey(entry()),dynamicHistoryKey(entry('test.2')));assert.equal(dynamicCandidates([entry('eng.1'),entry('test.1','unknown'),entry('test.2')]).length,1);});
test('empty history never advances lifecycle',()=>{const e=entry();assert.equal(updateDynamicEvidence(e,[],now),e);});
test('historical teams are counted distinctly and evidence cannot activate forecasts',()=>{const e=entry();const rows=Array.from({length:100},(_,i)=>({home:String(i%12),away:String((i+1)%12)}));const next=updateDynamicEvidence(e,rows,now);assert.equal(next.state,'validating');assert.equal(next.evidence.teamCount,12);assert.equal(next.predictionEligibility,false);assert.equal(updateDynamicEvidence(e,rows.slice(0,1),now).state,'collecting');});

import {collectDynamicHistory} from '../src/dynamic-history.mjs';
import {writeCompetitionRegistry} from '../src/competition-discovery.mjs';
async function harness(entries){
 const map=new Map(),kv=new Map();
 const storage={get:async k=>map.get(k),put:async(k,v)=>map.set(k,v)};
 const env={LIVE_CACHE:{get:async k=>kv.get(k),put:async(k,v)=>kv.set(k,JSON.parse(v))}};
 await writeCompetitionRegistry(storage,entries);
 return {storage,env,map,kv};
}
test('provider backoff survives cycles and honors Retry-After',async()=>{
 const h=await harness([entry()]);let calls=0;
 const fetcher=async()=>{calls++;return new Response('',{status:429,headers:{'Retry-After':'7200'}})};
 assert.equal((await collectDynamicHistory({...h,now,fetcher})).state,'degraded');
 assert.equal((await collectDynamicHistory({...h,now:now+1800000,fetcher})).skipReason,'provider backoff');
 assert.equal(calls,1);
});
test('identity mismatch rotates without fetching or overwriting cache',async()=>{
 const e=entry(),h=await harness([e,entry('test.2')]);
 const bad={competitionId:'wrong',population:'men-senior'};
 h.kv.set(dynamicHistoryKey(e),bad);
 let calls=0;const fetcher=async()=>{calls++;return Response.json({events:[],leagues:[{slug:'test.2'}]})};
 assert.equal((await collectDynamicHistory({...h,now,fetcher})).state,'degraded');
 assert.equal(calls,0);assert.deepEqual(h.kv.get(dynamicHistoryKey(e)),bad);
 assert.equal((await collectDynamicHistory({...h,now:now+1800000,fetcher})).competitionId,'espn:test.2');
 assert.equal(calls,1);
});
test('recent collection preserves backfill cursor',async()=>{
 const e=entry(),h=await harness([e]);
 h.kv.set(dynamicHistoryKey(e),{competitionId:e.id,population:'men-senior',matches:[],nextDate:'2026-11-01',lastRecentDate:'2026-12-03',lastCollectionType:'backfill'});
 const fetcher=async url=>{assert.ok(url.includes('dates=20261204'));return Response.json({events:[],leagues:[{slug:e.providerSlug}]})};
 assert.equal((await collectDynamicHistory({...h,now,fetcher})).state,'completed');
 assert.equal(h.kv.get(dynamicHistoryKey(e)).nextDate,'2026-11-01');
 assert.equal(h.kv.get(dynamicHistoryKey(e)).lastRecentDate,'2026-12-04');
});
