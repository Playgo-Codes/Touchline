import {test} from 'node:test';
import assert from 'node:assert/strict';
import {COVERAGE_BLOCKERS,BLOCKER_OWNER,classifyFixtureBlocker,correctiveTask,coverageRecoveryPlan} from '../src/recommendation-coverage-agent.mjs';

const fx=(o={})=>({id:'f1',league:'Premier League',...o});

test('classifyFixtureBlocker returns the structural/data blocker first',()=>{
 assert.equal(classifyFixtureBlocker(fx({unsupportedCompetition:true,drawProbability:0.4})),COVERAGE_BLOCKERS.UNSUPPORTED_COMPETITION);
 assert.equal(classifyFixtureBlocker(fx({providerFailure:true})),COVERAGE_BLOCKERS.PROVIDER_FAILURE);
 assert.equal(classifyFixtureBlocker(fx({identityStatus:'unresolved'})),COVERAGE_BLOCKERS.UNRESOLVED_IDENTITY);
 assert.equal(classifyFixtureBlocker(fx({historyAgeHours:72})),COVERAGE_BLOCKERS.STALE_EVIDENCE);
 assert.equal(classifyFixtureBlocker(fx({historySample:3})),COVERAGE_BLOCKERS.MISSING_HISTORY);
 assert.equal(classifyFixtureBlocker(fx({venueSample:2})),COVERAGE_BLOCKERS.INSUFFICIENT_VENUE);
 assert.equal(classifyFixtureBlocker(fx({teamInfoMissing:true})),COVERAGE_BLOCKERS.MISSING_TEAM_INFO);
 assert.equal(classifyFixtureBlocker(fx({playerInfoMissing:true})),COVERAGE_BLOCKERS.MISSING_PLAYER_INFO);
 assert.equal(classifyFixtureBlocker(fx({competitionHistoryMissing:true})),COVERAGE_BLOCKERS.MISSING_COMPETITION_HISTORY);
 assert.equal(classifyFixtureBlocker(fx({competitionModelAvailable:false})),COVERAGE_BLOCKERS.COMPETITION_MODEL);
 assert.equal(classifyFixtureBlocker(fx({modelAgreement:'disagreement'})),COVERAGE_BLOCKERS.MODEL_DISAGREEMENT);
 assert.equal(classifyFixtureBlocker(fx({uncertainty:0.30})),COVERAGE_BLOCKERS.HIGH_UNCERTAINTY);
 assert.equal(classifyFixtureBlocker(fx({calibrationError:0.08})),COVERAGE_BLOCKERS.CALIBRATION_GAP);
 assert.equal(classifyFixtureBlocker(fx({drawProbability:0.35})),COVERAGE_BLOCKERS.EXCESSIVE_DRAW_RISK);
});
test('classifyFixtureBlocker returns null when no blocker signal is present',()=>{
 assert.equal(classifyFixtureBlocker(fx()),null);
 assert.equal(classifyFixtureBlocker(null),null);
});
test('every blocker maps to a registered agent owner',()=>{
 for(const id of Object.values(COVERAGE_BLOCKERS)){
  assert.ok(BLOCKER_OWNER[id],`owner missing for ${id}`);
  assert.equal(typeof BLOCKER_OWNER[id],'string');
 }
});
test('correctiveTask carries blocker, owner, action and fixture identity',()=>{
 const t=correctiveTask(COVERAGE_BLOCKERS.MISSING_HISTORY,fx({id:'x99',league:'La Liga'}));
 assert.equal(t.blocker,COVERAGE_BLOCKERS.MISSING_HISTORY);
 assert.equal(t.owner,'archive');
 assert.equal(t.fixtureId,'x99');
 assert.equal(t.league,'La Liga');
 assert.equal(t.automatic,false);
 assert.ok(t.action.length>0);
});
test('coverageRecoveryPlan aggregates blockers, emits tasks and never lowers gates',()=>{
 const plan=coverageRecoveryPlan([
  fx({id:'a',historySample:3}),
  fx({id:'b',historySample:2}),
  fx({id:'c',drawProbability:0.4}),
  fx({id:'d',identityStatus:'unresolved'}),
  fx({id:'e'}), // unclassified
 ]);
 assert.equal(plan.total,5);
 assert.equal(plan.classified,4);
 assert.equal(plan.unclassified,1);
 // Missing-history is the dominant blocker (2 fixtures).
 assert.equal(plan.blockerCounts[0].blocker,COVERAGE_BLOCKERS.MISSING_HISTORY);
 assert.equal(plan.blockerCounts[0].count,2);
 assert.equal(plan.blockerCounts[0].owner,'archive');
 assert.equal(plan.tasks.length,4);
 assert.match(plan.note,/never by lowering confidence thresholds/);
});
