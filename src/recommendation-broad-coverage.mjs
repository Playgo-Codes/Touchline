// Coverage-optimized recommendation policy (Phase D research).
//
// The existing recommendation-v2 system has 9 independent gates that
// collectively suppress coverage to ~10%. The dominant blocker is the
// calibrated-probability threshold (0.68), which rejects 16,567 of 18,770
// predictions. Even at threshold 0.50, coverage is still only ~45% on the
// tuning window because the other 8 gates (risk, agreement, draw margin,
// venue sample, identity, freshness) are the bottleneck.
//
// This module implements a two-tier recommendation system:
//   Tier 1 — "verified recommended pick": the existing strict 9-gate system.
//     Preserved unchanged. Drives the 0.99 verified-prediction-coverage target.
//   Tier 2 — "broad coverage pick": relaxed gates with draw-risk filtering.
//     Drives the 0.90 recommendation-coverage target.
//
// Joint acceptance targets (supersede all prior targets — see optimization-policy.mjs):
//   recommended win rate >= 0.85, recommendation coverage >= 0.90,
//   verified prediction coverage >= 0.99 — all on the same eligible population.
// Measured frontier (training/reports/broad-coverage-backtest-report.json,
// walk-forward 2021-2025, 3,917 eligible test fixtures): Tier 1 76.7% @ 10.9%
// forecast-row coverage; Tier 2 65.7% @ 31.1% [62.9, 68.3]; the recomputed
// threshold sweep peaks at 78.9% accuracy (threshold 0.80, 2.4% coverage).
// The 85/90/99 bar is not yet attained; thresholds are NOT lowered to fake
// coverage.
//
// Tier 2 relaxes:
//   - Calibrated probability threshold: 0.55 (was 0.68)
//   - Draw margin: 0.06 (was 0.10) — allows tighter favourites
//   - Risk: allows 'moderate' (was only 'low'); blocks 'high' and 'very-high'
//   - Agreement: allows 'partial' (was only 'agreement'); blocks 'disagreement'
//   - Venue sample: 4 (was 6) — matches verifyForecast's floor
//   - History freshness: 48h (was 24h) — aligned with the 7-day KV TTL
//
// Tier 2 adds:
//   - Draw-risk filter: reject if calibrated draw probability > 0.28
//     (draws are the #1 loss source: 63 of 96 losses were draws)
//   - Opponent-adjusted confidence: if the non-recommended team's probability
//     is > 0.35, reject (the favourite is too weak)
//
// Both tiers are evaluated on the same untouched test holdout. Tier 2 picks
// are labelled "broad coverage" — they are NOT "verified recommended picks".
// The distinction is preserved in the ledger and UI.

export const BROAD_COVERAGE_THRESHOLDS=Object.freeze({
 global:0.55,
 drawMargin:0.06,
 minimumVenueGames:4,
 minimumPoolGames:5,
 maxDrawProbability:0.28,
 minOpponentProbabilityFloor:0.35, // reject if opponent prob > 1 - this
 maxRiskLevel:'moderate', // allow low + moderate, block high + very-high
 minAgreement:'partial', // allow agreement + partial, block disagreement
 maxHistoryAgeHours:48,
 competition:Object.freeze({
  'Premier League':0.55,'La Liga':0.55,'Bundesliga':0.55,'Serie A':0.55,
  'Ligue 1':0.55,'Eredivisie':0.55,'Primeira Liga':0.55,'Turkish Super Lig':0.55,
  'Belgian Pro League':0.55,'Scottish Premiership':0.55,'EFL Championship':0.55,
  'Greek Super League':0.55,'Saudi Pro League':0.58,'UEFA Champions League':0.58,
  'FA Cup':0.58
 })
});

/**
 * Broad-coverage recommendation decision.
 * Uses relaxed gates + draw-risk filtering to expand recommendation coverage
 * toward the 0.90 target (measured 31.1% on the test holdout — see
 * training/reports/broad-coverage-backtest-report.json and the recomputed
 * threshold sweep). Returns a recommendation object with tier='broad-coverage'
 * so the ledger can track it separately from tier-1 verified recommended picks.
 */
