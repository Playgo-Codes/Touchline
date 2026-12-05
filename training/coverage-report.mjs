// Phase 17: production prediction coverage report.
//
// Measures verified upcoming coverage from the public production schedule,
// groups blockers by reason and competition, and reports the honest gap
// against the 99% target.
//
// Run: node training/coverage-report.mjs
import {writeFileSync,mkdirSync} from 'node:fs';

const PRODUCTION=process.env.TOUCHLINE_URL||'https://touchline.mgyf97n49t.workers.dev';

async function fetchJSON(path){
 const r=await fetch(PRODUCTION+path,{signal:AbortSignal.timeout(30000),headers:{Accept:'application/json'}});
 if(!r.ok)throw Error('HTTP '+r.status+' for '+path);
 return r.json();
}

const schedule=await fetchJSON('/schedule');
const matches=schedule.matches||[];
const upcoming=matches.filter(m=>m.status==='upcoming'&&Date.parse(m.kickoff)>Date.now());
const verified=m=>m.verification?.passed===true&&!m.analysisPending&&!m.predictionReason&&!m.stale;
const verifiedCount=upcoming.filter(verified).length;
const pending=upcoming.filter(m=>!verified(m));
const reasons={},competitions={};
for(const m of pending){
 const reason=m.predictionReason||'Awaiting valid forecast';
 reasons[reason]=(reasons[reason]||0)+1;
 competitions[m.league]=(competitions[m.league]||0)+1;
}
const coverage=upcoming.length?verifiedCount/upcoming.length:null;

const report={
 production:PRODUCTION,
 fetchedAt:new Date().toISOString(),
 snapshotState:schedule.state||schedule.forecastState,
 upcoming:upcoming.length,
 verified:verifiedCount,
 coverage,
 target:0.99,
 required:Math.ceil(upcoming.length*0.99),
 gap:Math.max(0,Math.ceil(upcoming.length*0.99)-verifiedCount),
 acceptance:{passed:upcoming.length>0&&coverage>=0.99},
 blockersByReason:reasons,
 blockersByCompetition:competitions,
 pendingFixtures:pending.slice(0,120).map(m=>({league:m.league,home:m.home,away:m.away,kickoff:m.kickoff,reason:m.predictionReason||'Awaiting valid forecast'})),
 notes:[
  'Verified means the forecast passed internal verification with fresh evidence and a valid probability distribution.',
  'Coverage cannot be raised by weakening verification; remaining blockers require competition-specific validation or additional evidence collection.'
 ]
};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/coverage-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({upcoming:report.upcoming,verified:report.verified,coverage:report.coverage,gap:report.gap,blockersByReason:reasons,blockersByCompetition:competitions},null,2));
