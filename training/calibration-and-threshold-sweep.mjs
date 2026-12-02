// Phase 10 (calibration) + Phase 9 (accuracy-vs-coverage curve) on REAL data.
// Walk-forward cross-league Elo -> temperature scaling fit on validation ->
// evaluate on untouched test set -> threshold sweep 0.50-0.95. No leakage.
// Run: node training/calibration-and-threshold-sweep.mjs
import {fetchHistorical} from '../src/historical.mjs';
import {probabilityForecast} from '../src/probability.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';

const LEAGUES=['Premier League','La Liga','Bundesliga','Serie A','Ligue 1'];
const SEASONS=[2022,2023,2024];
const CFG={k:24,homeAdv:65,init:1500,totalGoals:2.62,eloPerGoal:320,minGames:8,minPool:20};

async function collect(){
  const out=[];
  for(const league of LEAGUES)for(const year of SEASONS){
    try{const d=await fetchHistorical(league,year);out.push(...d.matches);process.stderr.write(`fetched ${league} ${year}: ${d.matches.length}\n`);}
    catch(e){process.stderr.write(`skip ${league} ${year}: ${e.message}\n`);}
  }
  return out;
}

function walkForward(matches){
  const ratings=new Map();
  const rows=[...matches].sort((a,b)=>a.date.localeCompare(b.date));
  const preds=[];let seen=0;
  const R=k=>ratings.get(k)??{rating:CFG.init,games:0};
  for(const m of rows){
    const kh=teamKey(m.home),ka=teamKey(m.away);
    if(!kh||!ka||kh===ka){seen++;continue;}
    if(seen>=CFG.minPool){
      const h=R(kh),a=R(ka);
      const hR=h.rating+(CFG.init-h.rating)*Math.max(0,1-h.games/CFG.minGames);
      const aR=a.rating+(CFG.init-a.rating)*Math.max(0,1-a.games/CFG.minGames);
      const gd=(hR-aR+CFG.homeAdv)/CFG.eloPerGoal;
      const hg=Math.max(0.2,Math.min(4,(CFG.totalGoals+gd)/2));
      const ag=Math.max(0.2,Math.min(4,(CFG.totalGoals-gd)/2));
      const f=probabilityForecast(m.home,m.away,{homeGoals:hg,awayGoals:ag,model:'cross-league-elo-v1'});
      const actual=m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2;
      preds.push({league:m.league,date:m.date,probs:f.probs,actual,pred:f.probs.indexOf(Math.max(...f.probs)),conf:Math.max(...f.probs)});
    }
    const h=R(kh),a=R(ka);
    const eH=1/(1+Math.pow(10,-((h.rating-a.rating+CFG.homeAdv)/400)));
    const sH=m.homeGoals>m.awayGoals?1:m.homeGoals===m.awayGoals?0.5:0;
    const margin=Math.min(3,1+Math.abs(m.homeGoals-m.awayGoals)*0.15);
    const d=CFG.k*margin*(sH-eH);h.rating+=d;a.rating-=d;h.games++;a.games++;
    ratings.set(kh,h);ratings.set(ka,a);seen++;
  }
  return preds;
}

// Temperature scaling: divide log-probs by T, renormalize. Fit T on validation (min NLL).
function applyTemp(probs,T){
  const log=probs.map(p=>Math.log(p+1e-12)/T);
  const mx=Math.max(...log);const exps=log.map(x=>Math.exp(x-mx));const Z=exps.reduce((s,x)=>s+x,0);
  return exps.map(x=>x/Z);
}
function fitTemperature(preds){
  let bestT=1,bestNLL=Infinity;
  for(let T=0.5;T<=2.5;T+=0.05){
    let nll=0;
    for(const p of preds){const cal=applyTemp(p.probs,T);nll+=-Math.log(Math.max(1e-12,cal[p.actual]));}
    if(nll<bestNLL){bestNLL=nll;bestT=Math.round(T*100)/100;}
  }
  return bestT;
}
function metrics(preds){
  const n=preds.length;if(!n)return null;
  const correct=preds.filter(p=>p.pred===p.actual).length;
  const acc=correct/n;
  const brier=preds.reduce((s,p)=>{const oh=[0,0,0];oh[p.actual]=1;return s+p.probs.reduce((a,x,i)=>a+(x-oh[i])**2,0)},0)/n;
  const logloss=preds.reduce((s,p)=>s-Math.log(Math.max(1e-12,p.probs[p.actual])),0)/n;
  const bins=Array.from({length:10},(_,i)=>({pred:[],obs:[]}));
  for(const p of preds){const bi=Math.min(9,Math.floor(p.conf*10));bins[bi].pred.push(p.conf);bins[bi].obs.push(p.pred===p.actual?1:0);}
  const used=bins.filter(b=>b.pred.length);
  const cal=used.reduce((s,b)=>s+Math.abs(b.pred.reduce((x,y)=>x+y,0)/b.pred.length-b.obs.reduce((x,y)=>x+y,0)/b.obs.length),0)/used.length;
  return {n,correct,accuracy:Math.round(acc*1000)/1000,brier:Math.round(brier*10000)/10000,logLoss:Math.round(logloss*10000)/10000,calibrationError:Math.round(cal*10000)/10000};
}
function sweep(preds){
  const out=[];
  for(let thr=0.5;thr<=0.951;thr+=0.05){
    const sub=preds.filter(p=>p.conf>=Math.round(thr*100)/100);
    const correct=sub.filter(p=>p.pred===p.actual).length;
    out.push({threshold:Math.round(thr*100)/100,eligible:sub.length,settled:sub.length,won:correct,winRate:sub.length?Math.round(correct/sub.length*1000)/1000:null,coverage:Math.round(sub.length/preds.length*1000)/1000});
  }
  return out;
}

const matches=await collect();
process.stderr.write(`total: ${matches.length}\n`);
const preds=walkForward(matches);
// Chronological split: validation (middle 15%) + untouched test (last 15%). Train/walk-forward uses everything before each point.
const n=preds.length;const vStart=Math.floor(n*0.70),tStart=Math.floor(n*0.85);
const val=preds.slice(vStart,tStart),test=preds.slice(tStart);
const T=fitTemperature(val);
const testRaw=test.map(p=>({...p}));
const testCal=test.map(p=>{const probs=applyTemp(p.probs,T);const pred=probs.indexOf(Math.max(...probs));return {...p,probs,pred,conf:Math.max(...probs)};});
const report={
  model:'cross-league-elo-v1',method:'walk-forward + temperature scaling (fit on validation, evaluated on untouched test)',
  dataSources:['football-data.co.uk'],leagues:LEAGUES,seasons:SEASONS,totalMatches:matches.length,totalEvaluated:n,
  split:{validation:{start:vStart,count:val.length},test:{start:tStart,count:test.length}},
  fittedTemperature:T,
  testRaw:metrics(testRaw.map(p=>({...p,conf:Math.max(...p.probs)}))),
  testCalibrated:metrics(testCal),
  thresholdSweepCalibrated:sweep(testCal),
  generatedAt:new Date().toISOString()
};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/calibration-and-threshold-sweep.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
