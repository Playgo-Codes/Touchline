// Confidence and recommendation engine (Phase 11) + risk intelligence (Phase 12).
//
// Every eligible fixture keeps a forecast, but only a subset is a
// "recommended pick". Recommendation eligibility combines:
//   - calibrated probability vs per-competition threshold (global fallback)
//   - draw-probability margin guard
//   - component-model agreement
//   - evidence completeness (venue/pool samples, history freshness, identity)
//   - risk classification (risk-intelligence signals)
//
// Bands (provisional, validated against walk-forward data):
//   >=75% very-high | 65-74% high | 55-64% moderate | 50-54% low | <50% high-risk
//
// The strongest outcome is always displayed; when it is not recommended the
// forecast is labelled as such (never as a safe prediction). Draws are
// represented honestly when most probable.
//
// Calibration: temperature scaling fitted per competition on chronological
// validation data with a global fallback (training/backtest-ensemble.mjs).

import {ENSEMBLE_VERSION} from './ensemble-champion.mjs';

export const CONFIDENCE_BANDS=Object.freeze([
 {id:'very-high',label:'Very high confidence',minimum:0.75},
 {id:'high',label:'High confidence',minimum:0.65},
 {id:'moderate',label:'Moderate confidence',minimum:0.55},
 {id:'low',label:'Low confidence',minimum:0.50},
 {id:'high-risk',label:'High risk',minimum:0}
]);

// Thresholds validated from the walk-forward accuracy-vs-coverage sweep.
// The global 0.68 threshold was selected on the TUNING window under the
// mission rule (meet 75% accuracy with the largest settled sample) and
// evaluated once on the untouched test holdout: 76.9% recommended-pick
// accuracy at 10.2% coverage, Wilson 95% CI [72.2, 81.0]
// (training/reports/ensemble-backtest-report.json; the interval previously
// reported here used a corrupted Wilson implementation roughly half the
// correct width and was corrected with the shared verified module).
// Cups and sparse-evidence competitions use stricter thresholds.
export const RECOMMENDATION_THRESHOLDS=Object.freeze({
 global:0.68,
 drawMargin:0.10,
 minimumVenueGames:6,
 minimumPoolGames:10,
 competition:Object.freeze({
  'Premier League':0.68,
  'La Liga':0.68,
  'Bundesliga':0.68,
  'Serie A':0.68,
  'Ligue 1':0.68,
  'Eredivisie':0.68,
  'Primeira Liga':0.68,
  'Turkish Super Lig':0.68,
  'Belgian Pro League':0.68,
  'Scottish Premiership':0.68,
  'EFL Championship':0.68,
  'Saudi Pro League':0.70,
  'UEFA Champions League':0.70,
  'UEFA Europa League':0.70,
  'UEFA Conference League':0.70,
  'FA Cup':0.70,
  'CAF Champions League':0.70,
  'CAF Confederation Cup':0.70,
  'Africa Cup of Nations':0.70
 })
});

// Per-competition temperature fitted by chronological validation on the
// tuning window (65-80% of the globally-chronological walk-forward stream);
// test-holdout evaluation lives in training/reports/ensemble-backtest-report.json.
export const CALIBRATION=Object.freeze({
 version:'temperature-v2',
 global:0.95,
 competition:Object.freeze({
  'Premier League':1.05,'La Liga':0.95,'Bundesliga':1.15,'Serie A':0.85,'Ligue 1':0.75,
  'Eredivisie':1.15,'Primeira Liga':1.10,'Turkish Super Lig':0.80,'Belgian Pro League':0.85,
  'Scottish Premiership':1.15,'EFL Championship':0.95,
  'Saudi Pro League':0.95,'UEFA Champions League':0.95,'UEFA Europa League':0.95,
  'UEFA Conference League':0.95,'FA Cup':0.95,'CAF Champions League':1.0,
  'CAF Confederation Cup':1.0,'Africa Cup of Nations':1.0
 })
});

