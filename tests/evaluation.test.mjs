import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateBacktest} from '../src/evaluation.mjs';
const row={league:'Test',home:'A',away:'B',actual:0,probs:[.6,.2,.2],baseline:[.4,.3,.3],recommendation:{team:'A',qualifies:true,winProbability:.6},btts:.7,actualBTTS:true,exactScore:'2-1',actualScore:'2-1'};
const report=predictions=>({predictions,total:predictions.length,evaluated:predictions.length,skipped:0});
test('known evaluation metrics',()=>{const s=evaluateBacktest(report([row])).overall;assert.equal(s.model.accuracy,1);assert.ok(Math.abs(s.model.brier-.24)<1e-12);assert.ok(Math.abs(s.model.logLoss+Math.log(.6))<1e-12);assert.ok(s.logLossImprovement>0);assert.equal(s.qualified.accuracy,1);assert.equal(s.exactScoreAccuracy,1);assert.equal(s.bttsAccuracy,1)});
test('below threshold and league breakdown',()=>{const r={...row,league:'Other',actual:1,probs:[.4,.35,.25],recommendation:{team:'A',qualifies:false,winProbability:.4}};const s=evaluateBacktest(report([row,r]));assert.equal(s.overall.model.accuracy,.5);assert.equal(s.overall.belowThreshold.accuracy,0);assert.equal(s.leagues.length,2)});
test('empty samples are unavailable not zero accuracy',()=>{const s=evaluateBacktest(report([]));assert.equal(s.coverage,null);assert.equal(s.overall.model.accuracy,null);assert.equal(s.overall.qualified.accuracy,null)});
test('invalid probabilities rejected',()=>assert.throws(()=>evaluateBacktest(report([{...row,probs:[.8,.8,.1]}])),/Invalid prediction/));
