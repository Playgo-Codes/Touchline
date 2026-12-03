import test from 'node:test';
import assert from 'node:assert/strict';
import {cupCompetitions,cupShadow} from '../src/cup-model.mjs';
import {backtestCup} from '../src/cup-backtest.mjs';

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
 const formats=[['UEFA Champions League','league-phase','league-phase'],['UEFA Europa League','league-phase','league-phase'],['UEFA Conference League','league-phase','league-phase'],['FA Cup','round 4','single-leg'],['EFL Cup','round 3','single-leg'],['Copa del Rey','round of 32','single-leg'],['Coppa Italia','round of 16','single-leg'],['DFB Pokal','round 2','single-leg'],['Coupe de France','round of 64','single-leg'],['KNVB Beker','round 2','single-leg'],['Taca de Portugal','round 4','single-leg'],['Turkiye Kupasi','round 5','single-leg'],['Scottish Cup','round 4','single-leg'],['Belgian Cup','round 6','single-leg'],['Kings Cup','round 4','single-leg'],['UEFA Nations League','league-phase','league-phase'],['UEFA European Championship','league-phase','league-phase'],['Copa Libertadores','league-phase','league-phase'],['Copa Sudamericana','league-phase','league-phase'],['AFC Asian Cup','league-phase','league-phase']];
 assert.deepEqual(formats.map(([league])=>league),cupCompetitions);
 for(const [league,stage,competitionFormat] of formats){
  const rows=history.map(row=>({...row,league,stage}));
  const forecast=cupShadow({...match,league,stage},{league,retrievedAt:new Date(now).toISOString(),matches:rows},now);
  assert.equal(forecast?.competitionFormat,competitionFormat,league+' '+stage);
  assert.equal(forecast?.eligibleForRanking,false,league+' eligible');
 }
});

test('cup walk-forward excludes same-day and future results and stays shadow-only',()=>{
 const rows=Array.from({length:90},(_,i)=>({...history[i%history.length],providerId:String(i+1),date:new Date(Date.UTC(2025,0,1+i*2)).toISOString().slice(0,10),season:i<45?2024:2025,homeGoals:i%3,awayGoals:i%2}));
 const targetDate=rows[75].date,now=Date.parse(targetDate+'T00:00:00Z'),target={...match,kickoff:new Date(now+3600000).toISOString()};
 const full=cupShadow(target,{league:match.league,retrievedAt:new Date(now).toISOString(),matches:rows},now);
 const prior=cupShadow(target,{league:match.league,retrievedAt:new Date(now).toISOString(),matches:rows.filter(row=>row.date<targetDate)},now);
 assert.deepEqual(full?.probs,prior?.probs);
 const report=backtestCup(match.league,{league:match.league,retrievedAt:new Date(now).toISOString(),matches:rows});
 assert.equal(report.mode,'chronological-retrospective-shadow');
 assert.ok(report.evaluated>0);
 assert.ok(report.coverage>0);
 assert.ok(Number.isFinite(report.baselineAccuracy));
 assert.ok(report.models.dixonColes.sampleSize>0);
 assert.ok(report.models.elo.sampleSize>0);
 assert.equal(report.models.elo.productionRecommendationsEnabled,false);
 assert.equal(report.modelEnabled,false);
 assert.equal(report.productionRecommendationsEnabled,false);
});
