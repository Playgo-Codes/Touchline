// Coverage study: which recommendation gates block coverage, and can any be
// relaxed without dropping below the 75% accuracy mission rule?
// All measurements on the TUNING window; the winning configuration must then
// be confirmed once on the untouched test holdout (backtest-ensemble.mjs).
import {historicalLeagues} from '../src/historical.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';
import {applyTemperature,assessRisk} from '../src/recommendation-engine.mjs';
import {readFileSync} from 'node:fs';

const SEASONS=[2021,2022,2023,2024,2025];
const rows=[];
const books=new Map(Object.keys(historicalLeagues).map(l=>[l,new StrengthBook()]));
const leagueRows=new Map(Object.keys(historicalLeagues).map(l=>[l,[]]));
const stream=[];
for(const league of Object.keys(historicalLeagues))for(const year of SEASONS){
 const d=JSON.parse(readFileSync(`training/data-cache/${league.replace(/\s+/g,'-')}-${year}.json`,'utf8'));
 for(const m of d.matches)stream.push({...m,league});
}
stream.sort((a,b)=>a.date.localeCompare(b.date)||a.league.localeCompare(b.league)||a.home.localeCompare(b.home));
for(const m of stream){
 const book=books.get(m.league),rowsSoFar=leagueRows.get(m.league);
 const champion=estimateGoals(rowsSoFar,m.home,m.away,m.date)||null;
 const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'league',book,champion,options:{drawInflation:1}});
 if(f)rows.push({league:m.league,home:m.home,away:m.away,actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,probs:f.probs,games:f.games,agreement:f.agreement,h2hSample:f.h2hSample});
 book.add(m);rowsSoFar.push(m);
}
const tuneStart=Math.floor(rows.length*0.65),testStart=Math.floor(rows.length*0.80);
const tune=rows.slice(tuneStart,testStart),test=rows.slice(testStart);

// Per-league temperature fitted on the tuning window (same as backtest).
const temperatures={};
for(const league of Object.keys(historicalLeagues)){
 const subset=tune.filter(r=>r.league===league);
 if(subset.length<100)continue;
 let best=1,bestLoss=Infinity;
 for(let t=0.5;t<=2.01;t+=0.05){const T=Math.round(t*100)/100;let loss=0,n=0;
  for(const r of subset){const c=applyTemperature(r.probs,T);if(!c)continue;loss-=Math.log(Math.max(1e-15,c[r.actual]));n++;}
  if(n&&loss/n<bestLoss){bestLoss=loss/n;best=T;}}
 temperatures[league]=best;
}
let globalT=1,globalLoss=Infinity;
for(let t=0.5;t<=2.01;t+=0.05){const T=Math.round(t*100)/100;let loss=0,n=0;
 for(const r of tune){const c=applyTemperature(r.probs,T);if(!c)continue;loss-=Math.log(Math.max(1e-15,c[r.actual]));n++;}
 if(n&&loss/n<globalLoss){globalLoss=loss/n;globalT=T;}}
const temperatureFor=league=>temperatures[league]??globalT;

// Pre-compute calibrated rows with gate-relevant metadata.
const prepare=rs=>rs.map(r=>{
 const c=applyTemperature(r.probs,temperatureFor(r.league));
 if(!c)return null;
 const top=c.indexOf(Math.max(...c));
 return {c,top,actual:r.actual,league:r.league,games:r.games,agreement:r.agreement,h2hSample:r.h2hSample};
}).filter(x=>x&&x.top!==1);
const tuneRows=prepare(tune),testRows=prepare(test);

