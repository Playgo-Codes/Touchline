// Evidence storage only. Never changes the primary prediction ledger.
export async function rememberSecondaryEvidence(storage,match,evidence,now=Date.now()){
 if(evidence?.state!=='candidate'||!match?.providerId||!evidence.secondaryId||match.league!==evidence.league||match.home!==evidence.home||match.away!==evidence.away||Date.parse(match.kickoff)!==Date.parse(evidence.kickoff)||!evidence.regulationFinal||!Array.isArray(evidence.score)||evidence.score.length!==2||!evidence.score.every(n=>Number.isSafeInteger(n)&&n>=0))return {state:'rejected'};
 const key='secondary-result:'+JSON.stringify([match.league,String(match.providerId)]);
 const old=await storage.get(key);
 const conflict=old&&(old.state==='conflict'||old.secondaryId!==evidence.secondaryId||old.kickoff!==evidence.kickoff||old.home!==evidence.home||old.away!==evidence.away||JSON.stringify(old.score)!==JSON.stringify(evidence.score));
 const record=conflict?{...old,state:'conflict',conflictingEvidence:evidence,lastSeenAt:new Date(now).toISOString()}:{...evidence,state:'candidate',primaryId:String(match.providerId),firstSeenAt:old?.firstSeenAt||new Date(now).toISOString(),lastSeenAt:new Date(now).toISOString()};
 await storage.put(key,record);return record;
}
