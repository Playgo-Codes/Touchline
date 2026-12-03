import {feedLeagues} from './live.mjs';
const required={GK:['saves','cleanSheets','goalsConceded'],DF:['tackles','interceptions','clearances','goals'],MF:['keyPasses','assists','interceptions','goals'],FW:['goals','assists','shotsOnTarget']};
export function parseRosterEvidence(payload,league,code,teamId,url,now=Date.now()){
 const athletes=Array.isArray(payload?.athletes)?payload.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const rows=[];
 for(const a of athletes){
 const position=({G:'GK',GK:'GK',D:'DF',DF:'DF',M:'MF',MF:'MF',F:'FW',FW:'FW'})[a.position?.abbreviation];
 if(!required[position]||!a.id||!a.displayName)continue;
 for(const g of Array.isArray(a.statistics)?a.statistics:[]){
 const season=g.season?.year;
 if(!Number.isInteger(season)||g.league?.slug!==code||g.scope!=='competition-season'||!Array.isArray(g.stats))continue;
 const stats=Object.fromEntries(g.stats.filter(s=>typeof s.name==='string'&&Number.isFinite(s.value)&&s.value>=0).map(s=>[s.name,s.value]));
 if(!Number.isFinite(stats.minutesPlayed)||stats.minutesPlayed<=0||!required[position].every(k=>Number.isFinite(stats[k])))continue;
 rows.push({id:String(a.id),name:a.displayName,league,season:String(season),position,minutes:stats.minutesPlayed,stats:Object.fromEntries(required[position].map(k=>[k,stats[k]])),provenance:{provider:'ESPN',recordId:[code,season,a.id].join(':'),url,retrievedAt:new Date(now).toISOString()},teamId});
 }
 }
 return rows;
}
export async function collectPlayerEvidence(env,storage,league,now=Date.now()){
 const code=feedLeagues.find(([name])=>name===league)?.[1];if(!code)return;
 const snapshot=await storage.get('rank-snapshot:'+league);
 const ids=[...new Set((snapshot?.teams||[]).map(t=>String(t.id)).filter(id=>/^\d{1,12}$/.test(id)))];
 if(!ids.length)return {state:'insufficient teams',rows:0};
 const cursorKey='player-collector-cursor:'+league,cursor=(await storage.get(cursorKey)||0)%ids.length,id=ids[cursor];
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id+'/roster';
 const response=await fetch(url,{signal:AbortSignal.timeout(5000)});
 if(!response.ok)return {state:'provider unavailable',rows:0};
 const payload=await response.json();
 const athletes=Array.isArray(payload?.athletes)?payload.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const groups=athletes.flatMap(a=>Array.isArray(a.statistics)?a.statistics:[]);
 const schema={athletes:athletes.length,statGroups:groups.length,groupKeys:[...new Set(groups.flatMap(g=>Object.keys(g||{})))].slice(0,40),metricNames:[...new Set(groups.flatMap(g=>(Array.isArray(g.stats)?g.stats:[]).map(x=>x.name).filter(n=>typeof n==='string')))].slice(0,80)};
 const rows=parseRosterEvidence(payload,league,code,id,url,now);
 const key='player-rank-evidence:v1:'+league,previous=await env.LIVE_CACHE.get(key,'json');
 if(rows.length){const retained=(previous?.rows||[]).filter(r=>r.teamId!==id&&Date.parse(r.provenance?.retrievedAt)>now-7*86400000);await env.LIVE_CACHE.put(key,JSON.stringify({rows:[...retained,...rows],checkedAt:new Date(now).toISOString()}),{expirationTtl:604800});}
 await storage.put(cursorKey,(cursor+1)%ids.length);
 return {state:rows.length?'collected':'unsupported or incomplete provider schema',rows:rows.length,teamId:id,schema};
}
