// Analysis: draw probability calibration by closeness bucket + draw-margin sweep
// for the recommendation gate, on the walk-forward rows from the backtest.
import {readFileSync} from 'node:fs';
import {recalibrateDraw} from '../src/ensemble-engine.mjs';
import {applyTemperature} from '../src/recommendation-engine.mjs';

// Rebuild rows from the cached per-league files (same as the backtest stream).
import {historicalLeagues} from '../src/historical.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';

const SEASONS=[2021,2022,2023,2024,2025];
const CACHE='training/data-cache';
const rows=[];
const books=new Map(Object.keys(historicalLeagues).map(l=>[l,new StrengthBook()]));
const leagueRows=new Map(Object.keys(historicalLeagues).map(l=>[l,[]]));
const stream=[];
for(const league of Object.keys(historicalLeagues))for(const year of SEASONS){
 const file=`${CACHE}/${league.replace(/\s+/g,'-')}-${year}.json`;
 const d=JSON.parse(readFileSync(file,'utf8'));
 for(const m of d.matches)stream.push({...m,league});
}
stream.sort((a,b)=>a.date.localeCompare(b.date)||a.league.localeCompare(b.league)||a.home.localeCompare(b.home));
for(const m of stream){
 const book=books.get(m.league),rowsSoFar=leagueRows.get(m.league);
 const champion=estimateGoals(rowsSoFar,m.home,m.away,m.date)||null;
 const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'league',book,champion,options:{drawInflation:1}});
 if(f)rows.push({league:m.league,date:m.date,home:m.home,away:m.away,actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,probs:f.probs,games:f.games,agreement:f.agreement,h2hSample:f.h2hSample});
 book.add(m);rowsSoFar.push(m);
}

// Draw calibration by closeness bucket on the TUNING window.
const tuneStart=Math.floor(rows.length*0.65),testStart=Math.floor(rows.length*0.80);
const tune=rows.slice(tuneStart,testStart),test=rows.slice(testStart);
const buckets=[[0,0.1],[0.1,0.2],[0.2,0.3],[0.3,0.45],[0.45,0.7],[0.7,1]];
console.log('closeness |    n | meanP(draw) | observed draw rate | gap');
for(const [lo,hi] of buckets){
 const b=tune.filter(r=>{const c=1-Math.min(1,Math.abs(r.probs[0]-r.probs[2]));return c>=lo&&c<hi;});
 if(!b.length)continue;
 const pred=b.reduce((s,r)=>s+r.probs[1],0)/b.length;
 const obs=b.filter(r=>r.actual===1).length/b.length;
 console.log(`${lo.toFixed(1)}-${hi.toFixed(1).padEnd(4)} | ${String(b.length).padStart(4)} | ${(pred*100).toFixed(1).padStart(11)}% | ${(obs*100).toFixed(1).padStart(18)}% | ${(obs-pred>=0?'+':'')}${((obs-pred)*100).toFixed(1)}pp`);
}

// Draw precision/recall summary.
const modalDraw=tune.filter(r=>r.probs.indexOf(Math.max(...r.probs))===1);
const modalDrawRight=modalDraw.filter(r=>r.actual===1).length;
const actualDraws=tune.filter(r=>r.actual===1).length;
console.log(`\ntuning: modal=draw picks ${modalDraw.length}, correct ${modalDrawRight}, precision ${(modalDraw.length?100*modalDrawRight/modalDraw.length:0).toFixed(1)}%, recall ${(100*modalDrawRight/Math.max(1,actualDraws)).toFixed(1)}%`);

// Draw-margin sweep on the tuning window (recommendation gate).
const temperatures={};
for(const league of Object.keys(historicalLeagues)){
 const subset=tune.filter(r=>r.league===league);
 if(subset.length<100)continue;
 let best=1,bestLoss=Infinity;
 for(let t=0.5;t<=2.01;t+=0.05){
  const T=Math.round(t*100)/100;let loss=0,n=0;
  for(const r of subset){const c=applyTemperature(r.probs,T);if(!c)continue;loss-=Math.log(Math.max(1e-15,c[r.actual]));n++;}
  if(n&&loss/n<bestLoss){bestLoss=loss/n;best=T;}
 }
 temperatures[league]=best;
}
let globalT=1,globalLoss=Infinity;
for(let t=0.5;t<=2.01;t+=0.05){
 const T=Math.round(t*100)/100;let loss=0,n=0;
 for(const r of tune){const c=applyTemperature(r.probs,T);if(!c)continue;loss-=Math.log(Math.max(1e-15,c[r.actual]));n++;}
 if(n&&loss/n<globalLoss){globalLoss=loss/n;globalT=T;}
}
const temperatureFor=league=>temperatures[league]??globalT;
console.log('\ndrawMargin sweep (tuning window, threshold 0.68, other gates constant):');
for(const margin of [0.08,0.10,0.12,0.14,0.16]){
 let settled=0,won=0,drawLosses=0;
 for(const r of tune){
  const c=applyTemperature(r.probs,temperatureFor(r.league));
  if(!c)continue;
  const top=c.indexOf(Math.max(...c));
  if(top===1)continue;
  const sample=Math.min(...(r.games||[0,0]));
  if(sample<6)continue;
  if(c[top]<0.68)continue;
  if(c[top]-c[1]<margin)continue;
  if(r.agreement&&r.agreement.state==='disagreement')continue;
  const riskDraw=c[1]>=0.30;
  if(riskDraw)continue;
  settled++;
  if(top===r.actual)won++;else if(r.actual===1)drawLosses++;
 }
 const acc=settled?won/settled:0;
 console.log(`margin ${margin.toFixed(2)}: settled ${String(settled).padStart(4)}, won ${String(won).padStart(4)}, accuracy ${(100*acc).toFixed(1)}%, draw losses ${drawLosses}`);
}
