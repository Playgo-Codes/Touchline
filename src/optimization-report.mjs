// Iteration report builder (mission §13). Assembles a full optimization-cycle
// report from measured metrics + execution context. Every value is real and
// measured — no estimated progress is reported as measured performance. Used by
// the optimization loop to print/persist a checkpoint after each cycle.

import {TARGETS,meetsJointTargets} from './optimization-policy.mjs';

// Build the structured iteration report from a metrics object + context.
// metrics: {eligibleFixtures, verifiedPredictions, recommendedFixtures,
//   settledRecommendations, wonRecommendations, drawLosses, confidence95,
//   championPerformance, challengerPerformance, improvementAchieved,
//   failedExperiments[], nextOptimizationTasks[], agentExecutionStatus,
//   testResults, buildResults, ciStatus, model}
// ctx: {iteration, gitCommitSha, datasetFingerprint, modelVersion}
export function iterationReport(metrics,ctx={}){
 const m=metrics||{};
 const eligible=Number.isInteger(m.eligibleFixtures)?m.eligibleFixtures:null;
 const verified=Number.isInteger(m.verifiedPredictions)?m.verifiedPredictions:null;
 const recommended=Number.isInteger(m.recommendedFixtures)?m.recommendedFixtures:null;
 const settled=Number.isInteger(m.settledRecommendations)?m.settledRecommendations:null;
 const won=Number.isInteger(m.wonRecommendations)?m.wonRecommendations:null;
 const winRate=settled!=null&&won!=null?won/settled:null;
 const coverage=eligible!=null&&recommended!=null?recommended/eligible:null;
 const verifiedCoverage=eligible!=null&&verified!=null?verified/eligible:null;
 const joint={recommendedWinRate:winRate,recommendationCoverage:coverage,verifiedPredictionCoverage:verifiedCoverage,settledRecommendations:settled};
 const gaps={
  recommendedWinRate:winRate!=null?Math.round(Math.max(0,TARGETS.recommendedWinRate-winRate)*1e6)/1e6:null,
  recommendationCoverage:coverage!=null?Math.round(Math.max(0,TARGETS.recommendationCoverage-coverage)*1e6)/1e6:null,
  verifiedPredictionCoverage:verifiedCoverage!=null?Math.round(Math.max(0,TARGETS.verifiedPredictionCoverage-verifiedCoverage)*1e6)/1e6:null,
 };
 return {
  iteration:Number.isInteger(ctx.iteration)?ctx.iteration:null,
  gitCommitSha:ctx.gitCommitSha||null,
  datasetFingerprint:ctx.datasetFingerprint||null,
  modelVersion:ctx.modelVersion||m.model||null,
  totalEligibleFixtures:eligible,
  verifiedPredictions:verified,
  unverifiedPredictions:eligible!=null&&verified!=null?eligible-verified:null,
  recommendedFixtures:recommended,
  unrecommendedFixtures:eligible!=null&&recommended!=null?eligible-recommended:null,
  settledRecommendations:settled,
  correctRecommendations:won,
  incorrectRecommendations:settled!=null&&won!=null?settled-won:null,
  drawRelatedLosses:Number.isInteger(m.drawLosses)?m.drawLosses:null,
  recommendedWinRate:winRate,
  recommendationCoverage:coverage,
  verifiedPredictionCoverage:verifiedCoverage,
  confidence95:m.confidence95||null,
  championPerformance:m.championPerformance||null,
  challengerPerformance:m.challengerPerformance||null,
  improvementAchieved:m.improvementAchieved||null,
  meetsJointTargets:meetsJointTargets(joint),
  remainingTargetGaps:gaps,
  failedExperiments:Array.isArray(m.failedExperiments)?m.failedExperiments:[],
  nextOptimizationTasks:Array.isArray(m.nextOptimizationTasks)?m.nextOptimizationTasks:[],
  agentExecutionStatus:m.agentExecutionStatus||null,
  testResults:m.testResults||null,
  buildResults:m.buildResults||null,
  ciStatus:m.ciStatus||null,
  generatedAt:new Date().toISOString(),
 };
}

// Render the report as the §13 plain-text block (one field per line). Numbers
// are formatted to 4 decimal places where applicable; nulls render as 'n/a'.
export function renderIterationReport(report){
 const r=report||{};
 const fmt=v=>v==null?'n/a':Array.isArray(v)?v.join(', '):typeof v==='object'?JSON.stringify(v):String(v);
 const f4=v=>Number.isFinite(v)?Number(v).toFixed(4):'n/a';
 return [
  `Iteration: ${fmt(r.iteration)}`,
  `Git commit SHA: ${fmt(r.gitCommitSha)}`,
  `Dataset fingerprint: ${fmt(r.datasetFingerprint)}`,
  `Model version: ${fmt(r.modelVersion)}`,
  `Total eligible fixtures: ${fmt(r.totalEligibleFixtures)}`,
  `Verified predictions: ${fmt(r.verifiedPredictions)}`,
  `Unverified predictions: ${fmt(r.unverifiedPredictions)}`,
  `Recommended fixtures: ${fmt(r.recommendedFixtures)}`,
  `Unrecommended fixtures: ${fmt(r.unrecommendedFixtures)}`,
  `Settled recommendations: ${fmt(r.settledRecommendations)}`,
  `Correct recommendations: ${fmt(r.correctRecommendations)}`,
  `Incorrect recommendations: ${fmt(r.incorrectRecommendations)}`,
  `Draw-related losses: ${fmt(r.drawRelatedLosses)}`,
  `Recommended win rate: ${f4(r.recommendedWinRate)} (target ${TARGETS.recommendedWinRate})`,
  `Recommendation coverage: ${f4(r.recommendationCoverage)} (target ${TARGETS.recommendationCoverage})`,
  `Verified prediction coverage: ${f4(r.verifiedPredictionCoverage)} (target ${TARGETS.verifiedPredictionCoverage})`,
  `Confidence interval (95%): ${fmt(r.confidence95)}`,
  `Champion performance: ${fmt(r.championPerformance)}`,
  `Challenger performance: ${fmt(r.challengerPerformance)}`,
  `Improvement achieved: ${fmt(r.improvementAchieved)}`,
  `Meets joint 85/90/99 targets: ${fmt(r.meetsJointTargets)}`,
  `Remaining target gaps: ${fmt(r.remainingTargetGaps)}`,
  `Failed experiments: ${fmt(r.failedExperiments)}`,
  `Next optimization tasks: ${fmt(r.nextOptimizationTasks)}`,
  `Agent execution status: ${fmt(r.agentExecutionStatus)}`,
  `Test results: ${fmt(r.testResults)}`,
  `Build results: ${fmt(r.buildResults)}`,
  `CI status: ${fmt(r.ciStatus)}`,
 ].join('\n');
}
