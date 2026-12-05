// No-leakage retroactive backfill of missing predictions for finished fixtures.
// Fetches production /schedule, finds finished-before-cutoff matches with
// predictionReview 'not-recorded', builds an Elo pool from real football-data.co.uk
// data, and generates forecasts using ONLY pre-match evidence (the score is never
// read). Retroactive results are reported SEPARATELY from live recorded performance.
// Run: node training/backfill-missing-predictions.mjs
import {fetchHistorical} from '../src/historical.mjs';
import {attachRetroactiveForecast} from '../src/retroactive-backfill.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';

const PROD='https://touchline.mgyf97n49t.workers.dev';
const CUTOFF=Date.UTC(2026,10,30); // before Nov 30 2026
const POOL_LEAGUES=['Premier League','La Liga','Bundesliga','Serie A','Ligue 1','Eredivisie','Primeira Liga','Turkish Super Lig','Belgian Pro League','Scottish Premiership','EFL Championship'];
const SEASONS=[2022,2023,2024];
const MIN_TEAM_GAMES=2; // require at least this many prior games for a backfill (else insufficient evidence)

async function collectPool(){
  const out=[];
  for(const league of POOL_LEAGUES)for(const year of SEASONS){
    try{const d=await fetchHistorical(league,year);out.push(...d.matches);process.stderr.write(`pool ${league} ${year}: ${d.matches.length}\n`);}
    catch(e){process.stderr.write(`skip ${league} ${year}: ${e.message}\n`);}
  }
  return out;
}

async function fetchFinishedMissing(){
  const r=await fetch(`${PROD}/schedule`,{signal:AbortSignal.timeout(20000),headers:{Accept:'application/json'}});
  if(!r.ok)throw Error('schedule HTTP '+r.status);
  const j=await r.json();
  const matches=j.matches||[];
  return matches.filter(m=>m.status==='finished'&&Date.parse(m.kickoff)<CUTOFF&&(!m.predictionReview||m.predictionReview==='not-recorded'||m.predictionReview==='unavailable'));
}

function evaluate(forecasts){
  const n=forecasts.length;if(!n)return null;
  const correct=forecasts.filter(f=>f.pred===f.actual).length;
  const acc=correct/n;
  const brier=forecasts.reduce((s,f)=>{const oh=[0,0,0];oh[f.actual]=1;return s+f.probs.reduce((a,x,i)=>a+(x-oh[i])**2,0)},0)/n;
  const eps=1e-12;
  const logloss=forecasts.reduce((s,f)=>s-Math.log(Math.max(eps,f.probs[f.actual])),0)/n;
  const hc60=forecasts.filter(f=>f.conf>=0.6);
  const hc60Correct=hc60.filter(f=>f.pred===f.actual).length;
  const hc65=forecasts.filter(f=>f.conf>=0.65);
  const hc65Correct=hc65.filter(f=>f.pred===f.actual).length;
  return {n,correct,accuracy:Math.round(acc*1000)/1000,brier:Math.round(brier*10000)/10000,logLoss:Math.round(logloss*10000)/10000,
    highConfidence60:{n:hc60.length,correct:hc60Correct,winRate:hc60.length?Math.round(hc60Correct/hc60.length*1000)/1000:null},
    highConfidence65:{n:hc65.length,correct:hc65Correct,winRate:hc65.length?Math.round(hc65Correct/hc65.length*1000)/1000:null}};
}

const missing=await fetchFinishedMissing();
process.stderr.write(`finished-before-Nov-30 missing prediction: ${missing.length}\n`);
const pool=await collectPool();
process.stderr.write(`elo pool: ${pool.length} matches\n`);
const forecasts=[];const skipped=[];
for(const m of missing){
  const f=attachRetroactiveForecast(m,pool,Date.parse(m.kickoff)-1);
  if(!f||Math.min(f.games[0],f.games[1])<MIN_TEAM_GAMES){skipped.push({league:m.league,home:m.home,away:m.away,kickoff:m.kickoff,reason:'insufficient pre-match evidence'});continue;}
  const actual=m.score&&Array.isArray(m.score)?(m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2):null;
  const pred=f.probs.indexOf(Math.max(...f.probs));
  forecasts.push({league:m.league,date:m.kickoff.slice(0,10),home:m.home,away:m.away,
    probs:f.probs,pred,conf:Math.max(...f.probs),actual,actualScore:m.score,
    recommended:f.recommendation.team,model:f.model,mode:f.mode,games:f.games});
}
const byLeague={};
for(const f of forecasts){byLeague[f.league]=byLeague[f.league]||[];byLeague[f.league].push(f);}
const byLeagueMetrics=Object.fromEntries(Object.entries(byLeague).map(([k,v])=>[k,evaluate(v)]));
const report={
  kind:'retroactive-backfill (NO LEAKAGE; separate from live recorded performance)',
  production:PROD,cutoff:new Date(CUTOFF).toISOString(),
  finishedMissingTotal:missing.length,
  poolMatches:pool.length,poolLeagues:POOL_LEAGUES,poolSeasons:SEASONS,
  backfilled:forecasts.length,skippedInsufficientEvidence:skipped.length,
  retroactiveOverall:evaluate(forecasts),
  retroactiveByLeague:byLeagueMetrics,
  note:'Forecasts generated using only pre-match Elo evidence; the actual score was never read by the forecast function. Retroactive accuracy is reported separately and is NOT mixed into live settled-accuracy denominators (Section 14).',
  generatedAt:new Date().toISOString()
};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/backfill-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
