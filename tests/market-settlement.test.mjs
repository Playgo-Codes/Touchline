import test from 'node:test';
import assert from 'node:assert/strict';
import {snapshot,settle,marketForecast,settleMarkets} from '../src/ledger.mjs';
const now=Date.parse('2026-12-01T00:00:00Z');
const fixture={league:'Test',providerId:'123',home:'A',away:'B',kickoff:new Date(now+3600000).toISOString(),status:'upcoming',verification:{passed:true},probs:[.3,.4,.3],btts:.6,over25:.4,recommendation:{team:'A'}};
test('draw and binary markets settle independently of team pick',()=>{
 const p=snapshot(fixture,now);
 const r=settle(p,{...fixture,status:'finished',provider:'ESPN',regulationFinal:true,score:[1,1]},now+7200000);
 assert.equal(r.correct,false);
 assert.equal(r.markets.oneXTwo.correct,true);
 assert.equal(r.markets.btts.correct,true);
 assert.equal(r.markets.over25.correct,true);
});
test('market probabilities remain visible for ties while qualification abstains',()=>{
 const m=marketForecast({home:'A',away:'B',probs:[.4,.2,.4],btts:.5});
 assert.equal(m.oneXTwo.pick,null);assert.equal(m.oneXTwo.probabilities.reduce((sum,value)=>sum+value,0),1);
 assert.equal(m.oneXTwo.teamSuggestion.pick,0);assert.equal(m.oneXTwo.teamSuggestion.team,'A');assert.equal(m.oneXTwo.teamSuggestion.qualified,false);
 assert.equal(m.btts.pick,null);assert.equal(m.btts.qualified,false);
 assert.equal(m.btts.probabilities.yes+m.btts.probabilities.no,1);assert.equal(m.over25,null);
});
test('BTTS and total-goal eligibility use their own evidence and confidence gates',()=>{
 const forecast=marketForecast({probs:[.6,.2,.2],btts:.55,over25:.65,verification:{passed:true},games:[4,5],recommendation:{qualifies:true}});
 assert.equal(forecast.oneXTwo.qualified,true);
 assert.equal(forecast.oneXTwo.probabilities.reduce((sum,value)=>sum+value,0),1);
 assert.equal(forecast.btts.qualified,false);
 assert.equal(forecast.over25.qualified,true);
 assert.equal(forecast.over25.probabilities.yes+forecast.over25.probabilities.no,1);
 const draw=marketForecast({probs:[.28,.44,.28],btts:.52,over25:.48,verification:{passed:true},games:[4,4],recommendation:{qualifies:false}});
 assert.equal(draw.oneXTwo.drawMostLikely,true);
 assert.equal(draw.oneXTwo.teamSuggestion.pick,0);
 assert.equal(draw.oneXTwo.qualified,false);
});
test('legacy records do not acquire retrospective market picks',()=>{
 const p=snapshot(fixture,now);delete p.markets;
 const r=settle(p,{...fixture,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,1]},now+7200000);
 assert.equal(Object.hasOwn(r,'markets'),false);
});
test('stale and non-regulation scores cannot settle',()=>{
 const p=snapshot(fixture,now),m={...fixture,status:'finished',provider:'ESPN',regulationFinal:true,score:[2,1]};
 assert.equal(settle(p,{...m,stale:true},now+7200000),null);
 assert.equal(settle(p,{...m,regulationFinal:false},now+7200000),null);
 assert.equal(snapshot(fixture,now+7200000),null);
});
test('three goals and clean sheet evaluate binary markets correctly',()=>{
 const r=settleMarkets(marketForecast({probs:[.6,.2,.2],btts:.6,over25:.6}),3,0);
 assert.equal(r.oneXTwo.correct,true);assert.equal(r.btts.correct,false);assert.equal(r.over25.correct,true);
});