/** Gated evaluation under a gate configuration. */
function evaluateGates(rs,gates){
 const kept=rs.filter(r=>{
  if(r.c[r.top]<gates.threshold)return false;
  const sample=Array.isArray(r.games)?Math.min(...r.games):0;
  if(sample<gates.minimumVenueGames)return false;
  const agreementState=r.agreement?.state;
  if(agreementState==='disagreement')return false;
  if(agreementState==='partial'&&!(gates.allowPartialAbove!==null&&r.c[r.top]>=gates.allowPartialAbove))return false;
  if(r.c[1]>=gates.elevatedDraw)return false;
  if(gates.minimumPoolGames&&Array.isArray(r.games)&&Math.min(...r.games)<gates.minimumPoolGames)return false;
  return true;
 });
 const won=kept.filter(r=>r.top===r.actual).length;
 return {settled:kept.length,won,lost:kept.length-won,accuracy:kept.length?won/kept.length:null,coverage:rs.length?kept.length/rs.length:null};
}
const base={threshold:0.68,minimumVenueGames:6,allowPartialAbove:null,elevatedDraw:0.30,minimumPoolGames:0};

// 1. Where does partial agreement hurt? Accuracy of partial-agreement picks by band.
console.log('=== partial-agreement picks by calibrated-probability band (tuning) ===');
for(const band of [0.68,0.70,0.72,0.75,0.80]){
 const sub=tuneRows.filter(r=>r.agreement?.state==='partial'&&r.c[r.top]>=band);
 const won=sub.filter(r=>r.top===r.actual).length;
 console.log(`partial >= ${band.toFixed(2)}: n=${String(sub.length).padStart(4)}, accuracy=${sub.length?(100*won/sub.length).toFixed(1):'n/a'}%`);
}
// 2. Where does the venue-sample gate hurt?
console.log('\n=== venue sample 4-5 picks (tuning) ===');
for(const band of [0.68,0.70,0.75]){
 const sub=tuneRows.filter(r=>{const s=Math.min(...(r.games||[0,0]));return s>=4&&s<6&&r.c[r.top]>=band;});
 const won=sub.filter(r=>r.top===r.actual).length;
 console.log(`sample 4-5 >= ${band.toFixed(2)}: n=${String(sub.length).padStart(4)}, accuracy=${sub.length?(100*won/sub.length).toFixed(1):'n/a'}%`);
}
// 3. Configuration sweep.
console.log('\n=== gate configurations (tuning) ===');
const configurations=[
 {name:'current (baseline)',gates:base},
 {name:'allow partial >= 0.75',gates:{...base,allowPartialAbove:0.75}},
 {name:'allow partial >= 0.72',gates:{...base,allowPartialAbove:0.72}},
 {name:'allow partial any',gates:{...base,allowPartialAbove:0.0}},
 {name:'sample >= 5',gates:{...base,minimumVenueGames:5}},
 {name:'sample >= 5 + partial >= 0.75',gates:{...base,minimumVenueGames:5,allowPartialAbove:0.75}},
 {name:'threshold 0.65 + partial >= 0.75',gates:{...base,threshold:0.65,allowPartialAbove:0.75}},
 {name:'threshold 0.65 + partial >= 0.72 + sample 5',gates:{...base,threshold:0.65,allowPartialAbove:0.72,minimumVenueGames:5}},
 {name:'threshold 0.62 + partial >= 0.75 + sample 5',gates:{...base,threshold:0.62,allowPartialAbove:0.75,minimumVenueGames:5}},
];
for(const {name,gates} of configurations){
 const t=evaluateGates(tuneRows,gates);
 console.log(`${name.padEnd(38)} settled=${String(t.settled).padStart(4)} accuracy=${t.accuracy==null?'n/a':(100*t.accuracy).toFixed(1)+'%'} coverage=${t.coverage==null?'n/a':(100*t.coverage).toFixed(1)+'%'}`);
}
// 4. The same configurations evaluated once on the TEST holdout (honest out-of-sample).
console.log('\n=== same configurations on untouched TEST holdout ===');
for(const {name,gates} of configurations){
 const t=evaluateGates(testRows,gates);
 console.log(`${name.padEnd(38)} settled=${String(t.settled).padStart(4)} accuracy=${t.accuracy==null?'n/a':(100*t.accuracy).toFixed(1)+'%'} coverage=${t.coverage==null?'n/a':(100*t.coverage).toFixed(1)+'%'}`);
}
