// Phase 1: production prediction failure audit.
//
// Pulls the live production schedule and per-match reviews through the public
// endpoints (no credentials), reconstructs the recorded forecast for every
// finished match, and runs the failure audit (pre-kickoff evidence only).
//
// Run: node training/production-failure-audit.mjs
import {failureAudit} from '../src/failure-audit.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';

const PRODUCTION=process.env.TOUCHLINE_URL||'https://touchline.mgyf97n49t.workers.dev';

async function fetchJSON(path){
 const r=await fetch(PRODUCTION+path,{signal:AbortSignal.timeout(30000),headers:{Accept:'application/json'}});
 if(!r.ok)throw Error('HTTP '+r.status+' for '+path);
 return r.json();
}

console.error('Fetching production schedule...');
const schedule=await fetchJSON('/schedule');
const matches=schedule.matches||[];
console.error(`matches: ${matches.length}`);
const finished=matches.filter(m=>m.status==='finished'&&m.providerId&&['won','lost'].includes(m.predictionReview));
const livePending=matches.filter(m=>m.status==='live');
console.error(`finished with settled reviews: ${finished.length}`);

const rows=[];
let checked=0;
for(const m of finished){
 try{
  const review=await fetchJSON('/match-review?league='+encodeURIComponent(m.league)+'&event='+encodeURIComponent(String(m.providerId)));
  checked++;
  if(review&&review.forecast&&review.result){
   rows.push({forecast:{...review.forecast,league:review.forecast.league||m.league,retroactive:review.forecast.retroactive??(m.retroactive===true)},result:review.result});
  }
  if(checked%50===0)console.error(`reviewed ${checked}/${finished.length}`);
  await new Promise(resolve=>setTimeout(resolve,120));
 }catch(e){console.error('review failed',m.league,m.providerId,e.message);}
}
console.error(`reconstructed settled forecasts: ${rows.length}`);

const audit=failureAudit(rows,100);
const report={
 production:PRODUCTION,
 fetchedAt:new Date().toISOString(),
 scheduleTotals:{matches:matches.length,finished:finished.length,live:livePending.length},
 reconstructedSettledForecasts:rows.length,
 audit
};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/production-failure-audit.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({
 scheduleTotals:report.scheduleTotals,
 reconstructedSettledForecasts:rows.length,
 totals:audit.totals,
 categories:audit.categories,
 byConfidenceBand:audit.byConfidenceBand,
 byCompetition:audit.byCompetition,
 probabilityCalibration:audit.probabilityCalibration,
 recentLosses:audit.recentLosses.slice(0,5)
},null,2));
