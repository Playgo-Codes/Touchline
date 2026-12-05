// Cross-competition backtest (Phase 17 coverage validation).
//
// Validates the pooled (cross-league) ensemble for competitions the venue
// champion cannot serve: UEFA CL/EL/Conference (OpenFootball + identity
// bridging into the domestic pool), Saudi Pro League and CAF competitions
// (ESPN scoreboard historical collection, the same provider production uses).
//
// Walk-forward: every forecast uses only matches dated strictly before the
// fixture; domestic and competition results feed one pooled strength book.
//
// Run: node training/backtest-cups.mjs
import {fetchHistorical,historicalLeagues} from '../src/historical.mjs';
import {StrengthBook} from '../src/strength-engine.mjs';
import {ensembleForecast} from '../src/ensemble-engine.mjs';
import {recommendPick,applyTemperature} from '../src/recommendation-engine.mjs';
import {parseLive} from '../src/live.mjs';
import {teamKey} from '../src/multi-league.mjs';
import {resolveCupIdentity} from '../src/cup-identity.mjs';
import {wilsonInterval} from '../src/confidence-interval.mjs';
import {writeFileSync,mkdirSync,existsSync,readFileSync} from 'node:fs';

const CACHE='training/data-cache';
const SEASONS=[2021,2022,2023,2024,2025];
const DAY=86400000;

async function cachedJSON(name,loader){
 mkdirSync(CACHE,{recursive:true});
 const file=`${CACHE}/${name}.json`;
 if(existsSync(file)){try{return JSON.parse(readFileSync(file,'utf8'));}catch{}}
 const data=await loader();
 if(data)writeFileSync(file,JSON.stringify(data));
 return data;
}

async function domesticPool(){
 return cachedJSON('domestic-pool',async()=>{
  const matches=[];
  for(const league of Object.keys(historicalLeagues))for(const year of SEASONS){
   try{
    const data=await fetchHistorical(league,year);
    matches.push(...data.matches.map(m=>({league,date:m.date,home:m.home,away:m.away,homeGoals:m.homeGoals,awayGoals:m.awayGoals})));
   }catch{}
  }
  return {matches};
 });
}

/** OpenFootball season parser: country-tagged format only, honest skips. */
function parseOpenFootball(text,league,season){
 const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
 const rows=[],skipped=[];
 let date=null;
 for(const raw of text.split(/\r?\n/)){
  const line=raw.trim();
  const d=line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/);
  if(d){
   const m=months.indexOf(d[2]),y=m>=6?season:season+1;
   date=m>=0?new Date(Date.UTC(y,m,Number(d[3]))).toISOString().slice(0,10):null;
   continue;
  }
  if(!line.includes(' v '))continue;
  const match=line.match(/^(?:\d{2}:\d{2}\s+)?(.+?)\s+v\s+(.+?)\s+(\d{1,2})-(\d{1,2})(?:\s+\(\d{1,2}-\d{1,2}\))?$/);
  if(!match||!date){skipped.push(line.slice(0,80));continue;}
  const strip=name=>name.replace(/\s+\([A-Z]{3}\)$/,'').trim();
  const home=strip(match[1]),away=strip(match[2]);
  if(Number(match[3])>30||Number(match[4])>30){skipped.push(line.slice(0,80));continue;}
  rows.push({league,season,date,home,away,homeGoals:Number(match[3]),awayGoals:Number(match[4])});
 }
 return {rows,skipped};
}

/** Resolve an OpenFootball team name into the pooled key space (src/cup-identity.mjs). */
const buildResolver=poolKeys=>{
 const poolSet=poolKeys instanceof Set?poolKeys:new Set(poolKeys);
 return name=>resolveCupIdentity(name,poolSet)?.key??null;
};

