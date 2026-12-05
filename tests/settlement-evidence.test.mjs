import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PredictionLedger} from '../src/ledger.mjs';
import {collectSecondaryRecoveryEvidence} from '../src/secondary-recovery-agent.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 const sql={exec(query,...args){
  const statement=db.prepare(query);
  if(/^\s*SELECT\b/i.test(query)){
   const rows=statement.all(...args);
   return {toArray:()=>rows,one:()=>rows[0]};
  }
  return {rowsWritten:Number(statement.run(...args).changes)};
 }};
 const ledger=new PredictionLedger(sql);
 const close=()=>db.close();
 return {ledger,sql,close};
}

function upcoming(kickoff='2026-12-01T12:00:00.000Z'){
 return {league:'Premier League',providerId:'12345',home:'A',away:'B',homeProviderTeamId:'10',awayProviderTeamId:'20',kickoff,status:'upcoming',verification:{passed:true},probs:[0.6,0.2,0.2],recommendation:{team:'A'},model:'test'};
}

test('duplicate conflicting finals quarantine the fixture before any settlement',()=>{
 const {ledger,close}=fixture();
 try{
  const now=Date.parse('2026-12-01T10:00:00Z'),match=upcoming();
  ledger.record([match],now);
  const results=[{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[1,0]},{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[0,1]}];
  assert.equal(ledger.reconcile(results,now+4*3600000),0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.recoveryBacklog(now+4*3600000).quarantined,1);
  assert.equal(ledger.performanceSummary(now+4*3600000).allTime.conflicting,1);
 }finally{close();}
});

test('provider team identity and unsafe scores cannot settle a forecast',()=>{
 const {ledger,close}=fixture();
 try{
  const now=Date.parse('2026-12-01T10:00:00Z'),match=upcoming();
  ledger.record([match],now);
  assert.equal(ledger.reconcile([{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,0],homeProviderTeamId:'99'}],now+4*3600000),0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.recoveryBacklog(now+4*3600000).quarantined,1);
 }finally{close();}
});

test('incomplete final scores stay pending for a later provider retry',()=>{
 const {ledger,close}=fixture();
 try{
  const now=Date.parse('2026-12-01T10:00:00Z'),match=upcoming();
  ledger.record([match],now);
  assert.equal(ledger.reconcile([{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[Number.MAX_SAFE_INTEGER+1,0]}],now+4*3600000),0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.evidenceSummary().quarantined,0);
 }finally{close();}
});

test('rescheduled kickoff stays unsettled and is scheduled for a fresh identity check',()=>{
 const {ledger,close}=fixture();
 try{
  const now=Date.parse('2026-12-01T16:00:00Z'),original=upcoming(new Date(now-4*3600000).toISOString());
  ledger.record([original],now-5*3600000);
  const rescheduled={...original,kickoff:new Date(now+2*86400000).toISOString(),status:'upcoming',provider:'ESPN'};
  assert.equal(ledger.reconcile([rescheduled],now),0);
  assert.equal(ledger.recoveryBacklog(now).rescheduled,1);
  assert.equal(ledger.evidenceSummary().quarantined,0);
  assert.equal(ledger.recoveryCandidates(now).length,0);
  assert.equal(ledger.recoveryCandidates(now+3600000).length,1);
 }finally{close();}
});

test('retries honor Retry-After, back off, and expose corrective actions',()=>{
 const {ledger,close}=fixture();
 try{
  const now=Date.parse('2026-12-01T10:00:00Z'),match=upcoming(new Date(now-4*3600000).toISOString());
  ledger.record([match],now-5*3600000);
  const retry=ledger.noteRecovery(JSON.stringify(['Premier League','12345']),now,'provider error: HTTP 429',{status:429,retryAfterMs:900000});
  assert.equal(retry.attempts,1);
  assert.equal(retry.nextRetryAt,now+900000);
  assert.equal(ledger.recoveryCandidates(now+899999).length,0);
  assert.equal(ledger.recoveryCandidates(now+900000).length,1);
  assert.equal(ledger.recoveryActionSummary(now).byAction['respect-provider-retry-after'].count,1);
  const again=ledger.noteRecovery(JSON.stringify(['Premier League','12345']),now+900000,'not found');
  assert.equal(again.attempts,2);
  assert.equal(again.nextRetryAt,now+900000+1800000);
 }finally{close();}
});

