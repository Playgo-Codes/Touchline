import {createSecondaryResultLookup} from './secondary-fixtures.mjs';
import {rememberSecondaryEvidence} from './secondary-evidence-memory.mjs';
export async function collectSecondaryRecoveryEvidence(ledger,storage,env,now=Date.now(),fetcher=fetch){
 const counts={checked:0,candidate:0,conflict:0,rejected:0,unavailable:0,errors:0,requests:0};
 if(!env?.FOOTBALL_DATA_TOKEN)return {...counts,state:'unconfigured'};
 const gate='secondary-recovery-next-at';
 const reserve=async tx=>{const next=Number(await tx.get(gate))||0;if(next>now)return false;await tx.put(gate,now+300000);return true;};
 if(typeof storage.transaction!=='function')return {...counts,state:'storage-unavailable'};
 if(!await storage.transaction(reserve))return {...counts,state:'cooldown'};
 const lookup=createSecondaryResultLookup(env,fetcher,{maxRequests:2});
 try{
 for(const match of ledger.recoveryCandidates(now).slice(0,12)){
  if(['postponed','rescheduled','suspended'].includes(match.recoveryState))continue;
  counts.checked++;
  try{const evidence=await lookup.lookup(match,now);if(evidence.state!=='candidate'){counts.unavailable++;if(evidence.httpStatus===429||evidence.httpStatus===401||evidence.httpStatus===403){await storage.put(gate,now+1800000);break;}continue;}
   const record=await rememberSecondaryEvidence(storage,match,evidence,now);
   const shared=typeof ledger.recordEvidence==='function'?ledger.recordEvidence({...match,status:'finished',score:evidence.score,provider:'football-data.org',regulationFinal:true,stale:false,secondaryId:evidence.secondaryId},'football-data.org',now,{state:record.state,secondaryId:evidence.secondaryId}):null;
   if(record.conflictingPrimaryId&&typeof ledger.quarantineEvidence==='function')ledger.quarantineEvidence(JSON.stringify([record.conflictingLeague,String(record.conflictingPrimaryId)]),now,'secondary-id-reused');
   if(record.state==='conflict'||shared?.state==='conflict')counts.conflict++;
   else if(record.state==='candidate'&&shared?.state!=='rejected')counts.candidate++;
   else if(record.state==='rejected')counts.rejected++;
   else counts.unavailable++;
  }catch{counts.errors++;}
 }
 }catch{counts.errors++;}
 return {...counts,requests:lookup.requestCount,state:counts.errors?'degraded':'checked'};
}