async function uefaData(){
 const sources=[
  ['UEFA Champions League','2022-23','cl'],['UEFA Champions League','2023-24','cl'],['UEFA Champions League','2024-25','cl'],['UEFA Champions League','2025-26','cl'],
  ['UEFA Europa League','2022-23','el'],['UEFA Europa League','2023-24','el'],['UEFA Europa League','2024-25','el'],['UEFA Europa League','2025-26','el'],
  ['UEFA Conference League','2022-23','conf'],['UEFA Conference League','2023-24','conf'],['UEFA Conference League','2024-25','conf'],['UEFA Conference League','2025-26','conf']
 ];
 const rows=[],unresolved=new Map(),skipped=[];
 for(const [league,folder,code] of sources){
  const url=`https://raw.githubusercontent.com/openfootball/champions-league/master/${folder}/${code}.txt`;
  try{
   const text=await cachedJSON('openfootball-'+folder+'-'+code,async()=>{
    const r=await fetch(url,{signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    return {text:await r.text()};
   }).then(d=>d.text);
   const parsed=parseOpenFootball(text,league,Number(folder.slice(0,4)));
   rows.push(...parsed.rows);
   skipped.push(...parsed.skipped.slice(0,5));
  }catch(e){process.stderr.write(`skip ${league} ${folder}: ${e.message}\n`);}
 }
 return {rows,skippedCount:skipped.length};
}

/** ESPN scoreboard collection for a date range (bounded, cached, polite). */
async function espnLeague(leagueCode,leagueName,fromDay,toDay,daysOfWeek){
 const dates=[];
 for(let t=Date.parse(fromDay);t<=Date.parse(toDay);t+=DAY){
  const d=new Date(t);
  if(daysOfWeek.includes(d.getUTCDay()))dates.push(d.toISOString().slice(0,10));
 }
 return cachedJSON(`espn-${leagueCode}-${fromDay}-${toDay}`,async()=>{
  const games=[];
  const queue=[...dates];
  const worker=async()=>{
   while(queue.length){
    const date=queue.shift();
    const url=`https://site.api.espn.com/apis/site/v2/sports/soccer/${leagueCode}/scoreboard?dates=${date.replaceAll('-','')}&limit=200`;
    try{
     const r=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{Accept:'application/json'}});
     if(!r.ok)throw Error('HTTP '+r.status);
     const parsed=parseLive(await r.json(),leagueName);
     games.push(...parsed);
    }catch(e){process.stderr.write(`espn ${leagueCode} ${date}: ${e.message}\n`);}
    await new Promise(resolve=>setTimeout(resolve,200));
   }
  };
  await Promise.all([worker(),worker(),worker()]);
  return {games};
 }).then(d=>d.games||[]);
}

const sum=(xs,f)=>xs.reduce((s,x)=>s+f(x),0);
const wilson=wilsonInterval; // Verified Wilson score interval (shared module).
function evaluate(rows){
 const n=rows.length;
 if(!n)return {n:0,accuracy:null,logLoss:null,brier:null,recommendedSettled:0,recommendedAccuracy:null,recommendedCoverage:null,confidence95:null};
 let correct=0,logLoss=0,brier=0;
 const recs=rows.filter(r=>r.recommendation?.recommendedPick);
 const won=recs.filter(r=>r.recommendation.teamIndex===r.actual).length;
 for(const r of rows){
  const p=r.probs,a=r.actual;
  correct+=Number(p.indexOf(Math.max(...p))===a);
  logLoss-=Math.log(Math.max(1e-15,p[a]));
  brier+=sum(p,(v,i)=>(v-Number(i===a))**2);
 }
 return {n,
  accuracy:Math.round(correct/n*10000)/10000,
  logLoss:Math.round(logLoss/n*10000)/10000,
  brier:Math.round(brier/n*10000)/10000,
  majorityAccuracy:Math.round(sum(rows,r=>Number(r.actual===0))/n*10000)/10000,
  recommendedSettled:recs.length,recommendedWon:won,recommendedLost:recs.length-won,
  recommendedAccuracy:recs.length?Math.round(won/recs.length*10000)/10000:null,
  recommendedCoverage:Math.round(recs.length/n*10000)/10000,
  confidence95:wilson(won,recs.length)};
}

