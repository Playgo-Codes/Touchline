// Research only: no probability adjustments until independently validated.
export function availabilityEvidence(fixture, records, maxAgeHours=48){
 const cutoff=Date.parse(fixture?.kickoff);
 const teams=new Set([fixture?.homeId,fixture?.awayId].filter(x=>x!=null).map(String));
 if(!Number.isFinite(cutoff)||teams.size!==2||!fixture?.id||!Number.isFinite(maxAgeHours)||maxAgeHours<=0)return {state:'unknown',records:[],usedInProbability:false};
 const latest=new Map(),conflicts=new Set();
 for(const r of Array.isArray(records)?records:[]){
  const observed=Date.parse(r?.observedAt),retrieved=Date.parse(r?.provenance?.retrievedAt);
  if(String(r?.fixtureId)!==String(fixture.id)||!teams.has(String(r?.teamId))||!r?.playerId||!r?.provenance?.provider||!r?.provenance?.recordId||!r?.provenance?.url||r.confirmed!==true||!['available','injured','suspended','unavailable'].includes(r.status)||!Number.isFinite(observed)||!Number.isFinite(retrieved)||observed>retrieved||retrieved>=cutoff||cutoff-observed>maxAgeHours*3600000)continue;
  const key=JSON.stringify([String(r.teamId),String(r.playerId)]),prev=latest.get(key);
  if(!prev||observed>Date.parse(prev.observedAt)){latest.set(key,r);conflicts.delete(key);}
  else if(observed===Date.parse(prev.observedAt)&&r.status!==prev.status)conflicts.add(key);
 }
 const accepted=[...latest].filter(([k])=>!conflicts.has(k)).map(([,r])=>r);
 return {state:accepted.length?'partial-confirmed':'unknown',records:accepted,conflicts:conflicts.size,usedInProbability:false};
}
