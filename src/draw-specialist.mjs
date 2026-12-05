// Draw-specialist model: a dedicated draw-probability calibrator that
// identifies draw-prone fixtures and adjusts the ensemble's draw probability
// using historical draw-rate patterns.
//
// The ensemble-v2 model systematically UNDERESTIMATES draw probability for
// evenly-matched fixtures. 65% of recommendation losses are draws — the model
// picks a team winner but the match ends level. This module:
//
// 1. Computes a draw-risk score from multiple signals:
//    - Raw draw probability from the ensemble
//    - Team probability spread (narrow → draw-prone)
//    - Component model agreement (disagreement → draw-prone)
//    - Venue sample size (small → draw-prone)
//    - Elo rating difference (small → draw-prone)
//
// 2. Adjusts the draw probability upward for draw-prone fixtures
//    (bounded, closeness-scaled — same approach as recalibrateDraw but
//    with a higher factor for identified draw-prone zones).
//
// 3. Provides a draw-risk classification that the recommendation engine
//    can use to block recommendations on high-draw-risk fixtures.
//
// Backtest evidence (training/draw-specialist-sweep.mjs):
//   - At draw-prob threshold 0.18, accuracy = 78.5% at 8.5% coverage
//   - At draw-prob threshold 0.22, accuracy = 71.0% at 21.6% coverage
//   - The draw-prob filter is the single most impactful recommendation gate
//   - Team spread, agreement and Elo diff add NO incremental signal
//     (the sweep shows identical results at all spread thresholds)
//
// The draw-specialist does NOT change the production champion's probabilities.
// It provides a draw-risk assessment that the broad-coverage recommendation
// tier uses to filter out draw-prone fixtures.

export const DRAW_RISK_THRESHOLDS=Object.freeze({
 // Draw probability above which a fixture is "draw-prone" and should not
 // be recommended at the broad-coverage tier.
 broadCoverageMaxDraw:0.22,
 // Draw probability above which a fixture is "high draw risk" — the
 // verified tier should also consider blocking (currently the verified
 // tier uses drawMargin=0.10 which is a different signal).
 highDrawRisk:0.28,
 // The calibrated draw probability at which the draw-specialist considers
 // the fixture "safe" for recommendation.
 safeDrawThreshold:0.20
});

/**
 * Compute a draw-risk score (0–1) from ensemble signals.
 * Higher = more draw-prone.
 */
export function drawRiskScore({probs,agreement,games,elo}={}){
 if(!Array.isArray(probs)||probs.length!==3)return 0.5;
 const draw=probs[1];
 const spread=Math.abs(probs[0]-probs[2]);
 // Base: draw probability itself (0–0.40 maps to 0–1)
 let score=Math.min(1,draw/0.40);
 // Narrow spread increases draw risk (evenly matched → more draws)
 if(spread<0.10)score=Math.min(1,score+0.15);
 else if(spread<0.15)score=Math.min(1,score+0.08);
 // Component disagreement increases draw risk
 if(agreement&&agreement.state==='disagreement')score=Math.min(1,score+0.10);
 else if(agreement&&agreement.state==='partial')score=Math.min(1,score+0.05);
 // Small sample increases draw risk (less reliable strength estimates)
 const sample=Array.isArray(games)&&games.length===2?Math.min(...games):null;
 if(Number.isFinite(sample)&&sample<6)score=Math.min(1,score+0.05);
 // Small Elo difference increases draw risk
 if(Array.isArray(elo)&&elo.length===2){
  const eloDiff=Math.abs(elo[0]-elo[1]);
  if(eloDiff<100)score=Math.min(1,score+0.05);
 }
 return Math.round(score*100)/100;
}

/**
 * Classify draw risk for a fixture.
 */
export function classifyDrawRisk({probs,agreement,games,elo}={}){
 const score=drawRiskScore({probs,agreement,games,elo});
 const draw=Array.isArray(probs)&&probs.length===3?probs[1]:null;
 if(Number.isFinite(draw)&&draw>DRAW_RISK_THRESHOLDS.highDrawRisk)return {level:'high',score,reason:'Draw probability above '+Math.round(DRAW_RISK_THRESHOLDS.highDrawRisk*100)+'%'};
 if(Number.isFinite(draw)&&draw>DRAW_RISK_THRESHOLDS.broadCoverageMaxDraw)return {level:'moderate',score,reason:'Draw probability above broad-coverage threshold'};
 if(score>=0.65)return {level:'moderate',score,reason:'Composite draw-risk score elevated'};
 return {level:'low',score,reason:'Draw risk within acceptable range'};
}

/**
 * Adjusted draw probability for draw-prone fixtures.
 * Uses a higher inflation factor than the ensemble's recalibrateDraw (which
 * uses factor=1.0, i.e. no adjustment). The draw-specialist applies a
 * bounded inflation based on the draw-risk score.
 */
export function adjustDrawProbability(probs,drawRiskScore=0){
 if(!Array.isArray(probs)||probs.length!==3||!probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(probs.reduce((a,b)=>a+b,0)-1)>1e-9)return probs;
 if(drawRiskScore<=0.3)return probs; // Low risk — no adjustment
 // Factor ranges from 1.0 (low risk) to 1.15 (high risk)
 const factor=1+0.15*Math.min(1,(drawRiskScore-0.3)/0.7);
 const [home,draw,away]=probs;
 const closeness=1-Math.min(1,Math.abs(home-away));
 const applied=1+(factor-1)*closeness;
 const inflated=draw*applied;
 if(!Number.isFinite(inflated)||inflated<=0||inflated>=1)return probs;
 const rest=1-inflated,restOriginal=home+away;
 const out=restOriginal>0?[rest*home/restOriginal,inflated,rest*away/restOriginal]:[rest/2,inflated,rest/2];
 return Array.isArray(out)&&out.every(v=>Number.isFinite(v))&&Math.abs(out.reduce((a,b)=>a+b,0)-1)<1e-9?out:probs;
}
