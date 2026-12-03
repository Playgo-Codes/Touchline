import test from 'node:test';
import assert from 'node:assert/strict';
import {fixtureFeed} from '../src/fixtures.mjs';
import {feedLeagues} from '../src/live.mjs';
test('partial outage preserves only independently fresh fixtures',async()=>{
 const now=Date.parse('2026-12-01T12:00:00Z');
 const kickoff=new Date(now+86400000).toISOString();
 const games=[{providerId:'1',kickoff,fixtureVerifiedAt:new Date(now-60000).toISOString()},{providerId:'2',kickoff,fixtureVerifiedAt:new Date(now-14400000).toISOString()},{providerId:'3',kickoff},{providerId:'4',kickoff,fixtureVerifiedAt:new Date(now+60000).toISOString()}];
 const env={LIVE_CACHE:{get:async keys=>new Map(keys.map(key=>[key,key==='fixtures-v2:'+feedLeagues[0][1]?{league:feedLeagues[0][0],online:false,games}:null]))}};
 const feed=await fixtureFeed(env,now);
 assert.deepEqual(feed.games.map(g=>g.stale),[false,true,true,true]);
});
