import {readFileSync} from 'node:fs';
import {historicalLeagues} from '../src/historical.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';
import {applyTemperature} from '../src/recommendation-engine.mjs';
import {wilsonInterval} from '../src/confidence-interval.mjs';

const CACHE='training/data-cache';
const SEASONS=[2021,2022,2023,2024,2025];

async function cachedFetch(league,year){
 const file=`${CACHE}/${league.replace(/\s+/g,'-')}-${year}.json`;
 try{return JSON.parse(readFileSync(file,'utf8'));}catch{return null;}
}

console.error('Loading...');
const leaguesData={};
for(const league of Object.keys(historicalLeagues)){
 leaguesData[league]=[];
 for(const year of SEASONS){const d=await cachedFetch(league,year);if(d)leaguesData[league].push(...d.matches);}
}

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
 if(f)rows.push({league:m.league,home:m.home,away:m.away,actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,probs:f.probs,games:f.games,agreement:f.agreement,elo:[f.elo[0],f.elo[1]],components:f.components});
 pr.push(m);
}
flush();

const testStart=Math.floor(rows.length*0.80);
const test=rows.slice(testStart);
console.log('Test holdout:', test.length);

// Draw-specialist signal: if the ensemble's draw probability is in a "danger zone"
// (0.24–0.32), the fixture is draw-prone. We can use the SPREAD between the two
// team probabilities as an additional signal: narrow spread → draw-prone.
// 
// Strategy: recommend only when (teamProb >= threshold) AND (drawProb < maxDraw)
// AND (teamSpread > minSpread) where teamSpread = |p[0]-p[2]|
//
// Also try: use the Elo rating difference as a draw-risk signal.
// Small Elo diff → draw-prone.

console.log('\n=== TRIPLE-THRESHOLD: team prob × draw prob × team spread ===');
for(const teamThresh of [0.50,0.55,0.60]){
 for(const maxDraw of [0.22,0.26,0.30]){
  for(const minSpread of [0.10,0.15,0.20,0.0]){
   const recs=test.filter(r=>{
    const p=r.probs;
    const top=p[0]>=p[2]?0:2;
    if(p[0]===p[2])return false;
    if(p[top]<teamThresh)return false;
    if(p[1]>maxDraw)return false;
    if(Math.abs(p[0]-p[2])<minSpread)return false;
    return true;
   });
   const won=recs.filter(r=>(r.actual===(r.probs[0]>=r.probs[2]?0:2))&&r.actual!==1).length;
   const accuracy=recs.length?won/recs.length:0;
   const coverage=recs.length/test.length;
   const ci=wilsonInterval(won,recs.length);
   console.log(`team>=${teamThresh} draw<=${maxDraw} spread>=${minSpread}: settled=${recs.length} acc=${(accuracy*100).toFixed(1)}% cov=${(coverage*100).toFixed(1)}% CI=[${(ci[0]*100).toFixed(1)},${(ci[1]*100).toFixed(1)}]`);
  }
 }
}

// Try: use component model agreement as a draw-risk signal
console.log('\n=== AGREEMENT-FILTERED SWEEP ===');
for(const teamThresh of [0.50,0.55,0.60]){
 for(const maxDraw of [0.22,0.26,0.30]){
  for(const minAgree of ['agreement','partial']){
   const recs=test.filter(r=>{
    const p=r.probs;
    const top=p[0]>=p[2]?0:2;
    if(p[0]===p[2])return false;
    if(p[top]<teamThresh)return false;
    if(p[1]>maxDraw)return false;
    if(!r.agreement)return false;
    const rank={agreement:3,partial:2,disagreement:1,unavailable:0};
    if((rank[r.agreement.state]||0)<(rank[minAgree]||2))return false;
    return true;
   });
   const won=recs.filter(r=>(r.actual===(r.probs[0]>=r.probs[2]?0:2))&&r.actual!==1).length;
   const accuracy=recs.length?won/recs.length:0;
   const coverage=recs.length/test.length;
   const ci=wilsonInterval(won,recs.length);
   console.log(`team>=${teamThresh} draw<=${maxDraw} agree>=${minAgree}: settled=${recs.length} acc=${(accuracy*100).toFixed(1)}% cov=${(coverage*100).toFixed(1)}% CI=[${(ci[0]*100).toFixed(1)},${(ci[1]*100).toFixed(1)}]`);
  }
 }
}

// The key question: what is the BEST possible accuracy at 75% coverage?
// Try very low thresholds with aggressive draw filtering
console.log('\n=== MAXIMUM COVERAGE SWEEP (target 75% coverage) ===');
for(const teamThresh of [0.40,0.42,0.44,0.46,0.48]){
 for(const maxDraw of [0.30,0.32,0.34,0.36,0.38,0.40,1.0]){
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
  if(coverage>=0.70){
   const ci=wilsonInterval(won,recs.length);
   console.log(`team>=${teamThresh} draw<=${maxDraw}: settled=${recs.length} acc=${(accuracy*100).toFixed(1)}% cov=${(coverage*100).toFixed(1)}% CI=[${(ci[0]*100).toFixed(1)},${(ci[1]*100).toFixed(1)}]`);
  }
 }
}
