import test from 'node:test';
import assert from 'node:assert/strict';
import {optimizationDecision,researchQueue} from '../src/optimization-policy.mjs';
const good={model:'ensemble-shadow-v1',paired:2000,relativeLogLossGain:.03,brierImprovement:.01,pairedLogLossGainLower95:.001,competitionValidated:true,futureHoldoutValidated:true,settledRecommendations:500,eligibleFixtures:2500,wonRecommendations:375};
test('qualified candidate requires manual review',()=>{const r=optimizationDecision(good);assert.equal(r.state,'manual-review');assert.equal(r.automaticPromotion,false);});
test('rejects insufficient accuracy, coverage, sample and future validation',()=>{for(const patch of [{wonRecommendations:374},{eligibleFixtures:2501},{settledRecommendations:499},{futureHoldoutValidated:false},{paired:999}])assert.equal(optimizationDecision({...good,...patch}).state,'retain-champion');});
test('invalid counts fail closed',()=>{for(const patch of [{wonRecommendations:501},{eligibleFixtures:0},{settledRecommendations:2501},{wonRecommendations:NaN}])assert.equal(optimizationDecision({...good,...patch}).state,'retain-champion');});
test('queue classifies competition research priorities',()=>{const rows=[{league:'A',sample:99},{league:'B',sample:100,gap:-.11},{league:'C',sample:100,candidates:['challenger']},{league:'D',sample:100}];assert.deepEqual(researchQueue(rows).map(r=>r.task),['collect-evidence','calibration-review','paired-candidate-review','monitor']);});
