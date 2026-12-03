import test from 'node:test';
import assert from 'node:assert/strict';
import {expandedHistory,fetchCompetitionHistory,historicalScoreboardURL,syncExpandedHistory,expandedHistoryHealth,parseCompetitionHistory,historyLookbackDays,historyCollectionPolicy,nextLeagueSlot} from '../src/competition-history.mjs';
import {feedLeagues} from '../src/live.mjs';
import {scheduleCacheKey} from '../src/schedule-cache.mjs';

const leagueFor=now=>expandedHistory[Math.floor(Math.floor(now/300000)/4)%expandedHistory.length];

test('competition history preserves unknown venue evidence',()=>{
 const rows=parseCompetitionHistory({events:[{id:'1',date:'2026-11-29T00:00:00Z',season:{year:2026,slug:'league-phase'},competitions:[{status:{type:{name:'STATUS_FINAL',state:'post',completed:true}},competitors:[{homeAway:'home',team:{id:'10',displayName:'Home'},score:'1'},{homeAway:'away',team:{id:'20',displayName:'Away'},score:'0'}]}]}]},'UEFA Champions League',Date.parse('2026-12-01T00:00:00Z'));
 assert.equal(rows[0].neutralSite,null);
});

test('historical provider IDs deduplicate identical results and reject conflicts',()=>{
 const event={id:'1',date:'2026-11-29T00:00:00Z',season:{year:2026,slug:'league-phase'},competitions:[{status:{type:{name:'STATUS_FINAL',state:'post',completed:true}},competitors:[{homeAway:'home',team:{id:'10',displayName:'Home'},score:'1'},{homeAway:'away',team:{id:'20',displayName:'Away'},score:'0'}]}]};
 const now=Date.parse('2026-12-01T00:00:00Z');
 assert.equal(parseCompetitionHistory({events:[event,event]},'UEFA Champions League',now).length,1);
 const conflict={...event,competitions:[{...event.competitions[0],competitors:[event.competitions[0].competitors[0],{...event.competitions[0].competitors[1],score:'1'}]}]};
 assert.throws(()=>parseCompetitionHistory({events:[event,conflict]},'UEFA Champions League',now),/Conflicting historical result/);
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

test('provider 400 response body is recorded as an unavailable date without retrying',async()=>{
 let calls=0;
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261129',{sleep:async()=>{},fetcher:async()=>{calls++;return new Response('{"code":400,"message":"Failed to get events endpoint."}',{status:400})}});
 assert.equal(calls,1);
 assert.equal(result.state,'partial');
 assert.equal(result.dateResults[0].state,'unavailable');
 assert.match(result.dateResults[0].error,/HTTP 400: \{"code":400/);
});

test('retryable provider failures use bounded retries',async()=>{
 let calls=0;const delays=[];
 const result=await fetchCompetitionHistory('CAF Champions League','20261129','20261129',{sleep:async ms=>delays.push(ms),fetcher:async()=>{calls++;return calls===1?new Response('unavailable',{status:503}):Response.json({events:[]})}});
 assert.equal(result.state,'empty');
 assert.equal(calls,2);
 assert.deepEqual(delays,[500]);
});

test('collection records successful processing and next execution',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map();
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const league=leagueFor(now);
 const result=await syncExpandedHistory(env,now,async()=>Response.json({events:[]}));
 assert.equal(result.state,'completed');
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(status.state,'collecting');
 assert.equal(status.processedRecords,0);
 assert.ok(Date.parse(status.nextScheduledAt)>now);
});

test('provider freshness uses seconds against the scheduled collection interval',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),lastSuccessfulProcessing=new Date(now-300000).toISOString();
 const env={LIVE_CACHE:{get:async key=>key==='expanded-history-status:FA Cup'?{lastSuccessfulProcessing}:null}};
 const status=(await expandedHistoryHealth(env,now)).find(row=>row.league==='FA Cup');
 assert.equal(status.freshness.expectedIntervalSeconds,expandedHistory.length*4*300);
 assert.equal(status.freshness.state,'healthy');
});

