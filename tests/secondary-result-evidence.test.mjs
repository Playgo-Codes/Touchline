import test from 'node:test';
import assert from 'node:assert/strict';
import {secondaryFinalEvidence,fetchSecondaryFinalRows,createSecondaryResultLookup} from '../src/secondary-fixtures.mjs';
const now=Date.parse('2026-12-05T20:00:00Z');
const match={league:'Premier League',home:'Example Home',away:'Example Away',kickoff:'2026-12-05T15:00:00Z'};
const row={id:123,competition:{code:'PL'},homeTeam:{name:match.home},awayTeam:{name:match.away},utcDate:match.kickoff,status:'FINISHED',score:{duration:'REGULAR',fullTime:{home:2,away:1}}};
test('unique exact regulation final yields evidence only',()=>{
 const e=secondaryFinalEvidence(match,[row],now);
 assert.equal(e.state,'candidate');assert.equal(e.secondaryId,'123');assert.deepEqual(e.score,[2,1]);assert.equal(e.providerId,undefined);
});
test('duplicate or conflicting rows fail closed',()=>{
 assert.equal(secondaryFinalEvidence(match,[row,row],now).state,'ambiguous');
});
test('reject non-regulation, invalid score, wrong identity and kickoff',()=>{
 for(const r of [{...row,score:{...row.score,duration:'PENALTY_SHOOTOUT'}},{...row,score:{...row.score,fullTime:{home:null,away:1}}},{...row,status:'IN_PLAY'},{...row,id:null},{...row,utcDate:'2026-12-05T16:00:00Z'},{...row,homeTeam:{name:'Other'}}])assert.notEqual(secondaryFinalEvidence(match,[r],now).state,'candidate');
 assert.equal(secondaryFinalEvidence(match,[row],Date.parse(match.kickoff)).state,'unavailable');
});

test('secondary retrieval validates configuration and date before network access',async()=>{
 const fail=()=>{throw Error('unexpected request');};
 assert.equal((await fetchSecondaryFinalRows({},'2026-12-05',fail)).state,'unconfigured');
 assert.equal((await fetchSecondaryFinalRows({FOOTBALL_DATA_TOKEN:'test'},'2026-02-30',fail)).state,'invalid-date');
});
test('secondary retrieval uses one bounded date request and handles failures',async()=>{
 const env={FOOTBALL_DATA_TOKEN:'test'};let calls=0;
 const result=await fetchSecondaryFinalRows(env,'2026-12-05',async(url,opts)=>{calls++;assert.equal(url,'https://api.football-data.org/v4/matches?dateFrom=2026-12-05&dateTo=2026-12-05');assert.equal(opts.headers['X-Auth-Token'],'test');assert.ok(opts.signal);return new Response(JSON.stringify({matches:[row]}));});
 assert.equal(calls,1);assert.equal(result.state,'ready');assert.deepEqual(result.rows,[row]);
 assert.equal((await fetchSecondaryFinalRows(env,'2026-12-05',async()=>new Response('',{status:429}))).httpStatus,429);
 assert.equal((await fetchSecondaryFinalRows(env,'2026-12-05',async()=>new Response('{}'))).state,'invalid-response');
 assert.equal((await fetchSecondaryFinalRows(env,'2026-12-05',async()=>{throw Error('offline');})).state,'request-failed');
});

test('secondary lookup shares concurrent date requests and enforces budget',async()=>{
 let calls=0;
 const lookup=createSecondaryResultLookup({FOOTBALL_DATA_TOKEN:'test'},async()=>{calls++;return new Response(JSON.stringify({matches:[row]}));},{maxRequests:1});
 const results=await Promise.all([lookup.lookup(match,now),lookup.lookup(match,now)]);
 assert.deepEqual(results.map(r=>r.state),['candidate','candidate']);
 assert.equal(calls,1);assert.equal(lookup.requestCount,1);
 assert.equal((await lookup.lookup({...match,kickoff:'2026-12-04T15:00:00Z'},now)).state,'deferred');
 assert.equal((await lookup.lookup({...match,league:'Unknown'},now)).state,'unsupported');
 assert.equal(calls,1);
});
