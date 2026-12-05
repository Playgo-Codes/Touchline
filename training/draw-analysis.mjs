import {readFileSync} from 'node:fs';
import {fetchHistorical,historicalLeagues} from '../src/historical.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast,recalibrateDraw} from '../src/ensemble-engine.mjs';
import {applyTemperature} from '../src/recommendation-engine.mjs';
import {wilsonInterval} from '../src/confidence-interval.mjs';

const CACHE='training/data-cache';
const SEASONS=[2021,2022,2023,2024,2025];

async function cachedFetch(league,year){
 const file=`${CACHE}/${league.replace(/\s+/g,'-')}-${year}.json`;
 try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}
}
const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);

console.error('Loading cached data...');
const leaguesData={};
for(const league of Object.keys(historicalLeagues)){
 leaguesData[league]=[];
 for(const year of SEASONS){
  const data=await cachedFetch(league,year);
  if(data)leaguesData[league].push(...data.matches);
 }
}

// Walk-forward
const rows=[];
const books=new Map(Object.keys(historicalLeagues).map(l=>[l,new StrengthBook()]));
const leagueRows=new Map(Object.keys(historicalLeagues).map(l=>[l,[]]));
const stream=[];
for(const[l,ms]of Object.entries(leaguesData))for(const m of ms)stream.push({...m,league:l});
stream.sort((a,b)=>a.date.localeCompare(b.date));
let pd=null,pr=[];
function flush(){for(const m of pr){books.get(m.league).add(m);leagueRows.get(m.league).push(m);}pr=[];}
for(const m of stream){
 if(pd!==m.date){flush();pd=m.date;}
 const book=books.get(m.league),rs=leagueRows.get(m.league);
 const champion=estimateGoals(rs,m.home,m.away,m.date)||null;
 const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'league',book,champion,options:{drawInflation:1}});
 if(f)rows.push({league:m.league,home:m.home,away:m.away,actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,probs:f.probs,games:f.games,agreement:f.agreement});
 pr.push(m);
}
flush();

const testStart=Math.floor(rows.length*0.80);
const test=rows.slice(testStart);
console.log('Test holdout:', test.length, 'matches');

// Sweep draw-prob cutoffs at a fixed team-prob threshold
console.log('\n=== DRAW-PROB FILTER SWEEP (team prob >= 0.55) ===');
for(const maxDraw of [0.18,0.20,0.22,0.24,0.26,0.28,0.30,0.32,0.34,0.36,0.38,0.40,1.0]){
 const recs=test.filter(r=>{
  const p=r.probs;
  const top=p[0]>=p[2]?0:2;
  if(p[0]===p[2])return false;
  if(p[top]<0.55)return false;
  if(p[1]>maxDraw)return false;
  return true;
 });
 const won=recs.filter(r=>(r.actual===(r.probs[0]>=r.probs[2]?0:2))&&r.actual!==1).length;
 const drawLosses=recs.filter(r=>r.actual===1).length;
 const oppLosses=recs.length-won-drawLosses;
 const accuracy=recs.length?won/recs.length:0;
 const coverage=recs.length/test.length;
 const ci=wilsonInterval(won,recs.length);
 console.log(`maxDraw=${maxDraw.toFixed(2)}: settled=${recs.length} won=${won} drawLoss=${drawLosses} oppLosses=${oppLosses} acc=${(accuracy*100).toFixed(1)}% cov=${(coverage*100).toFixed(1)}% CI=[${(ci[0]*100).toFixed(1)},${(ci[1]*100).toFixed(1)}]`);
}

// Dual-threshold sweep
console.log('\n=== DUAL-THRESHOLD SWEEP (team prob x draw prob) ===');
for(const teamThresh of [0.45,0.50,0.55,0.60]){
 for(const maxDraw of [0.22,0.26,0.30,0.34,1.0]){
  const recs=test.filter(r=>{
   const p=r.probs;
   const top=p[0]>=p[2]?0:2;
   if(p[0]===p[2])return false;
   if(p[top]<teamThresh)return false;
   if(p[1]>maxDraw)return false;
   return true;
  });
  const won=recs.filter(r=>(r.actual===(r.probs[0]>=r.probs[2]?0:2))&&r.actual!==1).length;
  const accuracy=recs.length?won/recs.length:0;
  const coverage=recs.length/test.length;
  console.log(`team>=${teamThresh} draw<=${maxDraw}: settled=${recs.length} acc=${(accuracy*100).toFixed(1)}% cov=${(coverage*100).toFixed(1)}%`);
 }
}