test('fresh legacy history initializes its persistent backfill queue',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league=leagueFor(now);
 store.set('expanded-history:'+league,JSON.stringify({league,source:'ESPN',retrievedAt:new Date(now-60000).toISOString(),matches:[{league,providerId:'legacy-1',date:'2026-11-29',home:'Home',away:'Away',homeGoals:1,awayGoals:0}],latestCollected:'2026-11-29'}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 let calls=0;
 const result=await syncExpandedHistory(env,now,async()=>{calls++;return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league)),data=JSON.parse(store.get('expanded-history:'+league));
 assert.equal(result.state,'completed');
 assert.equal(calls,3);
 assert.ok(status.backfillDatesTotal>0);
 assert.equal(status.backfillDatesProcessed,3);
 assert.equal(status.backfillDatesRemaining,status.backfillDatesTotal-3);
 assert.equal(status.requestBudget,3);
 assert.deepEqual(data.matches[0].provenance,{provider:'ESPN',url:historicalScoreboardURL(league,'20261129','20261129'),recordId:'legacy-1',retrievedAt:new Date(now-60000).toISOString()});
});

test('historical queue checkpoints bounded date windows and counts empty dates as scanned',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league=leagueFor(now);
 const old={league,retrievedAt:'2026-11-28T00:00:00.000Z',matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-28',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10,checkpoints:[]};
 store.set('expanded-history:'+league,JSON.stringify(old));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 let calls=0;const result=await syncExpandedHistory(env,now,async()=>{calls++;return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'completed');
 assert.equal(calls,1);
 assert.equal(status.lastWindow.dates,1);
 assert.equal(status.processedRecords,0);
 assert.equal(status.backfillDatesProcessed,2);
 assert.equal(status.backfillDatesRemaining,8);
 assert.equal(status.nextBackfillDate,'2026-11-27');
 assert.equal(status.backfillComplete,false);
 assert.equal(historyLookbackDays['Africa Cup of Nations'],1825);
});

test('recent collection catches up missed dates in a bounded window',async()=>{
 const now=Date.parse('2026-12-02T00:00:00Z'),store=new Map(),league=leagueFor(now);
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
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league=leagueFor(now);
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:'2026-11-29T00:00:00.000Z',matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-19',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const result=await syncExpandedHistory(env,now,async()=>{throw Error('must not fetch')});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.skipReason,'historical-backfill-complete');
 assert.equal(status.state,'scanned');
 assert.equal(status.backfillDatesRemaining,0);
});

test('failed collection retains its previous successful processing timestamp and response body',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league=leagueFor(now),lastSuccess='2026-11-25T00:00:00.000Z';
 store.set('expanded-history:'+league,JSON.stringify({league,retrievedAt:lastSuccess,matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-28'}));
 store.set('expanded-history-status:'+league,JSON.stringify({league,state:'collecting',lastSuccessfulProcessing:lastSuccess,consecutiveFailures:0}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const result=await syncExpandedHistory(env,now,async()=>new Response('provider rejected request',{status:400}));
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'degraded');
 assert.match(status.failureReason,/HTTP 400: provider rejected request/);
 assert.equal(status.lastSuccessfulProcessing,lastSuccess);
 assert.equal(status.processedRecords,0);
 assert.equal(status.recoveryState,'retry-scheduled');
});

test('historical collection bounds parallel requests and exposes retry-after dates',async()=>{
 assert.equal(historyCollectionPolicy.maxConcurrentRequests,3);
 const active={count:0,max:0};
 await fetchCompetitionHistory('UEFA Champions League','20261101','20261107',{now:Date.parse('2026-11-10T00:00:00Z'),fetcher:async()=>{active.count++;active.max=Math.max(active.max,active.count);await new Promise(resolve=>setTimeout(resolve,5));active.count--;return Response.json({events:[]})}});
 assert.equal(active.max,3);
 let calls=0;
 const limited=await fetchCompetitionHistory('Saudi Pro League','20261101','20261101',{fetcher:async()=>{calls++;return new Response('slow down',{status:429,headers:{'Retry-After':'120'}})}});
 assert.equal(calls,1);
 assert.equal(limited.dateResults[0].state,'rate-limited');
 assert.equal(limited.dateResults[0].retryAfterMs,120000);
});

test('successful dates checkpoint independently when a neighboring provider date fails',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league=leagueFor(now);
 const old={league,matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-25',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10};
 store.set('expanded-history:'+league,JSON.stringify(old));
 store.set(scheduleCacheKey,JSON.stringify({analysedAt:new Date(now).toISOString(),matches:[{league,status:'upcoming',kickoff:new Date(now+3600000).toISOString(),analysisPending:true}]}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 const result=await syncExpandedHistory(env,now,async url=>{const date=new URL(url).searchParams.get('dates');dates.push(date);return date==='20261124'?new Response('provider unavailable',{status:400}):Response.json({events:[]})});
 const data=JSON.parse(store.get('expanded-history:'+league)),status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(result.state,'degraded');
 assert.deepEqual(dates,['20261124','20261125']);
 assert.equal(data.dateCoverage['2026-11-24'].state,'unavailable');
 assert.equal(data.dateCoverage['2026-11-25'].state,'empty');
 assert.equal(status.lastSuccessfulProcessing,new Date(now).toISOString());
 assert.ok(status.retryAt);
});

test('upcoming evidence gaps prioritize the competition and adapt its request budget',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league='CAF Champions League';
 store.set(scheduleCacheKey,JSON.stringify({analysedAt:new Date(now).toISOString(),matches:[{league,status:'upcoming',kickoff:new Date(now+3600000).toISOString(),analysisPending:true}]}));
 store.set('expanded-history:'+league,JSON.stringify({league,matches:[],latestCollected:'2026-11-29',nextBackfillDate:'2026-11-28',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-29',backfillDatesTotal:10}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 await syncExpandedHistory(env,now,async url=>{dates.push(new URL(url).searchParams.get('dates'));return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(dates.length,2);
 assert.equal(status.pendingUpcomingFixtures,1);
 assert.equal(status.requestBudget,2);
 assert.equal(status.prioritySnapshotState,'ready');
});

 test('every feed league joins the ESPN expanded history collector',()=>{
 for(const [league] of feedLeagues)assert.ok(expandedHistory.includes(league),league+' must be collected');
 for(const league of expandedHistory){
  assert.equal(historyLookbackDays[league],league==='Africa Cup of Nations'?1825:league.startsWith('CAF')?1095:730,league+' needs a lookback');
  assert.doesNotThrow(()=>historicalScoreboardURL(league,'20261129','20261129'),league+' needs an ESPN scoreboard URL');
 }
 assert.equal(historicalScoreboardURL('Premier League','20261129','20261129'),'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard?dates=20261129&limit=500');
});

test('every league is scheduled within one rotation even with active priorities',()=>{
 const priorities=['UEFA Champions League','UEFA Europa League','FA Cup','CAF Champions League'];
 const now=Date.UTC(2026,11,3);
 for(const league of expandedHistory){
  const next=Date.parse(nextLeagueSlot(league,now,priorities));
  assert.ok(Number.isFinite(next)&&next>now,league+' needs a next slot');
  assert.ok(next-now<=(expandedHistory.length*4+priorities.length*4)*300000,league+' must be scheduled within one background rotation');
 }
});

test('fresh competitions use the full bounded request budget for initial backfill',async()=>{
 const now=Date.parse('2026-12-02T00:00:00Z'),store=new Map(),league=leagueFor(now);
 store.set('expanded-history:'+league,JSON.stringify({league,matches:[],latestCollected:'2026-12-01',backfillStartDate:'2024-12-02',backfillEndDate:'2026-11-30',backfillDatesTotal:729,backfillDatesRemaining:728}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 const result=await syncExpandedHistory(env,now,async url=>{dates.push(new URL(url).searchParams.get('dates'));return Response.json({events:[]})});
 assert.equal(result.state,'completed');
 assert.deepEqual(dates.sort(),['20261128','20261129','20261130']);
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(status.requestBudget,3);
});

test('near-complete competitions keep their ordinary request budget',async()=>{
 const now=Date.parse('2026-12-02T00:00:00Z'),store=new Map(),league=leagueFor(now);
 store.set('expanded-history:'+league,JSON.stringify({league,matches:[],latestCollected:'2026-12-01',nextBackfillDate:'2026-11-28',backfillStartDate:'2026-11-01',backfillEndDate:'2026-11-30',backfillDatesTotal:30,backfillDatesRemaining:2}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 await syncExpandedHistory(env,now,async url=>{dates.push(new URL(url).searchParams.get('dates'));return Response.json({events:[]})});
 const status=JSON.parse(store.get('expanded-history-status:'+league));
 assert.equal(status.requestBudget,1);
});

test('sparse UEFA calendar requests only due dates within the budget',async()=>{
 const now=Date.parse('2026-11-30T00:00:00Z'),store=new Map(),league='UEFA Champions League';
 store.set(scheduleCacheKey,JSON.stringify({analysedAt:new Date(now).toISOString(),matches:[{league,status:'upcoming',kickoff:new Date(now+3600000).toISOString(),analysisPending:true}]}));
 store.set('expanded-history:'+league,JSON.stringify({league,matches:[],latestCollected:'2026-11-25',nextBackfillDate:'2026-11-24',backfillStartDate:'2026-11-20',backfillEndDate:'2026-11-24',calendars:{2026:{type:'day',whitelist:true,exactDates:['2026-11-26','2026-11-29'],checkedAt:new Date(now).toISOString()}}}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null,put:async(key,value)=>store.set(key,value)}};
 const dates=[];
 const result=await syncExpandedHistory(env,now,async url=>{dates.push(new URL(url).searchParams.get('dates'));return Response.json({events:[]})});
 assert.equal(result.state,'completed');
 assert.deepEqual(dates.sort(),['20261126','20261129']);
 assert.equal(result.requestCount,2);
 const data=JSON.parse(store.get('expanded-history:'+league));
 assert.equal(data.dateCoverage['2026-11-27'].state,'calendar-skip');
 assert.equal(data.dateCoverage['2026-11-28'].state,'calendar-skip');
 });
