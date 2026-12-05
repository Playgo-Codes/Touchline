// Sweep pool-mode home-advantage factors for UEFA competitions.
import {historicalLeagues} from '../src/historical.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {resolveCupIdentity} from '../src/cup-identity.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';
import {readFileSync} from 'node:fs';

const pool=JSON.parse(readFileSync('training/data-cache/domestic-pool.json','utf8')).matches;
const poolSet=new Set(pool.flatMap(m=>[teamKey(m.home),teamKey(m.away)]).filter(Boolean));
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function parseOpenFootball(text,league,season){
 const rows=[];let date=null;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  const d=line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/);
  if(d){const m=months.indexOf(d[2]),y=m>=6?season:season+1;date=m>=0?new Date(Date.UTC(y,m,Number(d[3]))).toISOString().slice(0,10):null;continue;}
  if(!line.includes(' v '))continue;
  const match=line.match(/^(?:\d{2}:\d{2}\s+)?(.+?)\s+v\s+(.+?)\s+(\d{1,2})-(\d{1,2})(?:\s+\(\d{1,2}-\d{1,2}\))?$/);
  if(!match||!date)continue;
  const strip=name=>name.replace(/\s+\([A-Z]{3}\)$/,'').trim();
  rows.push({league,season,date,home:strip(match[1]),away:strip(match[2]),homeGoals:Number(match[3]),awayGoals:Number(match[4])});
 }
 return rows;
}
const sources=[['UEFA Champions League','2022-23','cl'],['UEFA Champions League','2023-24','cl'],['UEFA Champions League','2024-25','cl'],['UEFA Champions League','2025-26','cl'],['UEFA Europa League','2022-23','el'],['UEFA Europa League','2023-24','el'],['UEFA Europa League','2024-25','el'],['UEFA Europa League','2025-26','el'],['UEFA Conference League','2022-23','conf'],['UEFA Conference League','2023-24','conf'],['UEFA Conference League','2024-25','conf'],['UEFA Conference League','2025-26','conf']];
const uefa=[];
for(const [league,folder,code] of sources){
 try{
  const text=JSON.parse(readFileSync(`training/data-cache/openfootball-${folder}-${code}.json`,'utf8')).text;
  uefa.push(...parseOpenFootball(text,league,Number(folder.slice(0,4))));
 }catch{}
}
const uefaRows=uefa.map(m=>{
 const home=resolveCupIdentity(m.home,poolSet)?.key,away=resolveCupIdentity(m.away,poolSet)?.key;
 return home&&away&&home!==away?{league:m.league,date:m.date,home,away,homeGoals:m.homeGoals,awayGoals:m.awayGoals}:null;
}).filter(Boolean);

const stream=[...pool.map(m=>({league:m.league,date:m.date,home:teamKey(m.home),away:teamKey(m.away),homeGoals:m.homeGoals,awayGoals:m.awayGoals,competition:false})),
 ...uefaRows.map(m=>({...m,competition:true}))]
 .filter(m=>m.home&&m.away&&m.home!==m.away)
 .sort((a,b)=>a.date.localeCompare(b.date)||a.league.localeCompare(b.league));

for(const factor of [0.8,1.0,1.15,1.3]){
 const book=new StrengthBook();
 const results={};
 for(const m of stream){
  if(m.competition){
   const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'pool',book,competition:m.league,options:{poolHomeAdvantageFactor:factor}});
   if(f){
    const actual=m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2;
    const pred=f.probs.indexOf(Math.max(...f.probs));
    const r=results[m.league]??= {n:0,correct:0,home:0,logLoss:0,drawRatePred:0};
    r.n++;r.correct+=Number(pred===actual);r.home+=Number(actual===0);
    r.logLoss-=Math.log(Math.max(1e-15,f.probs[actual]));
    r.drawRatePred+=f.probs[1];
   }
  }
  book.add(m);
 }
 console.log(`\n=== poolHomeAdvantageFactor ${factor} ===`);
 for(const [league,r] of Object.entries(results)){
  const majority=r.home/r.n;
  console.log(`${league.padEnd(24)} n=${String(r.n).padStart(4)} accuracy=${(100*r.correct/r.n).toFixed(1)}% majority(home)=${(100*majority).toFixed(1)}% logLoss=${(r.logLoss/r.n).toFixed(4)} drawPred=${(100*r.drawRatePred/r.n).toFixed(1)}%`);
 }
}
