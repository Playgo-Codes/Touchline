// No-leakage retroactive forecast backfill.
//
// Purpose: generate forecasts for FINISHED fixtures that never received a live
// prediction, using ONLY evidence available before kickoff. This deliberately
// reads {league, home, away, kickoff} from the match and NEVER reads the score
// or result, so the forecast is generated "as if the result is unknown".
//
// Labeling: every forecast carries mode:'retroactive-backfill' and
// eligibleForRanking:false. Per Section 14, retroactive backfill performance is
// kept SEPARATE from actual live recorded performance and must never be mixed
// into the live settled-accuracy denominator.
//
// Evidence: uses the cross-league Elo pool (domestic + continental completed
// matches before the fixture kickoff). Teams with no prior evidence fall back
// to the league prior (init rating) rather than fabricating a strength.

import {crossLeagueEstimate} from './cross-league-model.mjs';
import {probabilityForecast} from './probability.mjs';

/**
 * @param {object} match - {league, home, away, kickoff}. Score/result is ignored.
 * @param {object[]} pool - completed matches (any league) for Elo evidence
 * @param {number|string} [now]
 * @returns {object|null} forecast or null when evidence is insufficient
 */
export function attachRetroactiveForecast(match,pool,now=Date.now()){
  if(!match||typeof match!=='object')return null;
  const {league,home,away,kickoff}=match; // deliberate: never destructure score/result
  if(!home||!away||!Number.isFinite(Date.parse(kickoff)))return null;
  const prior=pool.filter(row=>Number.isFinite(Date.parse(row.date))&&row.date<new Date(Date.parse(kickoff)).toISOString().slice(0,10));
  const estimate=crossLeagueEstimate(prior,home,away,kickoff,{allowHistoricalPrior:true});
  if(!estimate)return null;
  const p=probabilityForecast(home,away,estimate);
  return {
    ...estimate,...p,
    league,
    mode:'retroactive-backfill',
    eligibleForRanking:false,
    recommendation:{...p.recommendation,qualifies:false},
    forecastAt:new Date(now).toISOString(),
    evidenceCutoff:new Date(Date.parse(kickoff)).toISOString(),
    source:'retroactive-no-leakage',
    model:'cross-league-elo-v1'
  };
}
