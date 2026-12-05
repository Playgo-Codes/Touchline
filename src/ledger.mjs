import {holdoutPolicy,holdoutReport} from './holdout.mjs';
import {corroborateResult} from './secondary-verification.mjs';
import {validShadow} from './model-comparison.mjs';
import {summarize} from './ledger-analytics.mjs';
import {attachRetroactiveForecast} from './retroactive-backfill.mjs';
export const marketEligibilityThresholds=Object.freeze({oneXTwo:0.5,btts:0.6,over25:0.6,minimumVenueSamples:4});
function qualifiedMarket(forecast,key){
 const market=forecast.markets?.[key];
 if(!market)return false;
 if(typeof market.qualified==='boolean')return market.qualified;
 const evidence=Array.isArray(forecast.games)&&forecast.games.length===2&&forecast.games.every(Number.isSafeInteger)&&Math.min(...forecast.games)>=marketEligibilityThresholds.minimumVenueSamples;
 if(key==='oneXTwo')return evidence&&!!forecast.recommendation?.team&&forecast.recommendation?.qualifies===true&&forecast.recommendation?.winProbability>=marketEligibilityThresholds.oneXTwo;
 return evidence&&Number.isFinite(market.probability)&&Math.max(market.probability,1-market.probability)>=marketEligibilityThresholds[key];
}
export function marketForecast(m){
 const evidence=m.verification?.passed===true&&Array.isArray(m.games)&&m.games.length===2&&m.games.every(Number.isSafeInteger)&&Math.min(...m.games)>=marketEligibilityThresholds.minimumVenueSamples;
 const binary=(p,threshold)=>Number.isFinite(p)&&p>=0&&p<=1?{probability:p,pick:p===.5?null:p>.5,probabilities:{yes:p,no:1-p},threshold,qualified:evidence&&Math.max(p,1-p)>=threshold,evidenceEligible:evidence}:null;
 const valid=Array.isArray(m.probs)&&m.probs.length===3&&m.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(m.probs.reduce((sum,p)=>sum+p,0)-1)<=1e-6;
 const max=valid?Math.max(...m.probs):null,indices=valid?m.probs.map((p,i)=>p===max?i:-1).filter(i=>i>=0):[];
 const teamIndex=valid?(m.probs[0]>=m.probs[2]?0:2):null,teamProbability=teamIndex===null?null:m.probs[teamIndex],drawMostLikely=valid&&m.probs[1]>=teamProbability;
 const teamQualified=teamIndex!==null&&evidence&&m.recommendation?.qualifies===true&&teamProbability>=marketEligibilityThresholds.oneXTwo;
 return {version:'markets-v1',oneXTwo:valid?{pick:indices.length===1?indices[0]:null,probability:max,probabilities:[...m.probs],teamSuggestion:{pick:teamIndex,team:teamIndex===null?null:teamIndex===0?m.home:m.away,probability:teamProbability,qualified:teamQualified},drawMostLikely,qualified:teamQualified}:null,btts:binary(m.btts,marketEligibilityThresholds.btts),over25:binary(m.over25,marketEligibilityThresholds.over25)};
}
export function settleMarkets(markets,h,a){
 if(markets?.version!=='markets-v1')return null;
 const evaluate=(forecast,actual)=>forecast?{pick:forecast.pick,actual,correct:forecast.pick==null?null:forecast.pick===actual,abstained:forecast.pick==null,...(typeof forecast.qualified==='boolean'?{qualified:forecast.qualified}:{}),...(forecast.teamSuggestion?{teamSuggestion:forecast.teamSuggestion}:{}),...(typeof forecast.drawMostLikely==='boolean'?{drawMostLikely:forecast.drawMostLikely}:{})}:null;
 return {oneXTwo:evaluate(markets.oneXTwo,h>a?0:h===a?1:2),btts:evaluate(markets.btts,h>0&&a>0),over25:evaluate(markets.over25,h+a>2)};
}
export function snapshot(m,now=Date.now()){
 // Experimental forecasts (reliability-gated competitions) are recorded with
 // their status for prospective validation; verified forecasts require the
 // full internal verification pass. All other integrity checks are identical.
 const recordable=m.verification?.passed===true||m.forecastStatus==='experimental';
 if(!recordable||m.stale||m.status!=='upcoming'||!/^\d{1,20}$/.test(String(m.providerId||''))||!(Date.parse(m.kickoff)>now)||!Array.isArray(m.probs)||m.probs.length!==3||!m.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)||Math.abs(m.probs.reduce((a,b)=>a+b,0)-1)>1e-6)return null;
 return {id:JSON.stringify([m.league,String(m.providerId)]),league:m.league,providerId:String(m.providerId),home:m.home,away:m.away,homeProviderTeamId:m.homeProviderTeamId||null,awayProviderTeamId:m.awayProviderTeamId||null,kickoff:m.kickoff,recordedAt:new Date(now).toISOString(),holdoutId:now>=Date.parse(holdoutPolicy.start)&&Date.parse(m.kickoff)<Date.parse(holdoutPolicy.end)?holdoutPolicy.id:null,recordingScope:m.recordingScope||'legacy-top15',model:m.model,probs:m.probs,markets:marketForecast(m),recommendation:m.recommendation,games:m.games,forecastStatus:m.forecastStatus||null,ensembleMode:m.ensembleMode||null,historyDate:m.historyDate,evidenceScore:m.evidenceScore||null,teamStrength:m.teamStrength||null,ensembleShadow:m.ensembleShadow?.model==='ensemble-shadow-v1'&&validShadow({...m.ensembleShadow,model:'venue-form-challenger-v1'})?m.ensembleShadow:null,h2hShadow:m.h2hShadow?.model==='h2h-shadow-v1'&&m.h2hShadow?.mode==='shadow'&&Array.isArray(m.h2hShadow.probs)&&m.h2hShadow.probs.length===3&&m.h2hShadow.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(m.h2hShadow.probs.reduce((a,b)=>a+b,0)-1)<1e-6?m.h2hShadow:null,challenger:validShadow(m.challenger)?m.challenger:null};
}
export function settle(p,m,now=Date.now()){
 const probabilities=Array.isArray(p?.probs)&&p.probs.length===3&&p.probs.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&Math.abs(p.probs.reduce((sum,n)=>sum+n,0)-1)<=1e-6;
 const idsMatch=(!p.homeProviderTeamId||!m.homeProviderTeamId||p.homeProviderTeamId===m.homeProviderTeamId)&&(!p.awayProviderTeamId||!m.awayProviderTeamId||p.awayProviderTeamId===m.awayProviderTeamId);
 if(!probabilities||m.stale||m.provider!=='ESPN'||m.regulationFinal!==true||m.status!=='finished'||p.league!==m.league||!/^\d{1,20}$/.test(String(m.providerId||''))||p.providerId!==String(m.providerId)||p.home!==m.home||p.away!==m.away||!idsMatch||p.kickoff!==m.kickoff||!(Date.parse(p.kickoff)<now)||!Array.isArray(m.score)||m.score.length!==2||!m.score.every(n=>Number.isSafeInteger(n)&&n>=0))return null;
 const [h,a]=m.score,actual=h>a?0:h===a?1:2;
 return {score:m.score,...(p.markets?{markets:settleMarkets(p.markets,h,a)}:{}),source:m.provider||'unspecified',verification:'single-source',actual,settledAt:new Date(now).toISOString(),correct:p.recommendation?.team=== (actual===0?p.home:actual===2?p.away:null)&&actual!==1,brier:p.probs.reduce((s,v,i)=>s+(v-Number(i===actual))**2,0),logLoss:-Math.log(Math.max(1e-15,p.probs[actual]))};
}
export class PredictionLedger{
 constructor(sql){
  this.sql=sql;
  sql.exec('CREATE TABLE IF NOT EXISTS recovery (id TEXT PRIMARY KEY, checked INTEGER NOT NULL, state TEXT NOT NULL)');
  const recoveryColumns=new Set(sql.exec("SELECT name FROM pragma_table_info('recovery')").toArray().map(row=>row.name));
  for(const [name,type] of [['attempts','INTEGER NOT NULL DEFAULT 0'],['next_retry_at','INTEGER NOT NULL DEFAULT 0'],['last_error','TEXT'],['corrective_action','TEXT'],['verified_at','INTEGER']])if(!recoveryColumns.has(name))sql.exec('ALTER TABLE recovery ADD COLUMN '+name+' '+type);
  sql.exec('UPDATE recovery SET next_retry_at=checked+900000 WHERE next_retry_at=0 AND checked>0');
  sql.exec('CREATE TABLE IF NOT EXISTS predictions (id TEXT PRIMARY KEY, kickoff TEXT NOT NULL, forecast TEXT NOT NULL, result TEXT)');
  sql.exec('CREATE INDEX IF NOT EXISTS predictions_pending_kickoff ON predictions(kickoff) WHERE result IS NULL');
  sql.exec('CREATE INDEX IF NOT EXISTS predictions_kickoff ON predictions(kickoff)');
  sql.exec('CREATE TABLE IF NOT EXISTS settlement_evidence (id TEXT NOT NULL, source TEXT NOT NULL, identity TEXT NOT NULL, status TEXT NOT NULL, score TEXT, observed_at INTEGER NOT NULL, stale INTEGER NOT NULL, regulation_final INTEGER NOT NULL, quarantined INTEGER NOT NULL DEFAULT 0, conflict TEXT, detail TEXT NOT NULL, PRIMARY KEY(id,source))');
  sql.exec('CREATE INDEX IF NOT EXISTS settlement_evidence_fixture ON settlement_evidence(id)');
 }
 record(matches,now=Date.now()){
  let inserted=0;
  for(const m of matches){
   const p=snapshot(m,now);if(!p||this.evidenceQuarantined(p.id))continue;
   const r=this.sql.exec('INSERT OR IGNORE INTO predictions (id,kickoff,forecast) VALUES (?,?,?)',p.id,p.kickoff,JSON.stringify(p));
   inserted+=r.rowsWritten;
   this.recordEvidence(m,'prediction',now,{forecast:{model:p.model,probs:p.probs}});
  }
  return inserted;
 }
 reconcile(matches,now=Date.now()){
  let settled=0;
  for(const m of matches)if(m?.providerId&&m.provider==='ESPN')this.recordEvidence(m,'ESPN',now);
  for(const m of matches){
   if(m.stale||!m.providerId)continue;
   const id=JSON.stringify([m.league,String(m.providerId)]);
   const row=this.sql.exec('SELECT forecast FROM predictions WHERE id=? AND result IS NULL',id).toArray()[0];
   if(!row)continue;
   if(this.evidenceQuarantined(id)||this.recoveryQuarantined(id)){this.noteRecovery(id,now,'quarantined:evidence-conflict',{countAttempt:false});continue;}
   const p=JSON.parse(row.forecast);
   if(p.home!==m.home||p.away!==m.away){this.noteRecovery(id,now,'quarantined:identity-mismatch',{countAttempt:false});continue;}
   if(['cancelled','postponed','suspended'].includes(m.status)||m.kickoff!==p.kickoff){
    const state=['cancelled','postponed','suspended'].includes(m.status)?m.status:m.kickoff!==p.kickoff?'rescheduled':m.status;
    this.noteRecovery(id,now,state,{countAttempt:false});continue;
   }
   const result=settle(p,m,now);
   if(!result)continue;
   const changed=this.sql.exec('UPDATE predictions SET result=? WHERE id=? AND result IS NULL',JSON.stringify(result),id).rowsWritten;
   if(!changed)continue;
   const persisted=this.sql.exec('SELECT result FROM predictions WHERE id=?',id).toArray()[0];
   const verified=persisted&&JSON.parse(persisted.result);
   if(!verified||JSON.stringify(verified.score)!==JSON.stringify(result.score)||verified.source!==result.source||verified.verification!=='single-source'){
    this.sql.exec('UPDATE predictions SET result=NULL WHERE id=? AND result=?',id,JSON.stringify(result));
    this.noteRecovery(id,now,'quarantined:settlement-verification-failed',{countAttempt:false});continue;
   }
   this.noteRecovery(id,now,'settled-verified',{countAttempt:false,verified:true});
   settled+=1;
  }
  return settled;
 }
 recoveryCandidates(now){
  return this.sql.exec(`SELECT p.forecast,r.state AS recoveryState,r.attempts,r.next_retry_at AS nextRetryAt FROM predictions p LEFT JOIN recovery r ON p.id=r.id WHERE p.result IS NULL AND p.kickoff<=? AND (r.state IS NULL OR r.state!='cancelled' AND r.state NOT LIKE 'quarantined:%') AND COALESCE(r.next_retry_at,0)<=? ORDER BY COALESCE(r.checked,0),COALESCE(r.next_retry_at,0),p.kickoff,p.id LIMIT 12`,new Date(now-10800000).toISOString(),now).toArray().map(r=>({...JSON.parse(r.forecast),recoveryState:['postponed','rescheduled','suspended'].includes(r.recoveryState)?r.recoveryState:null,recoveryAttempts:r.attempts||0,nextRetryAt:r.nextRetryAt||0}));
 }
 recoveryBacklog(now=Date.now()){
 const rows=this.sql.exec("SELECT p.kickoff,r.state AS lifecycle FROM predictions p LEFT JOIN recovery r ON p.id=r.id WHERE p.result IS NULL").toArray();
 const counts={total:rows.length,awaitingKickoff:0,awaitingResult:0,overdue:0,cancelled:0,rescheduled:0,postponed:0,suspended:0,unsupported:0,quarantined:0};
 for(const row of rows){
  const state=row.lifecycle;
  if(state?.startsWith('quarantined:'))counts.quarantined++;
  else if(['cancelled','rescheduled','postponed','suspended'].includes(state))counts[state]++;
  else if(state==='unsupported provider')counts.unsupported++;
  else if(Date.parse(row.kickoff)>now)counts.awaitingKickoff++;
  else if(Date.parse(row.kickoff)+10800000>now)counts.awaitingResult++;
  else counts.overdue++;
 }
 return counts;
 }
 evidenceQuarantined(id){return this.sql.exec('SELECT 1 FROM settlement_evidence WHERE id=? AND quarantined=1 LIMIT 1',id).toArray().length>0;}
 recoveryQuarantined(id){return this.sql.exec("SELECT 1 FROM recovery WHERE id=? AND state LIKE 'quarantined:%' LIMIT 1",id).toArray().length>0;}
 quarantineEvidence(id,now,reason){
  const state='quarantined:'+String(reason||'manual-review').slice(0,100);
  this.sql.exec('UPDATE settlement_evidence SET quarantined=1,conflict=COALESCE(conflict,?) WHERE id=?',state.slice(12),id);
  return this.noteRecovery(id,now,state,{countAttempt:false});
 }
 recordEvidence(match,source,now=Date.now(),detail={}){
  if(!match||!['ESPN','football-data.org','prediction'].includes(source)||typeof match.league!=='string'||!match.league||!/^\d{1,20}$/.test(String(match.providerId||''))||typeof match.home!=='string'||!match.home.trim()||typeof match.away!=='string'||!match.away.trim()||match.home===match.away||!Number.isFinite(Date.parse(match.kickoff)))return {state:'rejected',reason:'invalid-fixture-identity'};
  const id=JSON.stringify([match.league,String(match.providerId)]);
  if(match.stale===true)return {state:'stale',id};
  if(match.status==='finished'&&(!Array.isArray(match.score)||match.score.length!==2||!match.score.every(n=>Number.isSafeInteger(n)&&n>=0)))return {state:'rejected',reason:'invalid-final-score',id};
  const identity=JSON.stringify([match.league,String(match.providerId),match.home,match.away,match.kickoff]);
  const finished=match.status==='finished';
  const validScore=Array.isArray(match.score)&&match.score.length===2&&match.score.every(n=>Number.isSafeInteger(n)&&n>=0);
  const rows=this.sql.exec('SELECT source,identity,status,score,regulation_final,quarantined,conflict,detail FROM settlement_evidence WHERE id=?',id).toArray();
  let conflict=rows.find(row=>row.quarantined)?.conflict||null;
  if(this.recoveryQuarantined(id))conflict=conflict||'recovery-quarantined';
  let rescheduled=false;
  const teamIds=detail.teamIds||{home:match.homeProviderTeamId||null,away:match.awayProviderTeamId||null};
  for(const row of rows){
   const prior=JSON.parse(row.detail||'{}');
   if((prior.teamIds?.home&&teamIds.home&&prior.teamIds.home!==teamIds.home)||(prior.teamIds?.away&&teamIds.away&&prior.teamIds.away!==teamIds.away))conflict=conflict||'provider-team-id-mismatch';
   if(row.identity!==identity){
    const priorIdentity=JSON.parse(row.identity),currentIdentity=JSON.parse(identity);
    const kickoffOnly=priorIdentity.slice(0,4).every((part,index)=>part===currentIdentity[index]);
    if(source==='ESPN'&&row.source==='prediction'&&kickoffOnly){rescheduled=true;continue;}
    conflict=conflict||'fixture-identity-mismatch';continue;
   }
   const terminal=['finished','cancelled','postponed'].includes(row.status)&&['finished','cancelled','postponed'].includes(match.status);
   if(terminal&&row.status!==match.status)conflict=conflict||'conflicting-terminal-status';
   if(finished&&row.status==='finished'&&row.regulation_final&&match.regulationFinal!==false&&validScore&&row.score!==JSON.stringify(match.score))conflict=conflict||'conflicting-final-score';
  }
  const score=validScore?JSON.stringify(match.score):null;
  if(detail.state==='conflict')conflict=conflict||detail.conflictReason||'secondary-evidence-conflict';
  if(rescheduled&&!conflict)return {state:'rescheduled',id};
  const conflictEvidence=conflict?rows.map(row=>({source:row.source,identity:row.identity,status:row.status,score:row.score})):undefined;
  const payload=JSON.stringify({...detail,teamIds,...(match.secondaryId?{secondaryId:String(match.secondaryId)}:{}),...(conflictEvidence?{conflictEvidence}:{})});
  if(conflict){
   this.sql.exec('UPDATE settlement_evidence SET quarantined=1,conflict=COALESCE(conflict,?) WHERE id=?',conflict,id);
  }
  this.sql.exec(`INSERT INTO settlement_evidence(id,source,identity,status,score,observed_at,stale,regulation_final,quarantined,conflict,detail)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(id,source) DO UPDATE SET identity=excluded.identity,status=excluded.status,score=excluded.score,observed_at=MAX(settlement_evidence.observed_at,excluded.observed_at),stale=excluded.stale,regulation_final=excluded.regulation_final,quarantined=MAX(settlement_evidence.quarantined,excluded.quarantined),conflict=COALESCE(settlement_evidence.conflict,excluded.conflict),detail=excluded.detail`,
   id,source,identity,match.status||'unknown',score,now,Number(match.stale===true),Number(match.regulationFinal===true),Number(Boolean(conflict)),conflict,payload);
  if(conflict)this.noteRecovery(id,now,'quarantined:'+conflict,{countAttempt:false});
  return conflict?{state:'conflict',reason:conflict,id}:{state:'recorded',id};
 }
 evidenceSummary(){
  const rows=this.sql.exec("SELECT source,COUNT(*) AS records,SUM(quarantined) AS quarantined,SUM(CASE WHEN status='finished' THEN 1 ELSE 0 END) AS finished FROM settlement_evidence GROUP BY source").toArray();
  const summary={records:0,quarantined:0,bySource:{}};
  for(const row of rows){
   summary.records+=row.records;
   summary.quarantined+=row.quarantined||0;
   summary.bySource[row.source]={records:row.records,quarantined:row.quarantined||0,finished:row.finished||0};
  }
  return summary;
 }
 recoveryActionSummary(now=Date.now()){
  const rows=this.sql.exec(`SELECT COALESCE(corrective_action,'none') AS action,COUNT(*) AS count,
   SUM(CASE WHEN next_retry_at>0 THEN 1 ELSE 0 END) AS scheduled,
   SUM(CASE WHEN next_retry_at>0 AND next_retry_at<=? THEN 1 ELSE 0 END) AS due,
   SUM(CASE WHEN verified_at IS NOT NULL THEN 1 ELSE 0 END) AS verified FROM recovery GROUP BY corrective_action`,now).toArray();
  const summary={records:0,retriesScheduled:0,retriesDue:0,verified:0,byAction:{}};
  for(const row of rows){
   summary.records+=row.count;
   summary.retriesScheduled+=row.scheduled||0;
   summary.retriesDue+=row.due||0;
   summary.verified+=row.verified||0;
   summary.byAction[row.action]={count:row.count,due:row.due||0};
  }
  return summary;
 }
 noteRecovery(id,now,state,options={}){
  const previous=this.sql.exec('SELECT attempts FROM recovery WHERE id=?',id).toArray()[0];
  const attempts=(previous?.attempts||0)+(options.countAttempt===false?0:1);
  const quarantined=state.startsWith('quarantined:');
  const status=Number(options.status)||0;
  let delay=0,action=options.action||null;
  if(quarantined)action=action||'manual-review-quarantined-fixture';
  else if(state==='not found'){delay=Math.min(21600000,900000*2**Math.min(Math.max(0,attempts-1),5));action=action||'retry-provider-search-with-backoff';}
  else if(state.startsWith('provider error:')||options.error){
   delay=status===401||status===403?1800000:status===429?120000:status>=500||!status?60000:900000;
   delay=Math.max(delay,60000*2**Math.min(Math.max(0,attempts-1),5));
   delay=Math.max(delay,Number(options.retryAfterMs)||0);
   delay=Math.min(86400000,delay);
   action=action||(status===401||status===403?'check-provider-authorization':status===429?'respect-provider-retry-after':'retry-provider-with-backoff');
  }else if(state==='postponed'){delay=21600000;action=action||'wait-for-fixture-reschedule';}
  else if(state==='rescheduled'){delay=3600000;action=action||'refresh-rescheduled-fixture';}
  else if(state==='suspended'){delay=1800000;action=action||'retry-suspended-fixture';}
  else if(state==='unsupported provider'){delay=86400000;action=action||'recheck-provider-support-mapping';}
  else if(state==='non-regulation final'){delay=21600000;action=action||'recheck-regulation-result';}
  else if(state==='settlement rejected'){delay=1800000;action=action||'retry-validated-result';}
  else if(['live','unknown','upcoming','waiting'].includes(state)){delay=900000;action=action||'retry-after-incomplete-result';}
  else if(state==='deferred:request-budget'){delay=300000;action=action||'retry-after-request-budget-window';}
  const nextRetryAt=delay?now+delay:0;
  const lastError=options.error?String(options.error).slice(0,180):state.startsWith('provider error:')?state.slice(16,196):null;
  this.sql.exec(`INSERT INTO recovery(id,checked,state,attempts,next_retry_at,last_error,corrective_action,verified_at)
   VALUES(?,?,?,?,?,?,?,?)
   ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,state=excluded.state,attempts=excluded.attempts,next_retry_at=excluded.next_retry_at,last_error=CASE WHEN excluded.state='settled-verified' THEN NULL ELSE COALESCE(excluded.last_error,recovery.last_error) END,corrective_action=excluded.corrective_action,verified_at=COALESCE(excluded.verified_at,recovery.verified_at)`,
   id,now,state,attempts,nextRetryAt,lastError,action,options.verified?now:null);
  return {state,attempts,nextRetryAt,correctiveAction:action};
 }
 recordRetroactive(matches,pool,now=Date.now()){
  let recorded=0;
  for(const m of matches){
   if(!m||m.status!=='finished'||m.stale||!m.providerId||!Array.isArray(m.score)||m.score.length!==2||!m.score.every(n=>Number.isInteger(n)&&n>=0))continue;
   const id=JSON.stringify([m.league,String(m.providerId)]);
   if(this.sql.exec('SELECT 1 FROM predictions WHERE id=?',id).toArray().length)continue;
   const f=attachRetroactiveForecast(m,pool,now);
   if(!f)continue;
   const forecast={id,league:m.league,providerId:String(m.providerId),home:m.home,away:m.away,kickoff:m.kickoff,recordedAt:new Date(now).toISOString(),retroactive:true,model:f.model,probs:f.probs,recommendation:{team:f.recommendation.team,winProbability:f.recommendation.winProbability,qualifies:false,drawMostLikely:f.recommendation.drawMostLikely},games:f.games,historyDate:f.evidenceCutoff,evidenceScore:null,teamStrength:null,markets:null,recordingScope:'retroactive-backfill'};
   const [h,a]=m.score,actual=h>a?0:h===a?1:2;
   const result={score:m.score,source:m.provider||'unspecified',verification:'single-source-retroactive',actual,settledAt:new Date(now).toISOString(),correct:forecast.recommendation.team===(actual===0?m.home:actual===2?m.away:null)&&actual!==1,brier:forecast.probs.reduce((sum,v,i)=>sum+(v-Number(i===actual))**2,0),logLoss:-Math.log(Math.max(1e-15,forecast.probs[actual])),retroactive:true};
   recorded+=this.sql.exec('INSERT OR IGNORE INTO predictions (id,kickoff,forecast,result) VALUES (?,?,?,?)',id,m.kickoff,JSON.stringify(forecast),JSON.stringify(result)).rowsWritten;
  }
  return recorded;
 }
 async corroborate(env,now=Date.now()){
 const rows=this.sql.exec("SELECT id,forecast,result FROM predictions WHERE result IS NOT NULL AND COALESCE(json_extract(result,'$.secondary.checkedAt'),0)<=? AND COALESCE(json_extract(result,'$.secondary.state'),'')!='corroborated' ORDER BY COALESCE(json_extract(result,'$.secondary.checkedAt'),0),kickoff LIMIT 5",now-3600000).toArray();
 const histories=new Map(),counts={checked:0,corroborated:0,conflict:0,unavailable:0};
 for(const row of rows){const p=JSON.parse(row.forecast),r=JSON.parse(row.result),d=new Date(p.kickoff),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0),key='history:'+p.league+':'+year;
 if(!histories.has(key))histories.set(key,await env.LIVE_CACHE.get(key,'json').catch(()=>null));
 const secondary={...corroborateResult(p,r,histories.get(key)),checkedAt:now};
 this.sql.exec('UPDATE predictions SET result=? WHERE id=? AND result=?',JSON.stringify({...r,secondary}),row.id,row.result);counts.checked++;counts[secondary.state]++;
 }return counts;
 }
 holdout(){const rows=this.sql.exec("SELECT forecast,result FROM predictions WHERE json_extract(forecast,'$.holdoutId')=? ORDER BY kickoff ASC",holdoutPolicy.id).toArray().map(r=>({forecast:JSON.parse(r.forecast),result:r.result?JSON.parse(r.result):null}));return holdoutReport(rows);}
 analytics(){const rows=this.sql.exec("SELECT forecast,result FROM predictions WHERE result IS NOT NULL AND json_extract(forecast,'$.retroactive') IS NULL ORDER BY kickoff DESC LIMIT 1000").toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)}));return {scope:'Latest 1000 settled recorded forecasts, not backtests; retroactive backfills excluded',...summarize(rows)};}
 performanceSummary(now=Date.now()){
 const eat=ts=>new Date(ts+10800000).toISOString().slice(0,10);
 const todayStr=eat(now),yesterdayStr=eat(now-86400000),month=todayStr.slice(0,7);
 const dow=new Date(now+10800000).getUTCDay(),weekOffset=(dow+6)%7;
 const weekStartStr=eat(now-weekOffset*86400000),weekEndStr=eat(now+(6-weekOffset)*86400000);
 const firstOfMonth=Date.parse(month+'-01T00:00:00Z');
 const nextMonth=new Date(firstOfMonth);nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);
 const windowStart=new Date(Math.min(Date.parse(weekStartStr)-10800000,Date.parse(yesterdayStr)-10800000,firstOfMonth-10800000)).toISOString();
 const end=new Date(Math.max(nextMonth.getTime()-10800000,Date.parse(weekEndStr)+86400000-10800000)).toISOString();
 const rows=this.sql.exec("SELECT forecast,result FROM predictions WHERE kickoff>=? AND kickoff<? AND json_extract(forecast,'$.retroactive') IS NULL",windowStart,end).toArray();
 const empty=()=>({won:0,lost:0,pending:0,overdue:0,excluded:0,conflicting:0});
 const today=empty(),yesterday=empty(),currentWeek=empty(),monthly=empty(),leagues=new Map(),markets=Object.fromEntries(['oneXTwo','btts','over25'].map(k=>[k,empty()])),lossPatterns={draw:0,opponentWin:0};
 const overdueThreshold=ko=>Number.isFinite(ko)&&ko+10800000<=now;
 const lifecycle=new Map(this.sql.exec('SELECT r.id,r.state FROM recovery r JOIN predictions p ON p.id=r.id WHERE p.result IS NULL').toArray().map(row=>[row.id,row.state]));
 const quarantined=p=>lifecycle.get(p.id)?.startsWith('quarantined:');
 const inactive=p=>quarantined(p)||['cancelled','rescheduled','postponed','suspended'].includes(lifecycle.get(p.id));
 const mainState=(p,r)=>{if(quarantined(p)||r?.secondary?.state==='conflict')return 'conflicting';if(!p.recommendation?.team)return 'excluded';if(!r)return inactive(p)?'excluded':overdueThreshold(Date.parse(p.kickoff))?'overdue':'pending';if(r.correct===true)return 'won';if(r.correct===false)return 'lost';return 'excluded';};
 const marketState=(p,k,r,v)=>{if(quarantined(p)||r?.secondary?.state==='conflict')return 'conflicting';if(!qualifiedMarket(p,k))return 'excluded';if(!r)return inactive(p)?'excluded':overdueThreshold(Date.parse(p.kickoff))?'overdue':'pending';if(v?.abstained===true)return 'excluded';if(v?.correct===true)return 'won';if(v?.correct===false)return 'lost';return 'excluded';};
 for(const row of rows){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
  const state=mainState(p,r);
  const kd=eat(Date.parse(p.kickoff));
  if(kd.startsWith(month+'-')){
  monthly[state]++;
  if(state==='lost'){if(r.actual===1)lossPatterns.draw++;else lossPatterns.opponentWin++;}
  if(!leagues.has(p.league))leagues.set(p.league,empty());
  leagues.get(p.league)[state]++;
  for(const [k,c] of Object.entries(markets)){const v=r?.markets?.[k];c[marketState(p,k,r,v)]++;}
  }
  if(kd===todayStr)today[state]++;
  if(kd===yesterdayStr)yesterday[state]++;
  if(kd>=weekStartStr&&kd<=weekEndStr)currentWeek[state]++;
 }
 const allTime=empty();
 for(const row of this.sql.exec("SELECT forecast,result FROM predictions WHERE json_extract(forecast,'$.retroactive') IS NULL").toArray()){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
  allTime[mainState(p,r)]++;
 }
 // Season scope: current season (Aug 1 onward using the season formula).
 const seasonD=new Date(now+10800000),seasonYear=seasonD.getUTCFullYear()-(seasonD.getUTCMonth()<6?1:0),seasonStart=Date.UTC(seasonYear,6,1);
 const season=empty();
 for(const row of this.sql.exec("SELECT forecast,result FROM predictions WHERE kickoff>=? AND json_extract(forecast,'$.retroactive') IS NULL",new Date(seasonStart).toISOString()).toArray()){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
  season[mainState(p,r)]++;
 }
 const retrospective={today:empty(),yesterday:empty(),currentWeek:empty(),monthly:empty(),season:empty(),allTime:empty()};
 for(const row of this.sql.exec("SELECT forecast,result FROM predictions WHERE json_extract(forecast,'$.retroactive')=1").toArray()){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null,kd=eat(Date.parse(p.kickoff)),state=mainState(p,r);
  retrospective.allTime[state]++;
  if(Date.parse(p.kickoff)>=seasonStart)retrospective.season[state]++;
  if(kd===todayStr)retrospective.today[state]++;
  if(kd===yesterdayStr)retrospective.yesterday[state]++;
  if(kd>=weekStartStr&&kd<=weekEndStr)retrospective.currentWeek[state]++;
  if(kd.startsWith(month+'-'))retrospective.monthly[state]++;
 }
 // Recommended-pick performance (Phase 18): genuine pre-match recommendations
 // are counted separately from every other pick; records predating the
 // recommendation engine are labelled legacy rather than silently mixed in.
 const recommendedState=(p,r)=>{
  if(r?.secondary?.state==='conflict')return 'conflicting';
  if(p.recommendation?.recommendedPick!==true)return p.recommendation&&p.recommendation.recommendedPick===undefined?'legacy':'not-recommended';
  if(!r)return inactive(p)?'excluded':overdueThreshold(Date.parse(p.kickoff))?'overdue':'pending';
  if(r.correct===true)return 'won';
  if(r.correct===false)return 'lost';
  return 'excluded';
 };
 const recommendedEmpty=()=>({won:0,lost:0,pending:0,overdue:0,legacy:0,'not-recommended':0,excluded:0,conflicting:0});
 const recommended={today:recommendedEmpty(),yesterday:recommendedEmpty(),currentWeek:recommendedEmpty(),monthly:recommendedEmpty(),allTime:recommendedEmpty()};
 const recommendedRetro=recommendedEmpty();
 const bucket=(target,kd,state)=>{
  if(kd===todayStr)target.today[state]++;
  if(kd===yesterdayStr)target.yesterday[state]++;
  if(kd>=weekStartStr&&kd<=weekEndStr)target.currentWeek[state]++;
  if(kd.startsWith(month+'-'))target.monthly[state]++;
 };
 for(const row of rows){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null,kd=eat(Date.parse(p.kickoff));
  bucket(recommended,kd,recommendedState(p,r));
 }
 // All-time recommended counts come from the full non-retroactive table,
 // matching the all-time semantics of the main summary.
 for(const row of this.sql.exec("SELECT forecast,result FROM predictions WHERE json_extract(forecast,'$.retroactive') IS NULL").toArray()){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
  recommended.allTime[recommendedState(p,r)]++;
 }
 for(const row of this.sql.exec("SELECT forecast,result FROM predictions WHERE json_extract(forecast,'$.retroactive')=1").toArray()){
  const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
  recommendedRetro[recommendedState(p,r)]++;
 }
 const recommendedRate=(b)=>{const settled=b.won+b.lost;return settled?{settled,won:b.won,lost:b.lost,winRate:Math.round(b.won/settled*10000)/10000}:null;};
 return {retrospective,day:todayStr,month,timezone:'Africa/Dar_es_Salaam',today,yesterday,currentWeek,monthly,season,allTime,markets,lossPatterns,leagues:[...leagues].map(([league,counts])=>({league,...counts})),
  recommendedPicks:{
   scope:'Genuine pre-match recommended picks only (calibrated threshold, agreement, evidence and risk gates); retrospective backfills and legacy records are separated',
   genuine:{today:recommendedRate(recommended.today),yesterday:recommendedRate(recommended.yesterday),currentWeek:recommendedRate(recommended.currentWeek),monthly:recommendedRate(recommended.monthly),allTime:recommendedRate(recommended.allTime)},
   genuineCounts:{today:recommended.today,yesterday:recommended.yesterday,currentWeek:recommended.currentWeek,monthly:recommended.monthly,allTime:recommended.allTime},
   retrospective:recommendedRate(recommendedRetro),
   retrospectiveCounts:recommendedRetro,
   target:0.75,
   minimumProspectiveSettled:500,
   progressTowardTarget:(()=>{const a=recommendedRate(recommended.allTime);return a?Math.round(a.winRate/0.75*10000)/10000:null;})(),
   coverage:(()=>{const g=recommended.allTime;const settled=g.won+g.lost;const all=allTime.won+allTime.lost;return all?Math.round(settled/all*10000)/10000:null;})()
  }};
 }
 reportPage(q,now=Date.now()){
 const date=q.get('date'),page=Number(q.get('page')||1),limit=Number(q.get('limit')||25);
 if(!Number.isSafeInteger(page)||page<1||page>10000||!Number.isInteger(limit)||limit<1||limit>100||date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date))throw new RangeError('Invalid report filters');
 const today=new Date(now+10800000).toISOString().slice(0,10),start=new Date(Date.parse(today)-10800000).toISOString(),end=new Date(Date.parse(start)+86400000).toISOString(),overdue=new Date(now-10800000).toISOString();
 const summary=this.sql.exec(`SELECT COUNT(*) AS total,COUNT(result) AS settled,COUNT(CASE WHEN p.kickoff>=? AND p.kickoff<? THEN 1 END) AS today,COUNT(CASE WHEN p.result IS NULL AND p.kickoff<=? AND (r.state IS NULL OR r.state NOT IN ('cancelled','postponed','suspended','rescheduled') AND r.state NOT LIKE 'quarantined:%') THEN 1 END) AS overdue FROM predictions p LEFT JOIN recovery r ON p.id=r.id`,start,end,overdue).one();
 const args=date?[new Date(Date.parse(date)-10800000).toISOString(),new Date(Date.parse(date)+75600000).toISOString()]:[];
 const where=date?' WHERE p.kickoff>=? AND p.kickoff<?':'';
 const filtered=this.sql.exec('SELECT COUNT(*) AS count FROM predictions p'+where,...args).one().count;
 const rows=this.sql.exec('SELECT p.forecast,p.result,r.state AS lifecycle FROM predictions p LEFT JOIN recovery r ON p.id=r.id'+where+' ORDER BY p.kickoff ASC,p.id ASC LIMIT ? OFFSET ?',...args,limit,(page-1)*limit).toArray().map(r=>({forecast:JSON.parse(r.forecast),result:r.result?JSON.parse(r.result):null,lifecycle:r.result?'settled':r.lifecycle||'pending'}));
 return {...summary,pending:summary.total-summary.settled,todayDate:today,overdueDefinition:'Unsettled at least three hours after scheduled kickoff; not proof of failure',page,limit,filtered,pages:Math.ceil(filtered/limit),rows};
 }
 report(){const counts=this.sql.exec('SELECT COUNT(*) AS total, COUNT(result) AS settled FROM predictions').one();const rows=this.sql.exec('SELECT p.forecast,p.result,r.state AS lifecycle FROM predictions p LEFT JOIN recovery r ON p.id=r.id ORDER BY p.kickoff DESC LIMIT 100').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:r.result?JSON.parse(r.result):null,lifecycle:r.result?'settled':r.lifecycle||'pending'}));const lifecycle=this.sql.exec('SELECT r.state,COUNT(*) AS count FROM recovery r JOIN predictions p ON p.id=r.id WHERE p.result IS NULL GROUP BY r.state').toArray();return {...counts,pending:counts.total-counts.settled,lifecycle,rows};}
}
