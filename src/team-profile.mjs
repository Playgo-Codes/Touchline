import {uefaHonours,clubHonours,uefaSeasonChampions,premierLeagueChampions,domesticHonours,bundesligaChampions,bundesligaHonours,additionalChampions,additionalHonours} from './club-honours.mjs';
import {feedLeagues} from './live.mjs';
export async function teamProfile(request,env){
 const q=new URL(request.url).searchParams,id=q.get('id'),league=q.get('league'),code=feedLeagues.find(([n])=>n===league)?.[1];
 if(!code||!/^\d{1,12}$/.test(id||''))return Response.json({error:'Invalid team identity'},{status:400});
 const key='team-profile:v15:'+code+':'+id;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 if(cached)return Response.json(cached);
 const base='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id;
 async function get(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});return r.ok?await r.json():null}catch{return null}}
 const [info,roster]=await Promise.all([get(base),get(base+'/roster')]);
 const t=info?.team;if(!t||String(t.id)!==id)return Response.json({error:'Provider team unavailable'},{status:503});
 const athletes=Array.isArray(roster?.athletes)?roster.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const players=athletes.filter(x=>x?.displayName||x?.fullName).map(x=>({id:String(x.id||''),name:x.displayName||x.fullName,position:x.position?.displayName||x.position?.name||null,number:x.jersey??null,photo:x.headshot?.href||null,height:x.displayHeight||null,foot:typeof x.preferredFoot==='string'?x.preferredFoot:x.preferredFoot?.displayName||null,nationality:x.citizenship||null,flag:x.flag?.href||null,contract:x.contract?.endDate||null,age:Number.isInteger(x.age)?x.age:null,career:parsePlayerCareer(x),statistics:Object.fromEntries((Array.isArray(x.statistics)?x.statistics:(Array.isArray(x.statistics?.splits?.categories)?x.statistics.splits.categories:[])).flatMap(g=>Array.isArray(g.stats)?g.stats:[g]).filter(v=>typeof v?.name==='string'&&Number.isFinite(v.value)).map(v=>[v.name,v.value]))}));
 const coach=roster?.coach||t.coach;
 const result={id,league,name:t.displayName||t.name,color:/^[0-9a-f]{6}$/i.test(t.color||'')?'#'+t.color:null,alternateColor:/^[0-9a-f]{6}$/i.test(t.alternateColor||'')?'#'+t.alternateColor:null,founded:Number.isInteger(t.founded)&&t.founded>=1800&&t.founded<=new Date().getUTCFullYear()?t.founded:null,country:t.address?.country||null,stadium:t.franchise?.venue?.fullName||t.venue?.fullName||t.venue?.name||null,manager:(Array.isArray(coach)?coach[0]:coach)?.displayName||(Array.isArray(coach)?coach[0]:coach)?.fullName||null,players,honours:[...clubHonours(t.displayName||t.name),...domesticHonours(t.displayName||t.name),...bundesligaHonours(t.displayName||t.name),...additionalHonours(t.displayName||t.name)],record:(t.record?.items||[]).filter(x=>typeof x.summary==='string').map(x=>({label:x.description||x.type||'Record',summary:x.summary})),source:'ESPN',retrievedAt:new Date().toISOString()};
 if(roster)await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:3600}).catch(()=>{});
 return Response.json(result);
}

export async function playerMatchLog(request,env){
 const q=new URL(request.url).searchParams,id=q.get('id'),code=feedLeagues.find(([name])=>name===q.get('league'))?.[1];
 if(!code||!/^\d{1,12}$/.test(id||''))return Response.json({error:'Invalid player'},{status:400});
 const key='player-log:v1:'+code+':'+id,cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 if(cached)return Response.json(cached);
 const path='/apis/common/v3/sports/soccer/'+code+'/athletes/'+id+'/gamelog';
 for(const host of ['site.api.espn.com','site.web.api.espn.com']){
  try{
   const r=await fetch('https://'+host+path,{signal:AbortSignal.timeout(4500),headers:{Accept:'application/json'}});
   if(!r.ok)continue;
   const payload=await r.json();
   if(!Array.isArray(payload.seasonTypes))continue;
   const result=parsePlayerLog(payload);
   await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:1800}).catch(()=>{});
   return Response.json(result);
  }catch{continue;}
 }
 return Response.json({error:'Match log unavailable'},{status:503});
}

