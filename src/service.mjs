import {summarizeRankRun} from './rank-run.mjs';
import {taskIds} from './agents.mjs';
import {summarizeHistory} from './history-summary.mjs';
import {readGlobalTeams} from './global-team-rank.mjs';
import {topWinPicks,dailyPickMinimum} from './dashboard-reasons.mjs';
import {readPlayerRank,monitorPlayerRank} from './player-rank-feed.mjs';
import {readTeamRank,monitorTeamRank,readCompetitionRanks,monitorCompetitionStrength} from './rank-feed.mjs';
import {verifyNewsUser} from './news-auth.mjs';
import {NewsSocial} from './news-social.mjs';
import {collectExternalNews} from './external-news.mjs';
import {collectFeedNews,NEWS_FEEDS,BREAKING_FEEDS,RUMOR_FEEDS} from './news-feeds.mjs';
import {matchNews} from './match-news.mjs';
import {publishNews,readNews} from './news.mjs';
import {dedupeArticles,classifyInjury} from './news-intelligence.mjs';
import {explorerTree,coverageSummary,searchExplorer,filterCompetitions,FILTER_VALUES} from './football-explorer.mjs';
import {playerMatchLog,teamProfile,leagueProfile,profileHistory} from './team-profile.mjs';
import {recordCAF,reconcileCAF,cafLedgerHealth} from './caf-ledger.mjs';
import {safeEqual as _authSafeEqual,authorised as _authAuthorised} from './auth.mjs';
import {syncCAFBacktest,cafBacktestHealth} from './caf-backtest.mjs';
import {syncExpandedHistory,expandedHistoryHealth} from './competition-history.mjs';
import {dispatchEvents} from './push-events.mjs';
import {subscriptionRequest} from './push-subscriptions.mjs';
import {manifest,icon,worker,pngIcon} from './pwa.mjs';
import {adminPage} from './admin-page.mjs';
import {adminHistoryProgressScript} from './admin-history-progress.mjs';
import {secondaryFixtures,annotateFixtures} from './secondary-fixtures.mjs';
import {scheduleCacheKey,readSnapshot,publishSnapshot,publicSnapshot} from './schedule-cache.mjs';
import {captureDailyReport} from './daily-learning.mjs';
import {ledgerXLSX,ledgerPDF} from './report-export.mjs';
import {recoverResults} from './result-recovery.mjs';
import {ledgerCSV,ledgerPage} from './ledger-page.mjs';
import {page,verifiedFixtures} from './generated.mjs';
import {fixtureURL,statsURL,tableURL,snapshotDate,initialTable,predict,evaluation,parseSchedule,resultsTable,resultScores} from './engine.mjs';
import {syncPerformance,performanceHealth,performancePage} from './performance-service.mjs';
import {fetchIntelligence,collectScheduledMatchIntelligence} from './match-intelligence.mjs';
import {syncOpenFootballImports} from './openfootball-collector.mjs';
import {PredictionLedger,snapshot as ledgerSnapshot} from './ledger.mjs';
import {forecastHistoryRevision} from './history-revision.mjs';
import {modelPolicy} from './model-policy.mjs';
import {failureAudit} from './failure-audit.mjs';
import {forecastPolicy,forecastStatus} from './forecast-policy.mjs';
import {calibrationReview} from './calibration.mjs';
import {AgentRegistry} from './agents.mjs';
import {liveFeed,feedLeagues} from './live.mjs';
import {healthSummary} from './health.mjs';
import {syncFixtures,fixtureFeed,reconcileFixtures} from './fixtures.mjs';
import {rankPredictions} from './ranking.mjs';
import {syncHistory,syncArchive,enrichForecasts,historyHealth,baselineForecast} from './predictions.mjs';