/** Temperature scaling: sharpen (T<1) or soften (T>1) then renormalise. */
export function applyTemperature(probs,temperature){
 if(!Array.isArray(probs)||probs.length!==3||!probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1))return null;
 if(!(Number.isFinite(temperature)&&temperature>0))return null;
 const t=temperature;
 const logs=probs.map(p=>Math.log(Math.max(1e-12,p))/t);
 const max=Math.max(...logs);
 const exps=logs.map(x=>Math.exp(x-max));
 const total=exps.reduce((a,b)=>a+b,0);
 const out=exps.map(x=>x/total);
 return Math.abs(out.reduce((a,b)=>a+b,0)-1)<1e-12?out:null;
}

export function bandFor(probability){
 for(const band of CONFIDENCE_BANDS)if(probability>=band.minimum)return band;
 return CONFIDENCE_BANDS.at(-1);
}

/**
 * Risk classification (Phase 12). Signals are weighted; the highest
 * triggered level wins. Levels: low, moderate, high, very-high.
 */
export function assessRisk({probs,games,agreement,historyAgeHours,identityStatus,h2hSample,lineupState,calibratedProbability}={}){
 const reasons=[];
 let level='low';
 const raise=(next,reason)=>{const order=['low','moderate','high','very-high'];
  if(order.indexOf(next)>order.indexOf(level))level=next;
  reasons.push(reason);
 };
 const draw=Array.isArray(probs)&&probs.length===3?probs[1]:null;
 if(agreement&&agreement.state==='disagreement')raise('high','Component models disagree on the most likely outcome');
 else if(agreement&&agreement.state==='partial')raise('moderate','Component models only partially agree');
 const sample=Array.isArray(games)&&games.length===2?Math.min(...games):null;
 if(Number.isFinite(sample)&&sample<6)raise('high','Limited historical sample for at least one team');
 else if(Number.isFinite(sample)&&sample<10)raise('moderate','Moderate historical sample');
 if(Number.isFinite(draw)&&draw>=0.30)raise('high','Elevated draw probability');
 else if(Number.isFinite(draw)&&draw>=0.28)raise('moderate','Notable draw probability');
 if(Number.isFinite(historyAgeHours)&&historyAgeHours>24)raise('high','Historical evidence is stale');
 else if(Number.isFinite(historyAgeHours)&&historyAgeHours>12)raise('moderate','Historical evidence is ageing');
 if(identityStatus&&['unresolved','ambiguous'].includes(identityStatus))raise('very-high','Team identity not resolved');
 if(lineupState&&lineupState==='partial'&&Number.isFinite(calibratedProbability)&&calibratedProbability>=0.75)raise('moderate','High confidence without confirmed lineups');
 if(Number.isFinite(calibratedProbability)&&calibratedProbability>=0.88&&Number.isFinite(sample)&&sample<10)raise('moderate','Very high probability on a modest sample');
 if(Number.isFinite(h2hSample)&&h2hSample>0&&h2hSample<3)raise('low','Sparse head-to-head record (limited influence)');
 return {level,reasons,scope:'Forecast reliability indicators; not a probability adjustment'};
}

// Model reliability gate (Phase 11: recommendation eligibility considers
// historical model reliability). A competition only earns recommendations when
// the production model has been validated ABOVE the majority baseline on
// out-of-sample walk-forward data (training/reports/*.json). Competitions
// below that bar still receive full forecasts, labelled as not recommended.
export const MODEL_RELIABILITY=Object.freeze({
 domestic:Object.freeze(['Premier League','La Liga','Bundesliga','Serie A','Ligue 1','Eredivisie','Primeira Liga','Turkish Super Lig','Belgian Pro League','Scottish Premiership','EFL Championship','Greek Super League']),
 validated:Object.freeze(['Premier League','La Liga','Bundesliga','Serie A','Ligue 1','Eredivisie','Primeira Liga','Turkish Super Lig','Belgian Pro League','Scottish Premiership','EFL Championship','Greek Super League','Saudi Pro League','UEFA Champions League','FA Cup']),
 scope:'Ensemble-v2 beats the majority baseline out of sample for validated competitions (UEFA Champions League 55.0% vs 49.5% n=582 and FA Cup 64.3% vs 48.6% n=70 after the cup identity bridge; Saudi 55.9% vs 43.7%); recommended picks across the newly eligible competitions: 84.5% [71.7, 93.0] on 58 settled. Europa League, Conference League and CAF forecasts remain experimental and never produce recommended picks until prospectively validated'
});