export function parsePlayerLog(payload){
 const events=new Map();
 for(const season of payload.seasonTypes||[])for(const category of season.categories||[])for(const row of category.events||[]){
  const e=payload.events?.[row.eventId];
  if(!e?.opponent?.displayName||!Number.isFinite(Date.parse(e.gameDate)))continue;
  const stats=Object.fromEntries((payload.names||[]).map((k,i)=>[k,row.stats?.[i]??null]));
  events.set(row.eventId,{date:e.gameDate,opponent:e.opponent.displayName,result:e.gameResult||null,score:e.score||null,goals:stats.totalGoals,assists:stats.goalAssists});
 }
 return {rows:[...events.values()].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))};
}

export async function leagueProfile(request,env){
 const league=new URL(request.url).searchParams.get('league'),code=feedLeagues.find(([n])=>n===league)?.[1];
 if(!code)return Response.json({error:'Invalid competition'},{status:400});
 const champions=code==='uefa.champions'?uefaSeasonChampions:code==='eng.1'?premierLeagueChampions:code==='ger.1'?bundesligaChampions:(additionalChampions[code==='caf.nations'?'AFCON':league]||[]);
 const key='league-profile:v13:'+code;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);if(cached)return Response.json(cached);
 try{
 const response=await fetch('https://site.api.espn.com/apis/v2/sports/soccer/'+code+'/standings',{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('Standings unavailable');
 const payload=await response.json();
 const groups=(Array.isArray(payload.children)?payload.children:[payload]).map(g=>({name:g.name||league,teams:(g.standings?.entries||[]).filter(e=>e.team?.id).map(e=>({id:String(e.team.id),name:e.team.displayName||e.team.name,stats:Object.fromEntries((e.stats||[]).filter(s=>typeof s.name==='string'&&Number.isFinite(s.value)).map(s=>[s.name,s.value]))}))})).filter(g=>g.teams.length);
 if(!groups.length)throw Error('No standings returned');
 const scoring=await competitionScorers(code);
 const result={league,groups,scoring,champions,historicalHonours:code==='uefa.champions'?uefaHonours:[],honoursScope:code==='uefa.champions'?'All-time title counts; not season-by-season champions':'Unavailable',source:'ESPN',retrievedAt:new Date().toISOString()};
 await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:900}).catch(()=>{});return Response.json(result);
 }catch{if(champions.length)return Response.json({league,groups:[],standingsUnavailable:true,champions,historicalHonours:code==='uefa.champions'?uefaHonours:[],honoursScope:'Listed historical seasons only',source:'Historical registry',retrievedAt:new Date().toISOString()});return Response.json({error:'Provider standings unavailable'},{status:503});}
}

export async function profileHistory(request,env){
 const q=new URL(request.url).searchParams,league=q.get('league'),id=q.get('id');
 if(!feedLeagues.some(([n])=>n===league)||(id!==null&&!/^\d{1,12}$/.test(id)))return Response.json({error:'Invalid identity'},{status:400});
 const d=new Date(),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0),seasonStart=Date.UTC(year,6,1);
 const keys=['expanded-history:'+league,...[year,year-1].map(y=>'history:'+league+':'+y)];
 const sources=await Promise.all(keys.map(k=>env.LIVE_CACHE.get(k,'json').catch(()=>null)));
 const rows=new Map(),conflicts=new Set();
 for(const source of sources)for(const m of Array.isArray(source?.matches)?source.matches:[]){
 if(m.league!==league||!m.providerId||!m.provenance||!Number.isInteger(m.homeGoals)||!Number.isInteger(m.awayGoals)||m.homeGoals<0||m.awayGoals<0||!Number.isFinite(Date.parse(m.date))||Date.parse(m.date)>=Date.now()||Date.parse(m.date)<seasonStart)continue;
 if(id&&String(m.homeProviderTeamId)!==id&&String(m.awayProviderTeamId)!==id)continue;
 const key=String(m.providerId),previous=rows.get(key);
 if(previous&&(previous.homeGoals!==m.homeGoals||previous.awayGoals!==m.awayGoals||previous.home!==m.home||previous.away!==m.away)){conflicts.add(key);continue;}
 rows.set(key,m);
 }
 for(const key of conflicts)rows.delete(key);
 const matches=[...rows.values()].sort((a,b)=>b.date.localeCompare(a.date));
 const years={};for(const m of matches){const y=m.date.slice(0,4);years[y]=(years[y]||0)+1;}
 return Response.json({league,id,season:year+'/'+String(year+1).slice(-2),form:id?historicalTeamForm(matches,id):null,scope:'Available provenance-bearing historical matches in the '+(year)+'/'+String(year+1).slice(-2)+' season; coverage incomplete',years,matchCount:matches.length,conflicts:conflicts.size,recent:matches.slice(0,20).map(({date,home,away,homeGoals,awayGoals,competition,stage,season})=>({date,home,away,homeGoals,awayGoals,competition,stage,season}))});
}