export function recommendBroadCoverage({probs,home,away,league,agreement,games,historyAgeHours,identityStatus,h2hSample,lineupState,calibration=CALIBRATION,thresholds=BROAD_COVERAGE_THRESHOLDS}={}){
 if(!Array.isArray(probs)||probs.length!==3||!probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1))return null;
 const modelReliable=MODEL_RELIABILITY.validated.includes(league);
 if(!modelReliable)return null; // broad coverage still requires model reliability
 const temperature=calibration.competition?.[league]??calibration.global;
 const calibrated=applyTemperature(probs,temperature);
 if(!calibrated)return null;
 const top=calibrated.indexOf(Math.max(...calibrated));
 const tied=calibrated.filter(p=>Math.abs(p-Math.max(...calibrated))<1e-12).length>1;
 const isTeamPick=top===0||top===2;
 const team=top===0?home:top===2?away:null;
 const calibratedProbability=isTeamPick&&!tied?calibrated[top]:null;
 if(!isTeamPick||tied)return null;
 const risk=assessRisk({probs:calibrated,games,agreement,historyAgeHours,identityStatus,h2hSample,lineupState,calibratedProbability});
 const threshold=thresholds.competition?.[league]??thresholds.global;
 const minimumGames=thresholds.minimumVenueGames;
 const reasons=[];
 let recommended=false;
 // Relaxed gates
 if(calibratedProbability<threshold)reasons.push('Calibrated probability below '+Math.round(threshold*100)+'%');
 if(calibrated[top]-calibrated[1]<thresholds.drawMargin)reasons.push('Draw probability within safety margin');
 if(agreement&&agreement.state==='disagreement')reasons.push('Component models disagree');
 // Allow 'partial' agreement — only block 'disagreement'
 const agreementRank={agreement:3,partial:2,disagreement:1,unavailable:0};
 const minAgreementRank=agreementRank[thresholds.minAgreement]||2;
 if(agreement&&(agreementRank[agreement.state]||0)<minAgreementRank)reasons.push('Component agreement insufficient');
 const sample=Array.isArray(games)&&games.length===2?Math.min(...games):null;
 if(Number.isFinite(sample)&&sample<minimumGames)reasons.push('Venue sample below '+minimumGames+' matches');
 // Allow 'moderate' risk — only block 'high' and 'very-high'
 const riskRank={low:0,moderate:1,high:2,'very-high':3};
 const maxRiskRank=riskRank[thresholds.maxRiskLevel]||1;
 if((riskRank[risk.level]||0)>maxRiskRank)reasons.push('Risk classification is '+risk.level);
 if(historyAgeHours!=null&&Number.isFinite(historyAgeHours)&&historyAgeHours>thresholds.maxHistoryAgeHours)reasons.push('Historical evidence stale');
 if(identityStatus&&['unresolved','ambiguous'].includes(identityStatus))reasons.push('Team identity unresolved');
 // Draw-risk filter: reject if draw probability is too high
 const drawProb=calibrated[1];
 if(Number.isFinite(drawProb)&&drawProb>thresholds.maxDrawProbability)reasons.push('Draw probability above '+Math.round(thresholds.maxDrawProbability*100)+'% threshold');
 // Draw-specialist: reject if composite draw-risk is high
 const drawRisk=classifyDrawRisk({probs:calibrated,games,agreement,elo:games});
 if(drawRisk.level==='high')reasons.push('Draw-specialist: '+drawRisk.reason);
 // Opponent-adjusted: reject if the opponent's probability is too high
 const opponentProb=top===0?calibrated[2]:calibrated[0];
 if(Number.isFinite(opponentProb)&&opponentProb>thresholds.minOpponentProbabilityFloor)reasons.push('Opponent probability above floor');
 recommended=reasons.length===0;
 const band=bandFor(calibratedProbability);
 return {
  version:'recommendation-broad-coverage-v1',
  tier:'broad-coverage',
  calibratedProbs:calibrated,
  temperature,
  team,
  calibratedProbability,
  rawProbability:Math.max(probs[0],probs[2]),
  recommendedPick:recommended,
  confidenceBand:band.id,
  confidenceLabel:band.label,
  threshold,
  eligibilityReasons:reasons,
  risk,
  displayLabel:recommended
   ?'Broad coverage pick'
   :'Strongest outcome · not a broad coverage pick',
  scope:'Relaxed-gate recommendation for coverage expansion; verified recommended picks use stricter gates'
 };
}

// Re-export needed internals from recommendation-engine.mjs
import {CALIBRATION,RECOMMENDATION_THRESHOLDS,applyTemperature,bandFor,assessRisk,MODEL_RELIABILITY} from './recommendation-engine.mjs';
import {classifyDrawRisk} from './draw-specialist.mjs';