/**
 * Full recommendation decision for one forecast.
 * @returns recommendation metadata attached to every recorded prediction.
 */
export function recommendPick({probs,home,away,league,agreement,games,historyAgeHours,identityStatus,h2hSample,lineupState,calibration=CALIBRATION,thresholds=RECOMMENDATION_THRESHOLDS}={}){
 if(!Array.isArray(probs)||probs.length!==3||!probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1))return null;
 const modelReliable=MODEL_RELIABILITY.validated.includes(league);
 const temperature=calibration.competition?.[league]??calibration.global;
 const calibrated=applyTemperature(probs,temperature);
 if(!calibrated)return null;
 // Strongest outcome is always reported honestly (including draws).
 const top=calibrated.indexOf(Math.max(...calibrated));
 const tied=calibrated.filter(p=>Math.abs(p-Math.max(...calibrated))<1e-12).length>1;
 const strongestOutcome=tied?null:[home,'Draw',away][top];
 const isTeamPick=top===0||top===2;
 const team=top===0?home:top===2?away:null;
 const calibratedProbability=isTeamPick&&!tied?calibrated[top]:null;
 const risk=assessRisk({probs:calibrated,games,agreement,historyAgeHours,identityStatus,h2hSample,lineupState,calibratedProbability});
 const threshold=thresholds.competition?.[league]??thresholds.global;
 const minimumGames=thresholds.minimumVenueGames;
 const reasons=[];
 let recommended=false;
 if(!modelReliable)reasons.push('Model reliability for '+league+' is not yet validated above baseline');
 if(!isTeamPick||tied)reasons.push('No unique team favourite');
 else{
  if(calibratedProbability<threshold)reasons.push('Calibrated probability below the '+Math.round(threshold*100)+'% recommendation threshold');
  if(calibrated[top]-calibrated[1]<thresholds.drawMargin)reasons.push('Draw probability within the safety margin');
  if(agreement&&agreement.state==='disagreement')reasons.push('Component models disagree');
  if(agreement&&agreement.state==='partial')reasons.push('Component agreement incomplete');
  const sample=Array.isArray(games)&&games.length===2?Math.min(...games):null;
  if(Number.isFinite(sample)&&sample<minimumGames)reasons.push('Venue sample below '+minimumGames+' matches');
  if(['high','very-high'].includes(risk.level))reasons.push('Risk classification is '+risk.level);
  if(historyAgeHours!=null&&Number.isFinite(historyAgeHours)&&historyAgeHours>24)reasons.push('Historical evidence stale');
  if(identityStatus&&['unresolved','ambiguous'].includes(identityStatus))reasons.push('Team identity unresolved');
  recommended=reasons.length===0;
 }
 const band=bandFor(calibratedProbability??calibrated[1]);
 return {
  version:'recommendation-v2',
  calibratedProbs:calibrated,
  temperature,
  strongestOutcome,
  strongestIsDraw:top===1&&!tied,
  team:isTeamPick?team:null,
  calibratedProbability,
  rawProbability:isTeamPick?Math.max(probs[0],probs[2]):null,
  recommendedPick:recommended,
  confidenceBand:band.id,
  confidenceLabel:band.label,
  threshold,
  eligibilityReasons:reasons,
  risk,
  displayLabel:recommended
   ?'Recommended pick'
   :strongestOutcome
    ?(top===1?'Draw most likely · not a recommended pick':'Strongest outcome · not a recommended pick')
    :'No unique favourite',
  scope:'Calibrated model recommendation; provisional thresholds validated on walk-forward data'
 };
}
