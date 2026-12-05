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

export const POOL_COMPETITIONS=Object.freeze([
 // Original pool competitions
 'Saudi Pro League','UEFA Champions League','UEFA Europa League','UEFA Conference League',
 'FA Cup','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations',
 // Domestic cups — pooled cross-competition forecasts (experimental)
 'EFL Cup','Copa del Rey','Coppa Italia','DFB Pokal','Coupe de France','KNVB Beker',
 'Taca de Portugal','Turkiye Kupasi','Scottish Cup','Belgian Cup','Kings Cup',
 // International tournaments — pooled (experimental)
 'UEFA Nations League','UEFA European Championship','FIFA World Cup','FIFA U-17 World Cup',
 'FIFA U-20 World Cup','Copa Libertadores','Copa Sudamericana','AFC Asian Cup',
 // Domestic leagues without football-data.co.uk CSV — pooled (experimental)
 'Swiss Super League','Austrian Bundesliga','Polish Ekstraklasa','Danish Superliga',
 'Norwegian Eliteserien','Swedish Allsvenskan','Czech First League','Croatian HNL',
 'Ukrainian Premier League','Russian Premier League','MLS','Liga MX',
 'Argentine Liga Profesional','Brasileirao','J1 League','K League 1','A-League',
 'Egyptian Premier League','South African PSL'
]);

export const forecastPolicy=Object.freeze({
 version:'policy-v3',
 champion:'ensemble-v2',
 previousChampion:'venue-poisson-v1',
 leagueMode:Object.freeze(Object.keys(historicalLeagues)),
 poolMode:POOL_COMPETITIONS,
 // Competitions validated ABOVE the majority baseline on out-of-sample
 // pooled walk-forward data (training/reports/cross-competition-backtest-report.json):
 //   domestic leagues (ensemble league mode) + Saudi (55.9% vs 43.7%, n=499)
 //   + UEFA Champions League (55.0% vs 49.5%, n=582, after the identity
 //   bridge resolved all 1,491 OpenFootball fixtures)
 //   + FA Cup (64.3% vs 48.6%, n=70, penalty shootouts scored as draws).
 // UEFA Europa League (48.8% vs 50.0%), UEFA Conference League (39.5% vs
 // 46.8%), CAF competitions (trailing, sparse samples) remain experimental:
 // forecasts are recorded but never verified or recommended until they beat
 // the majority baseline out of sample.
 verifiedCompetitions:Object.freeze([...Object.keys(historicalLeagues),'Saudi Pro League','UEFA Champions League','FA Cup']),
 experimentalCompetitions:Object.freeze([
  'UEFA Europa League','UEFA Conference League','CAF Champions League','CAF Confederation Cup','Africa Cup of Nations',
  // New cups and leagues — experimental pool forecasts
  'EFL Cup','Copa del Rey','Coppa Italia','DFB Pokal','Coupe de France','KNVB Beker',
  'Taca de Portugal','Turkiye Kupasi','Scottish Cup','Belgian Cup','Kings Cup',
  'UEFA Nations League','UEFA European Championship','FIFA World Cup','FIFA U-17 World Cup',
  'FIFA U-20 World Cup','Copa Libertadores','Copa Sudamericana','AFC Asian Cup',
  'Swiss Super League','Austrian Bundesliga','Polish Ekstraklasa','Danish Superliga',
  'Norwegian Eliteserien','Swedish Allsvenskan','Czech First League','Croatian HNL',
  'Ukrainian Premier League','Russian Premier League','MLS','Liga MX',
  'Argentine Liga Profesional','Brasileirao','J1 League','K League 1','A-League',
  'Egyptian Premier League','South African PSL'
 ]),
 recommendationEligible:MODEL_RELIABILITY.validated,
 rollback:'Redeploy the previous validated Worker version; venue-poisson-v1 remains a recorded shadow component for paired comparison',
 promotionEvidence:{
  'ensemble-v2-league':'Walk-forward 2021-2025, 18,025 predictions, untouched test holdout: log loss 1.0077 vs champion 1.0110, Brier 0.3971 vs 0.4162, calibration error 0.0225 vs 0.0349, accuracy 50.01% vs 49.79%; recommended picks 76.9% [72.2, 81.0] (verified Wilson interval) at 10.2% coverage',
  'ensemble-v2-pool-saudi':'Pooled walk-forward, 499 Saudi forecasts: accuracy 55.9% vs majority baseline 43.7%',
  'ensemble-v2-pool-uefa-cl':'Pooled walk-forward with the cup identity bridge (all 1,491 OpenFootball fixtures resolved): 582 UCL forecasts, accuracy 55.0% vs majority 49.5%, log loss 0.9838 — validated above baseline',
  'ensemble-v2-pool-fa-cup':'Pooled walk-forward, 70 FA Cup forecasts (1X2 integrity: shootouts are draws, extra-time-decided matches excluded): accuracy 64.3% vs majority 48.6%, log loss 0.9711 — validated above baseline',
  'ensemble-v2-pool-recommended':'Newly eligible competitions (UCL, FA Cup) plus Saudi: 58 recommended picks settled, 84.5% accuracy, Wilson 95% CI [71.7, 93.0]',
  'ensemble-v2-pool-uefa-el-conf-caf':'Europa League 48.8% vs 50.0%, Conference League 39.5% vs 46.8%, CAF Champions League 39.1% vs 52.2%, CAF Confederation Cup 42.3% vs 57.7% — below the majority baseline; experimental status, recommendations blocked by the reliability gate'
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