test('secondary, live, prediction and learning evidence share persistent fixture identity',async()=>{
 const {ledger,close}=fixture();
 try{
  const kickoff='2026-12-01T12:00:00.000Z',started=Date.parse('2026-12-01T10:00:00Z'),now=Date.parse('2026-12-01T16:00:00Z'),match=upcoming(kickoff);
  assert.equal(ledger.record([match],started),1);
  const values=new Map(),storage={get:async key=>values.get(key),put:async(key,value)=>values.set(key,value),transaction:async action=>action(storage)};
  const evidence=await collectSecondaryRecoveryEvidence(ledger,storage,{FOOTBALL_DATA_TOKEN:'test-only'},now,async url=>{
   assert.match(url,/dateFrom=2026-12-01/);
   return Response.json({matches:[{id:7654321,competition:{code:'PL'},homeTeam:{name:'A'},awayTeam:{name:'B'},utcDate:kickoff,status:'FINISHED',score:{duration:'REGULAR',fullTime:{home:2,away:1}}}]});
  });
  assert.equal(evidence.candidate,1);
  assert.equal(ledger.reconcile([{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,1]}],now),1);
  const summary=ledger.evidenceSummary();
  assert.equal(summary.bySource.prediction.records,1);
  assert.equal(summary.bySource['football-data.org'].finished,1);
  assert.equal(summary.bySource.ESPN.finished,1);
  assert.equal(ledger.recoveryActionSummary(now).verified,1);
  assert.equal(ledger.report().settled,1);
 }finally{close();}
});

test('independent source score conflicts quarantine and block primary settlement',async()=>{
 const {ledger,close}=fixture();
 try{
  const kickoff='2026-12-01T12:00:00.000Z',started=Date.parse('2026-12-01T10:00:00Z'),now=Date.parse('2026-12-01T16:00:00Z'),match=upcoming(kickoff);
  ledger.record([match],started);
  const values=new Map(),storage={get:async key=>values.get(key),put:async(key,value)=>values.set(key,value),transaction:async action=>action(storage)};
  const evidence=await collectSecondaryRecoveryEvidence(ledger,storage,{FOOTBALL_DATA_TOKEN:'test-only'},now,async()=>Response.json({matches:[{id:7654321,competition:{code:'PL'},homeTeam:{name:'A'},awayTeam:{name:'B'},utcDate:kickoff,status:'FINISHED',score:{duration:'REGULAR',fullTime:{home:2,away:1}}}]}));
  assert.equal(evidence.candidate,1);
  assert.equal(ledger.reconcile([{...match,status:'finished',provider:'ESPN',regulationFinal:true,score:[1,2]}],now),0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.recoveryBacklog(now).quarantined,1);
  assert.equal(ledger.evidenceSummary().quarantined,3);
 }finally{close();}
});

test('reused secondary match IDs quarantine both mapped primary fixtures',async()=>{
 const {ledger,close}=fixture();
 try{
  const kickoff='2026-12-01T12:00:00.000Z',started=Date.parse('2026-12-01T10:00:00Z'),now=Date.parse('2026-12-01T16:00:00Z'),match=upcoming(kickoff);
  ledger.record([match,{...match,providerId:'67890'}],started);
  const values=new Map(),storage={get:async key=>values.get(key),put:async(key,value)=>values.set(key,value),transaction:async action=>action(storage)};
  const result=await collectSecondaryRecoveryEvidence(ledger,storage,{FOOTBALL_DATA_TOKEN:'test-only'},now,async()=>Response.json({matches:[{id:7654321,competition:{code:'PL'},homeTeam:{name:'A'},awayTeam:{name:'B'},utcDate:kickoff,status:'FINISHED',score:{duration:'REGULAR',fullTime:{home:2,away:1}}}]}));
  assert.equal(result.candidate,1);
  assert.equal(result.conflict,1);
  assert.equal(ledger.recoveryBacklog(now).quarantined,2);
  assert.equal(ledger.recoveryCandidates(now).length,0);
 }finally{close();}
});
