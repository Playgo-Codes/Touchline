import {parseOpenFootballSeason} from './openfootball-season.mjs';
import {createOpenFootballResolver} from './openfootball-identity.mjs';
import {fetchCompetitionHistory} from './competition-history.mjs';
// Explicit registry only. Bounded runtime checks; no automatic model promotion.
export async function corroborateSeason({league,season,source,registry,fetcher=fetch,now=Date.now(),offset=0,limit=3}){
 if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>3)throw Error('Invalid collection budget');
 const response=await fetcher(source,{signal:AbortSignal.timeout(6500)});
 if(!response.ok)throw Error('Season source HTTP '+response.status);
 const body=await response.text();
 if(body.length>1000000)throw Error('Season source too large');
 const staged=parseOpenFootballSeason(body,{league,season,source,resolveTeam:createOpenFootballResolver(league,registry),now});
 const dates=[...new Set(staged.accepted.map(r=>r.date))].sort();
 const verified=[],unverified=[];
 for(const date of dates.slice(offset,offset+limit)){
  const code=date.replaceAll('-','');
  const evidence=await fetchCompetitionHistory(league,code,code,{fetcher,now});
  for(const row of staged.accepted.filter(r=>r.date===date)){
   const matches=evidence.matches.filter(r=>r.home===row.home&&r.away===row.away&&r.homeGoals===row.homeGoals&&r.awayGoals===row.awayGoals);
   if(matches.length===1)verified.push({...matches[0],secondaryProvenance:row.provenance});
   else unverified.push(row);
  }
 }
 return {verified,unverified,excluded:staged.excluded.length,remainingDates:Math.max(0,dates.length-offset-limit),nextOffset:Math.min(dates.length,offset+limit),modelEnabled:false};
}
