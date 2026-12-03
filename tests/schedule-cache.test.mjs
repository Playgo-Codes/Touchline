import test from 'node:test';import assert from 'node:assert/strict';import {readSnapshot,publishSnapshot,maxForecastAge,scheduleCacheKey} from '../src/schedule-cache.mjs';
const now=Date.UTC(2026,10,30),match={status:'upcoming',kickoff:new Date(now+86400000).toISOString(),verification:{passed:true}};
test('missing snapshot waits without invented forecasts',()=>assert.equal(readSnapshot(null,now).state,'waiting'));
test('expired snapshot cannot qualify for ranking',()=>{const s={analysedAt:new Date(now-maxForecastAge-1).toISOString(),matches:[match]};const r=readSnapshot(s,now);assert.equal(r.state,'stale');assert.equal(r.matches[0].verification.passed,false)});
test('snapshot persists and fresh forecast is preserved',async()=>{let stored;await publishSnapshot({LIVE_CACHE:{put:async(k,v)=>{assert.equal(k,scheduleCacheKey);stored=JSON.parse(v)}}},[match],now);assert.deepEqual(readSnapshot(stored,now).matches,[match])});
test('public schedule recovers the published forecast when edge KV has no snapshot',async()=>{
 const {default:worker}=await import('../src/service.mjs');
 const kickoff=new Date(Date.now()+3600000).toISOString(),analysedAt=new Date().toISOString();
 const fixture={league:'Premier League',providerId:'12345',home:'Arsenal',away:'Chelsea',status:'upcoming',kickoff,probs:[62,24,14]};
 const env={LIVE_CACHE:{get:async()=>null},SYNC_COORDINATOR:{idFromName:n=>n,get:()=>({fetch:async url=>Response.json(String(url).endsWith('/published-forecast')?{analysedAt,matches:[fixture]}:{})})}};
 const response=await worker.fetch(new Request('https://test/schedule'),env,{});
 const schedule=await response.json();assert.equal(schedule.forecastState,'ready');assert.equal(schedule.analysedAt,analysedAt);assert.deepEqual(schedule.matches.find(m=>m.providerId==='12345')?.probs,fixture.probs);
});
