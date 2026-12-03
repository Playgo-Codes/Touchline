import test from 'node:test';import assert from 'node:assert/strict';import {readSnapshot,publishSnapshot,maxForecastAge,scheduleCacheKey} from '../src/schedule-cache.mjs';
const now=Date.UTC(2026,10,30),match={status:'upcoming',kickoff:new Date(now+86400000).toISOString(),verification:{passed:true}};
test('missing snapshot waits without invented forecasts',()=>assert.equal(readSnapshot(null,now).state,'waiting'));
test('expired snapshot cannot qualify for ranking',()=>{const s={analysedAt:new Date(now-maxForecastAge-1).toISOString(),matches:[match]};const r=readSnapshot(s,now);assert.equal(r.state,'stale');assert.equal(r.matches[0].verification.passed,false)});
test('snapshot persists and fresh forecast is preserved',async()=>{let stored;await publishSnapshot({LIVE_CACHE:{put:async(k,v)=>{assert.equal(k,scheduleCacheKey);stored=JSON.parse(v)}}},[match],now);assert.deepEqual(readSnapshot(stored,now).matches,[match])});
