// Collect real UEFA Champions League history from ESPN (per-matchday) and
// walk-forward backtest the cross-league Elo model on cup fixtures, pooling
// domestic football-data.co.uk evidence. No leakage (Elo updated after forecast).
// Run: node training/backtest-cup-cross-league.mjs
import {fetchHistorical} from '../src/historical.mjs';
import {parseLive} from '../src/live.mjs';
import {probabilityForecast} from '../src/probability.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {writeFileSync,mkdirSync} from 'node:fs';

const UCL_DATES=[
 '20220906','20220907','20220913','20220914','20221004','20221005','20221011','20221012','20221018','20221019','20221101','20221102','20221108','20221109',
 '20230919','20230920','20231003','20231004','20231024','20231025','20231107','20231108','20231128','20231129','20231212','20231213',
 '20240917','20240918','20240919','20241001','20241002','20241022','20241023','20241105','20241106','20241126','20241127','20241210','20241211'
];
const POOL_LEAGUES=['Premier League','La Liga','Bundesliga','Serie A','Ligue 1','Eredivisie','Primeira Liga','Turkish Super Lig','Belgian Pro League','Scottish Premiership','EFL Championship'];
const CFG={k:24,homeAdv:65,init:1500,totalGoals:2.62,eloPerGoal:320,minGames:8};

