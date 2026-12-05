import {test} from 'node:test';
import assert from 'node:assert/strict';
import {iterationReport,renderIterationReport} from '../src/optimization-report.mjs';

// REAL measured baseline from training/reports/broad-coverage-backtest-report.json
// (combined tier, 3,828-match test holdout): 416 verified, 1189 recommended,
// 781 won, 248 draw losses. 85/90/99 is NOT met — the report must say so.
const baseline={
 model:'ensemble-v2 + two-tier recommendation',
 eligibleFixtures:3828, verifiedPredictions:416, recommendedFixtures:1189,
 settledRecommendations:1189, wonRecommendations:781, drawLosses:248,
 confidence95:[0.6293,0.6834],
 championPerformance:{winRate:0.7668,coverage:0.1087},
 challengerPerformance:{winRate:0.6569,coverage:0.3106},
 improvementAchieved:'coverage +20pp, win rate -11pp (frontier trade-off)',
 failedExperiments:['threshold-0.50-no-draw-filter (coverage 45%, win rate 58%)'],
 nextOptimizationTasks:['draw-specialist model', 'opponent-adjusted Elo', 'venue-specific calibration'],
 agentExecutionStatus:{supervisor:'healthy',prediction:'healthy',coverage:'degraded'},
 testResults:'462/462 pass', buildResults:'dist/server/index.js built', ciStatus:'verify success',
};

test('iterationReport computes derived counts and rates from real measured inputs',()=>{
 const r=iterationReport(baseline,{iteration:1,gitCommitSha:'9e2baa4',datasetFingerprint:'sha256:broad-coverage-2021-2025',modelVersion:'ensemble-v2+two-tier'});
 assert.equal(r.totalEligibleFixtures,3828);
 assert.equal(r.verifiedPredictions,416);
 assert.equal(r.unverifiedPredictions,3828-416);
 assert.equal(r.recommendedFixtures,1189);
 assert.equal(r.unrecommendedFixtures,3828-1189);
 assert.equal(r.settledRecommendations,1189);
 assert.equal(r.correctRecommendations,781);
 assert.equal(r.incorrectRecommendations,1189-781);
 assert.equal(r.drawRelatedLosses,248);
 assert.equal(r.recommendedWinRate,781/1189);
 assert.equal(r.recommendationCoverage,1189/3828);
 assert.equal(r.verifiedPredictionCoverage,416/3828);
});
test('iterationReport reports the joint 85/90/99 target is NOT met on the baseline',()=>{
 const r=iterationReport(baseline,{iteration:1});
 assert.equal(r.meetsJointTargets,false);
 // All three gaps are positive (targets unmet).
 assert.ok(r.remainingTargetGaps.recommendedWinRate>0);
 assert.ok(r.remainingTargetGaps.recommendationCoverage>0);
 assert.ok(r.remainingTargetGaps.verifiedPredictionCoverage>0);
 // Honest gaps: win rate ~0.1931, coverage ~0.5894, verified ~0.8813.
 assert.ok(Math.abs(r.remainingTargetGaps.recommendedWinRate-(0.85-781/1189))<1e-6);
 assert.ok(Math.abs(r.remainingTargetGaps.recommendationCoverage-(0.90-1189/3828))<1e-6);
 assert.ok(Math.abs(r.remainingTargetGaps.verifiedPredictionCoverage-(0.99-416/3828))<1e-6);
});
test('iterationReport carries context + experiment metadata',()=>{
 const r=iterationReport(baseline,{iteration:7,gitCommitSha:'abc123',datasetFingerprint:'fp',modelVersion:'v3'});
 assert.equal(r.iteration,7);
 assert.equal(r.gitCommitSha,'abc123');
 assert.equal(r.datasetFingerprint,'fp');
 assert.equal(r.modelVersion,'v3');
 assert.equal(r.failedExperiments.length,1);
 assert.equal(r.nextOptimizationTasks.length,3);
 assert.equal(r.agentExecutionStatus.coverage,'degraded');
});
test('iterationReport reports targets met when 85/90/99 holds together',()=>{
 const r=iterationReport({eligibleFixtures:1000,verifiedPredictions:990,recommendedFixtures:900,settledRecommendations:900,wonRecommendations:765,drawLosses:0},{iteration:2});
 assert.equal(r.meetsJointTargets,true);
 assert.equal(r.recommendedWinRate,0.85);
 assert.equal(r.recommendationCoverage,0.9);
 assert.equal(r.verifiedPredictionCoverage,0.99);
 assert.equal(r.remainingTargetGaps.recommendedWinRate,0);
});
test('renderIterationReport produces the §13 plain-text block with every field',()=>{
 const r=iterationReport(baseline,{iteration:1,gitCommitSha:'9e2baa4',datasetFingerprint:'fp',modelVersion:'ensemble-v2+two-tier'});
 const txt=renderIterationReport(r);
 assert.match(txt,/Iteration: 1/);
 assert.match(txt,/Git commit SHA: 9e2baa4/);
 assert.match(txt,/Total eligible fixtures: 3828/);
 assert.match(txt,/Recommended win rate:/);
 assert.match(txt,/target 0.85/);
 assert.match(txt,/Meets joint 85\/90\/99 targets: false/);
 assert.match(txt,/Remaining target gaps:/);
 assert.match(txt,/CI status:/);
});
