// Recommendation Coverage Agent. Classifies why each eligible fixture has no
// recommendation, maps each blocker to the agent that should own the corrective
// task, and emits a coverage-recovery plan the supervisor can dispatch.
//
// Coverage is recovered ONLY by resolving blockers with additional evidence —
// never by lowering confidence thresholds or relaxing gates (mission §5, §12).
// Pure + side-effect free so it can be unit-tested without storage or network.

// The full blocker taxonomy (mission §5). Each is a stable id.
export const COVERAGE_BLOCKERS=Object.freeze({
 MISSING_HISTORY:'missing-historical-evidence',
 INSUFFICIENT_VENUE:'insufficient-venue-statistics',
 MISSING_TEAM_INFO:'missing-team-information',
 MISSING_PLAYER_INFO:'missing-player-information',
 UNRESOLVED_IDENTITY:'unresolved-team-identity',
 COMPETITION_MODEL:'competition-model-limitations',
 MODEL_DISAGREEMENT:'model-disagreement',
 HIGH_UNCERTAINTY:'high-prediction-uncertainty',
 CALIBRATION_GAP:'insufficient-probability-calibration',
 STALE_EVIDENCE:'stale-evidence',
 PROVIDER_FAILURE:'provider-failures',
 MISSING_COMPETITION_HISTORY:'missing-competition-history',
 EXCESSIVE_DRAW_RISK:'excessive-draw-risk',
 UNSUPPORTED_COMPETITION:'unsupported-competition',
});

// Map each blocker to the agent that owns the corrective task. Owners must be
// registered task ids (see agents.mjs taskIds).
export const BLOCKER_OWNER=Object.freeze({
 [COVERAGE_BLOCKERS.MISSING_HISTORY]:'archive',
 [COVERAGE_BLOCKERS.INSUFFICIENT_VENUE]:'archive',
 [COVERAGE_BLOCKERS.MISSING_TEAM_INFO]:'team-intelligence',
 [COVERAGE_BLOCKERS.MISSING_PLAYER_INFO]:'players',
 [COVERAGE_BLOCKERS.UNRESOLVED_IDENTITY]:'research',
 [COVERAGE_BLOCKERS.COMPETITION_MODEL]:'competition-intelligence',
 [COVERAGE_BLOCKERS.MODEL_DISAGREEMENT]:'prediction',
 [COVERAGE_BLOCKERS.HIGH_UNCERTAINTY]:'risk',
 [COVERAGE_BLOCKERS.CALIBRATION_GAP]:'calibration',
 [COVERAGE_BLOCKERS.STALE_EVIDENCE]:'archive',
 [COVERAGE_BLOCKERS.PROVIDER_FAILURE]:'recovery',
 [COVERAGE_BLOCKERS.MISSING_COMPETITION_HISTORY]:'competition-intelligence',
 [COVERAGE_BLOCKERS.EXCESSIVE_DRAW_RISK]:'prediction',
 [COVERAGE_BLOCKERS.UNSUPPORTED_COMPETITION]:'competition-intelligence',
});

// Classify the dominant blocker for a single unrecommended fixture from the
// signals its gates produced. Returns the blocker id, or null when no blocker
// is identifiable from the available signals (the fixture needs manual review).
// Ordering matters: structural/data blockers take priority over model blockers.
export function classifyFixtureBlocker(fixture){
 const f=fixture;
 if(!f||typeof f!=='object')return null;
 if(f.unsupportedCompetition===true)return COVERAGE_BLOCKERS.UNSUPPORTED_COMPETITION;
 if(f.providerFailure===true)return COVERAGE_BLOCKERS.PROVIDER_FAILURE;
 if(f.identityStatus&&f.identityStatus!=='resolved')return COVERAGE_BLOCKERS.UNRESOLVED_IDENTITY;
 if(f.historyAgeHours!=null&&Number.isFinite(f.historyAgeHours)&&f.historyAgeHours>48)return COVERAGE_BLOCKERS.STALE_EVIDENCE;
 if(f.historySample!=null&&Number.isFinite(f.historySample)&&f.historySample<6)return COVERAGE_BLOCKERS.MISSING_HISTORY;
 if(f.venueSample!=null&&Number.isFinite(f.venueSample)&&f.venueSample<4)return COVERAGE_BLOCKERS.INSUFFICIENT_VENUE;
 if(f.teamInfoMissing===true)return COVERAGE_BLOCKERS.MISSING_TEAM_INFO;
 if(f.playerInfoMissing===true)return COVERAGE_BLOCKERS.MISSING_PLAYER_INFO;
 if(f.competitionHistoryMissing===true)return COVERAGE_BLOCKERS.MISSING_COMPETITION_HISTORY;
 if(f.competitionModelAvailable===false)return COVERAGE_BLOCKERS.COMPETITION_MODEL;
 if(f.modelAgreement==='disagreement')return COVERAGE_BLOCKERS.MODEL_DISAGREEMENT;
 if(Number.isFinite(f.uncertainty)&&f.uncertainty>=0.25)return COVERAGE_BLOCKERS.HIGH_UNCERTAINTY;
 if(Number.isFinite(f.calibrationError)&&f.calibrationError>0.05)return COVERAGE_BLOCKERS.CALIBRATION_GAP;
 if(Number.isFinite(f.drawProbability)&&f.drawProbability>0.28)return COVERAGE_BLOCKERS.EXCESSIVE_DRAW_RISK;
 return null;
}

