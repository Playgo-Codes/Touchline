import test from 'node:test';
import assert from 'node:assert/strict';
import {feedFreshness,mergeLive,liveFeed,feedLeagues} from '../src/live.mjs';

test('expired feed is not presented as live',()=>{
 const feed=feedFreshness({checkedAt:new Date(Date.now()-151000).toISOString(),online:true,games:[{status:'live'}],providers:[{online:true}]});
 assert.equal(feed.state,'stale');assert.equal(feed.online,false);assert.equal(feed.games[0].stale,true);assert.equal(feed.providers[0].online,false);
});
test('stale live match becomes unknown and duplicates are removed',()=>{
 const g={league:'La Liga',home:'A',away:'B',kickoff:'2026-11-30T00:00:00Z',providerId:'1',status:'live',stale:true};
 const matches=mergeLive([],{games:[g,g]});assert.equal(matches.length,1);assert.equal(matches[0].status,'unknown');
});
test('public cold cache does not call providers',async()=>{
 const old=globalThis.fetch;globalThis.fetch=()=>{throw Error('unexpected provider request')};
 try{const feed=await liveFeed({LIVE_CACHE:{get:async()=>null}});assert.equal(feed.state,'waiting')}finally{globalThis.fetch=old}
});
test('concurrent refresh, partial outage and recovery',async()=>{
 const old=globalThis.fetch;let calls=0,historyCalls=0,fail=false,saved;
 const env={LIVE_CACHE:{get:async()=>saved,put:async(k,v)=>{saved=JSON.parse(v)}}};
 globalThis.fetch=async url=>{calls++;if(new URL(url).searchParams.has('dates'))historyCalls++;if(fail&&url.includes('/eng.1/'))return new Response('',{status:503});
 return Response.json({events:[{id:'1',date:'2026-11-30T00:00:00Z',competitions:[{status:{type:{state:'in'}},competitors:[{homeAway:'home',team:{displayName:'A'},score:'1'},{homeAway:'away',team:{displayName:'B'},score:'0'}]}]}]})};
 try{
 const [a,b]=await Promise.all([liveFeed(env,true),liveFeed(env,true)]);assert.equal(calls,feedLeagues.length+1);assert.equal(historyCalls,1);assert.equal(a.providers.length,feedLeagues.length);assert.deepEqual(a,b);assert.equal(a.persisted,true);
 fail=true;const degraded=await liveFeed(env,true);const callsAfterDegraded=calls;assert.equal(degraded.state,'degraded');assert.equal(degraded.games.find(g=>g.league==='Premier League').stale,true);
 fail=false;const recovered=await liveFeed(env,true);assert.equal(recovered.state,'online');assert.equal(recovered.games.every(g=>!g.stale),true);assert.ok(calls>callsAfterDegraded,'recovery must make additional provider calls');assert.ok(historyCalls>=3,'at least one historical fetch per cycle');
 }finally{globalThis.fetch=old}
});
