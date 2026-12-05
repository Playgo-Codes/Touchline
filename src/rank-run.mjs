// Roll-up for the Ranking Agent. One run evaluates Teams, Players and Competitions.
// Only real faults degrade the agent. Missing history for a league is expected until
// verified records exist, so it is reported as "awaiting evidence", not as a failure.
export const RANK_SLOT_MS=120000;

export function rankSlot(now){return Math.floor(now/RANK_SLOT_MS)}

export function summarizeRankRun(results,now){
 const evaluated=results.filter(r=>r.receipt&&Date.parse(r.receipt.checkedAt)===now);
 const faults=results.filter(r=>r.error||r.receipt?.collection?.state==='failed');
 const awaiting=results.filter(r=>!r.error&&r.receipt?.collection?.state!=='failed'&&['failed','insufficient evidence'].includes(r.receipt?.state));
 const state=faults.length===results.length&&results.length?'failed':faults.length?'degraded':evaluated.length?'completed':'skipped';
 const reasons=[
  ...faults.map(r=>r.name+': '+(r.error||'provider collection failed')),
  ...awaiting.map(r=>r.name+': awaiting verified evidence'),
 ];
 const next=new Date(Math.floor(now/RANK_SLOT_MS)*RANK_SLOT_MS+RANK_SLOT_MS).toISOString();
 return {
  state,
  processedCount:evaluated.length,
  leaguesAwaitingEvidence:awaiting.length,
  source:'Team, player and competition rankings',
  skipReason:state==='skipped'?'Next evaluation at '+next:null,
  failureReason:faults.length?reasons.slice(0,4).join('; ').slice(0,160):null,
  awaitingReason:awaiting.length?reasons.filter(x=>x.includes('awaiting')).join('; ').slice(0,160):null,
 };
}
