import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,settle} from '../src/ledger.mjs';
import {summarize} from '../src/ledger-analytics.mjs';
import {ledgerCSV} from '../src/ledger-page.mjs';
const now=Date.UTC(2026,10,30);
const m={league:'La Liga',providerId:'123',home:'A',away:'B',kickoff:new Date(now+60000).toISOString(),status:'upcoming',verification:{passed:true},probs:[.6,.2,.2],recommendation:{team:'A',winProbability:.6,qualifies:true},model:'venue-poisson-v1'};
test('snapshot requires verified future fixture',()=>{assert.ok(snapshot(m,now));assert.equal(snapshot(m,now+60000),null);assert.equal(snapshot({...m,verification:{passed:false}},now),null)});
test('settlement requires matching fresh ESPN regulation-final fixture',()=>{const p=snapshot(m,now),f={...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,1]};assert.equal(settle(p,f,now+120000).correct,true);assert.equal(settle(p,{...f,stale:true},now+120000),null);assert.equal(settle(p,{...f,providerId:'456'},now+120000),null);assert.equal(settle(p,{...f,provider:undefined},now+120000),null);assert.equal(settle(p,{...f,regulationFinal:false},now+120000),null)});
test('settlement rejects secondary-only, unsafe-score and invalid-probability results',()=>{const p=snapshot(m,now),f={...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,1]};assert.equal(settle(p,{...f,provider:'football-data.org'},now+120000),null);assert.equal(settle(p,{...f,score:[Number.MAX_SAFE_INTEGER+1,0]},now+120000),null);assert.equal(settle({...p,probs:[1,1,0]},f,now+120000),null)});
test('draw is incorrect for team winner recommendation',()=>{const r=settle(snapshot(m,now),{...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[1,1]},now+120000);assert.equal(r.correct,false);assert.equal(r.actual,1)});
test('empty analytics has no invented accuracy',()=>{assert.equal(summarize([]).winners.accuracy,null);assert.equal(summarize([]).brier,null)});
test('analytics excludes pending forecasts and reports observed calibration',()=>{const forecast=snapshot(m,now),result=settle(forecast,{...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[1,0]},now+120000);const r=summarize([{forecast,result},{forecast,result:null}]);assert.equal(r.settled,1);assert.equal(r.winners.accuracy,1);assert.equal(r.calibration[6].observed,1)});
test('CSV protects formula-like team names',()=>{const forecast=snapshot({...m,home:'=1+1'},now);assert.ok(ledgerCSV([{forecast,result:null}]).includes('"\'=1+1"'))});

test('ensemble is preserved and evaluated against identical result',()=>{const ensembleShadow={model:'ensemble-shadow-v1',mode:'shadow',probs:[.7,.2,.1],recommendation:{team:'A'}};const forecast=snapshot({...m,ensembleShadow},now);assert.deepEqual(forecast.ensembleShadow,ensembleShadow);const result=settle(forecast,{...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,0]},now+120000);const r=summarize([{forecast,result}]);assert.equal(r.ensembleComparison.paired,1);assert.ok(r.ensembleComparison.brierImprovement>0)});
test('invalid ensemble distribution is not recorded',()=>{assert.equal(snapshot({...m,ensembleShadow:{model:'ensemble-shadow-v1',mode:'shadow',probs:[.8,.8,.1]}},now).ensembleShadow,null)});

test('sample bands distinguish observed accuracy from confidence',()=>{const forecast=snapshot({...m,games:[5,6],recommendation:{team:'A',winProbability:.8}},now);const result=settle(forecast,{...m,status:'finished',provider:'ESPN',regulationFinal:true,score:[0,1]},now+120000);const r=summarize([{forecast,result}]).evidenceBands.limited;assert.equal(r.count,1);assert.equal(r.observed,0);assert.equal(r.gap,-.8);assert.equal(r.highConfidenceMisses,1)});
