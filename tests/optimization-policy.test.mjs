import test from 'node:test';
import assert from 'node:assert/strict';
import {optimizationDecision,researchQueue,meetsJointTargets,TARGETS} from '../src/optimization-policy.mjs';
// 85/90/99 joint targets (mission §3 example): 1000 eligible, 990 verified,
// 900 recommended, 765 correct => 85% win rate @ 90% coverage, 99% verified.
const good={model:'ensemble-shadow-v1',paired:2000,relativeLogLossGain:.03,brierImprovement:.01,pairedLogLossGainLower95:.001,competitionValidated:true,futureHoldoutValidated:true,settledRecommendations:900,eligibleFixtures:1000,wonRecommendations:765,verifiedPredictions:990};
test('joint targets are 85/90/99 with a 500-settled minimum',()=>{
 assert.equal(TARGETS.recommendedWinRate,0.85);
 assert.equal(TARGETS.recommendationCoverage,0.90);
 assert.equal(TARGETS.verifiedPredictionCoverage,0.99);
 assert.equal(TARGETS.minimumSettled,500);
});
test('qualified candidate meets all three targets and requires manual review',()=>{
 const r=optimizationDecision(good);
 assert.equal(r.state,'manual-review');
 assert.equal(r.automaticPromotion,false);
 assert.equal(r.meetsJointTargets,true);
 assert.equal(r.accuracy,0.85);
 assert.equal(r.coverage,0.90);
 assert.equal(r.verifiedCoverage,0.99);
});
test('meetsJointTargets is true only when all three hold together',()=>{
 assert.equal(meetsJointTargets({recommendedWinRate:0.85,recommendationCoverage:0.90,verifiedPredictionCoverage:0.99,settledRecommendations:500}),true);
 assert.equal(meetsJointTargets({recommendedWinRate:0.90,recommendationCoverage:0.90,verifiedPredictionCoverage:0.98,settledRecommendations:500}),false); // verified < 0.99
 assert.equal(meetsJointTargets({recommendedWinRate:0.84,recommendationCoverage:0.95,verifiedPredictionCoverage:0.99,settledRecommendations:500}),false); // win rate < 0.85
 assert.equal(meetsJointTargets({recommendedWinRate:0.85,recommendationCoverage:0.89,verifiedPredictionCoverage:0.99,settledRecommendations:500}),false); // coverage < 0.90
 assert.equal(meetsJointTargets({recommendedWinRate:0.85,recommendationCoverage:0.90,verifiedPredictionCoverage:0.99,settledRecommendations:499}),false); // sample < 500
});
test('rejects insufficient win rate, coverage, verified coverage, sample and future validation',()=>{
 for(const patch of [{wonRecommendations:764},{eligibleFixtures:1001},{settledRecommendations:899},{verifiedPredictions:989},{futureHoldoutValidated:false},{paired:999}])
  assert.equal(optimizationDecision({...good,...patch}).state,'retain-champion');
});
test('invalid counts fail closed',()=>{
 for(const patch of [{wonRecommendations:901},{eligibleFixtures:0},{settledRecommendations:1001},{wonRecommendations:NaN}])
  assert.equal(optimizationDecision({...good,...patch}).state,'retain-champion');
});
test('queue classifies competition research priorities',()=>{const rows=[{league:'A',sample:99},{league:'B',sample:100,gap:-.11},{league:'C',sample:100,candidates:['challenger']},{league:'D',sample:100}];assert.deepEqual(researchQueue(rows).map(r=>r.task),['collect-evidence','calibration-review','paired-candidate-review','monitor']);});
