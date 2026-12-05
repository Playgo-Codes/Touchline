import test from 'node:test';
import assert from 'node:assert/strict';
import {secondaryFinalEvidence} from '../src/secondary-fixtures.mjs';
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