export function rankScorers(rows){
 const players=new Map();
 for(const row of Array.isArray(rows)?rows:[]){if(!row?.id||!row.name||!row.club||!Number.isInteger(row.goals)||row.goals<0)continue;const key=String(row.id);const previous=players.get(key);if(previous&&previous.goals!==row.goals){players.set(key,{conflict:true});continue;}if(!previous)players.set(key,row);}
 return [...players.values()].filter(x=>!x.conflict).sort((a,b)=>b.goals-a.goals||a.name.localeCompare(b.name));
}

export function historicalTeamForm(matches,id){
 const rows=matches.filter(m=>String(m.homeProviderTeamId)===String(id)||String(m.awayProviderTeamId)===String(id));
 function summarize(items){const result={played:0,won:0,draw:0,lost:0,goalsFor:0,goalsAgainst:0,points:0};for(const m of items){if(!Number.isInteger(m.homeGoals)||!Number.isInteger(m.awayGoals)||m.homeGoals<0||m.awayGoals<0)continue;const home=String(m.homeProviderTeamId)===String(id),gf=home?m.homeGoals:m.awayGoals,ga=home?m.awayGoals:m.homeGoals;result.played++;result.goalsFor+=gf;result.goalsAgainst+=ga;if(gf>ga){result.won++;result.points+=3;}else if(gf===ga){result.draw++;result.points++;}else result.lost++;}return result;}
 return {last5:summarize(rows.slice(0,5)),last10:summarize(rows.slice(0,10)),last20:summarize(rows.slice(0,20)),home:summarize(rows.filter(m=>String(m.homeProviderTeamId)===String(id))),away:summarize(rows.filter(m=>String(m.awayProviderTeamId)===String(id)))};
}

export function parseCompetitionScorers(payload){
 const categories=Array.isArray(payload?.leaders)?payload.leaders:[];
 const category=categories.find(x=>['goals','totalGoals'].includes(x.name));
 const rows=(category?.leaders||[]).flatMap(x=>{const athlete=x.athlete,club=x.team?.displayName||athlete?.team?.displayName;return athlete?.id&&athlete?.displayName&&club&&Number.isInteger(x.value)&&x.value>=0?[{id:String(athlete.id),name:athlete.displayName,club,goals:x.value}]:[];});
 return rankScorers(rows).slice(0,20);
}
async function competitionScorers(code){try{const response=await fetch('https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/leaders',{signal:AbortSignal.timeout(4000)});if(!response.ok)return null;const payload=await response.json(),rows=parseCompetitionScorers(payload);return rows.length?{rows,season:payload.season?.year??null,source:'ESPN',scope:'Provider leaderboard; completeness not confirmed'}:null;}catch{return null;}}

export function parsePlayerCareer(player){
 const entries=Array.isArray(player?.careerHistory)?player.careerHistory:[];
 return entries.flatMap(x=>{const club=x.team?.displayName||x.club?.displayName;const season=x.season?.displayName||x.season?.year;if(typeof club!=='string'||!club.trim()||!season)return [];return [{club,season:String(season),statistics:Object.fromEntries((Array.isArray(x.statistics)?x.statistics:[]).filter(v=>typeof v?.name==='string'&&Number.isFinite(v.value)&&v.value>=0).map(v=>[v.name,v.value]))}];});
}
