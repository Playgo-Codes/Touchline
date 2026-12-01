// Provider-neutral staging validator. Does not publish or qualify forecasts.
function validTeamIdentity(identity){
 if(typeof identity?.sourceName!=='string'||!/^.+ \([A-Z]{3}\)$/.test(identity.sourceName)||typeof identity?.providerName!=='string'||!identity.providerName.trim()||!/^\d+$/.test(String(identity?.providerTeamId||''))||typeof identity?.evidenceRecordId!=='string'||!/^\d+$/.test(identity.evidenceRecordId)||typeof identity?.evidenceUrl!=='string')return false;
 try{const url=new URL(identity.evidenceUrl);return url.protocol==='https:'&&!url.username&&!url.password}catch{return false}
}
export function stageHistoricalResults(rows,{league,source,now=Date.now(),existing=[]}={}){
 if(!Array.isArray(rows)||!Array.isArray(existing)||!league||!source||!Number.isFinite(now))throw Error('Invalid import configuration');
 const url=new URL(source);
 if(url.protocol!=='https:'||url.username||url.password)throw Error('Invalid source URL');
 const key=r=>JSON.stringify([r.league,r.date,r.home,r.away]);
 const seen=new Map(existing.map(r=>[key(r),r]));
 const accepted=[],rejected=[];let duplicates=0;
 for(const row of rows){
  const date=row?.date,ts=Date.parse(date);
  const identityProvided=!!row.homeTeamIdentity||!!row.awayTeamIdentity;
  const validIdentity=!identityProvided||(validTeamIdentity(row.homeTeamIdentity)&&validTeamIdentity(row.awayTeamIdentity)&&row.homeTeamIdentity.providerTeamId!==row.awayTeamIdentity.providerTeamId);
  const valid=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(ts)&&new Date(ts).toISOString().slice(0,10)===date&&ts<Math.floor(now/86400000)*86400000;
  if(!valid||row.league!==league||typeof row.home!=='string'||typeof row.away!=='string'||!row.home.trim()||!row.away.trim()||row.home.trim()===row.away.trim()||row.status!=='finished'||row.regulationFinal!==true||![row.homeGoals,row.awayGoals].every(n=>Number.isInteger(n)&&n>=0&&n<=30)||typeof row.recordId!=='string'||!row.recordId.trim()||!validIdentity){
   rejected.push({recordId:row?.recordId??null,reason:'invalid-or-unverified-result'});continue;
  }
  const normalized={league,date,home:row.home.trim(),away:row.away.trim(),homeGoals:row.homeGoals,awayGoals:row.awayGoals,provenance:{url:url.href,recordId:row.recordId,retrievedAt:new Date(now).toISOString()}};
  if(row.homeTeamIdentity&&row.awayTeamIdentity)normalized.teamIdentity={home:row.homeTeamIdentity,away:row.awayTeamIdentity};
  const k=key(normalized),prior=seen.get(k);
  if(prior){if(prior.homeGoals===normalized.homeGoals&&prior.awayGoals===normalized.awayGoals)duplicates++;else rejected.push({recordId:row.recordId,reason:'conflicting-result'});continue;}
  seen.set(k,normalized);accepted.push(normalized);
 }
 return {accepted,rejected,duplicates,modelEnabled:false};
}
