import test from 'node:test';
import assert from 'node:assert/strict';
import {parseLive} from '../src/live.mjs';
import {recoverResults} from '../src/result-recovery.mjs';
import {parseCompetitionHistory} from '../src/competition-history.mjs';
const kickoff='2026-11-30T17:30:00.000Z';
const now=Date.parse('2026-12-01T12:00:00Z');
const payload={events:[{id:'401875095',date:kickoff,competitions:[{status:{type:{name:'STATUS_FULL_TIME',state:'post',completed:true,description:'Full Time'}},competitors:[{homeAway:'home',team:{displayName:'Lecce'},score:'1'},{homeAway:'away',team:{displayName:'Atalanta'},score:'2'}]}]}]};
test('ESPN full-time status produces a regulation final',()=>{
 const [m]=parseLive(payload,'Serie A');
 assert.equal(m.status,'finished');assert.equal(m.regulationFinal,true);assert.deepEqual(m.score,[1,2]);
});
test('full-time status reaches historical learning parser',()=>{
 const rows=parseCompetitionHistory(payload,'CAF Champions League',now);
 assert.equal(rows.length,1);assert.equal(rows[0].awayGoals,2);
});
test('recovery forwards full-time result to ledger using a date window',async()=>{
 const notes=[];const ledger={recoveryCandidates:()=>[{id:'p',league:'Serie A',providerId:'401875095',home:'Lecce',away:'Atalanta',kickoff}],reconcile:(games)=>{assert.equal(games[0].status,'finished');assert.deepEqual(games[0].score,[1,2]);return 1},noteRecovery:(...args)=>notes.push(args)};
 const result=await recoverResults(ledger,now,async url=>{assert.equal(new URL(url).searchParams.get('dates'),'20261129-20261201');return Response.json(payload)});
 assert.equal(result.settled,1);assert.equal(result.verified,1);assert.equal(notes[0][2],'settled-verified');
});
