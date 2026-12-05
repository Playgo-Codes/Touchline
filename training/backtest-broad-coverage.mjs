// Walk-forward backtest for the broad-coverage recommendation tier.
//
// Runs the SAME walk-forward stream as backtest-ensemble.mjs but evaluates
// the broad-coverage recommendation gates alongside the existing strict gates.
// Reports the accuracy-coverage frontier for both tiers on the untouched
// test holdout.
//
// Run: node training/backtest-broad-coverage.mjs
import {fetchHistorical,historicalLeagues} from '../src/historical.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {StrengthBook,marketForecastFromGoals} from '../src/strength-engine.mjs';
import {ensembleForecast,recalibrateDraw} from '../src/ensemble-engine.mjs';
import {recommendPick,applyTemperature,CALIBRATION} from '../src/recommendation-engine.mjs';
import {recommendBroadCoverage,BROAD_COVERAGE_THRESHOLDS} from '../src/recommendation-broad-coverage.mjs';
import {wilsonInterval} from '../src/confidence-interval.mjs';
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';

const SEASONS=[2021,2022,2023,2024,2025];
const CACHE='training/data-cache';
const TUNE_START=0.65,TUNE_END=0.80;

async function cachedFetch(league,year){
 mkdirSync(CACHE,{recursive:true});
 const file=`${CACHE}/${league.replace(/\s+/g,'-')}-${year}.json`;
 if(existsSync(file)){try{return JSON.parse(readFileSync(file,'utf8'));}catch{}}
 const data=await fetchHistorical(league,year);
 writeFileSync(file,JSON.stringify(data));
 return data;
}
async function collect(){
 const out={};
 for(const league of Object.keys(historicalLeagues)){
  out[league]=[];
  for(const year of SEASONS){
   try{const data=await cachedFetch(league,year);out[league].push(...data.matches);}
   catch(e){process.stderr.write(`skip ${league} ${year}: ${e.message}\n`);}
  }
 }
 return out;
}
const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);
const wilson=wilsonInterval;

console.error('Collecting historical data...');
const leaguesData=await collect();
console.error(`total matches: ${sum(Object.values(leaguesData),ms=>ms.length)}`);

// Walk-forward stream (identical to backtest-ensemble.mjs)
const rows=[];
const books=new Map(Object.keys(historicalLeagues).map(league=>[league,new StrengthBook()]));
const leagueRows=new Map(Object.keys(historicalLeagues).map(league=>[league,[]]));
const stream=[];
for(const [league,matches] of Object.entries(leaguesData))for(const m of matches)stream.push({...m,league});
stream.sort((a,b)=>a.date.localeCompare(b.date)||a.league.localeCompare(b.league)||a.home.localeCompare(b.home));
let pendingDate=null,pendingResults=[];
function flushResults(){for(const m of pendingResults){books.get(m.league).add(m);leagueRows.get(m.league).push(m);}pendingResults=[];}
for(const m of stream){
 if(pendingDate!==m.date){flushResults();pendingDate=m.date;}
 const book=books.get(m.league),rowsSoFar=leagueRows.get(m.league);
 const cutoff=m.date;
 const champion=estimateGoals(rowsSoFar,m.home,m.away,cutoff)||null;
 const f=ensembleForecast({home:m.home,away:m.away,cutoff,mode:'league',book,champion,options:{drawInflation:1}});
 if(f){
  rows.push({league:m.league,date:m.date,home:m.home,away:m.away,
   actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,
   probs:f.probs,games:f.games,agreement:f.agreement,h2hSample:f.h2hSample,
   championProbs:f.components.champion?f.components.champion.probs:null
  });
 }
 pendingResults.push(m);
}
flushResults();
console.error(`walk-forward predictions: ${rows.length}`);

const tuneStart=Math.floor(rows.length*TUNE_START),testStart=Math.floor(rows.length*TUNE_END);
const tune=rows.slice(tuneStart,testStart),test=rows.slice(testStart);

// Temperature per league (fitted on tuning window, same as backtest-ensemble)
const temperatures={};
for(const league of Object.keys(historicalLeagues)){
 const subset=tune.filter(r=>r.league===league);
 temperatures[league]=subset.length>=100?fitTemperature(subset):null;
}
const globalTemperature=fitTemperature(tune);
const temperatureFor=league=>temperatures[league]??globalTemperature;

function fitTemperature(rows){
 let best=1,bestLoss=Infinity;
 for(let t=0.50;t<=2.01;t+=0.05){
  const T=Math.round(t*100)/100;
  let loss=0,n=0;
  for(const r of rows){
   const calibrated=applyTemperature(r.probs,T);
   if(!calibrated)continue;
   loss-=Math.log(Math.max(1e-15,calibrated[r.actual]));n++;
  }
  if(n&&loss/n<bestLoss){bestLoss=loss/n;best=T;}
 }
 return best;
}

