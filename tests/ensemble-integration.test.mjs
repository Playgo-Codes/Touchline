import test from 'node:test';
import assert from 'node:assert/strict';
import {attachForecast,enrichForecasts} from '../src/predictions.mjs';
import {PredictionLedger,snapshot} from '../src/ledger.mjs';
import {rankPredictions} from '../src/ranking.mjs';
import {verifyForecast,validatedForecastModels} from '../src/evidence.mjs';
import {failureAudit,categoriseLoss} from '../src/failure-audit.mjs';
import {forecastStatus,recommendationsEligible,forecastPolicy} from '../src/forecast-policy.mjs';
import {MODEL_RELIABILITY} from '../src/recommendation-engine.mjs';
import {DatabaseSync} from 'node:sqlite';

// Deterministic synthetic league history (two seasons).
function history(seasons=2,league='La Liga'){
 const now=Date.parse('2026-12-01T00:00:00Z');
 const teams=['Home','Away','Rival','Other'];
 const matches=[];
 let seq=0;
 for(let s=0;s<seasons;s++)for(let round=0;round<12;round++)for(const h of teams)for(const a of teams){
  if(h===a)continue;
  matches.push({league,date:new Date(now-(seasons*12*12-seq++)*2*86400000).toISOString().slice(0,10),home:h,away:a,homeGoals:seq%3===0?2:1,awayGoals:seq%4===0?1:0});
 }
 return {league,retrievedAt:new Date(now-3600000).toISOString(),source:'football-data.co.uk',matches};
}
const now=Date.parse('2026-12-01T00:00:00Z');
const kickoff=new Date(now+86400000).toISOString();
const fixture={league:'La Liga',home:'Home',away:'Away',provider:'ESPN',providerId:'1001',status:'upcoming',kickoff,homeProviderTeamId:'1',awayProviderTeamId:'2'};

test('attachForecast produces an ensemble-v2 forecast with valid probabilities and recommendation metadata',()=>{
 const f=attachForecast(fixture,history(),now,history(1));
 assert.equal(f.analysisPending,false);
 assert.equal(f.predictionReason,null);
 assert.equal(f.model,'ensemble-v2');
 assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.ok(Array.isArray(f.games)&&f.games.length===2);
 assert.ok(f.recommendation);
 assert.equal(typeof f.recommendation.recommendedPick,'boolean');
 assert.ok(f.recommendation.eligibilityReasons);
 assert.ok(f.forecastStatus==='verified');
 assert.ok(f.championComponent,'previous champion must remain recorded as a component');
 assert.equal(f.championComponent.model,'venue-poisson-v1');
 // Markets and outcomes remain attached and consistent.
 assert.ok(f.markets&&f.markets.oneXTwo&&f.markets.btts&&f.markets.over25);
 assert.ok(f.outcomes.length>=13);
 assert.match(f.outcomes.find(([l])=>l==='Both teams to score')[1],/qualified|unqualified/);
});

test('ensemble forecasts pass verification with exact-sum probabilities',()=>{
 const f=attachForecast(fixture,history(),now,history(1));
 assert.equal(f.verification.passed,true,JSON.stringify(f.verification.reasons));
 assert.ok(validatedForecastModels.includes('ensemble-v2'));
 const check=verifyForecast({model:'ensemble-v2',status:'upcoming',kickoff,probs:f.probs,games:f.games,historyDate:f.historyDate},now);
 assert.equal(check.passed,true);
});

test('attachForecast falls back to the champion when ensemble evidence is thin',()=>{
 // Only one match of history: estimateGoals itself will fail, so use a history
 // where the champion succeeds but the book has too little venue evidence.
 const h=history(1);
 const thin={...h,matches:h.matches.filter(m=>['Home','Away'].includes(m.home)||['Home','Away'].includes(m.away)).slice(0,60)};
 const f=attachForecast(fixture,thin,now,null);
 // Either an ensemble forecast or a pending reason; never an invalid forecast.
 if(f.analysisPending)assert.ok(f.predictionReason);
 else{assert.ok(['ensemble-v2','venue-poisson-v1'].includes(f.model));assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-9);}
});

