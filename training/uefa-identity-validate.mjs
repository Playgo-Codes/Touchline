// Validate the cup identity bridge against the real UEFA dataset:
// every OpenFootball fixture must resolve, with no cross-club collisions.
import {teamKey} from '../src/multi-league.mjs';
import {resolveCupIdentity} from '../src/cup-identity.mjs';
import {readFileSync} from 'node:fs';

const pool=JSON.parse(readFileSync('training/data-cache/domestic-pool.json','utf8')).matches;
const poolKeys=[...new Set(pool.flatMap(m=>[teamKey(m.home),teamKey(m.away)]))].filter(Boolean);
const poolSet=new Set(poolKeys);

// Reconstruct the UEFA fixture set from the cached OpenFootball sources.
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
  rows.push({league,season,date,home:strip(match[1]),away:strip(match[2])});
 }
 return rows;
}
const sources=[['2022-23','cl'],['2023-24','cl'],['2024-25','cl'],['2025-26','cl'],['2022-23','el'],['2023-24','el'],['2024-25','el'],['2025-26','el'],['2022-23','conf'],['2023-24','conf'],['2024-25','conf'],['2025-26','conf']];
const uefa=[];
for(const [folder,code] of sources){
 try{
  const text=JSON.parse(readFileSync(`training/data-cache/openfootball-${folder}-${code}.json`,'utf8')).text;
  uefa.push(...parseOpenFootball(text,'UEFA',Number(folder.slice(0,4))));
 }catch{}
}
console.error('UEFA rows:',uefa.length);

let unresolved=0;
const methods={};
const mappings=new Map(); // resolved key -> source names
for(const m of uefa){
 const home=resolveCupIdentity(m.home,poolSet);
 const away=resolveCupIdentity(m.away,poolSet);
 if(!home||!away||home.key===away.key){unresolved++;console.error('UNRESOLVED:',m.home,'v',m.away,home?.key,away?.key);continue;}
 methods[home.method]=(methods[home.method]||0)+1;
 methods[away.method]=(methods[away.method]||0)+1;
 for(const [name,res] of [[m.home,home],[m.away,away]]){
  if(!mappings.has(res.key))mappings.set(res.key,new Set());
  mappings.get(res.key).add(name);
 }
}
console.error('unresolved fixtures:',unresolved);
console.error('methods:',JSON.stringify(methods));
// Cross-club collision check: a resolved key claiming two DIFFERENT source
// names is fine only for legal-form variants; report all for manual review.
const multi=[...mappings.entries()].filter(([,names])=>names.size>1);
console.error('keys with multiple source names:',multi.length);
for(const [key,names] of multi)console.error(' ',key,'<-',JSON.stringify([...names]));
// Pool collisions: UEFA-only canonical keys that accidentally equal a pool key
// belonging to a different club would silently merge ratings.
const selfCanonical=[...mappings.entries()].filter(([key])=>poolSet.has(key));
console.error('resolved keys that are also pool keys:',selfCanonical.length);
