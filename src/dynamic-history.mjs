import {parseLive,feedLeagues} from './live.mjs';
import {validRegistryEntry,applyEvidence,applyRegistryTransition} from './competition-registry.mjs';
import {readCompetitionRegistry,writeCompetitionRegistry} from './competition-discovery.mjs';
const DAY=86400000,SLOT=30*60000;
export const dynamicHistoryKey=entry=>'discovered-history:v1:'+entry.id;
export function dynamicCandidates(entries){
 const existing=new Set(feedLeagues.map(([,slug])=>slug));
 return entries.filter(e=>validRegistryEntry(e)&&e.provider==='espn'&&e.id==='espn:'+e.providerSlug&&/^[a-z0-9._-]+$/i.test(e.providerSlug)&&!existing.has(e.providerSlug)&&e.gender!=='unknown'&&e.age!=='unknown'&&['researching','collecting','validating','shadow'].includes(e.state)).sort((a,b)=>a.id.localeCompare(b.id));
}
export async function collectDynamicHistory({env,storage,now=Date.now(),fetcher=fetch}){
 const slot=Math.floor(now/SLOT),prior=await storage.get('dynamic-history-monitor');
 if(prior?.slot===slot)return {state:'skipped',skipReason:'not due'};
 const entries=dynamicCandidates(await readCompetitionRegistry(storage));
 if(!entries.length)return {state:'skipped',skipReason:'no eligible discovered competitions'};
 const entry=entries[(prior?.position??0)%entries.length],key=dynamicHistoryKey(entry);
 const old=await env.LIVE_CACHE.get(key,'json');
 const position=((prior?.position??0)+1)%entries.length;
 const date=old?.nextDate||new Date(now-DAY).toISOString().slice(0,10);
 const stamp=Date.parse(date);
 if(!Number.isFinite(stamp)||stamp<now-730*DAY){
 const receipt={slot,position,state:'skipped',competitionId:entry.id,skipReason:'backfill window exhausted'};
 await storage.put('dynamic-history-monitor',receipt);return receipt;
 }
 if(old&&(old.competitionId!==entry.id||old.population!==entry.gender+'-'+entry.age))throw Error('Stored history identity mismatch');
 const url='https://site.api.espn.com/apis/site/v2/sports/soccer/'+entry.providerSlug+'/scoreboard?dates='+date.replace(/-/g,'')+'&limit=500';
 try{
 const response=await fetcher(url,{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('HTTP '+response.status);
 const payload=await response.json();
 if(!Array.isArray(payload.events)||payload.events.length>=500||!payload.leagues?.some(l=>l.slug===entry.providerSlug))throw Error('Unverified scoreboard identity or incomplete payload');
 const rows=new Map((old?.matches||[]).map(m=>[m.providerId,m]));
 for(const m of parseLive(payload,entry.id)){
 if(!m.regulationFinal||!m.homeProviderTeamId||!m.awayProviderTeamId||m.homeProviderTeamId===m.awayProviderTeamId||!/^\d+$/.test(m.providerId)||m.kickoff.slice(0,10)!==date||Date.parse(m.kickoff)>=now||!m.score?.every(n=>Number.isInteger(n)&&n>=0&&n<=30))continue;
 const row={providerId:m.providerId,home:m.homeProviderTeamId,away:m.awayProviderTeamId,kickoff:m.kickoff,score:m.score,source:url};
 const previous=rows.get(row.providerId);
 if(previous&&JSON.stringify(previous)!==JSON.stringify(row))throw Error('Historical result conflict');
 rows.set(row.providerId,row);
 }
 const matches=[...rows.values()].slice(-3000);
 await env.LIVE_CACHE.put(key,JSON.stringify({competitionId:entry.id,population:entry.gender+'-'+entry.age,matches,nextDate:new Date(stamp-DAY).toISOString().slice(0,10),checkedAt:new Date(now).toISOString(),modelEnabled:false}));
 const registry=await readCompetitionRegistry(storage);
 const updated=registry.map(e=>e.id===entry.id?updateDynamicEvidence(e,matches,now):e);
 await writeCompetitionRegistry(storage,updated);
 const receipt={slot,position,state:'completed',competitionId:entry.id,processedCount:Math.max(0,matches.length-(old?.matches?.length||0)),requestCount:1};
 await storage.put('dynamic-history-monitor',receipt);return receipt;
 }catch(error){const receipt={slot,position,state:'degraded',competitionId:entry.id,failureReason:String(error.message).slice(0,160),requestCount:1};await storage.put('dynamic-history-monitor',receipt);return receipt;}
}

export function updateDynamicEvidence(entry,matches,now){
 if(!matches.length)return entry;
 const teams=new Set(matches.flatMap(m=>[m.home,m.away]));
 let next=applyEvidence(entry,{historicalMatchCount:matches.length,teamCount:teams.size},now);
 if(next.state==='researching')next=applyRegistryTransition(next,'collecting','Isolated history collected',now);
 if(next.state==='collecting'&&matches.length>=100&&teams.size>=12)next=applyRegistryTransition(next,'validating','Historical evidence floor met',now);
 return next;
}
