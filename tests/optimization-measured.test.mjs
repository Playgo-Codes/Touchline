import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {ARTIFACT_SHA256,OPTIMIZATION_ARTIFACT} from '../src/optimization-artifact.mjs';
import {MEASURED_BASELINE,MEASURED_FRONTIER,THRESHOLD_FRONTIER,DATASET_FINGERPRINT,MODEL_VERSION,measuredOptimizationReport} from '../src/optimization-measured.mjs';
import {frontierSummary} from '../src/optimization-frontier.mjs';
import {TARGETS} from '../src/optimization-policy.mjs';

const reportPath=new URL('../training/reports/broad-coverage-backtest-report.json',import.meta.url);
const reportBytes=readFileSync(reportPath);
const reportJson=JSON.parse(reportBytes.toString('utf8'));

test('the served artifact is byte-identical to the measured report (sha256)',()=>{
 assert.equal(createHash('sha256').update(reportBytes).digest('hex'),ARTIFACT_SHA256);
 assert.deepEqual(OPTIMIZATION_ARTIFACT,reportJson);
});

test('no hardcoded or fabricated values are served',()=>{
 // Every served metric traces back to the artifact fields, not literals.
 assert.equal(MEASURED_BASELINE.eligibleFixtures,reportJson.verifiedPredictionCoverage.eligibleFixtures);
 assert.equal(MEASURED_BASELINE.verifiedPredictions,reportJson.verifiedPredictionCoverage.verifiedPredictions);
 assert.equal(MEASURED_BASELINE.settledRecommendations,reportJson.combined.settled);
 assert.equal(MEASURED_BASELINE.wonRecommendations,reportJson.combined.won);
 assert.equal(MEASURED_BASELINE.championPerformance.winRate,reportJson.tier1_verified.accuracy);
 assert.equal(MEASURED_BASELINE.challengerPerformance.winRate,reportJson.tier2_broad_coverage.accuracy);
 assert.equal(MODEL_VERSION,reportJson.model);
 // Health indicators are never fabricated in a static report.
 assert.equal(MEASURED_BASELINE.agentExecutionStatus,null);
 assert.equal(MEASURED_BASELINE.testResults,null);
 assert.equal(MEASURED_BASELINE.buildResults,null);
 assert.equal(MEASURED_BASELINE.ciStatus,null);
});

test('the threshold sweep actually recomputes recommendations (not flat)',()=>{
 // The old bug swept only the global key while every league had a
 // competition override, so all 8 rows were identical. A valid sweep varies.
 const settled=THRESHOLD_FRONTIER.map(p=>p.settled);
 assert.ok(new Set(settled).size>=3,'sweep must produce at least 3 distinct settled counts, got '+settled.join(','));
 // A probability threshold is monotone: raising it can only drop picks.
 for(let i=1;i<settled.length;i++)assert.ok(settled[i]<=settled[i-1],'settled must be non-increasing with threshold');
 // Sweeping below the 0.55 operating point must add picks; above must remove.
 const atDefault=THRESHOLD_FRONTIER.find(p=>Math.abs(p.threshold-0.55)<1e-9);
 const lowest=THRESHOLD_FRONTIER[0],highest=THRESHOLD_FRONTIER[THRESHOLD_FRONTIER.length-1];
 assert.ok(lowest.settled>atDefault.settled,'lower threshold must recommend more fixtures');
 assert.ok(highest.settled<atDefault.settled,'higher threshold must recommend fewer fixtures');
 // Internal consistency of every row.
 for(const p of THRESHOLD_FRONTIER){
  assert.ok(p.won<=p.settled&&p.lost===p.settled-p.won);
  assert.ok(Math.abs(p.accuracy-p.won/p.settled)<5e-5,'accuracy must equal won/settled (4dp rounding)');
  assert.ok(p.coverage<=1&&p.confidence95[0]<=p.accuracy&&p.accuracy<=p.confidence95[1]);
 }
});

test('served report is internally consistent and honestly reports the gap',()=>{
 const m=MEASURED_BASELINE;
 assert.ok(m.verifiedPredictions<=m.eligibleFixtures);
 assert.ok(m.wonRecommendations<=m.settledRecommendations);
 assert.ok(m.settledRecommendations<=m.eligibleFixtures);
 const served=measuredOptimizationReport({iteration:1,gitCommitSha:'deadbeef',runtimeSourceFingerprint:'abc',modelCompatibilityFingerprint:'def'});
 assert.equal(served.report.gitCommitSha,'deadbeef');
 assert.equal(served.report.iteration,1);
 assert.equal(served.report.verifiedPredictionCoverage,m.verifiedPredictions/m.eligibleFixtures);
 assert.equal(served.report.recommendationCoverage,m.settledRecommendations/m.eligibleFixtures);
 assert.equal(served.buildFingerprints.runtimeSourceFingerprint,'abc');
 assert.equal(served.artifact.sha256,ARTIFACT_SHA256);
 // The joint 85/90/99 target is NOT met — the report must say so.
 assert.equal(served.report.meetsJointTargets,false);
 assert.ok(served.report.remainingTargetGaps.recommendedWinRate>0);
 assert.ok(served.report.remainingTargetGaps.recommendationCoverage>0);
 assert.ok(served.summary.joint85x90x99Reached===false);
 assert.equal(served.report.agentExecutionStatus,null);
});

test('the frontier summary answers the joint-target question with measured numbers',()=>{
 const summary=frontierSummary(MEASURED_FRONTIER);
 assert.equal(summary.joint85x90x99Reached,false);
 assert.ok(summary.bestWinRateAt90Coverage===null||summary.bestWinRateAt90Coverage<0.85);
 // Every measured frontier point must fail at least one joint target.
 for(const p of MEASURED_FRONTIER){
  const joint=p.accuracy>=TARGETS.recommendedWinRate&&p.coverage>=TARGETS.recommendationCoverage&&p.settled>=TARGETS.minimumSettled;
  assert.equal(joint,false,'no single measured operating point may claim the joint target');
 }
});

test('dataset fingerprint and provenance identify the exact measurement',()=>{
 assert.match(DATASET_FINGERPRINT,/football-data\.co\.uk/);
 assert.ok(DATASET_FINGERPRINT.includes(reportJson.verifiedPredictionCoverage.eligibleFixtures+'-eligible-test-fixtures'));
 const served=measuredOptimizationReport();
 assert.ok(served.engineProvenance.frozenChampion.includes('bit-frozen'));
 assert.ok(served.thresholdSweep.recomputation.includes('recomputed'));
 assert.ok(Number.isFinite(Date.parse(served.measuredAt)));
});

test('per-competition performance and population classification are reported (mission §5/§6)',()=>{
 const served=measuredOptimizationReport();
 assert.ok(Array.isArray(served.byCompetition)&&served.byCompetition.length===reportJson.leagues.length);
 for(const row of served.byCompetition){
  assert.equal(row.classification,'men-senior-domestic');
  assert.ok(row.verifiedPredictions<=row.eligibleFixtures);
  assert.ok(row.won<=row.recommended);
  assert.ok(row.winRate==null||Math.abs(row.winRate-row.won/row.recommended)<5e-5);
 }
 // The scope note forbids generalising to other populations.
 assert.ok(served.population.scope.includes('NOT generalisable'));
 // Aggregate per-competition counts reconcile with the combined tier.
 assert.equal(served.byCompetition.reduce((s,r)=>s+r.recommended,0),reportJson.combined.settled);
 assert.equal(served.byCompetition.reduce((s,r)=>s+r.eligibleFixtures,0),reportJson.verifiedPredictionCoverage.eligibleFixtures);
});
