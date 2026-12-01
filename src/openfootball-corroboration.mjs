import {parseOpenFootballSeason} from './openfootball-season.mjs';
import {createOpenFootballIdentityResolver} from './openfootball-identity.mjs';
import {fetchCompetitionHistory} from './competition-history.mjs';
// Explicit registry only. Bounded runtime checks; no automatic model promotion.
export async function corroborateSeason({league,season,source,registry,fetcher=fetch,body:providedBody,now=Date.now(),offset=0,limit=3}){
 if(!Number.isInteger(offset)||offset<0||!Number.isInteger(limit)||limit<1||limit>3)throw Error('Invalid collection budget');
 let body=providedBody,sourceHttpStatus=null;
 if(typeof body!=='string'){
  const response=await fetcher(source,{signal:AbortSignal.timeout(6500)});
  sourceHttpStatus=response.status;
  if(!response.ok)throw Error('Season source HTTP '+response.status);
  body=await response.text();
 }
 if(body.length>1000000)throw Error('Season source too large');
 const staged=parseOpenFootballSeason(body,{league,season,source,resolveTeam:createOpenFootballIdentityResolver(league,registry),now});
 const dates=[...new Set(staged.accepted.map(r=>r.date))].sort();
 const verified=[],unverified=[],dateEvidence=[];
 for(const date of dates.slice(offset,offset+limit)){
  const code=date.replaceAll('-','');
  const providerHttpStatuses=[];
  const trackedFetcher=async(input,init)=>{const response=await fetcher(input,init);providerHttpStatuses.push(response.status);return response;};
  const evidence=await fetchCompetitionHistory(league,code,code,{fetcher:trackedFetcher,now});
  const before=verified.length,unverifiedBefore=unverified.length;
  for(const row of staged.accepted.filter(r=>r.date===date)){
   const matches=evidence.matches.filter(r=>r.homeProviderTeamId===row.teamIdentity?.home?.providerTeamId&&r.awayProviderTeamId===row.teamIdentity?.away?.providerTeamId&&r.homeGoals===row.homeGoals&&r.awayGoals===row.awayGoals);
   if(matches.length===1)verified.push({...matches[0],sourceProvenance:row.provenance,teamIdentity:row.teamIdentity});
   else unverified.push({...row,rejectionReason:matches.length?'ambiguous-provider-event':'no-matching-provider-event'});
  }
  dateEvidence.push({date,sourceRows:staged.accepted.filter(r=>r.date===date).length,verified:verified.length-before,unverified:unverified.length-unverifiedBefore,providerMatches:evidence.matches.length,providerState:evidence.dateResults[0]?.state||'unavailable',failureReason:evidence.dateResults[0]?.error||null,retryAfterMs:evidence.dateResults[0]?.retryAfterMs||null,providerRequests:evidence.requestAttempts,providerHttpStatuses});
 }
 return {verified,unverified,excluded:staged.excluded.length,sourceRows:staged.accepted.length,excludedRecords:staged.excluded,sourceHttpStatus,dateEvidence,datesTotal:dates.length,remainingDates:Math.max(0,dates.length-offset-limit),nextOffset:Math.min(dates.length,offset+limit),modelEnabled:false};
}
