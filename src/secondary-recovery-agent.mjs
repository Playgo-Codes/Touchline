import {createSecondaryResultLookup} from './secondary-fixtures.mjs';
import {rememberSecondaryEvidence} from './secondary-evidence-memory.mjs';
export async function collectSecondaryRecoveryEvidence(ledger,storage,env,now=Date.now(),fetcher=fetch){
 const counts={checked:0,candidate:0,conflict:0,rejected:0,unavailable:0,errors:0,requests:0};
 if(!env?.FOOTBALL_DATA_TOKEN)return {...counts,state:'unconfigured'};
 const lookup=createSecondaryResultLookup(env,fetcher,{maxRequests:2});
 try{
 for(const match of ledger.recoveryCandidates(now).slice(0,12)){
  if(['postponed','rescheduled','suspended'].includes(match.recoveryState))continue;
  counts.checked++;
  try{const evidence=await lookup.lookup(match,now);if(evidence.state!=='candidate'){counts.unavailable++;continue;}
   const record=await rememberSecondaryEvidence(storage,match,evidence,now);
   if(['candidate','conflict','rejected'].includes(record.state))counts[record.state]++;else counts.unavailable++;
  }catch{counts.errors++;}
 }
 }catch{counts.errors++;}
 return {...counts,requests:lookup.requestCount,state:counts.errors?'degraded':'checked'};
}
