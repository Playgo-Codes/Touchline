import {corroborateFixture} from './fixture-corroboration.mjs';
const key='secondary-fixtures-v1';
const leagues={PL:'Premier League',PD:'La Liga',BL1:'Bundesliga',SA:'Serie A',FL1:'Ligue 1',DED:'Eredivisie',PPL:'Primeira Liga',CL:'UEFA Champions League',ELC:'EFL Championship',WC:'FIFA World Cup'};
export async function secondaryFixtures(env,now=Date.now(),fetcher=fetch){
 if(!env.FOOTBALL_DATA_TOKEN)return null;
 const cached=await env.LIVE_CACHE.get(key,'json').catch(()=>null);
 const age=now-Date.parse(cached?.retrievedAt);
 if(Number.isFinite(age)&&age>=0&&age<1800000)return cached;
 try{
 const from=new Date(now).toISOString().slice(0,10),to=new Date(now+14*86400000).toISOString().slice(0,10);
 const r=await fetcher('https://api.football-data.org/v4/matches?dateFrom='+from+'&dateTo='+to,{headers:{'X-Auth-Token':env.FOOTBALL_DATA_TOKEN,Accept:'application/json'},signal:AbortSignal.timeout(5000)});
 if(!r.ok)return null;
 const data=await r.json();if(!Array.isArray(data.matches))return null;
 const games=data.matches.filter(m=>Object.hasOwn(leagues,m.competition?.code)&&typeof m.homeTeam?.name==='string'&&typeof m.awayTeam?.name==='string'&&Number.isFinite(Date.parse(m.utcDate))).map(m=>({league:leagues[m.competition.code],home:m.homeTeam.name,away:m.awayTeam.name,kickoff:m.utcDate,status:['TIMED','SCHEDULED'].includes(m.status)?'upcoming':'unknown'}));
 const snapshot={source:'football-data.org',retrievedAt:new Date(now).toISOString(),games};
 await env.LIVE_CACHE.put(key,JSON.stringify(snapshot),{expirationTtl:7200});return snapshot;
 }catch{return null;}
}
export function annotateFixtures(matches,secondary,now=Date.now()){
 return matches.map(m=>{
 if(m.status!=='upcoming')return m;
 const fixtureCorroboration=corroborateFixture(m,secondary,{now});
 return fixtureCorroboration.state==='conflict'?{...m,fixtureCorroboration,analysisPending:true,predictionReason:'Fixture sources disagree; forecast withheld',verification:{...m.verification,passed:false}}:{...m,fixtureCorroboration};
 });
}
