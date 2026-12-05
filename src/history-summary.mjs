// Turns per-league backfill records into the gap report used by /public-health.
// Pure function: no fetching, no storage writes.
export function summarizeHistory(rows=[]){
 const list=rows.map(r=>({
  league:r.league,
  state:r.state||'waiting',
  matches:Number.isFinite(r.matches)?r.matches:0,
  complete:r.backfillComplete===true,
  progress:Number.isFinite(r.backfillProgress)?r.backfillProgress:0,
  remainingDates:Number.isFinite(r.backfillDatesRemaining)?r.backfillDatesRemaining:null,
  lastSuccessfulProcessing:r.lastSuccessfulProcessing||null,
 }));
 const gaps=list.filter(r=>!r.complete).sort((a,b)=>(b.remainingDates??0)-(a.remainingDates??0)||a.progress-b.progress).slice(0,10).map(r=>({league:r.league,progress:Math.round(r.progress*1000)/1000,remainingDates:r.remainingDates,state:r.state}));
 return {
  leagues:list.length,
  verifiedMatches:list.reduce((n,r)=>n+r.matches,0),
  complete:list.filter(r=>r.complete).length,
  inProgress:list.filter(r=>!r.complete&&r.progress>0).length,
  notStarted:list.filter(r=>!r.complete&&r.progress===0).length,
  gaps,
 };
}
