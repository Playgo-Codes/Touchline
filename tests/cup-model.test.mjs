import test from 'node:test';
import assert from 'node:assert/strict';
import {cupCompetitions,cupShadow} from '../src/cup-model.mjs';

const now=Date.parse('2026-12-01T00:00:00Z');
const history=Array.from({length:80},(_,i)=>({
 league:'UEFA Champions League',
 providerId:String(i+1),
 date:new Date(now-(i+1)*3*86400000).toISOString().slice(0,10),
 season:i%2?2025:2026,
 stage:'league-phase',
 neutralSite:false,
 homeProviderTeamId:String(i%16+1),
 awayProviderTeamId:String((i+1)%16+1),
 homeGoals:i%3+1,
 awayGoals:i%2
}));
const match={league:'UEFA Champions League',home:'Team 1',away:'Team 2',homeProviderTeamId:'1',awayProviderTeamId:'2',stage:'league-phase',neutralSite:false,status:'upcoming',kickoff:new Date(now+86400000).toISOString()};

test('cup shadow uses format-specific cross-league results and remains unqualified',()=>{
 const forecast=cupShadow(match,{league:match.league,retrievedAt:new Date(now).toISOString(),matches:history},now);
 assert.ok(forecast);
 assert.equal(forecast.competitionFormat,'league-phase');
 assert.equal(forecast.eligibleForRanking,false);
 assert.equal(forecast.recommendation.qualifies,false);
 assert.ok(forecast.probs.every(Number.isFinite));
 assert.ok(Math.abs(forecast.probs.reduce((sum,value)=>sum+value,0)-1)<1e-9);
});

test('cup shadow rejects insufficient samples, unknown format and neutral finals',()=>{
 const saved={league:match.league,retrievedAt:new Date(now).toISOString(),matches:history};
 assert.equal(cupShadow(match,{...saved,matches:history.slice(0,30)},now),null);
 assert.equal(cupShadow({...match,stage:null},saved,now),null);
 assert.equal(cupShadow({...match,stage:'final',neutralSite:true},saved,now),null);
 assert.equal(cupShadow({...match,neutralSite:null},saved,now),null);
 assert.equal(cupShadow({...match,stage:'round-of-16'},saved,now),null);
});

test('all supported cup formats use competition-specific stage gates',()=>{
 const formats=[['UEFA Champions League','league-phase','league-phase'],['UEFA Europa League','league-phase','league-phase'],['UEFA Conference League','league-phase','league-phase'],['FA Cup','round 4','single-leg']];
 assert.deepEqual(formats.map(([league])=>league),cupCompetitions);
 for(const [league,stage,competitionFormat] of formats){
  const rows=history.map(row=>({...row,league,stage}));
  const forecast=cupShadow({...match,league,stage},{league,retrievedAt:new Date(now).toISOString(),matches:rows},now);
  assert.equal(forecast?.competitionFormat,competitionFormat);
  assert.equal(forecast?.eligibleForRanking,false);
 }
});