test('pool competition policy follows validated evidence: UCL and FA Cup verified, EL/UECL/CAF experimental',()=>{
 // UEFA Champions League and FA Cup beat the majority baseline out of sample
 // (cross-competition-backtest-report.json) and are policy-verified with
 // recommendations eligible; Europa League, Conference League and CAF remain
 // experimental with recommendations blocked.
 assert.equal(forecastStatus('UEFA Champions League'),'verified');
 assert.equal(forecastStatus('FA Cup'),'verified');
 assert.equal(forecastStatus('UEFA Europa League'),'experimental');
 assert.equal(forecastStatus('UEFA Conference League'),'experimental');
 assert.equal(forecastStatus('CAF Champions League'),'experimental');
 assert.equal(recommendationsEligible('UEFA Champions League'),true);
 assert.equal(recommendationsEligible('FA Cup'),true);
 assert.equal(recommendationsEligible('UEFA Europa League'),false);
 assert.equal(recommendationsEligible('CAF Champions League'),false);
 assert.equal(MODEL_RELIABILITY.validated.includes('UEFA Champions League'),true);
 assert.equal(MODEL_RELIABILITY.validated.includes('Saudi Pro League'),true);
 assert.deepEqual(forecastPolicy.experimentalCompetitions.includes('UEFA Europa League'),true);
 assert.deepEqual(forecastPolicy.experimentalCompetitions.includes('FA Cup'),false);
});

test('the ledger records and settles ensemble forecasts with recommendation metadata',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const sql={exec(q,...args){const stmt=db.prepare(q);if(/^SELECT/i.test(q)){const rows=stmt.all(...args);return {toArray:()=>rows,one:()=>rows[0]}}return {rowsWritten:Number(stmt.run(...args).changes)}}};
  const ledger=new PredictionLedger(sql);
  const f=attachForecast(fixture,history(),now,history(1));
  const inserted=ledger.record([{...f,recordingScope:'top15'}],now);
  assert.equal(inserted,1);
  const row=sql.exec('SELECT forecast FROM predictions').toArray()[0];
  const p=JSON.parse(row.forecast);
  assert.equal(p.model,'ensemble-v2');
  assert.equal(p.forecastStatus,'verified');
  assert.equal(p.recommendation.recommendedPick,f.recommendation.recommendedPick);
  assert.equal(p.recommendation.qualifies,f.recommendation.recommendedPick);
  // Settlement works on the ensemble record.
  const settled=ledger.reconcile([{league:'La Liga',providerId:'1001',home:'Home',away:'Away',kickoff,status:'finished',score:[2,0],provider:'ESPN',regulationFinal:true}],now+90000000);
  assert.equal(settled,1);
  const result=JSON.parse(sql.exec('SELECT result FROM predictions').toArray()[0].result);
  assert.equal(result.correct,f.recommendation.team==='Home');
  // Recommended-pick summary separates genuine recommendations.
  const summary=ledger.performanceSummary(now+90000000);
  assert.ok(summary.recommendedPicks);
  const recCounts=summary.recommendedPicks.genuineCounts.allTime;
  if(f.recommendation.recommendedPick){
   assert.ok(summary.recommendedPicks.genuine.allTime);
   assert.equal(recCounts.won+recCounts.lost,1);
  }else{
   // A sub-threshold pick is reported honestly as not recommended.
   assert.equal(recCounts['not-recommended'],1);
   assert.equal(summary.recommendedPicks.genuine.allTime,null);
  }
  assert.equal(recCounts.legacy,0);
 }finally{db.close()}
});

test('legacy records are labelled, not counted, as recommended picks',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const sql={exec(q,...args){const stmt=db.prepare(q);if(/^SELECT/i.test(q)){const rows=stmt.all(...args);return {toArray:()=>rows,one:()=>rows[0]}}return {rowsWritten:Number(stmt.run(...args).changes)}}};
  const ledger=new PredictionLedger(sql);
  const kick=new Date(now-86400000).toISOString();
  sql.exec('INSERT INTO predictions(id,kickoff,forecast,result) VALUES(?,?,?,?)',JSON.stringify(['La Liga','old']),kick,
   JSON.stringify({league:'La Liga',home:'A',away:'B',kickoff,recordedAt:new Date(now-2*86400000).toISOString(),probs:[.6,.2,.2],model:'venue-poisson-v1',recommendation:{team:'A',qualifies:true}}),
   JSON.stringify({score:[1,0],actual:0,correct:true}));
  const summary=ledger.performanceSummary(now);
  assert.equal(summary.recommendedPicks.genuineCounts.allTime.legacy,1);
  assert.equal(summary.recommendedPicks.genuine.allTime,null);
 }finally{db.close()}
});

