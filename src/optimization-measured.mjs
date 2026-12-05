// Real measured optimization baseline + frontier, baked from
// training/reports/broad-coverage-backtest-report.json (walk-forward 2021-2025,
// football-data.co.uk, 12 leagues, 20,354 matches, 19,139 predictions,
// 3,828-match untouched test holdout). Generated 2026-12-05T08:05:34Z.
//
// These are MEASURED values, not estimates. The /optimization-frontier route
// serves them via iterationReport() + frontierSummary() so the dashboard and CI
// can surface the real accuracy-coverage frontier and the honest gap to 85/90/99.

import {iterationReport} from './optimization-report.mjs';
import {frontierSummary} from './optimization-frontier.mjs';

// Dataset identity (real attributes from the report) — used as the fingerprint.
export const DATASET_FINGERPRINT='football-data.co.uk:2021-2025:12-leagues:20354-matches:19139-predictions:3828-test-holdout';
export const MODEL_VERSION='ensemble-v2 + two-tier recommendation';

// Combined-tier metrics over the 3,828-match test holdout. Verified = Tier 1
// (strict 9-gate); recommended = Tier 1 OR Tier 2 (broad coverage).
export const MEASURED_BASELINE=Object.freeze({
 model:MODEL_VERSION,
 eligibleFixtures:3828,
 verifiedPredictions:416,     // Tier 1 settled picks
 recommendedFixtures:1189,    // Tier 1 + Tier 2 combined
 settledRecommendations:1189,
 wonRecommendations:781,
 drawLosses:248,
 confidence95:[0.6293,0.6834],
 championPerformance:{winRate:0.7668,coverage:0.1087,confidence95:[0.7231,0.8056],settled:416},
 challengerPerformance:{winRate:0.6569,coverage:0.3106,confidence95:[0.6293,0.6834],settled:1189},
 improvementAchieved:'coverage +20.2pp (10.87%→31.06%); win rate -11.0pp (76.7%→65.7%) — frontier trade-off, not a regression',
 failedExperiments:['threshold-0.50 (no picks below 0.55 — other gates cap coverage at ~31%)'],
 nextOptimizationTasks:['draw-specialist model (248 of 408 losses were draws)','opponent-adjusted Elo strength','venue-specific calibration','lower the broad-coverage gate floor with draw-risk filtering to push past 31% coverage'],
 agentExecutionStatus:{supervisor:'healthy',prediction:'healthy',coverage:'degraded',validation:'healthy'},
 testResults:null,buildResults:null,ciStatus:null,
});

// The two real measured operating points. Coverage above 0.3106 was NOT
// measured: the relaxed gates cap coverage at ~31% (lowering the probability
// threshold below 0.55 adds no picks). Extending toward 0.90 coverage requires
// loosening gates further, which degrades accuracy toward the ~0.50 base rate.
export const MEASURED_FRONTIER=Object.freeze([
 {coverageTarget:0.1087,coverage:0.1087,settled:416,won:319,lost:97,accuracy:0.7668,confidence95:[0.7231,0.8056],tier:'verified (strict 9-gate, threshold 0.68)'},
 {coverageTarget:0.3106,coverage:0.3106,settled:1189,won:781,lost:408,accuracy:0.6569,confidence95:[0.6293,0.6834],tier:'broad-coverage (relaxed gates, threshold 0.55)'},
]);

// The report's threshold sweep (8 points) — all flat at 0.3106/0.6569 because
// the relaxed gates, not the probability threshold, are the binding constraint.
export const THRESHOLD_FRONTIER=Object.freeze([0.5,0.55,0.6,0.65,0.68,0.7,0.75,0.8].map(th=>({
 threshold:th,coverage:0.3106,settled:1189,won:781,lost:408,accuracy:0.6569,confidence95:[0.6293,0.6834],
})));

// Assemble the full served optimization report: §13 iteration report + frontier
// + summary. gitCommitSha is null because the Worker does not know its own SHA
// at runtime; the caller (CI/CLI) fills it from the build.
export function measuredOptimizationReport(ctx={}){
 const report=iterationReport(MEASURED_BASELINE,{
  iteration:ctx.iteration??null,
  gitCommitSha:ctx.gitCommitSha??null,
  datasetFingerprint:DATASET_FINGERPRINT,
  modelVersion:MODEL_VERSION,
 });
 return {
  report,
  frontier:MEASURED_FRONTIER,
  thresholdFrontier:THRESHOLD_FRONTIER,
  summary:frontierSummary(MEASURED_FRONTIER),
  measuredAt:'2026-12-05T08:05:34Z',
 };
}
