// Authorization requires independently confirmed primary final evidence.
// Secondary-only candidates never acquire settlement authority.
export function authorizeSecondarySettlement(match,record,primary,now=Date.now()){
 const deny=reason=>({authorized:false,reason});
 if(record?.state!=='candidate')return deny('secondary-not-clean');
 if(record.source!=='football-data.org'||String(record.primaryId)!==String(match?.providerId))return deny('mapping-mismatch');
 if(!primary||primary.stale!==false||primary.provider!=='ESPN'||primary.status!=='finished'||primary.regulationFinal!==true)return deny('primary-final-unavailable');
 const kickoff=Date.parse(match.kickoff);
 if(!Number.isFinite(kickoff)||kickoff>=now)return deny('invalid-kickoff');
 for(const item of [record,primary])if(item.league!==match.league||item.home!==match.home||item.away!==match.away||Date.parse(item.kickoff)!==kickoff)return deny('identity-mismatch');
 if(String(primary.providerId)!==String(match.providerId))return deny('primary-id-mismatch');
 const valid=s=>Array.isArray(s)&&s.length===2&&s.every(n=>Number.isSafeInteger(n)&&n>=0);
 if(!valid(record.score)||!valid(primary.score)||JSON.stringify(record.score)!==JSON.stringify(primary.score))return deny('score-conflict');
 return {authorized:true,reason:'independent-final-agreement'};
}
