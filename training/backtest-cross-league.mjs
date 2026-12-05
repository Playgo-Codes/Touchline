// Walk-forward backtest for the cross-league Elo model on REAL football-data.co.uk data.
// No leakage: Elo is updated AFTER each forecast. Prints + writes a JSON report.
// Run: node training/backtest-cross-league.mjs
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
    try{const data=await fetchHistorical(league,year);out.push(...data.matches);process.stderr.write(`fetched ${league} ${year}: ${data.matches.length}\n`);}
    catch(e){process.stderr.write(`skip ${league} ${year}: ${e.message}\n`);}
  }
  return out;
}

function walkForward(matches){
  const ratings=new Map();
  const rows=[...matches].sort((a,b)=>a.date.localeCompare(b.date));
  const preds=[];let seen=0;
  const R=(k)=>ratings.get(k)??{rating:CFG.init,games:0};
  for(const m of rows){
    const kh=teamKey(m.home),ka=teamKey(m.away);
    if(!kh||!ka||kh===ka){seen++;continue;}
    if(seen>=CFG.minPool){
      const h=R(kh),a=R(ka);
      const hR=h.rating+(CFG.init-h.rating)*Math.max(0,1-h.games/CFG.minGames);
      const aR=a.rating+(CFG.init-a.rating)*Math.max(0,1-a.games/CFG.minGames);
      const diff=hR-aR+CFG.homeAdv;
      const gd=diff/CFG.eloPerGoal;
      const hg=Math.max(0.2,Math.min(4,(CFG.totalGoals+gd)/2));
      const ag=Math.max(0.2,Math.min(4,(CFG.totalGoals-gd)/2));
      const f=probabilityForecast(m.home,m.away,{homeGoals:hg,awayGoals:ag,model:'cross-league-elo-v1'});
      const actual=m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2;
      preds.push({league:m.league,date:m.date,probs:f.probs,actual,pred:f.probs.indexOf(Math.max(...f.probs)),conf:Math.max(...f.probs),homeGames:h.games,awayGames:a.games});
    }
    // update AFTER forecasting (no leakage)
    const h=R(kh),a=R(ka);
    const eH=1/(1+Math.pow(10,-((h.rating-a.rating+CFG.homeAdv)/400)));
    const sH=m.homeGoals>m.awayGoals?1:m.homeGoals===m.awayGoals?0.5:0;
    const margin=Math.min(3,1+Math.abs(m.homeGoals-m.awayGoals)*0.15);
    const delta=CFG.k*margin*(sH-eH);
    h.rating+=delta;a.rating-=delta;h.games++;a.games++;
    ratings.set(kh,h);ratings.set(ka,a);
    seen++;
  }
  return {preds,total:rows.length};
}

function metrics(preds){
  const n=preds.length;if(!n)return null;
  const correct=preds.filter(p=>p.pred===p.actual).length;
  const accuracy=correct/n;
  const brier=preds.reduce((s,p)=>{const oh=[0,0,0];oh[p.actual]=1;return s+p.probs.reduce((a,x,i)=>a+(x-oh[i])**2,0)},0)/n;
  const eps=1e-12;
  const logloss=preds.reduce((s,p)=>s-Math.log(Math.max(eps,p.probs[p.actual])),0)/n;
  const bins=Array.from({length:10},(_,i)=>({lo:i/10,hi:(i+1)/10,pred:[],obs:[]}));
  for(const p of preds){const bi=Math.min(9,Math.floor(p.conf*10));bins[bi].pred.push(p.conf);bins[bi].obs.push(p.pred===p.actual?1:0);}
  const used=bins.filter(b=>b.pred.length);
  const cal=used.reduce((s,b)=>s+Math.abs(b.pred.reduce((x,y)=>x+y,0)/b.pred.length-b.obs.reduce((x,y)=>x+y,0)/b.obs.length),0)/used.length;
  const counts=[0,0,0];for(const p of preds)counts[p.actual]++;
  const maj=Math.max(...counts)/n;
  // high-confidence cohort (>=0.6 predicted prob)
  const hc=preds.filter(p=>p.conf>=0.6);
  const hcCorrect=hc.filter(p=>p.pred===p.actual).length;
  return {n,correct,accuracy:Math.round(accuracy*1000)/1000,majorityBaseline:Math.round(maj*1000)/1000,brier:Math.round(brier*10000)/10000,logLoss:Math.round(logloss*10000)/10000,calibrationError:Math.round(cal*10000)/10000,highConfidence60:{n:hc.length,correct:hcCorrect,winRate:hc.length?Math.round(hcCorrect/hc.length*1000)/1000:null}};
}

const matches=await collect();
process.stderr.write(`total matches: ${matches.length}\n`);
const {preds,total}=walkForward(matches);
const overall=metrics(preds);
const byLeague={};
for(const lg of LEAGUES){const sub=preds.filter(p=>p.league===lg);if(sub.length)byLeague[lg]=metrics(sub);}
const report={model:'cross-league-elo-v1',method:'walk-forward, strict chronological, pooled multi-league Elo, no leakage',dataSources:['football-data.co.uk'],leagues:LEAGUES,seasons:SEASONS,totalMatches:total,evaluated:preds.length,coverage:Math.round(preds.length/total*1000)/1000,overall,byLeague,generatedAt:new Date().toISOString()};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/cross-league-backtest-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
