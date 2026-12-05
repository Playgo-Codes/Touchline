// Served optimization baseline — 100% derived from the measured artifact.
//
// Every number on the /optimization-frontier route comes from
// src/optimization-artifact.mjs, a machine-generated snapshot of
// training/reports/broad-coverage-backtest-report.json produced by
// training/backtest-broad-coverage.mjs (walk-forward 2021-2025,
// football-data.co.uk, 12 leagues). Nothing in this module is typed by hand:
// if the artifact changes, the served numbers change with it, and the
// optimization-artifact integrity test fails if the snapshot no longer
// matches the report file on disk (sha256).
//
// No fabricated health: agentExecutionStatus is null here — live agent
// receipts are served by /optimization-health from actual agent runs, never
// invented in a report. The threshold frontier is recomputed point by point
// in the backtest (each sweep value replaces BOTH the global and the
// per-competition thresholds), so the served frontier genuinely varies.

import {ARTIFACT_SHA256,OPTIMIZATION_ARTIFACT as A} from './optimization-artifact.mjs';
import {iterationReport} from './optimization-report.mjs';
import {frontierSummary} from './optimization-frontier.mjs';

export const ARTIFACT_PATH='training/reports/broad-coverage-backtest-report.json';
export const DATASET_FINGERPRINT=[A.dataSources?.[0]??'unknown',A.seasons?.join('-')??'unknown',(A.leagues?.length??0)+'-leagues',(A.totalMatches??0)+'-matches',(A.predictions??0)+'-predictions',(A.verifiedPredictionCoverage?.eligibleFixtures??0)+'-eligible-test-fixtures'].join(':');
export const MODEL_VERSION=A.model;
export const MEASURED_AT=A.generatedAt;
export const ARTIFACT_SHA=ARTIFACT_SHA256;

const tier1=A.tier1_verified??{},tier2=A.tier2_broad_coverage??{},combined=A.combined??{},vc=A.verifiedPredictionCoverage??{};
const pp=(from,to)=>Math.round((to-from)*10000)/100+'pp';

// Metrics assembled from the artifact (mission §6 definitions):
//  - eligibleFixtures: every test-window match, forecast or not
//  - verifiedPredictions: forecasts passing the production verification gates
//  - recommendedFixtures/settled: Tier 1 OR Tier 2 picks
export const MEASURED_BASELINE=Object.freeze({
 model:MODEL_VERSION,
 eligibleFixtures:vc.eligibleFixtures??null,
 verifiedPredictions:vc.verifiedPredictions??null,
 recommendedFixtures:combined.settled??null,
 settledRecommendations:combined.settled??null,
 wonRecommendations:combined.won??null,
 drawLosses:combined.drawLosses??null,
 confidence95:combined.confidence95??null,
 championPerformance:Object.freeze({winRate:tier1.accuracy??null,coverage:tier1.coverage??null,confidence95:tier1.confidence95??null,settled:tier1.settled??null,scope:tier1.scope??null}),
 challengerPerformance:Object.freeze({winRate:tier2.accuracy??null,coverage:tier2.coverage??null,confidence95:tier2.confidence95??null,settled:tier2.settled??null,scope:tier2.scope??null}),
 improvementAchieved:Number.isFinite(tier1.coverage)&&Number.isFinite(tier2.coverage)&&Number.isFinite(tier1.accuracy)&&Number.isFinite(tier2.accuracy)
  ?'coverage '+pp(tier1.coverage,tier2.coverage)+' ('+tier1.coverage+'→'+tier2.coverage+'); win rate '+pp(tier1.accuracy,tier2.accuracy)+' ('+tier1.accuracy+'→'+tier2.accuracy+') — frontier trade-off, not a regression'
  :null,
 failedExperiments:A.failedExperiments??[],
 nextOptimizationTasks:[
  'draw-specialist: '+(combined.drawLosses??'n/a')+' of '+(combined.lost??'n/a')+' combined losses were draws',
  'verified-prediction coverage gap: '+(vc.uncoveredReasons?Object.entries(vc.uncoveredReasons).map(([k,v])=>k+'×'+v).join(', '):'n/a')+' uncovered test fixtures (target 0.99, measured '+vc.verificationCoverage+')',
  'frontier: best measured sweep accuracy '+(A.accuracyCoverageFrontier??[]).reduce((best,p)=>p.accuracy!=null&&(best==null||p.accuracy>best)?p.accuracy:best,null)+' — the 85/90/99 joint target is not reached; extend gate research, do not lower thresholds post hoc'
 ],
 agentExecutionStatus:null, // never fabricated — see /optimization-health for live agent receipts
 testResults:null,buildResults:null,ciStatus:null
});

// The measured operating points, straight from the artifact.
export const MEASURED_FRONTIER=Object.freeze((A.accuracyCoverageFrontier??[]).map(p=>({
 coverageTarget:p.coverage,coverage:p.coverage,settled:p.settled,won:p.won,lost:p.lost,accuracy:p.accuracy,confidence95:p.confidence95,
 tier:'broad-coverage (effective threshold '+p.threshold+') — recommendations recomputed at this threshold'
})));

// The threshold sweep, recomputed point by point in the backtest (mission §7:
// every threshold evaluation recomputes recommendations with the actual
// effective threshold). Served verbatim from the artifact.
export const THRESHOLD_FRONTIER=Object.freeze((A.accuracyCoverageFrontier??[]).map(p=>({
 threshold:p.threshold,coverage:p.coverage,settled:p.settled,won:p.won,lost:p.lost,accuracy:p.accuracy,confidence95:p.confidence95
})));

export function measuredOptimizationReport(ctx={}){
 const report=iterationReport(MEASURED_BASELINE,{
  iteration:Number.isInteger(ctx.iteration)?ctx.iteration:null,
  gitCommitSha:ctx.gitCommitSha??null,
  datasetFingerprint:DATASET_FINGERPRINT,
  modelVersion:MODEL_VERSION,
 });
 return {
  report,
  frontier:MEASURED_FRONTIER,
  thresholdFrontier:THRESHOLD_FRONTIER,
  summary:frontierSummary(MEASURED_FRONTIER),
  verifiedPredictionCoverage:vc,
  population:A.population??null,
  byCompetition:A.byCompetition??null,
  eligiblePopulation:A.eligiblePopulation??null,
  engineProvenance:A.engineProvenance??null,
  thresholdSweep:A.thresholdSweep??null,
  artifact:{sha256:ARTIFACT_SHA256,path:ARTIFACT_PATH,generatedAt:A.generatedAt,sourcedFrom:'training/backtest-broad-coverage.mjs (machine-generated snapshot; hand edits are caught by the integrity test)'},
  buildFingerprints:{runtimeSourceFingerprint:ctx.runtimeSourceFingerprint??null,modelCompatibilityFingerprint:ctx.modelCompatibilityFingerprint??null},
  measuredAt:A.generatedAt,
 };
}
