// Evidence storage only. Never changes the primary prediction ledger.
export async function rememberSecondaryEvidence(storage,match,evidence,now=Date.now()){
 if(typeof storage.transaction==='function')return storage.transaction(tx=>writeEvidence(tx,match,evidence,now));
 return writeEvidence(storage,match,evidence,now);
}
async function writeEvidence(storage,match,evidence,now){
 if(evidence?.state!=='candidate'||!match?.providerId||!evidence.secondaryId||match.league!==evidence.league||match.home!==evidence.home||match.away!==evidence.away||Date.parse(match.kickoff)!==Date.parse(evidence.kickoff)||!evidence.regulationFinal||!Array.isArray(evidence.score)||evidence.score.length!==2||!evidence.score.every(n=>Number.isSafeInteger(n)&&n>=0))return {state:'rejected'};
 const key='secondary-result:'+JSON.stringify([match.league,String(match.providerId)]);
 const reverseKey='secondary-result-reverse:'+JSON.stringify(['football-data.org',String(evidence.secondaryId)]);
 const owner=await storage.get(reverseKey);
 const old=await storage.get(key);
 if(owner&&owner!==key){
  const other=await storage.get(owner);
  if(other)await storage.put(owner,{...other,state:'conflict',conflictReason:'secondary-id-reused'});
  const ownerIdentity=JSON.parse(owner.slice('secondary-result:'.length));
  const record={...(old||evidence),state:'conflict',primaryId:String(match.providerId),conflictingPrimaryId:String(other?.primaryId||ownerIdentity[1]),conflictingLeague:other?.league||ownerIdentity[0],conflictReason:'secondary-id-reused',lastSeenAt:new Date(now).toISOString()};
  await storage.put(key,record);return record;
 }
 if(!owner)await storage.put(reverseKey,key);
 const conflict=old&&(old.state==='conflict'||old.secondaryId!==evidence.secondaryId||old.kickoff!==evidence.kickoff||old.home!==evidence.home||old.away!==evidence.away||JSON.stringify(old.score)!==JSON.stringify(evidence.score));
 const record=conflict?{...old,state:'conflict',conflictingEvidence:evidence,lastSeenAt:new Date(now).toISOString()}:{...evidence,state:'candidate',primaryId:String(match.providerId),firstSeenAt:old?.firstSeenAt||new Date(now).toISOString(),lastSeenAt:new Date(now).toISOString()};
 await storage.put(key,record);return record;
}