async function collectCup(){
  const seen=new Set();const out=[];
  for(const d of UCL_DATES){
    try{
      const r=await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/uefa.champions/scoreboard?dates=${d}&limit=200`,{signal:AbortSignal.timeout(12000),headers:{Accept:'application/json','User-Agent':'Touchline/1.0'}});
      if(!r.ok)continue;
      const ev=await r.json();
      const parsed=parseLive(ev,'UEFA Champions League');
      for(const m of parsed){
        if(m.status!=='finished'||!Array.isArray(m.score)||!m.providerId)continue;
        const key=m.providerId;
        if(seen.has(key))continue;seen.add(key);
        out.push({league:'UEFA Champions League',date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeGoals:m.score[0],awayGoals:m.score[1]});
      }
    }catch(e){process.stderr.write(`skip ${d}: ${e.message}\n`);}
  }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
async function collectDomestic(){
  const out=[];
  for(const league of POOL_LEAGUES)for(const year of [2022,2023,2024]){
    try{const d=await fetchHistorical(league,year);out.push(...d.matches);}catch(e){process.stderr.write(`skip ${league} ${year}\n`);}
  }
  return out;
}

function walkForward(cupMatches,domesticPool){
  // Seed Elo with domestic pool (all domestic matches are before any 2022+ cup fixture? not necessarily, but we walk chronologically).
  const all=[...domesticPool,...cupMatches].sort((a,b)=>a.date.localeCompare(b.date));
  const ratings=new Map();const R=k=>ratings.get(k)??{rating:CFG.init,games:0};
  const cupPreds=[];let seen=0;
  for(const m of all){
    const kh=teamKey(m.home),ka=teamKey(m.away);
    if(!kh||!ka||kh===ka){seen++;continue;}
    const isCup=m.league==='UEFA Champions League';
    if(isCup&&seen>=20){
      const h=R(kh),a=R(ka);
      const hR=h.rating+(CFG.init-h.rating)*Math.max(0,1-h.games/CFG.minGames);
      const aR=a.rating+(CFG.init-a.rating)*Math.max(0,1-a.games/CFG.minGames);
      const gd=(hR-aR+CFG.homeAdv)/CFG.eloPerGoal;
      const hg=Math.max(0.2,Math.min(4,(CFG.totalGoals+gd)/2));
      const ag=Math.max(0.2,Math.min(4,(CFG.totalGoals-gd)/2));
      const f=probabilityForecast(m.home,m.away,{homeGoals:hg,awayGoals:ag,model:'cross-league-elo-v1'});
      const actual=m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2;
      cupPreds.push({date:m.date,home:m.home,away:m.away,probs:f.probs,actual,pred:f.probs.indexOf(Math.max(...f.probs)),conf:Math.max(...f.probs),homeGames:h.games,awayGames:a.games});
    }
    const h=R(kh),a=R(ka);
    const eH=1/(1+Math.pow(10,-((h.rating-a.rating+CFG.homeAdv)/400)));
    const sH=m.homeGoals>m.awayGoals?1:m.homeGoals===m.awayGoals?0.5:0;
    const margin=Math.min(3,1+Math.abs(m.homeGoals-m.awayGoals)*0.15);
    const d=CFG.k*margin*(sH-eH);h.rating+=d;a.rating-=d;h.games++;a.games++;
    ratings.set(kh,h);ratings.set(ka,a);seen++;
  }
  return cupPreds;
}
function applyTemp(probs,T){const log=probs.map(p=>Math.log(p+1e-12)/T);const mx=Math.max(...log);const exps=log.map(x=>Math.exp(x-mx));const Z=exps.reduce((s,x)=>s+x,0);return exps.map(x=>x/Z);}
function fitT(preds){let bT=1,bN=Infinity;for(let T=0.4;T<=2.6;T+=0.05){let n=0;for(const p of preds){const c=applyTemp(p.probs,T);n+=-Math.log(Math.max(1e-12,c[p.actual]));}if(n<bN){bN=n;bT=Math.round(T*100)/100;}}return bT;}
function calMetrics(preds){const n=preds.length;if(!n)return null;const correct=preds.filter(p=>p.pred===p.actual).length;const bins=Array.from({length:10},()=>({pred:[],obs:[]}));for(const p of preds){const bi=Math.min(9,Math.floor(p.conf*10));bins[bi].pred.push(p.conf);bins[bi].obs.push(p.pred===p.actual?1:0);}const used=bins.filter(b=>b.pred.length);const cal=used.length?used.reduce((s,b)=>s+Math.abs(b.pred.reduce((x,y)=>x+y,0)/b.pred.length-b.obs.reduce((x,y)=>x+y,0)/b.obs.length),0)/used.length:null;return {n,accuracy:Math.round(correct/n*1000)/1000,calibrationError:cal?Math.round(cal*10000)/10000:null};}

function metrics(preds){
  const n=preds.length;if(!n)return null;
  const correct=preds.filter(p=>p.pred===p.actual).length;
  const acc=correct/n;
  const brier=preds.reduce((s,p)=>{const oh=[0,0,0];oh[p.actual]=1;return s+p.probs.reduce((a,x,i)=>a+(x-oh[i])**2,0)},0)/n;
  const logloss=preds.reduce((s,p)=>s-Math.log(Math.max(1e-12,p.probs[p.actual])),0)/n;
  const bins=Array.from({length:10},()=>({pred:[],obs:[]}));
  for(const p of preds){const bi=Math.min(9,Math.floor(p.conf*10));bins[bi].pred.push(p.conf);bins[bi].obs.push(p.pred===p.actual?1:0);}
  const used=bins.filter(b=>b.pred.length);
  const cal=used.reduce((s,b)=>s+Math.abs(b.pred.reduce((x,y)=>x+y,0)/b.pred.length-b.obs.reduce((x,y)=>x+y,0)/b.obs.length),0)/used.length;
  const seasons=new Set(preds.map(p=>p.date.slice(0,4)));
  const teams=new Set(preds.flatMap(p=>[teamKey(p.home),teamKey(p.away)]));
  // held-out test = last 30%
  const tStart=Math.floor(n*0.7);const test=preds.slice(tStart);
  const tBins=Array.from({length:10},()=>({pred:[],obs:[]}));
  for(const p of test){const bi=Math.min(9,Math.floor(p.conf*10));tBins[bi].pred.push(p.conf);tBins[bi].obs.push(p.pred===p.actual?1:0);}
  const tUsed=tBins.filter(b=>b.pred.length);
  const testCal=tUsed.length?tUsed.reduce((s,b)=>s+Math.abs(b.pred.reduce((x,y)=>x+y,0)/b.pred.length-b.obs.reduce((x,y)=>x+y,0)/b.obs.length),0)/tUsed.length:null;
  const testAcc=test.length?test.filter(p=>p.pred===p.actual).length/test.length:null;
  return {n,correct,accuracy:Math.round(acc*1000)/1000,brier:Math.round(brier*10000)/10000,logLoss:Math.round(logloss*10000)/10000,calibrationError:Math.round(cal*10000)/10000,seasons:[...seasons],teams:teams.size,coverage:1,heldOutTest:{n:test.length,accuracy:testAcc?Math.round(testAcc*1000)/1000:null,calibrationError:testCal?Math.round(testCal*10000)/10000:null}};
}

const cup=await collectCup();
process.stderr.write(`UCL matches collected: ${cup.length}\n`);
const domestic=await collectDomestic();
process.stderr.write(`domestic pool: ${domestic.length}\n`);
const preds=walkForward(cup,domestic);
const m=metrics(preds);
const n=preds.length,vS=Math.floor(n*0.7),tS=Math.floor(n*0.85);const val=preds.slice(vS,tS),test=preds.slice(tS);const T=fitT(val);const testRaw=test.map(p=>({...p,conf:Math.max(...p.probs)}));const testCal=test.map(p=>{const probs=applyTemp(p.probs,T);const pred=probs.indexOf(Math.max(...probs));return {...p,probs,pred,conf:Math.max(...probs)};});const testRawM=calMetrics(testRaw),testCalM=calMetrics(testCal);const report={model:'cross-league-elo-v1',scope:'UEFA Champions League cup backtest',method:'walk-forward, domestic+Elo seeded, no leakage; temperature scaling fit on validation',cupMatches:cup.length,domesticPool:domestic.length,metrics:m,fittedTemperature:T,testRaw:testRawM,testCalibrated:testCalM,generatedAt:new Date().toISOString()};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/cup-backtest-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
