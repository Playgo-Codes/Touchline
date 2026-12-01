import test from 'node:test';
import assert from 'node:assert/strict';
import {expandedHistory,fetchCompetitionHistory,historicalScoreboardURL,syncExpandedHistory,parseCompetitionHistory,historyLookbackDays} from '../src/competition-history.mjs';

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

test('fresh legacy history initializes its persistent backfill queue',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index];
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:new Date(now-60000).toISOString(),matches:[],latestCollected:'2026-11-29'}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 let calls=0;
 const result=await syncExpandedHistory(env,now,async()=>{calls++;return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'completed');
 assert.equal(calls,7);
 assert.ok(status.backfillDatesTotal>0);
 assert.equal(status.backfillDatesProcessed,7);
 assert.equal(status.backfillDatesRemaining,status.backfillDatesTotal-7);
});

test('historical queue checkpoints bounded date windows and counts empty dates as scanned',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index];
 const old={league,retrievedAt:'2026-11-28T00:00:00.000Z',matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-28',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10,checkpoints:[]};
 store.set('expanded-history:'+league,JSON.stringify(old));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 let calls=0;const result=await syncExpandedHistory(env,now,async()=>{calls++;return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'completed');
 assert.equal(calls,7);
 assert.equal(status.lastWindow.dates,7);
 assert.equal(status.processedRecords,0);
 assert.equal(status.backfillDatesProcessed,8);
 assert.equal(status.backfillDatesRemaining,2);
 assert.equal(status.nextBackfillDate,'2026-11-21');
 assert.equal(status.backfillComplete,false);
 assert.equal(historyLookbackDays['Africa Cup of Nations'],1825);
});

test('recent collection catches up missed dates in a bounded window',async()=>{
 const now=Date.parse('2026-12-02T00:00:00Z'),store=new Map(),index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index];
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:'2026-11-28T00:00:00.000Z',matches:[],latestCollected:'2026-11-28',nextBackfillDate:'2026-11-29',backfillStartDate:'2024-12-02',backfillEndDate:'2026-11-29',backfillDatesTotal:728,checkpoints:[]}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 const result=await syncExpandedHistory(env,now,async url=>{dates.push(new URL(url).searchParams.get('dates'));return Response.json({events:[]})});
 const data=JSON.parse(store.get('expanded-history:'+league));
 assert.equal(result.state,'completed');
 assert.deepEqual(dates,['20261129','20261130','20261201']);
 assert.equal(data.latestCollected,'2026-12-01');
 assert.equal(data.nextBackfillDate,'2026-11-28');
});

test('completed backfill stops requesting dates outside its persisted window',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index];
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:'2026-11-29T00:00:00.000Z',matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-19',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const result=await syncExpandedHistory(env,now,async()=>{throw Error('must not fetch')});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.skipReason,'historical-backfill-complete');
 assert.equal(status.state,'complete');
 assert.equal(status.backfillDatesRemaining,0);
});

test('failed collection retains its previous successful processing timestamp and response body',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),index=Math.floor(Math.floor(now/60000)/30)%expandedHistory.length,league=expandedHistory[index],lastSuccess='2026-11-25T00:00:00.000Z';
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:lastSuccess,matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-28'}));
 store.set('expanded-history-status:'+league,JSON.stringify({league,state:'collecting',lastSuccessfulProcessing:lastSuccess,consecutiveFailures:0}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const result=await syncExpandedHistory(env,now,async()=>new Response('provider rejected request',{status:400}));
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'failed');
 assert.match(status.failureReason,/HTTP 400: provider rejected request/);
 assert.equal(status.lastSuccessfulProcessing,lastSuccess);
 assert.equal(status.processedRecords,0);
 assert.equal(status.recoveryState,'retry-scheduled');
});