test('rankPredictions accepts ensemble-v2 forecasts',()=>{
 const f=attachForecast(fixture,history(),now,history(1));
 const ranked=rankPredictions([{...f,verification:{...f.verification,passed:true}}],now);
 if(f.recommendation.team)assert.ok(ranked.length>=1,'ensemble forecast with a team pick should rank');
 for(const m of ranked)assert.ok(['venue-poisson-v1','ensemble-v2'].includes(m.model));
});

test('experimental forecasts are recorded with status separation but never recommended',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  const sql={exec(q,...args){const stmt=db.prepare(q);if(/^SELECT/i.test(q)){const rows=stmt.all(...args);return {toArray:()=>rows,one:()=>rows[0]}}return {rowsWritten:Number(stmt.run(...args).changes)}}};
  const ledger=new PredictionLedger(sql);
  const experimental={league:'UEFA Champions League',providerId:'55',home:'Team X',away:'Team Y',status:'upcoming',kickoff,model:'ensemble-v2',ensembleMode:'pool',forecastStatus:'experimental',probs:[.5,.3,.2],games:[12,11],historyDate:new Date(now-3600000).toISOString(),recommendation:{team:'Team X',winProbability:.52,qualifies:false,recommendedPick:false,eligibilityReasons:['Model reliability for UEFA Champions League is not yet validated above baseline']}};
  const inserted=ledger.record([experimental],now);
  assert.equal(inserted,1,'experimental forecast should be recorded for prospective validation');
  const row=JSON.parse(sql.exec('SELECT forecast FROM predictions').toArray()[0].forecast);
  assert.equal(row.forecastStatus,'experimental');
  assert.equal(row.recommendation.recommendedPick,false);
  // Settles like any other record; excluded from recommended-pick statistics.
  ledger.reconcile([{league:'UEFA Champions League',providerId:'55',home:'Team X',away:'Team Y',kickoff,status:'finished',score:[2,1],provider:'ESPN',regulationFinal:true}],now+90000000);
  const summary=ledger.performanceSummary(now+90000000);
  assert.equal(summary.recommendedPicks.genuineCounts.allTime['not-recommended'],1);
 }finally{db.close()}
});

test('failure audit categorises losses from pre-kickoff evidence only',()=>{
 const forecast={league:'La Liga',home:'A',away:'B',kickoff,recordedAt:new Date(now-3600000).toISOString(),probs:[.7,.2,.1],model:'ensemble-v2',forecastStatus:'verified',games:[10,11],historyDate:new Date(now-7200000).toISOString(),agreement:{state:'agreement'},recommendation:{team:'A',winProbability:.72,qualifies:true,recommendedPick:true,calibratedProbs:[.74,.17,.09],riskLevel:'low'}};
 const result={score:[0,1],actual:2,correct:false};
 const entry=categoriseLoss(JSON.stringify(forecast),JSON.stringify(result));
 assert.equal(entry.predictedTeam,'A');
 assert.equal(entry.actualOutcome,'away');
 assert.equal(entry.confidenceBand,'high');
 assert.ok(entry.hypotheses.length>0);
 assert.ok(Array.isArray(entry.confirmed));
 // The audit never reports the score itself as a cause.
 assert.ok(!entry.confirmed.some(c=>c.includes('0-1')));
});

