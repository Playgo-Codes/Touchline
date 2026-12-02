// Competition forecast policy (Phases 9, 11, 17).
//
// Defines which model serves each competition, its verification status and
// whether its forecasts may produce recommended picks:
//   - Domestic leagues: ensemble-v2 (league mode) — VALIDATED above the
//     champion and majority baseline out of sample (walk-forward test
//     holdout; training/reports/ensemble-backtest-report.json).
//   - Saudi Pro League: ensemble-v2 (pool mode) — validated above the
//     majority baseline (training/reports/cross-competition-backtest-report.json).
//   - UEFA cups, FA Cup, CAF, AFCON: ensemble-v2 (pool mode) — forecasts are
//     produced and recorded, but carry EXPERIMENTAL status and never produce
//     recommended picks until the model is validated above baseline.
//
// The previous champion (venue-poisson-v1) remains recorded as a shadow
// component on every forecast for continuous paired comparison, and remains
// eligible for verification (legacy records).

import {MODEL_RELIABILITY} from './recommendation-engine.mjs';
import {historicalLeagues} from './historical.mjs';

export const POOL_COMPETITIONS=Object.freeze(['Saudi Pro League','UEFA Champions League','UEFA Europa League','UEFA Conference League','FA Cup','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations']);

export const forecastPolicy=Object.freeze({
 version:'policy-v2',
 champion:'ensemble-v2',
 previousChampion:'venue-poisson-v1',
 leagueMode:Object.freeze(Object.keys(historicalLeagues)),
 poolMode:POOL_COMPETITIONS,
 verifiedCompetitions:Object.freeze([...Object.keys(historicalLeagues),'Saudi Pro League']),
 experimentalCompetitions:Object.freeze(['UEFA Champions League','UEFA Europa League','UEFA Conference League','FA Cup','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations']),
 recommendationEligible:MODEL_RELIABILITY.validated,
 rollback:'Redeploy the previous validated Worker version; venue-poisson-v1 remains a recorded shadow component for paired comparison',
 promotionEvidence:{
  'ensemble-v2-league':'Walk-forward 2021-2025, 18,025 predictions, untouched test holdout: log loss 1.0077 vs champion 1.0110, Brier 0.3971 vs 0.4162, calibration error 0.0225 vs 0.0349, accuracy 50.01% vs 49.79%; recommended picks 76.6% [74.1, 78.6] at 10.0% coverage',
  'ensemble-v2-pool-saudi':'Pooled walk-forward, 499 Saudi forecasts: accuracy 54.9% vs majority baseline 43.7%; recommended picks 90% at 0.70 threshold',
  'ensemble-v2-pool-uefa-caf':'Forecasts match or trail the majority baseline (UEFA CL 50.3% vs 50.6%; EL and Conference League below baseline) — experimental status, recommendations blocked by the reliability gate'
 }
});

/** Status label for a competition's forecasts under the active policy. */
export function forecastStatus(league){
 if(forecastPolicy.verifiedCompetitions.includes(league))return 'verified';
 if(forecastPolicy.experimentalCompetitions.includes(league))return 'experimental';
 return 'unsupported';
}

/** Whether a competition's forecasts may be recommended picks. */
export function recommendationsEligible(league){
 return forecastPolicy.recommendationEligible.includes(league);
}
