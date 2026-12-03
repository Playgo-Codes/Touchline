import test from 'node:test';
import assert from 'node:assert/strict';
import {matchNews} from '../src/match-news.mjs';
import {publishNews} from '../src/news.mjs';
const now=Date.now();
const base={league:'Premier League',provider:'ESPN',providerId:'123',home:'Home',away:'Away',kickoff:new Date(now-3600000).toISOString(),status:'live',score:[1,0]};
test('match news rejects stale and malformed records',async()=>{
 assert.deepEqual(await matchNews([{...base,stale:true},{...base,score:[-1,0]},{...base,providerId:''}],now),[]);
});
test('live updates and final report coexist with deterministic identities',async()=>{
 const first=await matchNews([base],now),second=await matchNews([{...base,score:[2,0]}],now),final=await matchNews([{...base,status:'finished',score:[2,0]}],now);
 assert.equal(first.length,1);assert.equal(second.length,1);assert.equal(final.length,1);
 assert.equal((await matchNews([base],now+1000))[0].id,first[0].id);
 let stored=[];const env={LIVE_CACHE:{get:async()=>stored,put:async(k,v)=>{stored=JSON.parse(v)}}};
 assert.equal((await publishNews(env,[...first,...second,...final,...first])).published,3);
 assert.equal(stored.length,3);
});
