export function recommendationEligibilityAudit(matches,now=Date.now()){
 const leagues=Object.create(null);
 for(const m of matches??[]){
 if(m.status!=='upcoming'||!(Date.parse(m.kickoff)>now))continue;
 const l=leagues[m.league]??={upcoming:0,verified:0,recommended:0,pooled:0,pooledFreshnessBlocked:0,reasons:Object.create(null)};
 l.upcoming++;
 if(m.verification?.passed===true&&!m.stale&&!m.analysisPending&&!m.predictionReason)l.verified++;
 if(m.recommendation?.recommendedPick===true&&m.verification?.passed===true&&!m.stale&&!m.analysisPending&&!m.predictionReason)l.recommended++;
 if(m.ensembleMode==='pool'){
 l.pooled++;
 const age=now-Date.parse(m.historyDate);
 if(!Number.isFinite(age)||age<0||age>86400000)l.pooledFreshnessBlocked++;
 }
 for(const reason of new Set([...(m.recommendation?.eligibilityReasons??[]),...(m.verification?.reasons??[])]))l.reasons[reason]=(l.reasons[reason]??0)+1;
 }
 const totals={upcoming:0,verified:0,recommended:0,pooled:0,pooledFreshnessBlocked:0};
 for(const l of Object.values(leagues))for(const k of Object.keys(totals))totals[k]+=l[k];
 return {totals,leagues,recommendationCoverage:totals.upcoming?totals.recommended/totals.upcoming:null,scope:'Current snapshot; freshness blockers are not causal estimates of lost recommendations'};
}
