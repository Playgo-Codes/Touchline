import {feedLeagues} from './live.mjs';
export async function teamProfile(request,env){
 const q=new URL(request.url).searchParams,id=q.get('id'),league=q.get('league'),code=feedLeagues.find(([n])=>n===league)?.[1];
 if(!code||!/^\d{1,12}$/.test(id||''))return Response.json({error:'Invalid team identity'},{status:400});
 const key='team-profile:v1:'+code+':'+id;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 if(cached)return Response.json(cached);
 const base='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/teams/'+id;
 async function get(url){try{const r=await fetch(url,{signal:AbortSignal.timeout(6500),headers:{Accept:'application/json'}});return r.ok?await r.json():null}catch{return null}}
 const [info,roster]=await Promise.all([get(base),get(base+'/roster')]);
 const t=info?.team;if(!t||String(t.id)!==id)return Response.json({error:'Provider team unavailable'},{status:503});
 const athletes=Array.isArray(roster?.athletes)?roster.athletes.flatMap(x=>Array.isArray(x.items)?x.items:[x]):[];
 const players=athletes.filter(x=>x?.displayName||x?.fullName).map(x=>({id:String(x.id||''),name:x.displayName||x.fullName,position:x.position?.displayName||x.position?.name||null,number:x.jersey??null,age:Number.isInteger(x.age)?x.age:null}));
 const coach=roster?.coach||t.coach;
 const result={id,league,name:t.displayName||t.name,color:/^[0-9a-f]{6}$/i.test(t.color||'')?'#'+t.color:null,alternateColor:/^[0-9a-f]{6}$/i.test(t.alternateColor||'')?'#'+t.alternateColor:null,stadium:t.venue?.fullName||t.venue?.name||null,manager:(Array.isArray(coach)?coach[0]:coach)?.displayName||(Array.isArray(coach)?coach[0]:coach)?.fullName||null,players,record:(t.record?.items||[]).filter(x=>typeof x.summary==='string').map(x=>({label:x.description||x.type||'Record',summary:x.summary})),source:'ESPN',retrievedAt:new Date().toISOString()};
 if(roster)await env.LIVE_CACHE.put(key,JSON.stringify(result),{expirationTtl:3600}).catch(()=>{});
 return Response.json(result);
}