// Evaluate both tiers on the test holdout
function evaluateTier(rows,recommendFn){
 const recs=rows.map(r=>{
  const temperature=temperatureFor(r.league);
  const calibrated=applyTemperature(r.probs,temperature);
  if(!calibrated)return null;
  const rec=recommendFn({probs:r.probs,home:r.home,away:r.away,league:r.league,
   games:r.games,agreement:r.agreement,h2hSample:r.h2hSample,
   identityStatus:'resolved',historyAgeHours:2,
   calibration:{version:'fit',global:temperature,competition:{[r.league]:temperature}}});
  return rec?.recommendedPick?{row:r,rec}:null;
 }).filter(Boolean);
 const won=recs.filter(({row,rec})=>rec.team===(row.actual===0?row.home:(row.actual===2?row.away:null))&&row.actual!==1).length;
 const drawLosses=recs.filter(({row})=>row.actual===1).length;
 const opponentWinLosses=recs.filter(({row,rec})=>{if(row.actual===1)return false;const winner=row.actual===0?row.home:(row.actual===2?row.away:null);return rec.team!==winner;}).length;
 return {
  settled:recs.length,
  won,
  lost:recs.length-won,
  accuracy:recs.length?Math.round(won/recs.length*10000)/10000:null,
  coverage:rows.length?Math.round(recs.length/rows.length*10000)/10000:null,
  confidence95:wilson(won,recs.length),
  drawLosses,
  opponentWinLosses,
  meets500:recs.length>=500
 };
}

// Tier 1: strict gates (existing)
const tier1=recommendPick;
// Tier 2: broad coverage
const tier2=recommendBroadCoverage;

const tier1Results=evaluateTier(test,tier1);
const tier2Results=evaluateTier(test,tier2);

// Accuracy-coverage frontier for tier 2 at different thresholds
const frontier=[];
for(const threshold of [0.50,0.55,0.60,0.65,0.68,0.70,0.75,0.80]){
 const customThresholds={...BROAD_COVERAGE_THRESHOLDS,global:threshold};
 const results=evaluateTier(test,({probs,home,away,league,games,agreement,h2hSample,identityStatus,historyAgeHours,calibration})=>
  recommendBroadCoverage({probs,home,away,league,games,agreement,h2hSample,identityStatus,historyAgeHours,calibration,thresholds:customThresholds}));
 frontier.push({threshold,...results});
}

// Combined tier (tier1 OR tier2)
const combined=test.map(r=>{
 const temperature=temperatureFor(r.league);
 const calibrated=applyTemperature(r.probs,temperature);
 if(!calibrated)return null;
 const calibObj={version:'fit',global:temperature,competition:{[r.league]:temperature}};
 const rec1=tier1({probs:r.probs,home:r.home,away:r.away,league:r.league,games:r.games,agreement:r.agreement,h2hSample:r.h2hSample,identityStatus:'resolved',historyAgeHours:2,calibration:calibObj});
 const rec2=tier2({probs:r.probs,home:r.home,away:r.away,league:r.league,games:r.games,agreement:r.agreement,h2hSample:r.h2hSample,identityStatus:'resolved',historyAgeHours:2,calibration:calibObj});
 const rec=rec1?.recommendedPick?rec1:rec2?.recommendedPick?rec2:null;
 return rec?{row:r,rec,tier:rec1?.recommendedPick?'verified':'broad-coverage'}:null;
}).filter(Boolean);
const combinedWon=combined.filter(({row,rec})=>rec.team===(row.actual===0?row.home:(row.actual===2?row.away:null))&&row.actual!==1).length;

const report={
 model:'ensemble-v2 + two-tier recommendation',
 method:'Walk-forward chronological; strictly prior evidence only; temperature fitted on tuning window (65-80%); evaluated on untouched test holdout (80-100%)',
 dataSources:['football-data.co.uk'],
 seasons:SEASONS,
 leagues:Object.keys(historicalLeagues),
 totalMatches:sum(Object.values(leaguesData),ms=>ms.length),
 predictions:rows.length,
 split:{tuning:{start:tuneStart,count:tune.length},test:{start:testStart,count:test.length}},
 tier1_verified:{
  scope:'Existing strict 9-gate system (threshold 0.68, draw margin 0.10, agreement, risk, venue sample 6, freshness 24h)',
  ...tier1Results
 },
 tier2_broad_coverage:{
  scope:'Relaxed gates (threshold 0.55, draw margin 0.06, partial agreement OK, moderate risk OK, venue sample 4, freshness 48h) + draw-risk filter (max draw 0.28) + opponent floor (0.35)',
  ...tier2Results
 },
 combined:{
  scope:'Tier 1 OR Tier 2 — any pick from either tier counts',
  settled:combined.length,
  won:combinedWon,
  lost:combined.length-combinedWon,
  accuracy:combined.length?Math.round(combinedWon/combined.length*10000)/10000:null,
  coverage:test.length?Math.round(combined.length/test.length*10000)/10000:null,
  confidence95:wilson(combinedWon,combined.length),
  verifiedPicks:combined.filter(c=>c.tier==='verified').length,
  broadCoveragePicks:combined.filter(c=>c.tier==='broad-coverage').length,
  drawLosses:combined.filter(({row})=>row.actual===1).length,
  opponentWinLosses:combined.filter(({row,rec})=>{if(row.actual===1)return false;const winner=row.actual===0?row.home:(row.actual===2?row.away:null);return rec.team!==winner;}).length
 },
 accuracyCoverageFrontier:frontier,
 generatedAt:new Date().toISOString()
};

mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/broad-coverage-backtest-report.json',JSON.stringify(report,null,2));

console.log(JSON.stringify({
 tier1_verified:report.tier1_verified,
 tier2_broad_coverage:report.tier2_broad_coverage,
 combined:report.combined,
 frontier:frontier
},null,2));
