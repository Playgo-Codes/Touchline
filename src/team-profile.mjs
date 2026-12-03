import {feedLeagues} from './live.mjs';
export async function teamProfile(request,env){
 const q=new URL(request.url).searchParams,id=q.get('id'),league=q.get('league'),code=feedLeagues.find(([n])=>n===league)?.[1];
 if(!code||!/^\d{1,12}$/.test(id||''))return Response.json({error:'Invalid team identity'},{status:400});
 const key='team-profile:v2:'+code+':'+id;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 if(cached)return Response.json(cached);
 const base='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id;
 async function get(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});return r.ok?await r.json():null}catch{return null}}
 const [info,roster]=await Promise.all([get(base),get(base+'/roster')]);
 const t=info?.team;if(!t||String(t.id)!==id)return Response.json({error:'Provider team unavailable'},{status:503});
 const athletes=Array.isArray(roster?.athletes)?roster.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const players=athletes.filter(x=>x?.displayName||x?.fullName).map(x=>({id:String(x.id||''),name:x.displayName||x.fullName,position:x.position?.displayName||x.position?.name||null,number:x.jersey??null,age:Number.isInteger(x.age)?x.age:null,statistics:Object.fromEntries((Array.isArray(x.statistics)?x.statistics:[]).flatMap(g=>Array.isArray(g.stats)?g.stats:[g]).filter(v=>typeof v?.name==='string'&&Number.isFinite(v.value)).map(v=>[v.name,v.value]))}));
 const coach=roster?.coach||t.coach;
 const result={id,league,name:t.displayName||t.name,color:/^[0-9a-f]{6}$/i.test(t.color||'')?'#'+t.color:null,alternateColor:/^[0-9a-f]{6}$/i.test(t.alternateColor||'')?'#'+t.alternateColor:null,stadium:t.venue?.fullName||t.venue?.name||null,manager:(Array.isArray(coach)?coach[0]:coach)?.displayName||(Array.isArray(coach)?coach[0]:coach)?.fullName||null,players,record:(t.record?.items||[]).filter(x=>typeof x.summary==='string').map(x=>({label:x.description||x.type||'Record',summary:x.summary})),source:'ESPN',retrievedAt:new Date().toISOString()};
 if(roster)await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:3600}).catch(()=>{});
 return Response.json(result);
}

export async function leagueProfile(request,env){
 const league=new URL(request.url).searchParams.get('league'),code=feedLeagues.find(([n])=>n===league)?.[1];
 if(!code)return Response.json({error:'Invalid competition'},{status:400});
 const key='league-profile:v1:'+code;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);if(cached)return Response.json(cached);
 try{
 const response=await fetch('https://site.api.espn.com/apis/v2/sports/soccer/'+code+'/standings',{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('Standings unavailable');
 const payload=await response.json();
 const groups=(Array.isArray(payload.children)?payload.children:[payload]).map(g=>({name:g.name||league,teams:(g.standings?.entries||[]).filter(e=>e.team?.id).map(e=>({id:String(e.team.id),name:e.team.displayName||e.team.name,stats:Object.fromEntries((e.stats||[]).filter(s=>typeof s.name==='string'&&Number.isFinite(s.value)).map(s=>[s.name,s.value]))}))})).filter(g=>g.teams.length);
 if(!groups.length)throw Error('No standings returned');
 const result={league,groups,source:'ESPN',retrievedAt:new Date().toISOString()};
 await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:900}).catch(()=>{});return Response.json(result);
 }catch{return Response.json({error:'Provider standings unavailable'},{status:503});}
}
