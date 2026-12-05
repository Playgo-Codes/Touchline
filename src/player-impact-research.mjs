import {availabilityEvidence} from './player-availability-research.mjs';
const positions=new Set(['GK','DF','MF','FW']);
// Scores must be externally validated, position-normalized, and frozen before kickoff.
export function playerImpactResearch(fixture,records,ratings){
 const evidence=availabilityEvidence(fixture,records);
 const cutoff=Date.parse(fixture?.kickoff);
 const eligible=(Array.isArray(ratings)?ratings:[]).filter(r=>r&&positions.has(r.position)&&Number.isFinite(r.score)&&r.score>=0&&r.score<=1&&Number.isFinite(r.minutes)&&r.minutes>=450&&Date.parse(r.asOf)<cutoff&&Date.parse(r.retrievedAt)<cutoff&&Date.parse(r.asOf)<=Date.parse(r.retrievedAt)&&r.provider&&r.recordId&&r.teamId!=null&&r.playerId!=null);
 const impacts=[],unknown=[],usedReplacements=new Set();
 for(const absence of evidence.records.filter(r=>r.status!=='available')){
 const matches=eligible.filter(r=>String(r.teamId)===String(absence.teamId)&&String(r.playerId)===String(absence.playerId));
 const replacementId=absence.replacementId;
 const replacements=eligible.filter(r=>String(r.teamId)===String(absence.teamId)&&String(r.playerId)===String(replacementId));
 const player=matches.length===1?matches[0]:null,replacement=replacements.length===1?replacements[0]:null;
 const key=JSON.stringify([String(absence.teamId),String(replacementId)]);
 const confirmed=evidence.records.some(r=>String(r.teamId)===String(absence.teamId)&&String(r.playerId)===String(replacementId)&&r.status==='available');
 if(!player||!replacement||!confirmed||player.position!==replacement.position||String(player.playerId)===String(replacement.playerId)||usedReplacements.has(key)){unknown.push({teamId:absence.teamId,playerId:absence.playerId});continue;}
 usedReplacements.add(key);
 impacts.push({teamId:absence.teamId,playerId:absence.playerId,replacementId,position:player.position,scoreDifference:player.score-replacement.score});
 }
 return {state:impacts.length?'experimental':'unknown',impacts,unknown,usedInProbability:false};
}
