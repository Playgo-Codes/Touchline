import test from 'node:test';
import assert from 'node:assert/strict';
import {backtest} from '../src/backtest.mjs';
const rows=Array.from({length:60},(_,i)=>({league:'Test',date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),home:'A',away:'B',homeGoals:2,awayGoals:1}));
test('walk-forward excludes current and future results',()=>{
 const original=backtest(rows);
 assert.equal(original.evaluated,20);
 assert.equal(original.skipped,40);
 assert.ok(original.predictions.every(p=>p.trainingThrough<p.date));
 assert.ok(original.predictions.every(p=>p.dixonColes?.trainingThrough<p.date&&p.eloShadow?.trainingThrough<p.date));
 assert.equal(original.models.dixonColes.sampleSize,20);
 assert.equal(original.models.elo.sampleSize,20);
 assert.equal(original.models.baseline.sampleSize,20);
 assert.equal(original.models.dixonColes.modelEnabled,false);
 assert.equal(original.competitionModels.Test.poisson.sampleSize,20);
 assert.ok(Number.isFinite(original.models.dixonColes.brier));
 assert.ok(Number.isFinite(original.models.elo.logLoss));
 assert.ok(Number.isFinite(original.models.elo.calibrationError));
 assert.ok(original.predictions.every(p=>Math.abs(p.dixonColes.probs.reduce((sum,value)=>sum+value,0)-1)<1e-8));
 const changed=rows.map((m,i)=>i>=40?{...m,homeGoals:0,awayGoals:5}:m);
 assert.deepEqual(backtest(changed).predictions[0].probs,original.predictions[0].probs);
 assert.deepEqual(backtest(changed).predictions[0].eloShadow.probs,original.predictions[0].eloShadow.probs);
});
test('same-day results and other leagues cannot enter training',()=>{
 const target={...rows[40],homeGoals:0,awayGoals:0};
 const sameDay={...target,home:'C',away:'D'};
 const result=backtest([...rows.slice(0,40),sameDay,target,...rows.map(m=>({...m,league:'Other'}))]);
 const p=result.predictions.find(p=>p.league==='Test');
 assert.equal(p.trainingMatches,40);
 assert.equal(p.actual,1);
});
test('duplicates removed and conflicting results rejected',()=>{
 assert.equal(backtest([...rows,rows[0]]).total,60);
 assert.throws(()=>backtest([...rows,{...rows[0],homeGoals:3}]),/Conflicting/);
});
test('empty and insufficient history return no predictions',()=>{
 assert.equal(backtest([]).evaluated,0);
 assert.equal(backtest(rows.slice(0,39)).skipped,39);
});
