// Presentation logic for the News and Touchline Rank empty states.
// Pure functions only: no DOM, no fetch, no dates. The dashboard formats
// timestamps before calling, so these builders stay unit-testable.
// src/build.mjs inlines this file into the dashboard bundle; tests import it
// directly from tests/dashboard-reasons.test.mjs.

export function newsFeedSummary(health){
 if(!health||typeof health!=='object')return {known:false};
 if(health.state==='disabled')return {known:true,disabled:true,feedLabel:'disabled',stale:false,published:health.published??null,retained:health.retained??null,checkedAt:health.checkedAt||null};
 const external=typeof health.externalState==='string'?health.externalState:'unknown';
 const feedLabel={'not configured':'not configured',completed:'connected',failed:'unavailable',waiting:'starting'}[external]||(health.state==='stale'?'behind':external);
 return {known:true,disabled:false,feedLabel,stale:health.state==='stale',published:health.published??null,retained:health.retained??null,checkedAt:health.checkedAt||null};
}

export function newsEmptyReason(health,categoryLabel){
 const label=categoryLabel||'articles';
 if(!health||typeof health!=='object')return {state:'unknown',headline:'News status unavailable',detail:'The news service status could not be read. Match reports publish automatically when finals are verified.'};
 if(health.state==='disabled')return {state:'disabled',headline:'News collection is disabled',detail:'The operator has disabled collection with NEWS_DISABLED. Match reports are not being published.'};
 if(health.externalState==='not configured')return {state:'not-configured',headline:'No licensed news feed configured',detail:'Verified match reports publish automatically when finals are recorded. An operator-approved licensed feed can be connected with the NEWS_FEED_URL and NEWS_FEED_HOST settings.'};
 if(health.externalState==='failed'||health.state==='failed'||health.state==='degraded')return {state:'unavailable',headline:'News feed unavailable',detail:'The configured feed did not respond on the last collection attempt. Collection retries automatically every five minutes.'};
 if(health.state==='stale')return {state:'stale',headline:'News collection is behind',detail:'The last completed collection is more than three minutes old. The next attempt runs automatically.'};
 if(health.state==='waiting'||health.externalState==='waiting')return {state:'waiting',headline:'News collection is starting',detail:'The first collection pass runs within a minute of the worker starting.'};
 return {state:'no-recent',headline:'No '+label+' in the last 48 hours',detail:'The feed is connected but nothing qualified for publication within the 48-hour retention window.'};
}

export function rankEvidenceGap(p,{windowLabel='trailing 365 days',monitorLabel=null}={}){
 const teams=Array.isArray(p?.teams)?p.teams:[];
 const withRecords=teams.length;
 const ranked=teams.filter(t=>t&&t.rank!==null&&t.rank!==undefined).length;
 const minMatches=Number.isFinite(p?.minMatches)?p.minMatches:10;
 const verifiedMatches=Number.isFinite(p?.verifiedMatches)?p.verifiedMatches:0;
 const lines=[
  'Teams with verified records: '+withRecords+(ranked<withRecords?' · '+ranked+' ranked':''),
  'Minimum for a rank: '+minMatches+' verified matches per team',
  'Verified matches in window: '+verifiedMatches,
  'Evidence window: '+windowLabel
 ];
 if(monitorLabel)lines.push('Last rank monitor: '+monitorLabel);
 const state=!withRecords?'no-evidence':ranked?'ranked':'insufficient';
 const headline=state==='no-evidence'?'No verified ranking evidence yet':state==='insufficient'?'Not enough verified matches to rank teams':null;
 return {state,headline,lines};
}

export const dailyPickMinimum=0.60;
export function topWinPicks(matches,now=Date.now()){
 const candidates=[];
 // Tanzania observes UTC+3 year-round.
 const localDay=t=>Math.floor((t+3*3600000)/86400000);
 for(const match of matches){
  const kickoff=Date.parse(match.kickoff);
  if(localDay(kickoff)!==localDay(now)||match.fixtureCorroboration?.state==='conflict'||match.predictionReview==='conflict')continue;
  const upcoming=match.status==='upcoming'&&kickoff>now;
  const underway=['live','finished'].includes(match.status)&&kickoff<=now;
  if(!upcoming&&!underway)continue;
  const current=upcoming&&!match.stale&&match.verification?.passed===true&&!match.analysisPending&&!match.predictionReason;
  const probs=current?match.probs:match.recordedWinForecast?.probs;
  if(!Array.isArray(probs)||probs.length!==3||!probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(probs.reduce((a,b)=>a+b,0)-1)>1e-6)continue;
  const home=probs[0]>=probs[2];
  if(probs[home?0:2]<dailyPickMinimum)continue;
  candidates.push({match,team:home?match.home:match.away,probability:probs[home?0:2],recorded:!current});
 }
 const seen=new Set();
 return candidates.sort((a,b)=>b.probability-a.probability||Date.parse(a.match.kickoff)-Date.parse(b.match.kickoff)).filter(({match})=>{
  const key=JSON.stringify([match.league,match.home,match.away,match.kickoff]);
  if(seen.has(key))return false;
  seen.add(key);return true;
 }).slice(0,10);
}

export function validWinProbabilities(probs){
 return Array.isArray(probs)&&probs.length===3&&probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(probs.reduce((a,b)=>a+b,0)-1)<=1e-6;
}

export function fixtureWinProbs(match){
 if(match.fixtureCorroboration?.state==='conflict')return null;
 const baseline=match.model==='baseline-prior-v1';
 const current=!match.stale&&!match.analysisPending&&!match.predictionReason&&!baseline;
 const recorded=match.recordedWinForecast?.probs;
 const probs=current&&validWinProbabilities(match.probs)?match.probs:validWinProbabilities(recorded)?recorded:baseline?match.probs:null;
 return validWinProbabilities(probs)?probs:null;
}

export const winBands=[[0,25],[26,45],[46,60],[61,75],[76,85],[86,100]];
export function inWinBand(probability,band){
 if(band==='all')return true;
 if(!Number.isFinite(probability)||probability<0||probability>1)return false;
 const displayed=Math.round(probability*100);
 return winBands.some(([low,high])=>String(low)===band&&displayed>=low&&displayed<=high);
}

export function fixtureWinLabel(match){
 const probs=fixtureWinProbs(match);
 if(!probs)return null;
 const recorded=match.recordedWinForecast?.probs,baseline=match.model==='baseline-prior-v1';
 const [home,draw,away]=probs;
 const percent=p=>Math.round(p*100)+'%';
 const prefix=probs===recorded?'Recorded · ':baseline?'Home-advantage baseline · ':match.verification?.passed===true?'':'Estimate · ';
 const team=home>=away?match.home:match.away;
 const win=Math.max(home,away);
 const label=home===away?'Either team · '+percent(win)+' win chance each':team+' · '+percent(win)+' win chance';
 return prefix+(draw>win?'Draw '+percent(draw)+' · ':'')+label;
}
