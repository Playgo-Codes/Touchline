// Diagnostic: reproduce the backtest-cups identity resolution to measure
// unresolved UEFA fixtures and identify which names fail and why.
// Run: node training/uefa-identity-diagnostic.mjs
import {fetchHistorical,historicalLeagues} from '../src/historical.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';

const CACHE='training/data-cache';
const SEASONS=[2021,2022,2023,2024,2025];
const CLUB_TOKENS=new Set(['fc','cf','ac','as','sc','afc','sk','fk','bk','jk','ss','ssc','acf','bc','aca','vfb','vfl','bv','bsc','tsv','sv','kv','kaa','kvc','ogc','losc','rc','cd','rcd','ud','sd','us','cp','clube','club','calcio','04','1','1899','1926','1907','1913']);
const CUP_ALIASES=Object.freeze({
 'paris saint germain fc':'paris sg','paris saint germain':'paris sg',
 'olympique lyonnais':'lyon','olympique de marseille':'marseille','olympique marseille':'marseille',
 'stade rennais fc':'rennes','stade brestois 29':'brest','stade brestois':'brest',
 'stade de reims':'reims','stade reims':'reims','clermont foot 63':'clermont foot','clermont foot':'clermont foot',
 'newcastle united fc':'newcastle united','tottenham hotspur fc':'tottenham hotspur','west ham united fc':'west ham',
 'brighton hove albion fc':'brighton','brighton and hove albion fc':'brighton',
 'manchester united fc':'manchester united','manchester city fc':'manchester city',
 'wolverhampton wanderers fc':'wolves','wolverhampton fc':'wolves',
 'real sociedad de futbol':'real sociedad','athletic bilbao':'athletic bilbao','deportivo alaves sdf':'alaves',
 '1 fc union berlin':'union berlin','borussia vfl monchengladbach':"m'gladbach",'borussia monchengladbach':"m'gladbach",
 'eintracht frankfurt ag':'ein frankfurt','sc freiburg ag':'freiburg','tsv bayer 04 leverkusen':'bayer leverkusen',
 'bayer 04 leverkusen':'bayer leverkusen','sv werder bremen':'werder bremen','werder bremen':'werder bremen',
 'fortuna dusseldorf':'fortuna dusseldorf','hannover 96':'hannover 96','hamburg sv':'hamburg',
 'fiorentina':'fiorentina','hellas verona':'hellas verona','us crema':'cremonese','as cinecitta':'cinecitta'
});

async function cachedJSON(name,loader){
 mkdirSync(CACHE,{recursive:true});
 const file=`${CACHE}/${name}.json`;
 if(existsSync(file)){try{return JSON.parse(readFileSync(file,'utf8'));}catch{}}
 const data=await loader();
 if(data)writeFileSync(file,JSON.stringify(data));
 return data;
}

async function domesticPool(){
 return cachedJSON('domestic-pool',async()=>{
  const matches=[];
  for(const league of Object.keys(historicalLeagues))for(const year of SEASONS){
   try{
    const data=await fetchHistorical(league,year);
    matches.push(...data.matches.map(m=>({league,date:m.date,home:m.home,away:m.away,homeGoals:m.homeGoals,awayGoals:m.awayGoals})));
   }catch{}
  }
  return {matches};
 });
}

function parseOpenFootball(text,league,season){
 const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
 const rows=[];
 let date=null;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  const d=line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/);
  if(d){
   const m=months.indexOf(d[2]),y=m>=6?season:season+1;
   date=m>=0?new Date(Date.UTC(y,m,Number(d[3]))).toISOString().slice(0,10):null;
   continue;
  }
  if(!line.includes(' v '))continue;
  const match=line.match(/^(?:\d{2}:\d{2}\s+)?(.+?)\s+v\s+(.+?)\s+(\d{1,2})-(\d{1,2})(?:\s+\(\d{1,2}-\d{1,2}\))?$/);
  if(!match||!date)continue;
  const strip=name=>name.replace(/\s+\([A-Z]{3}\)$/,'').trim();
  rows.push({league,season,date,home:strip(match[1]),away:strip(match[2]),homeGoals:Number(match[3]),awayGoals:Number(match[4])});
 }
 return rows;
}

