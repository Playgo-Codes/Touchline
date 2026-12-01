import test from 'node:test';import assert from 'node:assert/strict';import {mergeLive} from '../src/live.mjs';import {readSnapshot} from '../src/schedule-cache.mjs';
import {attachForecast} from '../src/predictions.mjs';
const now=Date.UTC(2026,10,30),kickoff=new Date(now+86400000).toISOString();
const m={league:'La Liga',home:'A',away:'B',providerId:'123',kickoff,status:'upcoming',model:'venue-poisson-v1',verification:{passed:true},historyDate:new Date(now-1000).toISOString()};
test('rescheduled fixture invalidates forecast',()=>{const r=mergeLive([m],{games:[{...m,kickoff:new Date(now+90000000).toISOString()}]});assert.equal(r[0].verification.passed,false);assert.equal(r[0].analysisPending,true)});
test('different provider identity cannot inherit forecast',()=>{const r=mergeLive([m],{games:[{...m,providerId:'456'}]});assert.equal(r[0].verification.passed,false)});
test('cup shadow is invalidated when fixture kickoff changes',()=>{const r=mergeLive([{...m,model:undefined,competitionShadow:{mode:'shadow'}}],{games:[{...m,kickoff:new Date(now+90000000).toISOString()}]});assert.equal(r[0].competitionShadow,null);assert.equal(r[0].analysisPending,true)});
test('invalid historical timestamp fails closed',()=>{for(const historyDate of [null,'bad',new Date(now+1000).toISOString()])assert.equal(readSnapshot({analysedAt:new Date(now).toISOString(),matches:[{...m,historyDate}]},now).matches[0].verification.passed,false)});
test('draw-most-likely forecasts disclose the draw in the displayed pick',()=>{
 const rows=Array.from({length:40},(_,i)=>({league:'La Liga',date:new Date(now-(i+1)*86400000).toISOString().slice(0,10),home:i%2?'Away':'Home',away:i%2?'Home':'Away',homeGoals:i%4===0?1:0,awayGoals:i%4===0?1:0}));
 const forecast=attachForecast({...m,league:'La Liga',home:'Home',away:'Away',provider:'ESPN'}, {league:'La Liga',retrievedAt:new Date(now).toISOString(),matches:rows},now);
 assert.equal(forecast.recommendation.drawMostLikely,true);
 assert.match(forecast.pick,/draw most likely/);
 assert.equal(forecast.markets.oneXTwo.probabilities.reduce((sum,value)=>sum+value,0),1);
 assert.equal(forecast.markets.btts.probabilities.yes+forecast.markets.btts.probabilities.no,1);
 assert.match(forecast.outcomes.find(([label])=>label==='Both teams to score')[1],/qualified|unqualified/);
});
