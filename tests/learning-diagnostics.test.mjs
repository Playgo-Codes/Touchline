import test from 'node:test';
import assert from 'node:assert/strict';
import {summarize} from '../src/ledger-analytics.mjs';
const row=(correct,actual)=>({forecast:{league:'La Liga',model:'v1',recommendation:{team:'A',winProbability:.6,qualifies:true}},result:{correct,actual,brier:.5,logLoss:1,verification:'single-source'}});
test('empty sample does not imply zero accuracy',()=>{const d=summarize([]).diagnostics;assert.equal(d.observedAccuracy,null);assert.equal(d.accuracyInterval95,null);assert.equal(d.readyForReview,false)});
test('diagnostics distinguish draw and opposing-team failures',()=>{const d=summarize([row(true,0),row(false,1),row(false,2)]).diagnostics;assert.equal(d.drawFailures,1);assert.equal(d.opposingTeamFailures,1);assert.equal(d.independentlyVerified,0);assert.equal(d.observedAccuracy,1/3);assert.ok(d.calibrationGap<0);assert.equal(d.automaticModelChanges,false)});
test('review threshold does not enable automatic changes',()=>{const d=summarize(Array.from({length:100},()=>row(true,0))).diagnostics;assert.equal(d.readyForReview,true);assert.equal(d.automaticModelChanges,false);assert.ok(d.accuracyInterval95[0]>.9)});
