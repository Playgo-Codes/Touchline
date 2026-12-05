import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {PredictionLedger} from '../src/ledger.mjs';

const pool=Array.from({length:24},(_,i)=>({date:new Date(Date.UTC(2024,7,i+1)).toISOString().slice(0,10),home:i%3===0?'A':i%3===1?'B':'C',away:i%3===0?'B':i%3===1?'C':'A',homeGoals:i%3,awayGoals:(i+1)%3}));

function makeLedger(){
  const db=new DatabaseSync(':memory:');
  const sql={exec(q,...args){const stmt=db.prepare(q);if(/^SELECT/i.test(q)){const rows=stmt.all(...args);return {toArray:()=>rows,one:()=>rows[0]}}return {rowsWritten:Number(stmt.run(...args).changes)}}};
  return {ledger:new PredictionLedger(sql),db};
}

test('recordRetroactive records a finished match, settles it, flags retroactive',()=>{
  const {ledger,db}=makeLedger();
  try{
    const kickoff='2024-12-31T15:00:00Z';
    const finished={league:'Premier League',providerId:'777',home:'A',away:'C',kickoff,status:'finished',score:[2,0],provider:'ESPN',regulationFinal:true};
    assert.equal(ledger.recordRetroactive([finished],pool,Date.parse(kickoff)+3600000),1);
    const rep=ledger.report();
    assert.equal(rep.settled,1);
    assert.equal(rep.rows[0].forecast.retroactive,true);
    assert.equal(rep.rows[0].result.actual,0);
    assert.equal(rep.rows[0].result.verification,'single-source-retroactive');
  }finally{db.close()}
});

test('recordRetroactive does not duplicate an already-recorded match',()=>{
  const {ledger,db}=makeLedger();
  try{
    const finished={league:'Premier League',providerId:'778',home:'A',away:'C',kickoff:'2024-12-31T15:00:00Z',status:'finished',score:[1,1],provider:'ESPN',regulationFinal:true};
    assert.equal(ledger.recordRetroactive([finished],pool,Date.now()),1);
    assert.equal(ledger.recordRetroactive([finished],pool,Date.now()),0);
  }finally{db.close()}
});

test('retroactive records are excluded from live analytics and performanceSummary',()=>{
  const {ledger,db}=makeLedger();
  try{
    const kickoff='2024-12-31T15:00:00Z';
    const finished={league:'Premier League',providerId:'779',home:'A',away:'C',kickoff,status:'finished',score:[2,0],provider:'ESPN',regulationFinal:true};
    ledger.recordRetroactive([finished],pool,Date.parse(kickoff)+3600000);
    assert.equal(ledger.analytics().settled,0,'retroactive excluded from analytics settled');
    const ps=ledger.performanceSummary(Date.parse(kickoff)+3600000);
    assert.equal(ps.allTime.won+ps.allTime.lost+ps.allTime.pending,0,'retroactive excluded from performanceSummary allTime');
  }finally{db.close()}
});

test('recordRetroactive skips matches with insufficient evidence (no fabrication)',()=>{
  const {ledger,db}=makeLedger();
  try{
    const finished={league:'Premier League',providerId:'780',home:'A',away:'C',kickoff:'2024-12-31T15:00:00Z',status:'finished',score:[0,0],provider:'ESPN',regulationFinal:true};
    assert.equal(ledger.recordRetroactive([finished],pool.slice(0,5),Date.now()),0,'no record when pool too small');
  }finally{db.close()}
});

test('NO LEAKAGE: retroactive forecast does not depend on the score field',()=>{
  const {ledger,db}=makeLedger();
  try{
    const kickoff='2024-12-31T15:00:00Z',now=Date.parse(kickoff)+3600000;
    const base={league:'Premier League',providerId:'781',home:'A',away:'C',kickoff,status:'finished',provider:'ESPN',regulationFinal:true};
    ledger.recordRetroactive([{...base,score:[3,0]}],pool,now);
    const f1=ledger.report().rows[0].forecast;
    // reset and record same match with a DIFFERENT score -> forecast probs must be identical (no leakage)
    const {ledger:l2,db:d2}=makeLedger();
    l2.recordRetroactive([{...base,score:[0,5]}],pool,now);
    const f2=l2.report().rows[0].forecast;
    d2.close();
    assert.deepEqual(f1.probs,f2.probs,'forecast probabilities must not depend on the actual score');
    assert.deepEqual(f1.games,f2.games);
  }finally{db.close()}
});