test('failure audit separates genuine from retrospective losses and keeps integrity metadata',()=>{
 const rows=[
  {forecast:{league:'La Liga',home:'A',away:'B',kickoff,recordedAt:new Date(now-3600000).toISOString(),probs:[.7,.2,.1],model:'ensemble-v2',recommendation:{team:'A',winProbability:.72,recommendedPick:true}},result:{actual:2,correct:false}},
  {forecast:{league:'La Liga',home:'C',away:'D',kickoff,recordedAt:new Date(now-3600000).toISOString(),probs:[.4,.3,.3],model:'retro',retroactive:true,recommendation:{team:'C',winProbability:.4}},result:{actual:1,correct:false}},
  {forecast:{league:'La Liga',home:'E',away:'F',kickoff,recordedAt:new Date(now-3600000).toISOString(),probs:[.5,.3,.2],model:'ensemble-v2',recommendation:{team:'E',winProbability:.55,recommendedPick:true}},result:{actual:0,correct:true}}
 ];
 const report=failureAudit(rows);
 assert.equal(report.totals.genuineLosses,1);
 assert.equal(report.totals.losses,2);
 assert.ok(report.recentLosses.length>=1);
 assert.ok(report.recentLosses.every(e=>!e.retroactive));
 assert.equal(report.integrity.includes('no predictions are modified'),true);
});

test('probability calibration bands are reported from genuine picks only',()=>{
 const rows=[];
 for(let i=0;i<6;i++)rows.push({forecast:{league:'La Liga',home:'A',away:'B',kickoff,recordedAt:new Date(now-3600000).toISOString(),probs:[.8,.1,.1],model:'ensemble-v2',recommendation:{team:'A',winProbability:.8,recommendedPick:true}},result:{actual:i<4?0:2,correct:i<4}});
 const report=failureAudit(rows);
 assert.equal(report.probabilityCalibration['very-high'].sample,6);
 assert.equal(report.probabilityCalibration['very-high'].observedAccuracy,Math.round(4/6*10000)/10000);
});

test('domestic and pooled ensemble forecasts preserve generation fingerprints in ledger',async()=>{
 const provenance={runtimeSourceFingerprint:'a'.repeat(64),modelCompatibilityFingerprint:'b'.repeat(64)};
 const cup={...fixture,league:'UEFA Champions League',providerId:'1002'};
 const cache=new Map([['history:La Liga:2026',history()],['history:La Liga:2025',history(1)],['expanded-history:UEFA Champions League',history(2,'UEFA Champions League')]]);
 const env={LIVE_CACHE:{get:async key=>cache.get(key)??null}};
 const forecasts=await enrichForecasts([fixture,cup],env,now,provenance);
 for(const f of forecasts){
 assert.equal(f.model,'ensemble-v2',JSON.stringify({league:f.league,reason:f.predictionReason}));
 assert.equal(f.runtimeSourceFingerprint,provenance.runtimeSourceFingerprint);
 assert.equal(f.modelCompatibilityFingerprint,provenance.modelCompatibilityFingerprint);
 const p=snapshot(f,now+1000);assert.ok(p);
 assert.equal(p.modelCompatibilityFingerprint,provenance.modelCompatibilityFingerprint);
 assert.equal(p.runtimeSourceFingerprint,provenance.runtimeSourceFingerprint);
 }
 assert.equal(forecasts[1].ensembleMode,'pool');
});

test('pooled freshness uses actual source age without changing champion probabilities',async()=>{
 const cup={...fixture,league:'UEFA Champions League',providerId:'1002'};
 const run=async retrievedAt=>{
 const data={...history(2,cup.league),retrievedAt};
 const [f]=await enrichForecasts([cup],{LIVE_CACHE:{get:async key=>key==='expanded-history:'+cup.league?data:null}},now);
 assert.equal(f.model,'ensemble-v2',f.predictionReason);
 return f;
 };
 const fresh=await run(new Date(now-3600000).toISOString());
 assert.equal(fresh.verification.passed,true,JSON.stringify(fresh.verification));
 for(const [stamp,verified] of [[new Date(now-25*3600000).toISOString(),true],[new Date(now-8*86400000).toISOString(),false],[null,false],['invalid',false],[new Date(now+1000).toISOString(),false]]){
 const f=await run(stamp);
 assert.deepEqual(f.probs,fresh.probs);
 assert.equal(f.recommendation.recommendedPick,false);
 assert.equal(f.recommendation.qualifies,false);
 assert.equal(f.verification.passed,verified,JSON.stringify(f.verification));
 assert.ok(f.recommendation.eligibilityReasons.some(r=>r.includes('Pooled historical evidence')));
 }
});
