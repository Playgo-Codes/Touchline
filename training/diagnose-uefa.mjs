// Diagnostic: confusion matrix for UEFA cup forecasts in the pooled walk-forward.
import {fetchHistorical,historicalLeagues} from '../src/historical.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {existsSync,readFileSync} from 'node:fs';

const CLUB_TOKENS=new Set(['fc','cf','ac','as','sc','afc','sk','fk','bk','jk','ss','ssc','acf','bc','aca','vfb','vfl','bv','bsc','tsv','sv','kv','kaa','kvc','ogc','losc','rc','cd','rcd','ud','sd','us','cp','clube','club','calcio','04','1','1899','1926','1907','1913']);
const CUP_ALIASES={'paris saint germain fc':'paris sg','paris saint germain':'paris sg','olympique lyonnais':'lyon','olympique de marseille':'marseille','olympique marseille':'marseille','stade rennais fc':'rennes','stade brestois 29':'brest','stade brestois':'brest','stade de reims':'reims','stade reims':'reims','newcastle united fc':'newcastle united','tottenham hotspur fc':'tottenham hotspur','west ham united fc':'west ham','brighton hove albion fc':'brighton','brighton and hove albion fc':'brighton','manchester united fc':'manchester united','manchester city fc':'manchester city','wolverhampton wanderers fc':'wolves','wolverhampton fc':'wolves','1 fc union berlin':'union berlin','eintracht frankfurt ag':'ein frankfurt','sc freiburg ag':'freiburg','bayer 04 leverkusen':'bayer leverkusen'};
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

const pool=[];
for(const league of Object.keys(historicalLeagues))for(const year of [2021,2022,2023,2024,2025]){
 const file=`training/data-cache/${league.replace(/\s+/g,'-')}-${year}.json`;
 if(existsSync(file)){const d=JSON.parse(readFileSync(file,'utf8'));pool.push(...d.matches.map(m=>({league,date:m.date,home:teamKey(m.home),away:teamKey(m.away),homeGoals:m.homeGoals,awayGoals:m.awayGoals})));}
}
const poolKeys=[...new Set(pool.flatMap(m=>[m.home,m.away]))].filter(Boolean);
const stripTokens=n=>{const t=n.split(' ').filter(x=>!CLUB_TOKENS.has(x));const s=t.join(' ').trim();return s||n;};
const resolve=name=>{
 const k=teamKey(name);
 if(!k)return null;
 if(CUP_ALIASES[k]&&poolKeys.includes(CUP_ALIASES[k]))return CUP_ALIASES[k];
 if(poolKeys.includes(k))return k;
 const b=poolKeys.filter(pk=>pk===k||pk.startsWith(k+' ')||k.startsWith(pk+' ')||pk.endsWith(' '+k)||k.endsWith(' '+pk));
 if(b.length===1)return b[0];
 const st=stripTokens(k);
 if(st!==k){const s=poolKeys.filter(pk=>pk===st||stripTokens(pk)===st);if(s.length===1)return s[0];}
 return null;
};
function parseOF(text,league,season){
 let date=null;const rows=[];
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  const d=line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/);
  if(d){const m=months.indexOf(d[2]),y=m>=6?season:season+1;date=new Date(Date.UTC(y,m,Number(d[3]))).toISOString().slice(0,10);continue;}
  if(!line.includes(' v '))continue;
  const mm=line.match(/^(?:\d{2}:\d{2}\s+)?(.+?)\s+v\s+(.+?)\s+(\d{1,2})-(\d{1,2})(?:\s+\(\d{1,2}-\d{1,2}\))?$/);
  if(!mm||!date)continue;
  rows.push({league,date,home:mm[1].replace(/\s+\([A-Z]{3}\)$/,'').trim(),away:mm[2].replace(/\s+\([A-Z]{3}\)$/,'').trim(),homeGoals:Number(mm[3]),awayGoals:Number(mm[4])});
 }
 return rows;
}
const uefa=[];
for(const [league,season,code] of [['UEFA Champions League',2024,'cl'],['UEFA Europa League',2024,'el'],['UEFA Europa League',2022,'el'],['UEFA Europa League',2023,'el']]){
 const file=`training/data-cache/openfootball-${season}-${String(season+1).slice(-2)}-${code}.json`;
 if(!existsSync(file))continue;
 const text=JSON.parse(readFileSync(file,'utf8')).text;
 for(const m of parseOF(text,league,season)){
  const h=resolve(m.home),a=resolve(m.away);
  if(h&&a&&h!==a)uefa.push({...m,homeKey:h,awayKey:a});
 }
}
console.log('resolved UEFA fixtures:',uefa.length);
const book=new StrengthBook();
const byDate=[...pool].sort((x,y)=>x.date.localeCompare(y.date));
let i=0;
const confusion={};
let calibratedHome=0;
for(const m of uefa.sort((x,y)=>x.date.localeCompare(y.date))){
 while(i<byDate.length&&byDate[i].date<m.date){book.add(byDate[i]);i++;}
 const f=ensembleForecast({home:m.homeKey,away:m.awayKey,cutoff:m.date,mode:'pool',book});
 if(!f)continue;
 const pred=['H','D','A'][f.probs.indexOf(Math.max(...f.probs))];
 const actual=m.homeGoals>m.awayGoals?'H':m.homeGoals===m.awayGoals?'D':'A';
 confusion[pred]=confusion[pred]||{};confusion[pred][actual]=(confusion[pred][actual]||0)+1;
 if(m.league==='UEFA Europa League'&&calibratedHome++<15)console.log(m.date,m.home.slice(0,20),'v',m.away.slice(0,20),m.homeGoals+'-'+m.awayGoals,'pred',pred,f.probs.map(p=>p.toFixed(2)).join('/'),'elo',f.elo.join('/'));
}
console.log('confusion (rows=pred, cols=actual):',JSON.stringify(confusion));
