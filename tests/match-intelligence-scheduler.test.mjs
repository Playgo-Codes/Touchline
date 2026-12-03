import test from 'node:test';
import assert from 'node:assert/strict';
import {collectScheduledMatchIntelligence} from '../src/match-intelligence.mjs';
import {scheduleCacheKey} from '../src/schedule-cache.mjs';

const now=Date.parse('2026-12-01T12:00:00Z');
const players=(start,withStats=false)=>Array.from({length:11},(_,index)=>({athlete:{id:String(start+index),displayName:'Player '+(start+index)},starter:true,stats:withStats&&index===0?[{name:'goals',displayValue:'1'}]:[]}));
const summary={
 header:{id:'757653',competitions:[{competitors:[{team:{id:'93'}},{team:{id:'359'}}]}]},
 rosters:[{team:{id:'93',displayName:'Athletic Club'},roster:players(1000,true)},{team:{id:'359',displayName:'Arsenal'},roster:players(2000,true)}]
};
function harness(match,responseFactory=()=>new Response(JSON.stringify(summary),{status:200,headers:{'Content-Type':'application/json'}})){
 const values=new Map([[scheduleCacheKey,JSON.stringify({analysedAt:new Date(now).toISOString(),matches:[match]})]]);
 const storageValues=new Map();
 let fetchCount=0;
 const env={LIVE_CACHE:{get:async(key,type)=>{const value=values.get(key);return type==='json'&&typeof value==='string'?JSON.parse(value):value||null},put:async(key,value)=>values.set(key,value)}};
 const storage={get:async key=>storageValues.get(key),put:async(key,value)=>storageValues.set(key,value)};
 const fetcher=async url=>{fetchCount++;assert.match(String(url),/summary\?event=757653$/);return responseFactory()};
 return {env,storage,fetcher,get fetchCount(){return fetchCount}};
}

test('scheduled intelligence validates teams, caches one provider request, and reports separate work',async()=>{
 const h=harness({league:'UEFA Champions League',providerId:'757653',kickoff:new Date(now+30*60*1000).toISOString(),status:'upcoming'});
 const result=await collectScheduledMatchIntelligence(h.env,h.storage,now,h.fetcher);
 assert.equal(result.lineup.state,'completed');
 assert.equal(result.lineup.lineupTeams,2);
 assert.equal(result.players.state,'completed');
 assert.equal(result.players.playersWithStatistics,2);
 assert.equal(result.data.coverage.playerStatisticsScope,'match');
 assert.equal(h.fetchCount,1);
 const limited=await collectScheduledMatchIntelligence(h.env,h.storage,now+5*60*1000,h.fetcher);
 assert.equal(limited.state,'skipped');
 assert.equal(h.fetchCount,1);
});

test('no fixture in the collection window produces explicit skipped receipts without a request',async()=>{
 const h=harness({league:'UEFA Champions League',providerId:'757653',kickoff:new Date(now+8*60*60*1000).toISOString(),status:'upcoming'});
 const result=await collectScheduledMatchIntelligence(h.env,h.storage,now,h.fetcher);
 assert.equal(result.state,'skipped');
 assert.match(result.skipReason,/No fixture in the collection window/);
 assert.equal(h.fetchCount,0);
});

test('provider failures persist bounded exponential retry state and expose degraded receipts',async()=>{
 const h=harness({league:'UEFA Champions League',providerId:'757653',kickoff:new Date(now+2*60*60*1000).toISOString(),status:'upcoming'},()=>new Response('unavailable',{status:503}));
 const result=await collectScheduledMatchIntelligence(h.env,h.storage,now,h.fetcher);
 assert.equal(result.state,'degraded');
 assert.match(result.failureReason,/HTTP 503/);
 assert.equal(result.lineup.state,'degraded');
 const checkpoint=await h.storage.get('match-intelligence-schedule-v1');
 assert.equal(checkpoint.consecutiveFailures,1);
 assert.equal(checkpoint.attempts[JSON.stringify(['UEFA Champions League','757653'])].lineupAttempts,1);
 assert.equal(Date.parse(result.nextScheduledAt),now+15*60*1000);
 const limited=await collectScheduledMatchIntelligence(h.env,h.storage,now+5*60*1000,h.fetcher);
 assert.equal(limited.state,'skipped');
 assert.equal(h.fetchCount,1);
});

test('429 honors Retry-After without consuming fixture attempts',async()=>{
 const h=harness({league:'UEFA Champions League',providerId:'757653',kickoff:new Date(now+60*60000).toISOString(),status:'upcoming'},()=>new Response('',{status:429,headers:{'Retry-After':'3600'}}));
 const result=await collectScheduledMatchIntelligence(h.env,h.storage,now,h.fetcher);
 assert.equal(Date.parse(result.nextScheduledAt),now+3600000);
 const checkpoint=await h.storage.get('match-intelligence-schedule-v1');
 assert.deepEqual(checkpoint.attempts,{});
});