const BLOCKER_ACTION=Object.freeze({
 [COVERAGE_BLOCKERS.MISSING_HISTORY]:'Collect additional historical results for both teams',
 [COVERAGE_BLOCKERS.INSUFFICIENT_VENUE]:'Gather venue-specific (home/away) statistics',
 [COVERAGE_BLOCKERS.MISSING_TEAM_INFO]:'Resolve missing team profile information',
 [COVERAGE_BLOCKERS.MISSING_PLAYER_INFO]:'Collect player availability and squad information',
 [COVERAGE_BLOCKERS.UNRESOLVED_IDENTITY]:'Resolve team identity mapping to canonical identifiers',
 [COVERAGE_BLOCKERS.COMPETITION_MODEL]:'Extend or calibrate the competition-specific model',
 [COVERAGE_BLOCKERS.MODEL_DISAGREEMENT]:'Investigate component-model disagreement and reconcile',
 [COVERAGE_BLOCKERS.HIGH_UNCERTAINTY]:'Reduce prediction uncertainty with additional evidence',
 [COVERAGE_BLOCKERS.CALIBRATION_GAP]:'Recalibrate probabilities on the tuning window',
 [COVERAGE_BLOCKERS.STALE_EVIDENCE]:'Refresh stale historical evidence from the provider',
 [COVERAGE_BLOCKERS.PROVIDER_FAILURE]:'Retry the failed provider and recover missing data',
 [COVERAGE_BLOCKERS.MISSING_COMPETITION_HISTORY]:'Collect competition-level historical records',
 [COVERAGE_BLOCKERS.EXCESSIVE_DRAW_RISK]:'Apply draw-specialist analysis or exclude as unqualified',
 [COVERAGE_BLOCKERS.UNSUPPORTED_COMPETITION]:'Onboard the competition or exclude from the eligible population',
});

// Build a corrective research task for a blocker + fixture.
export function correctiveTask(blocker,fixture){
 const owner=BLOCKER_OWNER[blocker];
 if(!owner||!fixture)return null;
 return {blocker,owner,action:BLOCKER_ACTION[blocker]||'Investigate coverage blocker',fixtureId:fixture.id||null,league:fixture.league||null,automatic:false};
}

// Analyze a set of unrecommended fixtures: classify each blocker, aggregate
// counts, and emit per-blocker corrective tasks. Returns a coverage recovery
// plan the supervisor can dispatch. Never recovers coverage by lowering gates.
export function coverageRecoveryPlan(unrecommendedFixtures){
 const list=Array.isArray(unrecommendedFixtures)?unrecommendedFixtures:[];
 const counts={},tasks=[],unclassified=[];
 for(const fx of list){
  const b=classifyFixtureBlocker(fx);
  if(!b){unclassified.push(fx.id||null);continue;}
  counts[b]=(counts[b]||0)+1;
  const t=correctiveTask(b,fx);
  if(t)tasks.push(t);
 }
 const blockerCounts=Object.entries(counts).sort((a,b)=>b[1]-a[1]).map(([blocker,count])=>({blocker,count,owner:BLOCKER_OWNER[blocker]}));
 return {
  total:list.length,
  classified:list.length-unclassified.length,
  unclassified:unclassified.length,
  blockerCounts,
  tasks,
  note:'Coverage is recovered only by resolving blockers with additional evidence — never by lowering confidence thresholds.',
 };
}
