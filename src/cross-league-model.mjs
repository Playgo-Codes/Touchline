// Cross-league Elo fallback model.
//
// Purpose: produce a probability estimate for fixtures whose same-competition
// history is insufficient (UEFA cups with newly qualified clubs, FA Cup cross-
// division ties, CAF competitions with sparse evidence). The production
// venue-poisson-v1 model rejects multi-league training data, so it cannot serve
// these fixtures. This model pools ALL available completed results (domestic +
// continental) into a single Elo system with league-strength shrinkage, then maps
// the Elo difference to expected goals and reuses the shared Poisson->1X2 engine.
//
// Status: SHADOW. Registered in modelPolicy.shadow as 'cross-league-elo-v1'.
// It is NOT verified-production and does NOT pass verifyForecast on its own.
// Promotion requires meeting modelPolicy.shadowValidation + the full promotion
// gate (>=1000 paired, future holdout, log-loss gain, brier improvement,
// competition validation) — measured by training/backtest-cross-league.mjs.
//
// Invariant: never fabricates. With no usable prior matches it returns null
// (the caller then leaves the fixture analysisPending), exactly like estimateGoals.

import {probabilityForecast} from './probability.mjs';
import {teamKey} from './multi-league.mjs';

const DEFAULTS=Object.freeze({k:24,homeAdv:65,init:1500,totalGoals:2.62,eloPerGoal:320,minGames:8,clampMin:0.2,clampMax:4});

/**
 * Compute chronological Elo ratings over a multi-league match set.
 * @param {object[]} matches - {date, home, away, homeGoals, awayGoals} (any league)
 * @param {object} [opts] - {k, homeAdv, init}
 * @returns {Map<string, {rating:number, games:number}>}
 */
export function eloRatings(matches,opts={}){
  const {k,homeAdv,init}=Object.assign({},DEFAULTS,opts);
  const ratings=new Map();
  const sorted=[...matches].filter(m=>Number.isInteger(m.homeGoals)&&Number.isInteger(m.awayGoals)&&m.homeGoals>=0&&m.awayGoals>=0&&m.home!==m.away&&Number.isFinite(Date.parse(m.date))).sort((a,b)=>a.date.localeCompare(b.date));
  for(const m of sorted){
    const kh=teamKey(m.home),ka=teamKey(m.away);if(!kh||!ka||kh===ka)continue;
    const h=ratings.get(kh)??{rating:init,games:0},a=ratings.get(ka)??{rating:init,games:0};
    const eH=1/(1+Math.pow(10,-((h.rating-a.rating+homeAdv)/400)));
    const sH=m.homeGoals>m.awayGoals?1:m.homeGoals===m.awayGoals?0.5:0;
    const margin=Math.min(3,1+Math.abs(m.homeGoals-m.awayGoals)*0.15);
    const delta=k*margin*(sH-eH);
    h.rating+=delta;a.rating-=delta;h.games++;a.games++;
    ratings.set(kh,h);ratings.set(ka,a);
  }
  return ratings;
}

/**
 * Cross-league Elo estimate of expected goals for a fixture.
 * @param {object[]} matches - prior completed matches (any league)
 * @param {string} home
 * @param {string} away
 * @param {string|number} cutoff - ISO date or epoch ms; only matches before it are used
 * @param {object} [opts]
 * @returns {object|null} {homeGoals,awayGoals,games,elo,leagueMatches,model} or null
 */
export function crossLeagueEstimate(matches,home,away,cutoff,opts={}){
  const cfg=Object.assign({},DEFAULTS,opts);
  const limit=typeof cutoff==='number'?cutoff:Date.parse(cutoff);
  if(!Number.isFinite(limit))return null;
  const day=new Date(limit).toISOString().slice(0,10);
  const prior=matches.filter(m=>Number.isFinite(Date.parse(m.date))&&Date.parse(m.date)<limit&&m.date<day);
  if(prior.length<20)return null; // need a meaningful multi-league pool
  const ratings=eloRatings(prior,cfg);
  const kh=teamKey(home),ka=teamKey(away);
  if(!kh||!ka||kh===ka)return null;
  const h=ratings.get(kh),a=ratings.get(ka);
  // Shrink teams with few games toward the global init (regression toward the mean).
  const shrink=(r,n)=>r+(cfg.init-r)*Math.max(0,1-n/cfg.minGames);
  const hRating=h?shrink(h.rating,h.games):cfg.init;
  const aRating=a?shrink(a.rating,a.games):cfg.init;
  const diff=hRating-aRating+cfg.homeAdv;
  const expectedGD=diff/cfg.eloPerGoal; // ~1 goal per 320 Elo
  let homeGoals=(cfg.totalGoals+expectedGD)/2;
  let awayGoals=(cfg.totalGoals-expectedGD)/2;
  homeGoals=Math.max(cfg.clampMin,Math.min(cfg.clampMax,homeGoals));
  awayGoals=Math.max(cfg.clampMin,Math.min(cfg.clampMax,awayGoals));
  return {homeGoals,awayGoals,games:[h?.games||0,a?.games||0],elo:[Math.round(hRating),Math.round(aRating)],leagueMatches:prior.length,model:'cross-league-elo-v1'};
}

/**
 * Cross-league shadow forecast: Elo estimate -> Poisson 1X2 probabilities.
 * Recommendation never qualifies (shadow only).
 * @returns {object|null} forecast or null
 */
export function crossLeagueForecast(matches,home,away,cutoff,opts={}){
  const estimate=crossLeagueEstimate(matches,home,away,cutoff,opts);
  if(!estimate)return null;
  const p=probabilityForecast(home,away,estimate);
  return {...estimate,...p,mode:'shadow',eligibleForRanking:false,recommendation:{...p.recommendation,qualifies:false}};
}
