import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PredictionLedger} from '../src/ledger.mjs';
import {recoverResults} from '../src/result-recovery.mjs';

const now=Date.parse('2026-12-05T12:00:00Z');
const kickoff=new Date(now-86400000).toISOString();
const prediction={league:'Premier League',providerId:'401875095',home:'Home FC',away:'Away FC',kickoff,status:'upcoming',verification:{passed:true},probs:[.6,.2,.2],recommendation:{team:'Home FC',winProbability:.6,qualifies:true},model:'venue-poisson-v1'};

function ledgerHarness(){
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
 ledger.record([prediction],now-2*86400000);
 return {db,ledger};
}

function scoreboard({status='STATUS_FULL_TIME',home='Home FC',away='Away FC',date=kickoff}={}){
 return {events:[{id:prediction.providerId,date,competitions:[{status:{type:{name:status,state:'post',completed:status==='STATUS_FULL_TIME'}},competitors:[{homeAway:'home',team:{displayName:home},score:'2'},{homeAway:'away',team:{displayName:away},score:'1'}]}]}]};
}

test('confirmed final is settled once across repeated recovery cycles',async()=>{
 const {db,ledger}=ledgerHarness();
 try{
  let requests=0;
  const fetcher=async()=>{requests++;const payload=scoreboard();payload.events.push(structuredClone(payload.events[0]));return Response.json(payload)};
  assert.equal((await recoverResults(ledger,now,fetcher)).settled,1);
  assert.equal((await recoverResults(ledger,now+3600000,fetcher)).settled,0);
  assert.equal(requests,1);
  assert.equal(ledger.report().settled,1);
  assert.equal(ledger.report().rows[0].result.source,'ESPN');
 }finally{db.close();}
});

test('identity mismatch never settles the prediction',async()=>{
 const {db,ledger}=ledgerHarness();
 try{
  const result=await recoverResults(ledger,now,async()=>Response.json(scoreboard({home:'Different FC'})));
  assert.equal(result.settled,0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.recoveryBacklog(now).quarantined,1);
  assert.equal(ledger.recoveryCandidates(now+900000).length,0);
 }finally{db.close();}
});

test('rescheduled fixture is classified and retained for later recovery',async()=>{
 const {db,ledger}=ledgerHarness();
 try{
  const moved=new Date(Date.parse(kickoff)+86400000).toISOString();
  const result=await recoverResults(ledger,now,async()=>Response.json(scoreboard({date:moved})));
  assert.equal(result.settled,0);
  assert.equal(ledger.report().pending,1);
  assert.equal(ledger.recoveryBacklog(now).rescheduled,1);
 }finally{db.close();}
});

test('conflicting duplicate finals are not settled',async()=>{
 const {db,ledger}=ledgerHarness();
 try{
  const conflicting=scoreboard();
  conflicting.events.push({...conflicting.events[0],competitions:[{...conflicting.events[0].competitions[0],competitors:[{homeAway:'home',team:{displayName:'Home FC'},score:'0'},{homeAway:'away',team:{displayName:'Away FC'},score:'1'}]}]});
  const result=await recoverResults(ledger,now,async()=>Response.json(conflicting));
  assert.equal(result.quarantined,1);
  assert.equal(ledger.recoveryBacklog(now).quarantined,1);
  assert.equal(result.settled,0);
  assert.equal(ledger.report().pending,1);
 }finally{db.close();}
});

test('cancelled and postponed fixtures are lifecycle states, not losses',async()=>{
 for(const [providerStatus,state] of [['STATUS_CANCELED','cancelled'],['STATUS_POSTPONED','postponed']]){
  const {db,ledger}=ledgerHarness();
  try{
   const result=await recoverResults(ledger,now,async()=>Response.json(scoreboard({status:providerStatus})));
   assert.equal(result.settled,0);
   assert.equal(result[state],1);
   assert.equal(ledger.recoveryBacklog(now)[state],1);
   assert.equal(ledger.report().settled,0);
  }finally{db.close();}
 }
});
