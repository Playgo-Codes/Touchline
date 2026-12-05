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
 let ids=[...new Set((snapshot?.teams||[]).map(t=>String(t.id)).filter(id=>/^\d{1,12}$/.test(id)))];
 if(!ids.length){
 const response=await fetch('https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams?limit=100',{signal:AbortSignal.timeout(5000)});
 if(!response.ok)return {state:'team discovery unavailable',rows:0};
 const payload=await response.json();
 ids=[...new Set((payload.sports||[]).flatMap(s=>(s.leagues||[]).flatMap(l=>(l.teams||[]).map(t=>String(t.team?.id)))).filter(id=>/^\d{1,12}$/.test(id)))];
 }
 if(!ids.length)return {state:'insufficient teams',rows:0};
 const cursorKey='player-collector-cursor:'+league,cursor=(await storage.get(cursorKey)||0)%ids.length,id=ids[cursor];
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id+'/roster';
 await storage.put(cursorKey,(cursor+1)%ids.length);
 const response=await fetch(url,{signal:AbortSignal.timeout(5000)});
 if(!response.ok)return {state:'provider unavailable',rows:0};
 const payload=await response.json();
 const athletes=Array.isArray(payload?.athletes)?payload.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const groups=athletes.flatMap(a=>Array.isArray(a.statistics)?a.statistics:(a.statistics?.splits?.categories||[]));
 const schema={athletes:athletes.length,statGroups:groups.length,groupKeys:[...new Set(groups.flatMap(g=>Object.keys(g||{})))].slice(0,40),metricNames:[...new Set(groups.flatMap(g=>(Array.isArray(g.stats)?g.stats:[]).map(x=>x.name).filter(n=>typeof n==='string')))].slice(0,80)};
 const rows=parseRosterEvidence(payload,league,code,id,url,now);
 const observed=athletes.flatMap(a=>{
 const categories=a.statistics?.splits?.categories;
 if(!a.id||!Array.isArray(categories))return [];
 const stats=Object.fromEntries(categories.flatMap(c=>Array.isArray(c.stats)?c.stats:[]).filter(x=>typeof x.name==='string'&&Number.isFinite(x.value)&&x.value>=0).map(x=>[x.name,x.value]));
 return [{id:String(a.id),name:a.displayName||a.fullName||null,position:a.position?.abbreviation??null,stats}];
 });
 await storage.put('player-observed:'+league+':'+id,{league,teamId:id,season:payload.season??null,scope:'Provider roster totals; competition scope and minutes not established',rows:observed,checkedAt:new Date(now).toISOString(),source:url});
 const observations=parseRosterObservations(payload,league,code,id,url,now);
 const verifiedNames={'eng.1':'English Premier League','eng.fa':'English FA Cup','uefa.champions':'UEFA Champions League','esp.1':'Spanish LALIGA','ger.1':'German Bundesliga','ita.1':'Italian Serie A','fra.1':'French Ligue 1','ned.1':'Dutch Eredivisie','por.1':'Portuguese Primeira Liga','eng.2':'English League Championship','sco.1':'Scottish Premiership','bel.1':'Belgian Pro League','tur.1':'Turkish Super Lig','ksa.1':'Saudi Pro League','uefa.europa.conf':'UEFA Conference League','uefa.europa':'UEFA Europa League','caf.champions':'CAF Champions League','caf.confed':'CAF Confederation Cup','caf.nations':'Africa Cup of Nations','fifa.world':'FIFA World Cup'};
 const expected=verifiedNames[code];
 let completedMatches=null;
 if(expected&&Number.isInteger(payload.season?.year)){
 try{
 const scheduleUrl='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id+'/schedule?season='+payload.season.year;
 const scheduleResponse=await fetch(scheduleUrl,{signal:AbortSignal.timeout(5000)});
 if(scheduleResponse.ok){
 const schedule=await scheduleResponse.json();
 const events=Array.isArray(schedule.events)?schedule.events:[];
 const completed=new Set(events.filter(e=>e.season?.year===payload.season.year&&e.competitions?.some(c=>c.status?.type?.completed===true&&c.competitors?.some(t=>String(t.team?.id)===id))).map(e=>String(e.id||'')).filter(Boolean));
 if(completed.size)completedMatches=completed.size;
 }
 }catch{}
 }
 const year=payload.season?.year;
 const seasonLabel=['caf.nations','fifa.world'].includes(code)?String(year):year+'-'+String(year+1).slice(-2);
 const eligible=expected&&Number.isInteger(year)&&payload.season?.displayName===seasonLabel+' '+expected&&Number.isInteger(completedMatches)?observations.filter(r=>r.stats.appearances<=completedMatches).map(r=>({...r,position:({G:'GK',D:'DF',M:'MF',F:'FW'})[r.position],scope:'experimental competition roster totals',competitionCode:code})).filter(r=>r.position):[];
 const appearanceKey='player-appearance-evidence:v1:'+league;
 const oldEvidence=await env.LIVE_CACHE.get(appearanceKey,'json');
 const retainedAppearance=(oldEvidence?.rows||[]).filter(r=>r.teamId!==id&&Date.parse(r.provenance?.retrievedAt)>now-7*86400000);
 await env.LIVE_CACHE.put(appearanceKey,JSON.stringify({rows:[...retainedAppearance,...eligible]}),{expirationTtl:604800});
 await env.LIVE_CACHE.put('player-roster-observations:v1:'+league+':'+id,JSON.stringify({rows:observations}),{expirationTtl:604800});
 const key='player-rank-evidence:v1:'+league,previous=await env.LIVE_CACHE.get(key,'json');
 if(rows.length){const retained=(previous?.rows||[]).filter(r=>r.teamId!==id&&Date.parse(r.provenance?.retrievedAt)>now-7*86400000);await env.LIVE_CACHE.put(key,JSON.stringify({rows:[...retained,...rows],checkedAt:new Date(now).toISOString()}),{expirationTtl:604800});}
 
 return {state:rows.length?'collected':'unsupported or incomplete provider schema',rows:rows.length,teamId:id,schema,observedPlayers:observations.length,appearanceEligible:eligible.length,completedMatches};
}

export function parseRosterObservations(payload,league,code,teamId,url,now=Date.now()){
 const season=payload?.season?.year;
 if(!Number.isInteger(season)||String(payload?.team?.id)!==String(teamId))return [];
 return (Array.isArray(payload.athletes)?payload.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[]).flatMap(a=>{
 const legacy=a.statistics?.splits?.type==='total'?(a.statistics.splits.categories||[]).flatMap(c=>c.stats||[]):null;
 const current=Array.isArray(a.statistics)?a.statistics.flatMap(g=>Array.isArray(g?.stats)?g.stats:[]):null;
 const rawStats=legacy??current;
 if(!rawStats||!a.id||!(a.displayName||a.fullName))return [];
 const stats=Object.fromEntries(rawStats.filter(x=>typeof x?.name==='string').map(x=>[x.name,Number.isFinite(x.value)?x.value:Number(x.displayValue)]).filter(([,v])=>Number.isFinite(v)&&v>=0));
 if(!Number.isInteger(stats.appearances)||stats.appearances<=0)return [];
 return [{id:String(a.id),name:a.displayName||a.fullName,position:a.position?.abbreviation??null,league,season:String(season),teamId,stats,scope:'Roster total; competition scope not independently confirmed',provenance:{provider:'ESPN',url,recordId:[code,season,teamId,a.id].join(':'),retrievedAt:new Date(now).toISOString()}}];
 });
}
