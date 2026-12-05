// Prediction failure audit (Phase 1, Phases 13/16 continuous monitoring).
//
// Categorises settled losing predictions using ONLY pre-kickoff evidence
// recorded with the forecast (never the final score): probability band,
// component agreement, venue samples, draw probability, history freshness,
// risk classification at record time, and competition context. Confirmed
// causes (the recorded evidence) are separated from hypotheses.
//
// The audit never deletes or rewrites predictions and never infers causal
// explanations from the result alone.

const bands=Object.freeze([['very-high',0.75],['high',0.65],['moderate',0.55],['low',0.5],['high-risk',0]]);

function bandOf(p){
 for(const [id,minimum] of bands)if(p>=minimum)return id;
 return 'unknown';
}

/** Categorise one settled losing prediction from recorded pre-match evidence. */
export function categoriseLoss(forecast,result){
 const p=JSON.parse(forecast),r=JSON.parse(result);
 if(r.correct!==false)return null;
 const recommendation=p.recommendation||{};
 const calibrated=Array.isArray(recommendation.calibratedProbs)?recommendation.calibratedProbs:p.probs;
 const winProbability=Number.isFinite(recommendation.winProbability)?recommendation.winProbability:Math.max(...(p.probs||[0,0,0]));
 const drawProbability=Array.isArray(calibrated)?calibrated[1]:null;
 const games=Array.isArray(p.games)?p.games:null;
 const sample=games?Math.min(...games):null;
 const reasons=[];
 const evidence=[];
 if(r.actual===1)reasons.push('Match ended in a draw (draw guard insufficient)');
 else reasons.push('Opposing team won (strength assessment incorrect or match variance; hypothesis only)');
 if(Array.isArray(calibrated)&&drawProbability>=0.30)evidence.push('Elevated draw probability ('+Math.round(drawProbability*100)+'%) recorded pre-match');
 if(recommendation.riskLevel&&['high','very-high'].includes(recommendation.riskLevel))evidence.push('Risk classification at record time was '+recommendation.riskLevel);
 if(Number.isFinite(sample)&&sample<8)evidence.push('Limited venue sample ('+Math.round(sample)+' matches)');
 if(p.model==='ensemble-v2'&&p.agreement&&p.agreement.state==='disagreement')evidence.push('Component models disagreed at record time');
 else if(p.consensus&&p.consensus.state==='disagreement')evidence.push('Model consensus disagreed at record time');
 const historyAge=p.historyDate&&p.recordedAt?(Date.parse(p.recordedAt)-Date.parse(p.historyDate))/3600000:null;
 if(Number.isFinite(historyAge)&&historyAge>24)evidence.push('Historical evidence was more than 24 hours old at record time');
 if(p.forecastStatus&&p.forecastStatus!=='verified')evidence.push('Competition model status was '+p.forecastStatus);
 if(winProbability>=0.85)evidence.push('Very high recorded probability (overconfidence risk)');
 if(p.h2hSample!=null&&p.h2hSample>0&&p.h2hSample<3)evidence.push('Sparse head-to-head sample');
 return {
  league:p.league||null,
  model:p.model||null,
  forecastStatus:p.forecastStatus||null,
  recordedAt:p.recordedAt||null,
  kickoff:p.kickoff||null,
  home:p.home||null,away:p.away||null,
  predictedTeam:recommendation.team||null,
  probability:Math.round(winProbability*10000)/10000,
  confidenceBand:bandOf(winProbability),
  riskLevelAtRecord:recommendation.riskLevel||null,
  drawProbability:drawProbability==null?null:Math.round(drawProbability*10000)/10000,
  venueSample:sample==null?null:Math.round(sample*10)/10,
  agreementAtRecord:p.agreement?p.agreement.state:(p.consensus?p.consensus.state:null),
  actualOutcome:r.actual===0?'home':r.actual===1?'draw':'away',
  confirmed:evidence,
  hypotheses:reasons,
  scope:'Pre-kickoff recorded evidence only; hypotheses are not causal explanations'
 };
}

/** Full audit over settled predictions. */
export function failureAudit(rows,limit=50){
 const settled=rows.filter(r=>r.result&&r.result.secondary?.state!=='conflict'&&r.forecast);
 const losses=settled.filter(r=>r.result.correct===false);
 const genuine=settled.filter(r=>r.forecast.retroactive!==true);
 const genuineLosses=genuine.filter(r=>r.result.correct===false);
 const categories={};
 const byBand={},byCompetition={},byModel={},byRisk={};
 const analysed=[];
 for(const row of [...genuineLosses,...losses.filter(r=>r.forecast.retroactive===true)]){
  const entry=categoriseLoss(JSON.stringify(row.forecast),JSON.stringify(row.result));
  if(!entry)continue;
  analysed.push({...entry,retroactive:row.forecast.retroactive===true});
 }
 for(const entry of analysed){
  byBand[entry.confidenceBand]=(byBand[entry.confidenceBand]||0)+1;
  byCompetition[entry.league]=(byCompetition[entry.league]||0)+1;
  byModel[entry.model]=(byModel[entry.model]||0)+1;
  if(entry.riskLevelAtRecord)byRisk[entry.riskLevelAtRecord]=(byRisk[entry.riskLevelAtRecord]||0)+1;
  for(const reason of [...entry.confirmed,...entry.hypotheses]){
   const key=reason.split('(')[0].split(':')[0].trim();
   categories[key]=(categories[key]||0)+1;
  }
 }
 // Pre-match probability calibration by band (genuine picks only).
 const calibration=Object.fromEntries(bands.map(([id])=>{
  const picks=genuine.filter(r=>{
   const wp=r.forecast.recommendation?.winProbability;
   return Number.isFinite(wp)&&bandOf(wp)===id&&r.forecast.recommendation?.team;
  });
  const won=picks.filter(r=>r.result.correct===true).length;
  return [id,{sample:picks.length,won,lost:picks.length-won,observedAccuracy:picks.length?Math.round(won/picks.length*10000)/10000:null}];
 }));
 return {
  generatedAt:new Date().toISOString(),
  scope:'Settled predictions; genuine and retrospective losses analysed together with retroactive flagged',
  totals:{settled:settled.length,losses:losses.length,genuineSettled:genuine.length,genuineLosses:genuineLosses.length},
  categories,
  byConfidenceBand:byBand,
  byCompetition,
  byModel,
  byRiskLevelAtRecord:byRisk,
  probabilityCalibration:calibration,
  recentLosses:analysed.filter(e=>!e.retroactive).slice(0,limit),
  integrity:'Descriptive audit only: no predictions are modified, deleted or re-scored'
 };
}
