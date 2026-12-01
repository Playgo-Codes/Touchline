import test from 'node:test';
import assert from 'node:assert/strict';
import {expandedHistory,fetchCompetitionHistory,historicalScoreboardURL,syncExpandedHistory,parseCompetitionHistory} from '../src/competition-history.mjs';

test('competition history preserves unknown venue evidence',()=>{
 const rows=parseCompetitionHistory({events:[{id:'1',date:'2026-11-29T00:00:00Z',season:{year:2026,slug:'league-phase'},competitions:[{status:{type:{name:'STATUS_FINAL',state:'post',completed:true}},competitors:[{homeAway:'home',team:{id:'10',displayName:'Home'},score:'1'},{homeAway:'away',team:{id:'20',displayName:'Away'},score:'0'}]}]}]},'UEFA Champions League',Date.parse('2026-12-01T00:00:00Z'));
 assert.equal(rows[0].neutralSite,null);
});

test('ESPN expanded history requests one UTC date per URL',async()=>{
 const urls=[];
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261130',{now:Date.parse('2026-12-01T00:00:00Z'),sleep:async()=>{},fetcher:async url=>{urls.push(url);return Response.json({events:[]})}});
 assert.deepEqual(urls.map(url=>new URL(url).searchParams.get('dates')),['20261129','20261130']);
 assert.equal(result.state,'empty');
 assert.equal(result.sources.length,2);
});

test('unsupported date ranges and windows over seven days fail closed',async()=>{
 assert.throws(()=>historicalScoreboardURL('CAF Champions League','20261129','20261130'),/one date/);
 await assert.rejects(fetchCompetitionHistory('CAF Champions League','20261101','20261109',{fetcher:async()=>Response.json({events:[]})}),/one to seven valid dates/);
});

test('provider 400 response body is recorded without retrying',async()=>{
 let calls=0;
 await assert.rejects(fetchCompetitionHistory('CAF Champions League','20261129','20261129',{sleep:async()=>{},fetcher:async()=>{calls++;return new Response('{"code":400,"message":"Failed to get events endpoint."}',{status:400})}}),/HTTP 400: \{"code":400/);
 assert.equal(calls,1);
});

test('retryable provider failures use bounded retries',async()=>{
 let calls=0;const delays=[];
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261129',{sleep:async ms=>delays.push(ms),fetcher:async()=>{calls++;return calls===1?new Response('unavailable',{status:503}):Response.json({events:[]})}});
 assert.equal(result.state,'empty');
 assert.equal(calls,2);
 assert.deepEqual(delays,[250]);
});

test('collection records successful processing and next execution',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map();
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index];
 const result=await syncExpandedHistory(env,now,async()=>Response.json({events:[]}));
 assert.equal(result.state,'completed');
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(status.state,'collecting');
 assert.equal(status.processedRecords,0);
 assert.ok(Date.parse(status.nextScheduledAt)>now);
});