async function uefaData(){
 const sources=[
  ['UEFA Champions League','2022-23','cl'],['UEFA Champions League','2023-24','cl'],['UEFA Champions League','2024-25','cl'],['UEFA Champions League','2025-26','cl'],
  ['UEFA Europa League','2022-23','el'],['UEFA Europa League','2023-24','el'],['UEFA Europa League','2024-25','el'],['UEFA Europa League','2025-26','el'],
  ['UEFA Conference League','2022-23','conf'],['UEFA Conference League','2023-24','conf'],['UEFA Conference League','2024-25','conf'],['UEFA Conference League','2025-26','conf']
 ];
 const rows=[];
 for(const [league,folder,code] of sources){
  const url=`https://raw.githubusercontent.com/openfootball/champions-league/master/${folder}/${code}.txt`;
  try{
   const text=await cachedJSON('openfootball-'+folder+'-'+code,async()=>{
    const r=await fetch(url,{signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return {text:await r.text()};
   }).then(d=>d.text);
   const parsed=parseOpenFootball(text,league,Number(folder.slice(0,4)));
   rows.push(...parsed);
   console.error(`${league} ${folder}: ${parsed.length} rows`);
  }catch(e){console.error(`skip ${league} ${folder}: ${e.message}`);}
 }
 return rows;
}

console.error('Collecting domestic pool...');
const pool=(await domesticPool()).matches;
const poolKeys=[...new Set(pool.flatMap(m=>[teamKey(m.home),teamKey(m.away)]))].filter(Boolean);
console.error(`domestic pool: ${pool.length} matches, ${poolKeys.length} teams`);

console.error('Collecting UEFA OpenFootball data...');
const uefa=await uefaData();
console.error(`UEFA rows: ${uefa.length}`);

// Exact resolver from backtest-cups.mjs
function buildResolver(poolKeys){
 const keySet=new Set(poolKeys);
 const stripTokens=name=>{
  const tokens=name.split(' ').filter(t=>!CLUB_TOKENS.has(t));
  const stripped=tokens.join(' ').trim();
  return stripped||name;
 };
 return name=>{
  const k=teamKey(name);
  if(!k)return null;
  if(CUP_ALIASES[k]&&keySet.has(CUP_ALIASES[k]))return CUP_ALIASES[k];
  if(keySet.has(k))return k;
  const b=[...keySet].filter(pk=>pk===k||pk.startsWith(k+' ')||k.startsWith(pk+' ')||pk.endsWith(' '+k)||k.endsWith(' '+pk));
  if(b.length===1)return b[0];
  const stripped=stripTokens(k);
  if(stripped!==k){
   const s=[...keySet].filter(pk=>pk===stripped||stripTokens(pk)===stripped);
   if(s.length===1)return s[0];
  }
  return null;
 };
}
const resolver=buildResolver(poolKeys);
const resolved=[],unresolved=[];
const unresolvedNames=new Map();
for(const m of uefa){
 const home=resolver(m.home),away=resolver(m.away);
 if(home&&away&&home!==away)resolved.push({...m,homeKey:home,awayKey:away});
 else{
  unresolved.push(m);
  for(const [name,key] of [[m.home,home],[m.away,away]]){
   if(!key)unresolvedNames.set(name,(unresolvedNames.get(name)||0)+1);
  }
 }
}
console.error(`resolved: ${resolved.length}, unresolved fixtures: ${unresolved.length}`);
const top=[...unresolvedNames.entries()].sort((a,b)=>b[1]-a[1]);
writeFileSync('training/data-cache/uefa-identity-diagnostic.json',JSON.stringify({
 poolTeams:poolKeys.length,uefaRows:uefa.length,resolved:resolved.length,unresolvedFixtures:unresolved.length,
 unresolvedNames:top
},null,2));
for(const [name,count] of top.slice(0,50))console.error(String(count).padStart(4),name,'->',teamKey(name));