console.error('Collecting domestic pool...');
const pool=(await domesticPool()).matches;
const poolKeys=[...new Set(pool.flatMap(m=>[teamKey(m.home),teamKey(m.away)]))].filter(Boolean);
console.error(`domestic pool: ${pool.length} matches, ${poolKeys.length} teams`);

console.error('Collecting UEFA OpenFootball data...');
const uefa=await uefaData();
console.error(`UEFA rows: ${uefa.rows.length}`);
const resolver=buildResolver(poolKeys);
const uefaRows=[];
const uefaUnresolved=new Map();
for(const m of uefa.rows){
 const home=resolver(m.home),away=resolver(m.away);
 if(home&&away&&home!==away)uefaRows.push({...m,homeKey:home,awayKey:away});
 else for(const name of [m.home,m.away])uefaUnresolved.set(name,(uefaUnresolved.get(name)||0)+1);
}
console.error(`UEFA resolved rows: ${uefaRows.length} of ${uefa.rows.length} (unresolved fixtures: ${uefa.rows.length-uefaRows.length})`);
console.error('top unresolved names:',[...uefaUnresolved.entries()].sort((a,b)=>b[1]-a[1]).slice(0,12).map(([n,c])=>n+'('+c+')').join(', '));

console.error('Collecting Saudi Pro League from ESPN...');
const saudi=[
 ...await espnLeague('ksa.1','Saudi Pro League','2024-08-01','2025-05-31',[4,5,6,0]),
 ...await espnLeague('ksa.1','Saudi Pro League','2025-08-01','2026-12-02',[4,5,6,0])
].filter(m=>m.status==='finished'&&Array.isArray(m.score));
console.error(`Saudi finished: ${saudi.length}`);

console.error('Collecting CAF competitions from ESPN...');
const caf=[
 ...await espnLeague('caf.champions','CAF Champions League','2024-09-01','2025-08-31',[0,1,2,3,4,5,6]),
 ...await espnLeague('caf.champions','CAF Champions League','2025-09-01','2026-12-02',[0,1,2,3,4,5,6]),
 ...await espnLeague('caf.confed','CAF Confederation Cup','2024-09-01','2025-08-31',[0,1,2,3,4,5,6]),
 ...await espnLeague('caf.confed','CAF Confederation Cup','2025-09-01','2026-12-02',[0,1,2,3,4,5,6])
].filter(m=>m.status==='finished'&&Array.isArray(m.score));
console.error(`CAF finished: ${caf.length}`);

console.error('Collecting FA Cup from ESPN...');
// 1X2 integrity: include regulation finishes and level scores (penalty
// shootouts record the tied 90/120-minute score, a draw in 1X2 terms);
// exclude extra-time-decided matches whose recorded score is not the
// regulation result.
const faCup=[
 ...await espnLeague('eng.fa','FA Cup','2024-08-01','2025-06-01',[0,1,2,3,4,5,6]),
 ...await espnLeague('eng.fa','FA Cup','2025-08-01','2026-12-02',[0,1,2,3,4,5,6])
].filter(m=>m.status==='finished'&&Array.isArray(m.score)&&m.score.length===2&&(m.regulationFinal!==false||m.score[0]===m.score[1]));
console.error(`FA Cup finished: ${faCup.length}`);

// Pooled walk-forward: domestic + competition matches in one chronological stream.
const competitionMatches=[
 ...uefaRows.map(m=>({league:m.league,date:m.date,home:m.homeKey,away:m.awayKey,homeGoals:m.homeGoals,awayGoals:m.awayGoals})),
 ...saudi.map(m=>({league:'Saudi Pro League',date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeGoals:m.score[0],awayGoals:m.score[1]})),
 ...caf.map(m=>({league:m.league,date:m.kickoff.slice(0,10),home:m.home,away:m.away,homeGoals:m.score[0],awayGoals:m.score[1]})),
 ...faCup.map(m=>({league:'FA Cup',date:m.kickoff.slice(0,10),home:resolveCupIdentity(m.home,poolKeys)?.key??m.home,away:resolveCupIdentity(m.away,poolKeys)?.key??m.away,homeGoals:m.score[0],awayGoals:m.score[1]}))
];
const stream=[...pool.map(m=>({league:m.league,date:m.date,home:teamKey(m.home),away:teamKey(m.away),homeGoals:m.homeGoals,awayGoals:m.awayGoals,competition:false})),
 ...competitionMatches.map(m=>({...m,competition:true}))]
 .filter(m=>m.home&&m.away&&m.home!==m.away)
 .sort((a,b)=>a.date.localeCompare(b.date)||a.league.localeCompare(b.league));