async function published(url,parse){
 const response=await fetch(url,{signal:AbortSignal.timeout(4500),headers:{'Accept':'text/html,text/csv,*/*'}});
 if(!response.ok)throw Error('HTTP '+response.status);
 return parse(await response.text());
}
async function buildCrossLeaguePool(env,now=Date.now()){
 const year=new Date(now).getUTCFullYear()-(new Date(now).getUTCMonth()<6?1:0);
 const leagues=['Premier League','La Liga','Bundesliga','Serie A','Ligue 1','Eredivisie','Primeira Liga','Turkish Super Lig','Belgian Pro League','Scottish Premiership','EFL Championship','Saudi Pro League','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations','UEFA Champions League','UEFA Europa League','UEFA Conference League','FA Cup'];
 const out=[];
 for(const league of leagues){
  for(const y of [year,year-1,year-2]){
   const h=await env?.LIVE_CACHE?.get('history:'+league+':'+y,'json').catch(()=>null);
   if(h&&Array.isArray(h.matches))out.push(...h.matches);
  }
  const ex=await env?.LIVE_CACHE?.get('expanded-history:'+league,'json').catch(()=>null);
  if(ex&&Array.isArray(ex.matches))out.push(...ex.matches);
 }
 return out;
}
function safeEqual(a,b){return _authSafeEqual(a,b)}
function authorised(request,env){return _authAuthorised(request,env)}
function recordedForecast(review,now){
 const at=Date.parse(review.recordedAt);
 if(review.retroactive||review.forecastStatus==='experimental'||!['pending','won','lost'].includes(review.state)||!(at<Date.parse(review.kickoff)&&at<=now))return {};
 return {recordedWinForecast:{probs:review.probs,recordedAt:review.recordedAt}};
}
async function schedule(request,env){
 if(new URL(request.url).searchParams.get('refresh')==='1')return new Response('Forecasts refresh automatically in background',{status:409});
 const [raw,feed,fixtures]=await Promise.all([env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null),liveFeed(env),fixtureFeed(env).catch(()=>({games:[]}))]);
 const snapshot=await publicSnapshot(raw,env);
 const now=Date.now();
 // Public schedule is a rolling window; the immutable ledger retains older results.
 const matches=reconcileFixtures(snapshot.matches,fixtures,feed).filter(m=>{const t=Date.parse(m.kickoff);return Number.isFinite(t)&&t>=now-7*86400000&&t<=now+14*86400000}).map(m=>m.status==='upcoming'&&Date.parse(m.kickoff)<=now?{...m,status:'unknown',stale:true,analysisPending:true,verification:{passed:false},predictionReason:'Kickoff passed — awaiting final status'}:m);
 const finished=matches.filter(m=>['finished','live'].includes(m.status)&&m.providerId);
 let reviews=null;
 try{
  const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
  const r=await stub.fetch('https://internal/fixture-reviews');
  if(r.ok)reviews=await r.json();
 }catch{}
 const publicMatches=matches.map(({identityDiagnostics,...match})=>{
  const r=reviews?.[JSON.stringify([match.league,String(match.providerId)])];
  const same=r&&r.home===match.home&&r.away===match.away&&r.kickoff===match.kickoff;
  if(same)Object.assign(match,recordedForecast(r,now));
  if(match.status==='upcoming'){
   if(!match.probs&&!match.recordedWinForecast&&!match.predictionReason&&match.home&&match.away&&match.providerId){
    return {...baselineForecast(match,now),predictionReason:'Team-specific forecast pending — home-advantage baseline'};
   }
   return match;
  }
  if(!['finished','live'].includes(match.status))return match;
  if(match.status==='live')return {...match,predictionReview:!reviews?'unavailable':!r?'not-recorded':!same||r.retroactive?'conflict':r.state,predictedTeam:same&&!r.retroactive?r.team:null,originalProbability:same&&!r.retroactive?r.winProbability:null};
  return {...match,predictionReview:!reviews?'unavailable':!r?'not-recorded':!same||(r.score&&JSON.stringify(r.score)!==JSON.stringify(match.score))?'conflict':r.state,retroactive:same&&r.retroactive===true,predictedTeam:same?r.team:null,marketResults:same&&r.state!=='conflict'&&JSON.stringify(r.score)===JSON.stringify(match.score)?r.markets:null};
 });
 // Settled ledger history is independent of the rolling fixture window.
 const existing=new Map(publicMatches.filter(m=>m.providerId).map(m=>[JSON.stringify([m.league,String(m.providerId)]),m]));
 for(const [id,r] of Object.entries(reviews||{})){
  if(!['won','lost'].includes(r.state)||!r.team||!Array.isArray(r.score)||r.score.length!==2||!r.score.every(n=>Number.isInteger(n)&&n>=0))continue;
  const [league,providerId]=JSON.parse(id);
  const prior=existing.get(id);
  if(prior)continue;
  publicMatches.push({league,providerId,home:r.home,away:r.away,kickoff:r.kickoff,status:'finished',score:r.score,analysisPending:true,verification:{passed:false},predictionReview:r.state,predictedTeam:r.team,retroactive:r.retroactive,marketResults:r.markets,ledgerHistory:true,...recordedForecast(r,now)});
 }
 const {games:feedGames,...publicFeed}=feed;
 return Response.json({matches:publicMatches,feed:publicFeed,forecastState:snapshot.state,analysedAt:snapshot.analysedAt,fixtureDate:snapshot.analysedAt||snapshotDate,statsDate:snapshot.analysedAt||snapshotDate,fixtureURL,statsURL,fresh:snapshot.state==='ready',evaluation:evaluation()},{headers:{'Cache-Control':'no-store'}});
}
// One globally named coordinator serializes cron and authenticated sync.
export class SyncCoordinator {
 constructor(ctx,env){this.env=env;this.pushSQL=ctx.storage.sql;this.newsSocial=new NewsSocial(ctx.storage.sql);this.pending=null;this.agents=new AgentRegistry(ctx.storage);this.ledger=new PredictionLedger(ctx.storage.sql);this.ledgerBusy=false;this.intelligencePending=new Map();this.intelligenceCache=new Map();this.intelligenceWindow=0;this.intelligenceCount=0;}
 async fetch(request){
  const path=new URL(request.url).pathname;
  if(path==='/published-forecast'&&request.method==='GET'){
   const snapshot=this.publishedForecast??await this.env.LIVE_CACHE.get(scheduleCacheKey,'json');
   return Response.json(snapshot,{status:snapshot?200:503});
  }
  if(path==='/scoreboard'&&request.method==='GET')return Response.json(await liveFeed(this.env,false,this.agents.storage));
  if(path==='/holdout'&&request.method==='GET')return Response.json(this.ledger.holdout());
  if(path==='/caf-ledger-health')return Response.json({competitions:cafLedgerHealth(this.pushSQL)});
  if(path==='/push-subscription')return subscriptionRequest(request,this.pushSQL);
  if(path==='/news-engagement'&&request.method==='POST'){
   const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
   const user=await verifyNewsUser(request,this.env);if(user.status!==200)return reply({error:user.error},user.status);
   let input;try{const reader=request.body.getReader();let size=0,raw='';const decoder=new TextDecoder();try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)return reply({error:'Request too large'},413);raw+=decoder.decode(value,{stream:true});}raw+=decoder.decode();}finally{await reader.cancel().catch(()=>{});}input=JSON.parse(raw);}catch{return reply({error:'Invalid request'},400);}
   if(!input||typeof input.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(input.id)||!['news','rumor'].includes(input.category))return reply({error:'Invalid article'},400);
   const article=await readNews(new Request('https://internal/news?category='+input.category+'&id='+encodeURIComponent(input.id)),this.env);
   if(!article.ok)return reply({error:'News unavailable'},503);
   if(!(await article.json()).articles.length)return reply({error:'Article not found'},404);
   try{if(input.action==='like'&&typeof input.liked==='boolean')return reply(this.newsSocial.setLike(input.id,user.userId,input.liked));
   if(input.action==='comment')return reply(this.newsSocial.submitComment(input.id,user.userId,input.body,input.parentId??null),201);
   return reply({error:'Invalid action'},400);}catch(error){return reply({error:'Interaction rejected'},String(error.message).includes('rate limit')?429:400);}
  }
  if(path==='/news-engagement-batch'&&request.method==='GET')return this.newsSocial.batch(new URL(request.url).searchParams.get('ids'));
  if(path==='/news-engagement'&&request.method==='GET')return this.newsSocial.read(new URL(request.url).searchParams.get('id'));
  if(path==='/rank-movement'&&request.method==='GET'){
 const q=new URL(request.url).searchParams,league=q.get('league'),type=q.get('type')||'team',season=q.get('season'),position=q.get('position');
 if(!league||league.length>100||!['team','player','appearance'].includes(type)||(type!=='team'&&(!season||season.length>30||!['GK','DF','MF','FW'].includes(position))))return Response.json({error:'Invalid scope'},{status:400});
 const key=type==='team'?'rank-movement:'+league:(type==='appearance'?'appearance-rank-movement:':'player-rank-movement:')+JSON.stringify([league,season,position]);
 const result=await this.agents.storage.get(key);
 return Response.json(result||{state:'waiting',movement:[]},{headers:{'Cache-Control':'no-store'}});
 }
  if(path==='/rank-health'&&request.method==='GET'){
 const receipts=await Promise.all(['rank-monitor','player-rank-monitor','competition-strength-monitor'].map(k=>this.agents.storage.get(k)));
 const clean=v=>({state:!v?'waiting':Date.now()-Date.parse(v.checkedAt)>600000?'stale':v.state,league:v?.league??null,ranked:v?.ranked??null,checkedAt:v?.checkedAt??null});
 const perLeague=await Promise.all(feedLeagues.map(async([name])=>[name,await this.agents.storage.get('rank-monitor:'+name)]));
 const leagues=Object.fromEntries(perLeague.filter(([,v])=>v).map(([name,v])=>[name,{state:Date.now()-Date.parse(v.checkedAt)>86400000?'stale':v.state,ranked:v.ranked??null,checkedAt:v.checkedAt??null}]));
 return Response.json({team:clean(receipts[0]),player:{...clean(receipts[1]),collection:receipts[1]?.collection??null,appearanceRanked:receipts[1]?.appearanceRanked??null,appearanceCoverage:receipts[1]?.appearanceCoverage??null},competition:{state:!receipts[2]?'waiting':Date.now()-Date.parse(receipts[2].checkedAt)>7200000?'stale':receipts[2].state,checkedAt:receipts[2]?.checkedAt??null,matchedRecords:receipts[2]?.matchedRecords??null,membershipRecords:receipts[2]?.membershipRecords??null},leagues},{headers:{'Cache-Control':'no-store'}});
 }
  if(path==='/global-team-rank'&&request.method==='GET')return readGlobalTeams(this.agents.storage);
  if(path==='/competition-rank'&&request.method==='GET')return readCompetitionRanks(this.agents.storage);
  if(path==='/news-health'&&request.method==='GET'){const v=await this.agents.storage.get('news-status');const age=Date.now()-Date.parse(v?.checkedAt||'');return Response.json({state:this.env.NEWS_DISABLED==='true'?'disabled':!v?'waiting':!Number.isFinite(age)||age>180000?'stale':v.state,checkedAt:v?.checkedAt||null,published:v?.published??null,retained:v?.retained??null,externalState:v?.externalState??'waiting'},{headers:{'Cache-Control':'no-store'}});}
  if(path==='/news-verification'&&request.method==='GET'){const v=await this.agents.storage.get('news-verification');return Response.json(v||{state:'waiting',stories:0,tiers:{confirmed:0,reported:0,rumor:0},singleSource:0,corroborated:0,checkedAt:null},{headers:{'Cache-Control':'no-store'}});}
  if(path==='/injury-status'&&request.method==='GET'){const v=await this.agents.storage.get('injury-status');return Response.json(v||{state:'waiting',count:0,recent:[],checkedAt:null},{headers:{'Cache-Control':'no-store'}});}
  if(path==='/push-health'&&request.method==='GET')return Response.json(await this.agents.storage.get('push-status')||{state:'waiting'});
  if(path==='/intelligence'&&request.method==='GET'){
   const q=new URL(request.url).searchParams,league=q.get('league'),id=q.get('event');
   if(!feedLeagues.some(([name])=>name===league)||!/^\d{1,20}$/.test(id||''))return Response.json({error:'Invalid match identity'},{status:400});
   const key='intelligence:'+league+':'+id,now=Date.now();
   const cached=this.intelligenceCache.get(key);
   if(cached&&now-Date.parse(cached.checkedAt)<300000)return Response.json(cached);
   const persistent=await this.env.LIVE_CACHE.get('match-intelligence:v1:'+league+':'+id,'json');
   if(persistent&&now-Date.parse(persistent.checkedAt)<300000){this.intelligenceCache.set(key,persistent);return Response.json(persistent);}
   if(this.intelligencePending.has(key)){try{return Response.json(await this.intelligencePending.get(key));}catch{return Response.json({league,eventId:id,error:'Match intelligence unavailable'},{status:502});}}
   if(now-this.intelligenceWindow>=60000){this.intelligenceWindow=now;this.intelligenceCount=0;}
   if(this.intelligenceCount>=5)return Response.json({error:'Intelligence request limit reached'},{status:429});
   this.intelligenceCount++;
   const work=fetchIntelligence(league,id);
   this.intelligencePending.set(key,work);
   try{
    const data=await work;
    await this.env.LIVE_CACHE.put('match-intelligence:v1:'+league+':'+id,JSON.stringify(data),{expirationTtl:14*86400});
    if(this.intelligenceCache.size>=100)this.intelligenceCache.delete(this.intelligenceCache.keys().next().value);
    this.intelligenceCache.set(key,data);
    return Response.json(data);
   }catch(error){console.warn('Match intelligence unavailable',String(error?.message||error).slice(0,160));return Response.json({league,eventId:id,error:'Match intelligence unavailable'},{status:502});}
   finally{this.intelligencePending.delete(key);}
  }
  if(path==='/history-import-health'&&request.method==='GET')return Response.json(await this.agents.storage.get('openfootball-import-health')||{state:'waiting',jobs:{}});
  if(path==='/daily-learning'&&request.method==='GET'){const report=await this.agents.storage.get('daily-learning-latest');return Response.json(report||{state:'waiting'},{status:report?200:503});}
  if(path==='/learning-report'&&request.method==='GET'){const report=this.ledger.report();return Response.json({generatedAt:new Date().toISOString(),scope:'Current cumulative ledger, not daily-only results',counts:{total:report.total,settled:report.settled,pending:report.pending},analytics:this.ledger.analytics(),recorder:await this.agents.storage.get('ledger-status')||null});}
  if(path==='/failure-audit'&&request.method==='GET'){
   const rows=this.ledger.sql.exec('SELECT forecast,result FROM predictions WHERE result IS NOT NULL ORDER BY kickoff DESC LIMIT 2000').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)}));
   return Response.json(failureAudit(rows));
  }
  if(path==='/performance-summary'&&request.method==='GET'){
   const now=Date.now();
   return Response.json({...this.ledger.performanceSummary(now),settlementRecovery:{scope:'All unresolved ledger records, including non-recommended forecasts',backlog:this.ledger.recoveryBacklog(now),lastCycle:await this.agents.storage.get('settlement-recovery-status')||null}});
  }
  if(path==='/fixture-reviews'&&request.method==='GET'){
   const rows=this.ledger.sql.exec("SELECT id,forecast,result FROM predictions WHERE (kickoff>=? AND kickoff<=?) OR (result IS NOT NULL AND (json_extract(forecast,'$.retroactive') IS NULL OR json_extract(forecast,'$.retroactive')=1))",new Date(Date.now()-7*86400000).toISOString(),new Date(Date.now()+14*86400000).toISOString()).toArray();
   return Response.json(Object.fromEntries(rows.map(row=>{
    const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null,team=p.recommendation?.team||null;
    return [row.id,{home:p.home,away:p.away,kickoff:p.kickoff,recordedAt:p.recordedAt,forecastStatus:p.forecastStatus,probs:p.probs,team,winProbability:p.recommendation?.winProbability??null,score:r?.score,markets:r?.markets||null,retroactive:p.retroactive===true,state:r?.secondary?.state==='conflict'?'conflict':!team?'not-recorded':!r?'pending':r.correct===true?'won':r.correct===false?'lost':'pending'}];
   })));
  }
  if(path==='/match-review'&&request.method==='GET'){
   const q=new URL(request.url).searchParams,league=q.get('league'),event=q.get('event');
   if(!league||league.length>100||!/^\d{1,20}$/.test(event||''))return Response.json({error:'Invalid match'},{status:400});
   const row=this.ledger.sql.exec('SELECT forecast,result FROM predictions WHERE id=?',JSON.stringify([league,event])).toArray()[0];
   if(!row)return Response.json({state:'not-recorded'});
   const p=JSON.parse(row.forecast),r=row.result?JSON.parse(row.result):null;
   return Response.json({state:r?.secondary?.state==='conflict'?'conflict':r?'settled':'pending',forecast:{home:p.home,away:p.away,kickoff:p.kickoff,recordedAt:p.recordedAt,probs:p.probs,team:p.recommendation?.team||null,league:p.league||null,model:p.model||null,games:p.games||null,forecastStatus:p.forecastStatus||null,retroactive:p.retroactive===true,recommendation:p.recommendation||null},result:r?{score:r.score,actual:r.actual,correct:r.correct,verification:r.verification,secondaryState:r.secondary?.state||null}:null});
  }
  if(path==='/analytics'&&request.method==='GET')return Response.json(this.ledger.analytics());
  if(path==='/xlsx'||path==='/pdf'){const report=this.ledger.report();return new Response(path==='/xlsx'?ledgerXLSX(report.rows):ledgerPDF(report),{headers:{'Content-Type':path==='/xlsx'?'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'application/pdf','Content-Disposition':'attachment; filename=touchline-predictions.'+path.slice(1),'Cache-Control':'no-store'}});}
  if(path==='/export'&&request.method==='GET')return new Response(ledgerCSV(this.ledger.report().rows),{headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename=touchline-recent-predictions.csv'}});
  if(path==='/ledger'&&request.method==='GET'){let report;try{report=this.ledger.reportPage(new URL(request.url).searchParams)}catch(e){if(e instanceof RangeError)return Response.json({error:e.message},{status:400});throw e}return Response.json({...report,recorder:await this.agents.storage.get('ledger-status')||null,lastRecording:await this.agents.storage.get('ledger-checkpoint-v2')||null});}
  if(path==='/agents'&&request.method==='GET')return Response.json({tasks:await this.agents.status()});
  if(path==='/cycle'&&request.method==='POST'){
   if(this.cycleBusy)return Response.json({state:'busy'});
   this.cycleBusy=true;
   const started=Date.now();
   try{
   const env=this.env;
   let expanded={state:'waiting'};
   const collectHistory=async()=>{
    const [archive,expandedResult]=await Promise.allSettled([syncArchive(env),syncExpandedHistory(env)]);
    expanded=expandedResult.status==='fulfilled'?expandedResult.value:{state:'failed',failureReason:String(expandedResult.reason?.message||expandedResult.reason).slice(0,160)};
    const results=[archive,expandedResult],failures=[];
    for(let i=0;i<results.length;i++){
     const result=results[i];
     if(result.status==='rejected')failures.push(String(result.reason?.message||result.reason).slice(0,160));
     else if(['failed','degraded'].includes(result.value?.state))failures.push(String(result.value.failureReason||'Historical collection partially failed').slice(0,160));
    }
    const processedCount=results.reduce((sum,result)=>sum+(result.status==='fulfilled'&&Number.isSafeInteger(result.value?.processedCount)?result.value.processedCount:0),0);
    const expandedStats=expandedResult.status==='fulfilled'?expandedResult.value:{};
    const base={processedCount,matchCount:expandedStats.matchCount||0,datesProcessed:expandedStats.datesProcessed||0,datesRemaining:expandedStats.datesRemaining,requestCount:expandedStats.requestCount||0,responseBytes:expandedStats.responseBytes||0,datesPerDay:expandedStats.datesPerDay,estimatedCompletionDays:expandedStats.estimatedCompletionDays,lastSuccessfulProcessing:expandedStats.lastSuccessfulProcessing,nextScheduledAt:expandedStats.nextScheduledAt,league:expandedStats.league,source:expandedStats.source};
    if(failures.length)return {state:'degraded',...base,failureReason:failures.join('; ')};
    if(results.some(result=>result.status==='fulfilled'&&result.value?.state==='completed'))return {state:'completed',...base};
    return {state:'skipped',...base,skipReason:expandedStats.skipReason||'Historical sources are fresh or their collection slot is not due'};
   };
   const intelligencePromise=collectScheduledMatchIntelligence(env,this.agents.storage);
   const intelligenceResult=task=>intelligencePromise.then(result=>result[task]||{state:'skipped',skipReason:result.skipReason||'No eligible match intelligence work',nextScheduledAt:result.nextScheduledAt});
   const jobs=[['live',()=>this.fetch(new Request('https://internal/sync',{method:'POST'})).then(async r=>{if(r.status===409)return {busy:true};if(!r.ok)throw Error('Live sync HTTP '+r.status);const feed=await r.json(),state=feed.state==='offline'?'failed':feed.state==='degraded'?'degraded':feed.state==='online'?'completed':feed.state==='waiting'?'waiting':'checked',failedProviders=Array.isArray(feed.providers)?feed.providers.filter(provider=>provider.online!==true&&provider.unsupported!==true):[];return {...feed,state,...(['completed','degraded'].includes(state)?{processedCount:Array.isArray(feed.games)?feed.games.length:0}:{}),failureReason:failedProviders.length?('Offline leagues: '+failedProviders.map(provider=>provider.league).join(', ')).slice(0,160):(feed.historyRecovery?.error||null)}})],['fixtures',()=>syncFixtures(env)],['market',()=>syncHistory(env)],['archive',collectHistory],['research',()=>syncOpenFootballImports(env,this.agents.storage)],['players',()=>intelligenceResult('players')],['lineup',()=>intelligenceResult('lineup')]];
   const results=await Promise.allSettled(jobs.map(([id,work])=>this.agents.run(id,work)));
   const learning=await Promise.allSettled([this.agents.run('learning',async()=>{
    const [performance,backtest]=await Promise.allSettled([syncPerformance(env),syncCAFBacktest(env)]);
    const values=[performance,backtest],failures=values.filter(result=>result.status==='rejected').map(result=>String(result.reason?.message||result.reason).slice(0,160));
    const processedCount=values.reduce((sum,result)=>sum+(result.status==='fulfilled'&&Number.isSafeInteger(result.value?.processedCount)?result.value.processedCount:0),0);
    if(failures.length)return {state:'degraded',processedCount,failureReason:failures.join('; ')};
    if(values.some(result=>result.status==='fulfilled'&&result.value?.state==='completed'))return {state:'completed',processedCount};
    return {state:'skipped',processedCount,skipReason:'Learning and model evaluation are not due'};
   }),this.agents.run('calibration',async()=>{
    // Recompute the settled-forecast calibration review and cache it.
    const rows=this.ledger.sql.exec('SELECT forecast,result FROM predictions WHERE result IS NOT NULL ORDER BY kickoff DESC LIMIT 1000').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)}));
    const report=calibrationReview(rows.filter(r=>r.forecast?.probs&&r.result?.actual!=null));
    await this.agents.storage.put('calibration-review-v2',{...report,checkedAt:new Date().toISOString(),processedCount:rows.length});
    return {state:'completed',processedCount:rows.length};
   }),this.agents.run('audit',async()=>{
    // Continuous failure audit over settled predictions.
    const rows=this.ledger.sql.exec('SELECT forecast,result FROM predictions WHERE result IS NOT NULL ORDER BY kickoff DESC LIMIT 2000').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)}));
    const report=failureAudit(rows);
    await this.agents.storage.put('failure-audit-v2',{...report,storedAt:new Date().toISOString()});
    return {state:'completed',processedCount:report.totals.settled};
   })]);
   let ledger={state:'waiting'};
   if(!this.ledgerBusy){
    try{
    await this.agents.run('ledger',async()=>{
    this.ledgerBusy=true;
    try{
     const recovery=await recoverResults(this.ledger);
     await this.agents.storage.put('settlement-recovery-status',{...recovery,liveSettled:null,checkedAt:new Date().toISOString()});
     const live=await liveFeed(env,false,this.agents.storage);
     const settled=this.ledger.reconcile(live.games||[]);
     await this.agents.storage.put('settlement-recovery-status',{...recovery,liveSettled:settled,checkedAt:new Date().toISOString()});
     reconcileCAF(this.pushSQL,live.games||[]);
     let retroactive=0;
     if(!this._retroactiveBusy&&(!this._retroactiveAt||Date.now()-this._retroactiveAt>600000)){
      this._retroactiveBusy=true;
      try{
       const saved=readSnapshot(await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null));
       const finished=reconcileFixtures(saved.matches,{games:[]},live).filter(g=>g.status==='finished'&&g.providerId&&Date.parse(g.kickoff)<=Date.now()&&Date.parse(g.kickoff)>=Date.now()-7*86400000&&Array.isArray(g.score)&&g.score.length===2&&g.score.every(n=>Number.isInteger(n)&&n>=0)).map(g=>({...g,stale:false}));
       if(finished.length){const pool=await buildCrossLeaguePool(env);retroactive=this.ledger.recordRetroactive(finished,pool);}
       this._retroactiveAt=Date.now();
       if(retroactive)console.log('Retroactive backfill recorded',retroactive);
      }catch(error){console.warn('Retroactive backfill failed',String(error?.message||error).slice(0,160));}
      finally{this._retroactiveBusy=false;}
     }
     let inserted=0,snapshotPublished=false,forecastCount=0,qualifiedCount=0;
     let recordingDiagnostics=await this.agents.storage.get('recording-diagnostics')||null;
     const checkpoint=await this.agents.storage.get('ledger-checkpoint-v2');
     const cachedSnapshot=readSnapshot(await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null));
     const revisionCheckedAt=await this.agents.storage.get('forecast-history-revision-check-v1'),storedHistoryRevision=await this.agents.storage.get('forecast-history-revision-v1');
     let historyRevision=storedHistoryRevision,historyChanged=false;
     if(!revisionCheckedAt||Date.now()-revisionCheckedAt>=300000){
      historyRevision=await forecastHistoryRevision(env,cachedSnapshot.matches);
      historyChanged=historyRevision!==storedHistoryRevision;
      await this.agents.storage.put('forecast-history-revision-check-v1',Date.now());
     }
     const evidenceUpdated=results.some((result,index)=>['market','archive','research','fixtures'].includes(jobs[index][0])&&result.status==='fulfilled'&&result.value?.state==='completed');
     if(cachedSnapshot.state!=='ready'||!checkpoint||Date.now()-checkpoint>=600000||historyChanged||evidenceUpdated){
      const fixtures=await fixtureFeed(env);
      const secondarySnapshot=await secondaryFixtures(env);
      const forecasts=annotateFixtures(await enrichForecasts(reconcileFixtures([],fixtures,live),env),secondarySnapshot);

      const ranked=rankPredictions(forecasts);
      forecastCount=forecasts.filter(m=>m.verification?.passed===true).length;qualifiedCount=ranked.filter(m=>m.qualified).length;
      const recordingNow=Date.now(),reasons={},eligible=[];
      for(const m of forecasts){
       const t=Date.parse(m.kickoff);
       const reason=m.status!=='upcoming'?'not-upcoming':!Number.isFinite(t)||t<=recordingNow?'invalid-or-past-kickoff':t>recordingNow+14*86400000?'outside-window':m.stale?'stale':m.verification?.passed!==true?'verification-failed':!/^\d{1,20}$/.test(String(m.providerId||''))?'invalid-provider-id':!ledgerSnapshot(m,recordingNow)?'invalid-probabilities':null;
       if(reason)reasons[reason]=(reasons[reason]||0)+1;else eligible.push(m);
      }
      const topIds=new Set(ranked.map(m=>JSON.stringify([m.league,String(m.providerId)])));
      inserted=this.ledger.record(eligible.map(m=>({...m,recordingScope:topIds.has(JSON.stringify([m.league,String(m.providerId)]))?'top15':'expanded'})),recordingNow);
      recordingDiagnostics={checkedAt:new Date(recordingNow).toISOString(),total:forecasts.length,eligible:eligible.length,withTeam:eligible.filter(m=>m.recommendation?.team).length,withoutTeam:eligible.filter(m=>!m.recommendation?.team).length,inserted,alreadyRecorded:eligible.length-inserted,reasons};
      const ids=new Set(eligible.map(m=>JSON.stringify([m.league,String(m.providerId)])));
      let recorded=0,identityConflicts=0;
      for(const m of eligible){const id=JSON.stringify([m.league,String(m.providerId)]);if(!ids.delete(id))continue;
       const row=this.ledger.sql.exec('SELECT forecast FROM predictions WHERE id=?',id).toArray()[0];
       if(row){const p=JSON.parse(row.forecast);if(p.home===m.home&&p.away===m.away&&p.kickoff===m.kickoff)recorded++;else identityConflicts++;}
      }
      recordingDiagnostics={...recordingDiagnostics,uniqueEligible:new Set(eligible.map(m=>JSON.stringify([m.league,String(m.providerId)]))).size,recorded,identityConflicts};
      recordingDiagnostics.missing=recordingDiagnostics.uniqueEligible-recorded-identityConflicts;
      await this.agents.storage.put('recording-diagnostics',recordingDiagnostics);
      if(recordingDiagnostics.missing>0)throw Error('Eligible forecasts missing from ledger');
      recordCAF(this.pushSQL,forecasts);
      if(forecasts.length===0&&cachedSnapshot.matches.length>0)throw Error('Refusing to replace nonempty forecast snapshot with empty refresh');
      this.publishedForecast=await publishSnapshot(env,forecasts);
      await this.agents.storage.put('forecast-history-revision-v1',historyRevision);
      snapshotPublished=true;
      console.log('Ledger recording',JSON.stringify({eligible:eligible.length,inserted}));
      await this.agents.storage.put('ledger-checkpoint-v2',Date.now());
     }
     const secondary=await this.ledger.corroborate(this.env);
     ledger={state:recovery.errors?'degraded':snapshotPublished||inserted||settled+recovery.settled||secondary.corroborated?'completed':'checked',snapshotPublished,forecastCount,qualifiedCount,inserted,recordingDiagnostics,settled:settled+recovery.settled,retroactive,recovery,secondary};
    try{ledger.dailyReport=await captureDailyReport(this.agents.storage,this.ledger);}catch(error){ledger.dailyReport={state:'failed',error:String(error?.message||error).slice(0,200)};}
    await this.agents.storage.put('ledger-status',{...ledger,checkedAt:new Date().toISOString()});
    }catch(error){ledger={state:'failed',error:String(error?.message||error).slice(0,200)};console.error('Ledger cycle failed',error?.message);await this.agents.storage.put('ledger-status',{...ledger,checkedAt:new Date().toISOString()});}finally{this.ledgerBusy=false;}
    return ledger;
    });
    }catch(error){ledger={state:'failed',error:String(error?.message||error).slice(0,200)};console.error('Ledger agent crashed',error?.message);}
   }
   let push={state:'busy'};
   if(!this.pushBusy){this.pushBusy=true;try{push=await dispatchEvents(this.pushSQL,this.agents.storage,env,await liveFeed(env,false,this.agents.storage));}catch{push={state:'failed'};}finally{this.pushBusy=false;}await this.agents.storage.put('push-status',{...push,checkedAt:new Date().toISOString()});}
   await this.agents.run('rank',async()=>{
    const now=Date.now(),results=[];
    for(const [name,monitor] of [['Teams',monitorTeamRank],['Players',monitorPlayerRank],['Competitions',monitorCompetitionStrength]]){
     try{results.push({name,receipt:await monitor(env,this.agents.storage,now)});}
     catch(error){results.push({name,error:String(error?.message||error)});}
    }
    return summarizeRankRun(results,now);
   }).catch(error=>console.warn('Ranking Agent unavailable',error?.message));
   let news={state:'skipped'};
   try{
    if(env.NEWS_DISABLED!=='true'){
     const candidates=[];let externalState=env.NEWS_FEED_URL?'waiting':'not configured';
     const feed=await this.agents.storage.get('scoreboard-v1');const age=Date.now()-Date.parse(feed?.checkedAt||'');
     if(age>=0&&age<120000)candidates.push(...await matchNews(feed.games));
     if(env.NEWS_FEED_URL){
      const slot=Math.floor(Date.now()/300000),previous=await this.agents.storage.get('external-news-slot');
      externalState=previous?.state||'waiting';
      if(previous?.slot!==slot){
       try{const result=await collectExternalNews(env);candidates.push(...result.articles);externalState=result.state;}
       catch{externalState='failed';}
       await this.agents.storage.put('external-news-slot',{slot,state:externalState});
      }
     }
     // Three dedicated news agents collect RSS at distinct cadences and source
     // sets so the News Room publishes frequently and stays busy. Each is a
     // real registry agent (visible in /agent-status) with its own slot guard.
     // Known team display names from the current scoreboard snapshot, used to
     // link news articles to team entities (relatedTeams) at parse time.
     const knownTeams=[...new Set((feed?.games||[]).flatMap(g=>[g.home,g.away].filter(Boolean)))].slice(0,400);
     const feedSubset=ids=>NEWS_FEEDS.filter(f=>ids.includes(f.id));
     const newsAgent=(id,storageKey,ms,feeds,label)=>this.agents.run(id,async()=>{
      if(env.NEWS_RSS_DISABLED==='true')return {state:'skipped',skipReason:'RSS collection disabled'};
      const slot=Math.floor(Date.now()/ms),prev=await this.agents.storage.get(storageKey);
      if(prev?.slot===slot)return {state:'skipped',skipReason:'Next '+label+' sweep not due',nextScheduledAt:new Date((slot+1)*ms).toISOString()};
      try{const result=await collectFeedNews(env,Date.now(),feeds,fetch,knownTeams);await this.agents.storage.put(storageKey,{slot,state:result.state});return {state:result.state==='completed'?'completed':'degraded',processedCount:result.articles.length,source:'rss',failureReason:result.state==='failed'?'One or more feeds unavailable':null,articles:result.articles,feedStatus:result.feedStatus};}
      catch(error){return {state:'failed',failureReason:String(error?.message||error).slice(0,160),articles:[],feedStatus:{}};}
     });
     const [breakingRes,newsRes,rumorsRes]=env.NEWS_RSS_DISABLED==='true'?[{state:'skipped'},{state:'skipped'},{state:'skipped'}]:await Promise.all([
      newsAgent('breaking','breaking-news-slot',120000,feedSubset(BREAKING_FEEDS),'breaking'),
      newsAgent('news','rss-news-slot',300000,NEWS_FEEDS,'news'),
      newsAgent('rumors','rumors-news-slot',900000,feedSubset(RUMOR_FEEDS),'rumors'),
     ]);
     for(const r of [breakingRes,newsRes,rumorsRes])if(Array.isArray(r?.articles))candidates.push(...r.articles);
     // Cross-source duplicate detection: collapse the same story reported by
     // several publishers into one canonical article carrying a source count and
     // a list of other outlets that also reported it.
     const deduped=env.NEWS_RSS_DISABLED==='true'?candidates:dedupeArticles(candidates);
     // Injury & Availability agent: monitors injury/suspension/availability
     // stories across the collected candidates and writes a summary the News
     // Room can surface. Processes in-cycle data (no redundant feed fetch).
     const injuryRes=await this.agents.run('injury',async()=>{
      const items=deduped.filter(a=>a.tag==='injury'||classifyInjury(a.title,a.summary));
      const recent=items.slice(0,20).map(a=>({title:a.title,source:a.sourceName,teams:(a.relatedTeams||[]).map(t=>t.name),publishedAt:a.publishedAt,url:a.sourceUrl}));
      await this.agents.storage.put('injury-status',{state:items.length?'completed':'skipped',count:items.length,recent,checkedAt:new Date().toISOString()});
      return {state:items.length?'completed':'skipped',processedCount:items.length,source:'rss',skipReason:items.length?null:'No injury or availability stories in the current sweep'};
     });
     // News Verification agent: aggregates the three-tier confirmation status
     // and source diversity across collected stories so the News Room can flag
     // single-source or unverified reports. Writes a verification summary.
     const verifyRes=await this.agents.run('verify',async()=>{
      const tiers={confirmed:0,reported:0,rumor:0};
      let singleSource=0;
      for(const a of deduped){const c=a.confirmationStatus||'rumor';tiers[c]=(tiers[c]||0)+1;if(!a.sourceCount||a.sourceCount<=1)singleSource++;}
      const summary={state:'completed',stories:deduped.length,tiers,singleSource,corroborated:Math.max(0,deduped.length-singleSource),checkedAt:new Date().toISOString()};
      await this.agents.storage.put('news-verification',summary);
      return {state:'completed',processedCount:deduped.length,source:'rss'};
     });
     const agentFailed=breakingRes?.state==='failed'||newsRes?.state==='failed'||rumorsRes?.state==='failed';
     const agentDegraded=breakingRes?.state==='degraded'||newsRes?.state==='degraded'||rumorsRes?.state==='degraded';
     const agentCompleted=breakingRes?.state==='completed'||newsRes?.state==='completed'||rumorsRes?.state==='completed';
     const feedState=agentFailed?'failed':agentDegraded?'degraded':agentCompleted?'completed':'skipped';
     const published=await publishNews(env,deduped);
     // Snapshot engagement counts for the freshly collected articles so the
     // /news?trending=1 route can rank by (likes+comments) decayed by age
     // without a per-request database hit. Skipped when nothing was collected.
     try{if(deduped.length){const ids=deduped.slice(0,60).map(a=>a.id).filter(Boolean);const counts={};for(const id of ids)counts[id]=this.newsSocial.counts(id);await env.LIVE_CACHE.put('news-engagement-counts',JSON.stringify(counts),{expirationTtl:900});}}catch{}
     news={state:externalState==='failed'||feedState==='failed'||feedState==='degraded'?'degraded':'completed',externalState,feedState,breaking:breakingRes?.state,rumors:rumorsRes?.state,injury:injuryRes?.state,verification:verifyRes?.state,...published};
    }
   }catch(error){news={state:'failed',error:String(error?.message||error).slice(0,160)};}
   try{await this.agents.storage.put('news-status',{...news,checkedAt:new Date().toISOString()});}catch{}
   const durationMs=Date.now()-started;
   console.log('Agent cycle metrics',JSON.stringify({durationMs,ledger:ledger.state,push:push.state,expanded:expanded.state}));
   return Response.json({results:[...results,...learning].map(r=>r.status),ledger,push,expanded,durationMs});
   }finally{this.cycleBusy=false;}
  }
  if(request.method!=='POST')return new Response('Method not allowed',{status:405});
  if(this.pending)return Response.json({busy:true},{status:409});
  this.pending=(async()=>{
   const saved=await this.agents.storage.get('scoreboard-v1');
   const age=Date.now()-Date.parse(saved?.checkedAt||'');
   if(age>=0&&age<55000)return {...saved,cached:true};
   const feed=await liveFeed(this.env,true,this.agents.storage);
   if(!feed.persisted)throw Error('Scoreboard persistence failed');
   return feed;
  })();
  try{return Response.json(await this.pending)}finally{this.pending=null}
 }
}
async function coordinatedSync(env){
 const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
 const response=await stub.fetch('https://internal/sync',{method:'POST'});
 if(response.status===409)return {busy:true};
 if(!response.ok)throw Error('Coordinator HTTP '+response.status);
 return response.json();
}
export default {
 async scheduled(event,env,ctx){
  const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
  ctx.waitUntil(stub.fetch('https://internal/cycle',{method:'POST'}).then(r=>{if(!r.ok)throw Error('Cycle HTTP '+r.status)}).catch(error=>console.error('Agent cycle failed',error?.message)));
 },
 async fetch(request,env){
  const response=await this.handleRequest(request,env);
  const headers=new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','DENY');headers.set('Referrer-Policy','no-referrer');headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  const path=new URL(request.url).pathname;
  if(path.startsWith('/prediction-')||path==='/performance'||path==='/performance-data')headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
 },
 async handleRequest(request,env){
  try{
   const path=new URL(request.url).pathname;
   if(path==='/push-config'&&request.method==='GET')return Response.json({configured:typeof env.VAPID_PUBLIC_KEY==='string'&&env.VAPID_PUBLIC_KEY.length===87&&typeof env.VAPID_PRIVATE_KEY==='string'&&env.VAPID_PRIVATE_KEY.length===43,publicKey:env.VAPID_PUBLIC_KEY||null},{headers:{'Cache-Control':'no-store'}});
   if(path==='/push-subscription'){
    if(request.method!=='POST'||request.headers.get('Origin')!==new URL(request.url).origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return Response.json({error:'Invalid request'},{status:403});
    if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)return Response.json({error:'Push not configured'},{status:503});
    const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
    return stub.fetch(new Request('https://internal/push-subscription',request));
   }
   if(request.method==='GET'&&path==='/manifest.webmanifest')return new Response(JSON.stringify(manifest),{headers:{'Content-Type':'application/manifest+json','Cache-Control':'no-cache'}});
   if(request.method==='GET'&&['/app-icon-192.png','/app-icon-512.png','/apple-touch-icon.png'].includes(path))return new Response(await pngIcon(path==='/apple-touch-icon.png'?180:path.includes('192')?192:512),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
   if(request.method==='GET'&&path==='/app-icon.svg')return new Response(icon,{headers:{'Content-Type':'image/svg+xml','Cache-Control':'public, max-age=3600'}});
   if(request.method==='GET'&&path==='/sw.js')return new Response(worker,{headers:{'Content-Type':'application/javascript','Cache-Control':'no-cache'}});
   if(path==='/admin'||path==='/performance'||path==='/performance-data'||path.startsWith('/prediction-')||['/agent-health','/fixture-health','/caf-model-health','/shadow-model-health','/history-health','/history-import-health','/analysis-health','/forecast-health'].includes(path)){
    const secret=env.ADMIN_REPORT_SECRET;
    if(typeof secret!=='string'||secret.length<24)return new Response('Internal reports not configured',{status:503,headers:{'Cache-Control':'no-store'}});
    const auth=request.headers.get('Authorization')||'';
    let valid=false;
    try{const basic=/^Basic ([A-Za-z0-9+/=]+)$/i.exec(auth);valid=basic?safeEqual(atob(basic[1]),'admin:'+secret):safeEqual(auth,'Bearer '+secret);}catch{}
    if(!valid)return new Response('Administrator authentication required',{status:401,headers:{'WWW-Authenticate':'Basic realm="Touchline internal reports", charset="UTF-8"','Cache-Control':'no-store'}});
   }
   if(path==='/performance-summary'&&request.method==='GET'){
    const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
    const r=await stub.fetch('https://internal/performance-summary');
    return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
   if(path==='/match-review'&&request.method==='GET'){
    const q=new URL(request.url).searchParams,league=q.get('league'),event=q.get('event');
    if(!league||league.length>100||!/^\d{1,20}$/.test(event||''))return Response.json({error:'Invalid match'},{status:400});
    const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
    const r=await stub.fetch('https://internal/match-review?'+new URLSearchParams({league,event}));
    return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
   if(path==='/news-account-config'&&request.method==='GET'){
    let url;try{url=new URL(env.NEWS_AUTH_URL);}catch{}
    const enabled=Boolean(url?.protocol==='https:'&&!url.username&&!url.password&&url.pathname==='/'&&!url.search&&!url.hash&&env.NEWS_AUTH_PUBLIC_KEY);
    return Response.json({enabled},{headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/player-rank'&&request.method==='GET')return readPlayerRank(request,env);
   if(path==='/team-rank'&&request.method==='GET')return readTeamRank(request,env);
   if(path==='/news'&&request.method==='GET')return readNews(request,env);
   if(path==='/explorer/tree'&&request.method==='GET'){const q=new URL(request.url).searchParams;const filters={continent:q.get('continent'),confederation:q.get('confederation'),country:q.get('country'),type:q.get('type'),tier:q.get('tier'),gender:q.get('gender'),ageGroup:q.get('ageGroup'),level:q.get('level')};return Response.json({filters:FILTER_VALUES,tree:explorerTree(filters)},{headers:{'Cache-Control':'public, max-age=300'}});}
   if(path==='/explorer/coverage'&&request.method==='GET')return Response.json(coverageSummary(),{headers:{'Cache-Control':'public, max-age=300'}});
   if(path==='/explorer'&&request.method==='GET'){const q=new URL(request.url).searchParams;const filters={continent:q.get('continent'),confederation:q.get('confederation'),country:q.get('country'),type:q.get('type'),tier:q.get('tier'),gender:q.get('gender'),ageGroup:q.get('ageGroup'),level:q.get('level')};const list=filterCompetitions(filters);return Response.json({filters:FILTER_VALUES,count:list.length,competitions:list},{headers:{'Cache-Control':'public, max-age=300'}});}
   if(path==='/search'&&request.method==='GET'){const q=new URL(request.url).searchParams.get('q')||'';const page=Math.max(1,Math.abs(parseInt(new URL(request.url).searchParams.get('page')||'1',10)||1));const limit=Math.max(1,Math.min(100,Math.abs(parseInt(new URL(request.url).searchParams.get('limit')||'30',10)||30)));const res=searchExplorer(q);const start=(page-1)*limit;return Response.json({query:q,...res,results:res.results.slice(start,start+limit),page,limit,hasMore:start+limit<res.total},{headers:{'Cache-Control':'public, max-age=60'}});}
   if(path==='/profile-history'&&request.method==='GET')return profileHistory(request,env);
   if(path==='/league-profile'&&request.method==='GET')return leagueProfile(request,env);
   if(path==='/player-match-log'&&request.method==='GET')return playerMatchLog(request,env);
   if(path==='/team-profile'&&request.method==='GET')return teamProfile(request,env);
   if(path==='/match-intelligence'){
    const q=new URL(request.url).searchParams,league=q.get('league'),id=q.get('event');
    const [fixtures,live]=await Promise.all([fixtureFeed(env),liveFeed(env)]);
    if(![...fixtures.games,...live.games].some(m=>m.league===league&&m.providerId===id&&!m.stale))return Response.json({error:'Match not in fresh provider cache'},{status:404});
    const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
    const r=await stub.fetch('https://internal/intelligence?'+new URLSearchParams({league,event:id}));return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
   }
   if(path==='/prediction-holdout'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/holdout');}
   if(path==='/prediction-caf-ledger-health'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/caf-ledger-health');return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/prediction-push-health'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/push-health');}
   if(path==='/prediction-model-policy')return Response.json({...modelPolicy,runtimeSwitching:false,rollback:'Redeploy a previously validated Worker version; no runtime model switch'},{headers:{'Cache-Control':'no-store'}});
   if(path==='/prediction-daily-report'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/daily-learning');return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/prediction-learning-report'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/learning-report');return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/prediction-failure-audit'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/failure-audit');return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/admin')return new Response(adminPage.replace('</body>',adminHistoryProgressScript+'</body>'),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
   if(path==='/prediction-coverage-diagnostics'){
    const snapshot=readSnapshot(await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null));
    const pending=snapshot.matches.filter(m=>m.status==='upcoming'&&Date.parse(m.kickoff)>Date.now()&&(m.stale||m.analysisPending||m.predictionReason||m.verification?.passed!==true)).map(m=>({league:m.league,provider:m.provider||'ESPN',providerEventId:String(m.providerId||''),homeProviderTeamId:String(m.homeProviderTeamId||''),awayProviderTeamId:String(m.awayProviderTeamId||''),home:m.home,away:m.away,kickoff:m.kickoff,reason:m.predictionReason||'Awaiting valid forecast',identity:m.identityDiagnostics||null}));
    const upcoming=snapshot.matches.filter(m=>m.status==='upcoming'&&Date.parse(m.kickoff)>Date.now());
    const reasons=Object.create(null),competitions=Object.create(null);
    for(const m of pending){reasons[m.reason]=(reasons[m.reason]||0)+1;competitions[m.league]=(competitions[m.league]||0)+1;}
    const verified=upcoming.filter(m=>m.verification?.passed===true&&!m.analysisPending&&!m.predictionReason&&!m.stale).length;
    const required=Math.ceil(upcoming.length*.99);
    return Response.json({state:snapshot.state,analysedAt:snapshot.analysedAt,total:pending.length,upcoming:upcoming.length,verified,acceptance:{target:.99,coverage:upcoming.length?verified/upcoming.length:null,required,gap:Math.max(0,required-verified),passed:snapshot.state==='ready'&&upcoming.length>0&&verified>=required},reasons,competitions,pending},{headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/prediction-dashboard')return new Response(ledgerPage,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
   if(path==='/prediction-export.xlsx'||path==='/prediction-export.pdf'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/'+path.split('.').pop());}
   if(path==='/prediction-analytics'||path==='/prediction-export.csv'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/'+(path==='/prediction-analytics'?'analytics':'export'));}
   if(path==='/prediction-history'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/ledger'+new URL(request.url).search);return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/news-engagement'&&request.method==='POST'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch(new Request('https://internal/news-engagement',request));}
   if(path==='/news-engagement-batch'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/news-engagement-batch?ids='+encodeURIComponent(new URL(request.url).searchParams.get('ids')||''));}
   if(path==='/news-engagement'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/news-engagement?id='+encodeURIComponent(new URL(request.url).searchParams.get('id')||''));}
   if(path==='/rank-movement'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/rank-movement'+new URL(request.url).search);}
   if(path==='/public-health'&&request.method==='GET'){
    const records=await Promise.all(taskIds.map(id=>this.agents.storage.get('agent:'+id)));
    const states={};for(const r of records){const s=r?.state||'waiting';states[s]=(states[s]||0)+1;}
    const rank=await Promise.all(['rank-monitor','player-rank-monitor','competition-strength-monitor'].map(k=>this.agents.storage.get(k)));
    const history=summarizeHistory(await expandedHistoryHealth(this.env));
    return Response.json({generatedAt:new Date().toISOString(),agents:{total:taskIds.length,states},rank:{team:rank[0]?.state??'waiting',player:rank[1]?.state??'waiting',competition:rank[2]?.state??'waiting'},history},{headers:{'Cache-Control':'no-store'}});
   }
  if(path==='/rank-health'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/rank-health');}
   if(path==='/global-team-rank'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/global-team-rank');}
   if(path==='/competition-rank'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/competition-rank');}
   if(path==='/news-health'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/news-health');}
   if(path==='/news-verification'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/news-verification');}
   if(path==='/injury-status'&&request.method==='GET'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));return stub.fetch('https://internal/injury-status');}
   if(path==='/agent-status'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/agents');if(!r.ok)return new Response('Unavailable',{status:503});const d=await r.json();return Response.json({tasks:Object.fromEntries(Object.entries(d.tasks||{}).map(([k,v])=>[k,{state:v.state,finishedAt:v.finishedAt,lastChecked:v.lastChecked,lastSuccess:v.lastSuccess,lastSuccessfulCheck:v.lastSuccessfulCheck,lastSuccessfulProcessing:v.lastSuccessfulProcessing,lastActivity:v.lastActivity,dataSource:v.dataSource??v.lastActivity?.source??null,healthState:v.healthState??(['failed','stale','degraded'].includes(v.state)?'degraded':v.state==='completed'?'healthy':'waiting'),logs:(v.logs||[]).slice(0,10).map(log=>({state:log.state,finishedAt:log.finishedAt,error:log.error||null,failureReason:log.failureReason||null,processedRecords:log.processedRecords??null,activity:log.activity||null})),processedRecords:v.processedRecords,skipReason:v.skipReason,failureReason:v.failureReason,nextScheduledAt:v.nextScheduledAt,recoveryState:v.recoveryState,consecutiveFailures:v.consecutiveFailures,durationMs:v.durationMs,startedAt:v.startedAt}]))},{headers:{'Cache-Control':'no-store'}});}
   if(path==='/agent-health'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const r=await stub.fetch('https://internal/agents');return new Response(r.body,{status:r.status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});}
   if(path==='/performance-data')return Response.json(await performanceHealth(env),{headers:{'Cache-Control':'no-store'}});
   if(path==='/performance')return new Response(performancePage,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
   if(path==='/fixture-health'){const f=await fixtureFeed(env);return Response.json({providers:f.providers,matchCount:f.games.length},{headers:{'Cache-Control':'no-store'}});}
   if(path==='/caf-model-health'||path==='/shadow-model-health')return Response.json({competitions:await cafBacktestHealth(env)},{headers:{'Cache-Control':'no-store'}});
   if(path==='/history-import-health'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const response=await stub.fetch('https://internal/history-import-health');return Response.json(response.ok?await response.json():{state:'unavailable',jobs:{}},{status:response.ok?200:503,headers:{'Cache-Control':'no-store'}});}
   if(path==='/history-health'){const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));const [leagues,imports]=await Promise.all([Promise.all([historyHealth(env),expandedHistoryHealth(env)]).then(values=>values.flat()),stub.fetch('https://internal/history-import-health').then(async response=>response.ok?response.json():{state:'unavailable',jobs:{}})]);return Response.json({leagues,alternativeSources:imports},{headers:{'Cache-Control':'no-store'}});}
   if(path==='/analysis-health'){
    const snapshot=readSnapshot(await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null));
    const leagues=new Map();
    for(const m of snapshot.matches){
     if(m.status!=='upcoming'||Date.parse(m.kickoff)<=Date.now())continue;
     if(!leagues.has(m.league))leagues.set(m.league,{league:m.league,upcoming:0,analysed:0,pending:0,reasons:{},corroboration:{}});
     const row=leagues.get(m.league);row.upcoming++;
     if(m.verification?.passed===true&&!m.analysisPending&&!m.predictionReason&&!m.stale)row.analysed++;
     else {row.pending++;const reason=m.predictionReason||'Awaiting valid forecast';row.reasons[reason]=(row.reasons[reason]||0)+1;}
     const state=m.fixtureCorroboration?.state||'pending';row.corroboration[state]=(row.corroboration[state]||0)+1;
    }
    return Response.json({state:snapshot.state,analysedAt:snapshot.analysedAt,secondaryConfigured:!!env.FOOTBALL_DATA_TOKEN,secondaryHealth:await env.LIVE_CACHE.get('secondary-fixtures-status','json').catch(()=>null),leagues:[...leagues.values()]},{headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/forecast-health'){
    const started=Date.now();
    const raw=await env.LIVE_CACHE.get(scheduleCacheKey,'json').catch(()=>null);
    const snapshot=readSnapshot(raw);
    const ranked=rankPredictions(snapshot.matches);
    return Response.json({state:snapshot.state,analysedAt:snapshot.analysedAt,ageSeconds:snapshot.analysedAt?Math.floor((Date.now()-Date.parse(snapshot.analysedAt))/1000):null,matchCount:snapshot.matches.length,rankedCount:ranked.length,qualifiedCount:ranked.filter(m=>m.qualified).length,highEstimateCount:ranked.filter(m=>m.rankProbability>=.8).length,readDurationMs:Date.now()-started},{status:snapshot.state==='ready'?200:503,headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/health'){
    const feed=await liveFeed(env);
    return Response.json(healthSummary(feed),{headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/sync'){
    if(request.method!=='POST')return new Response('Method not allowed',{status:405,headers:{Allow:'POST'}});
    const state=authorised(request,env);
    if(state==='disabled')return new Response('Sync disabled',{status:503});
    if(state==='denied')return new Response('Unauthorized',{status:401,headers:{'WWW-Authenticate':'Bearer realm="touchline-sync"','Cache-Control':'no-store'}});
    const feed=await coordinatedSync(env);return Response.json({feed},{status:feed.busy?409:200,headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/top-predictions'){
    const response=await schedule(new Request(new URL('/schedule',request.url)),env);
    if(!response.ok)return response;
    const data=await response.json(),now=Date.now();
    const topTen=topWinPicks(data.matches,now).map(({match,team,probability,recorded})=>({league:match.league,providerId:match.providerId,home:match.home,away:match.away,kickoff:match.kickoff,status:match.status,team,probability,recorded}));
    return Response.json({matches:rankPredictions(data.matches),topTen,topFive:topTen.slice(0,5),minimumWinProbability:dailyPickMinimum,timezone:'Africa/Dar_es_Salaam',generatedAt:new Date(now).toISOString()},{headers:{'Cache-Control':'no-store'}});
   }
   if(path==='/schedule')return await schedule(request,env);
   if(path!=='/')return new Response('Not found',{status:404});
   const data={matches:[],feed:{state:'waiting',online:false},analysedAt:snapshotDate,fixtureDate:snapshotDate,statsDate:snapshotDate,fixtureURL,statsURL:tableURL,fresh:false,evaluation:evaluation()};
   return new Response(page.replace('__SCHEDULE__',()=>JSON.stringify(data).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029')),{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'}});
  }catch(error){
   console.error('Touchline request failed',error?.message||'unknown error');
   return Response.json({error:'Internal server error'},{status:500,headers:{'Cache-Control':'no-store'}});
  }
 }
};
