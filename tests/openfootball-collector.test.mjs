import test from 'node:test';
import assert from 'node:assert/strict';
import {syncOpenFootballImports} from '../src/openfootball-collector.mjs';
import {openFootballImportSources} from '../src/openfootball-collector.mjs';

const now=Date.parse('2026-01-01T00:01:00Z');
const source=openFootballImportSources[0];
const body='= UEFA Champions League 2025/26\n▪ League phase\nTue Sep 16 2025\nAthletic Club (ESP) v Arsenal FC (ENG) 0-2\n';
const payload={events:[{id:'757653',date:'2025-09-16T19:00:00Z',season:{year:2025},competitions:[{status:{type:{name:'STATUS_FINAL',state:'post',completed:true}},competitors:[{homeAway:'home',team:{id:'93',displayName:'Athletic Club'},score:'0'},{homeAway:'away',team:{id:'359',displayName:'Arsenal'},score:'2'}]}]}]};
function setup(initialHistory,scoreboardPayload=payload){
 const stored=new Map(),kv=new Map();
 if(initialHistory)kv.set('expanded-history:'+source.league,initialHistory);
 const storage={get:async key=>stored.get(key),put:async(key,value)=>stored.set(key,value)};
 const env={LIVE_CACHE:{get:async(key,type)=>{const value=kv.get(key);return type==='json'&&typeof value==='string'?JSON.parse(value):value||null},put:async(key,value)=>kv.set(key,value)}};
 let sourceRequests=0,scoreboardRequests=0;
 const fetcher=async url=>{
  if(String(url)===source.source){sourceRequests++;return new Response(body,{status:200});}
  if(String(url).includes('scoreboard?dates=20250916')){scoreboardRequests++;return new Response(JSON.stringify(scoreboardPayload),{status:200,headers:{'Content-Type':'application/json'}});}
  throw Error('Unexpected request URL');
 };
 return {storage,env,fetcher,kv,get requests(){return {sourceRequests,scoreboardRequests}}};
}

test('scheduled import persists source checkpoint, respects cadence, and merges only ESPN-matched results',async()=>{
 const existing={league:source.league,source:'ESPN',matches:[{providerId:'older',date:'2025-01-01',home:'Old home',away:'Old away',homeGoals:1,awayGoals:0}],dateCoverage:{'2025-01-01':{state:'collected'}}};
 const harness=setup(existing);
 const prepared=await syncOpenFootballImports(harness.env,harness.storage,now,harness.fetcher);
 assert.equal(prepared.sourceMatches,1);
 assert.equal(prepared.importedMatches,0);
 assert.equal(harness.requests.sourceRequests,1);
 assert.equal(harness.requests.scoreboardRequests,0);
 for(const other of openFootballImportSources.slice(1))await harness.storage.put('openfootball-import:v1:'+other.league+':'+other.season,{status:'complete',nextAttemptAt:now+86400000});
 const early=await syncOpenFootballImports(harness.env,harness.storage,now+60000,harness.fetcher);
 assert.equal(early.state,'skipped');
 assert.equal(harness.requests.scoreboardRequests,0);
 const imported=await syncOpenFootballImports(harness.env,harness.storage,now+5*60*1000,harness.fetcher);
 assert.equal(imported.importedMatches,1);
 assert.equal(imported.verifiedMatches,1);
 assert.equal(imported.datesProcessed,1);
 const cached=JSON.parse(harness.kv.get('expanded-history:'+source.league));
 assert.equal(cached.matches.length,2);
 assert.equal(cached.matches[1].corroboration.recordId,'757653');
 assert.equal(cached.matches[1].teamIdentity.home.providerTeamId,'93');
 assert.deepEqual(cached.dateCoverage,existing.dateCoverage);
});

test('an existing provider event is counted as a duplicate and never overwritten',async()=>{
 const existingRow={providerId:'757653',date:'2025-09-16',home:'Athletic Club',away:'Arsenal',homeGoals:0,awayGoals:2,provenance:{provider:'ESPN',recordId:'757653'}};
 const harness=setup({league:source.league,matches:[existingRow],dateCoverage:{}});
 await syncOpenFootballImports(harness.env,harness.storage,now,harness.fetcher);
 const result=await syncOpenFootballImports(harness.env,harness.storage,now+5*60*1000,harness.fetcher);
 assert.equal(result.importedMatches,0);
 assert.equal(result.duplicates,1);
 const value=harness.kv.get('expanded-history:'+source.league),cached=typeof value==='string'?JSON.parse(value):value;
 assert.deepEqual(cached.matches,[existingRow]);
});

test('alternative-source work yields the primary ESPN collection slot',async()=>{
 const harness=setup();
 const result=await syncOpenFootballImports(harness.env,harness.storage,Date.parse('2026-01-01T00:05:00Z'),harness.fetcher);
 assert.equal(result.state,'skipped');
 assert.match(result.skipReason,/slot reserved/);
 assert.equal(harness.requests.sourceRequests,0);
});

test('empty ESPN results remain unverified and are never imported or declared absent',async()=>{
 const harness=setup(null,{events:[]});
 await syncOpenFootballImports(harness.env,harness.storage,now,harness.fetcher);
 let result=await syncOpenFootballImports(harness.env,harness.storage,now+5*60*1000,harness.fetcher);
 for(let i=0;i<3;i++){
  assert.equal(result.state,'degraded');
  assert.equal(result.datesProcessed,0);
  result=await syncOpenFootballImports(harness.env,harness.storage,Date.parse(result.nextScheduledAt),harness.fetcher);
 }
 assert.equal(result.importedMatches,0);
 assert.equal(result.unverifiedDates,1);
 assert.equal(result.quarantined,1);
 const checkpoint=await harness.storage.get('openfootball-import:v1:'+source.league+':'+source.season);
 assert.equal(checkpoint.quarantine[0].reason,'no-matching-provider-event');
 assert.equal(harness.kv.has('expanded-history:'+source.league),false);
});

test('historical cache size limit preserves existing history and quarantines additions',async()=>{
 const existing={league:source.league,matches:[],dateCoverage:{},retainedMetadata:'x'.repeat(10*1024*1024)};
 const harness=setup(existing);
 await syncOpenFootballImports(harness.env,harness.storage,now,harness.fetcher);
 const result=await syncOpenFootballImports(harness.env,harness.storage,now+5*60*1000,harness.fetcher);
 assert.equal(result.importedMatches,0);
 assert.equal(result.quarantined,1);
 assert.strictEqual(harness.kv.get('expanded-history:'+source.league),existing);
 const checkpoint=await harness.storage.get('openfootball-import:v1:'+source.league+':'+source.season);
 assert.equal(checkpoint.quarantine[0].reason,'historical-cache-byte-limit');
});

 test('a cooling source does not block another due source',async()=>{
 const harness=setup();
 await syncOpenFootballImports(harness.env,harness.storage,now,harness.fetcher);
 const other=openFootballImportSources[1];
 const calls=[];
 const result=await syncOpenFootballImports(harness.env,harness.storage,now+60000,async url=>{calls.push(String(url));return new Response('',{status:404});});
 assert.deepEqual(calls,[other.source]);
 assert.equal(result.season,other.season);
 assert.equal(result.state,'degraded');
 const checkpoint=await harness.storage.get('openfootball-import:v1:'+source.league+':'+source.season);
 assert.equal(checkpoint.status,'prepared');
 assert.equal(checkpoint.nextOffset,0);
 assert.equal(checkpoint.nextAttemptAt,now+300000);
 });