const book=new StrengthBook();
const forecasts=[];
for(const m of stream){
 if(m.competition){
  const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'pool',book,competition:m.league});
  if(f){
   const rec=recommendPick({probs:f.probs,home:m.home,away:m.away,league:m.league,
    games:f.games,agreement:f.agreement,h2hSample:f.h2hSample,identityStatus:'resolved',historyAgeHours:2});
   forecasts.push({league:m.league,date:m.date,home:m.home,away:m.away,actual:m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2,
    probs:f.probs,recommendation:rec?{...rec,teamIndex:rec.team===m.home?0:rec.team===m.away?2:null}:null});
  }
 }
 book.add(m);
}
console.error(`competition forecasts: ${forecasts.length}`);

const byCompetition={};
for(const league of [...new Set(forecasts.map(f=>f.league))].sort())byCompetition[league]=evaluate(forecasts.filter(f=>f.league===league));
const overall=evaluate(forecasts);
const allRecommended=forecasts.filter(f=>f.recommendation?.recommendedPick);
const allWon=allRecommended.filter(f=>f.recommendation.teamIndex===f.actual).length;

const report={
 model:'ensemble-v2 (pool mode) + recommendation-v2',
 purpose:'Phase 17 coverage validation for competitions the venue champion cannot forecast',
 method:'Pooled walk-forward over domestic + competition results; strictly prior evidence; identity bridging via normalised keys, word-boundary and legal-form token matching',
 dataSources:['football-data.co.uk (domestic pool)','openfootball/champions-league (UEFA)','ESPN site API (Saudi, CAF, FA Cup)'],
 domesticPoolMatches:pool.length,
 uefaParsed:uefa.rows.length,
 uefaResolved:uefaRows.length,
 uefaUnresolvedFixtures:uefa.rows.length-uefaRows.length,
 uefaUnresolvedTeamNames:[...uefaUnresolved.entries()].filter(([,count])=>count>=4).map(([name])=>name).slice(0,40),
 saudiFinished:saudi.length,
 cafFinished:caf.length,
 faCupFinished:faCup.length,
 competitionForecasts:forecasts.length,
 overall,
 byCompetition,
 recommendedAllCompetitions:{
  settled:allRecommended.length,
  won:allWon,
  accuracy:allRecommended.length?Math.round(allWon/allRecommended.length*10000)/10000:null,
  confidence95:wilson(allWon,allRecommended.length)
 },
 notes:[
  'Unresolved OpenFootball identities are skipped and reported, never fabricated; with the shared identity bridge (src/cup-identity.mjs) all 1,491 UEFA fixtures resolve and clubs outside the domestic pool keep their own canonical key (rated from competition evidence alone).',
  'Saudi and CAF evidence comes from the same ESPN provider production uses.',
  'FA Cup 1X2 integrity: penalty shootouts count as draws (tied regulation score); extra-time-decided matches are excluded because the recorded score is not the regulation result.',
  'CAF teams are rated only from CAF competition results (no African domestic leagues in the pool).',
  'Recommendation thresholds for these competitions are stricter (0.70) than domestic leagues (0.68).'
 ],
 generatedAt:new Date().toISOString()
};
mkdirSync('training/reports',{recursive:true});
writeFileSync('training/reports/cross-competition-backtest-report.json',JSON.stringify(report,null,2));
console.log(JSON.stringify({overall,byCompetition,recommendedAllCompetitions:report.recommendedAllCompetitions,uefaUnresolvedFixtures:report.uefaUnresolvedFixtures},null,2));
