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
// Identity bridging: the live feed uses ESPN full names ("Bolton Wanderers",
// "West Bromwich Albion", "Manchester City") while football-data.co.uk history
// uses short names ("Bolton", "West Brom", "Man City"). Production bridges this
// via resolveHistoricalTeam + aliases; this model applies the same alias map plus
// a SAFE unambiguous prefix match (only when exactly one pool key matches) so teams
// resolve without merging distinct clubs.
//
// Status: SHADOW. Registered in modelPolicy.shadow as 'cross-league-elo-v1'.
// Promotion requires meeting modelPolicy.shadowValidation + the full promotion gate.
// Invariant: never fabricates. With no usable prior matches it returns null.

import {probabilityForecast} from './probability.mjs';
import {teamKey} from './multi-league.mjs';

const DEFAULTS=Object.freeze({k:24,homeAdv:65,init:1500,totalGoals:2.62,eloPerGoal:320,minGames:8,clampMin:0.2,clampMax:4});

// Bridge ESPN full names <-> football-data.co.uk short names (mirrors live.mjs aliases).
const ALIASES=Object.freeze({
 'tottenham hotspur':'tottenham','spurs':'tottenham',
 'brighton & hove albion':'brighton','brighton and hove albion':'brighton',
 'afc bournemouth':'bournemouth',
 'man city':'manchester city','man united':'manchester united','manchester utd':'manchester united',
 'leeds':'leeds united','newcastle':'newcastle united','newcastle utd':'newcastle united',
 'west brom':'west bromwich albion','west bromwich':'west bromwich albion',
 'wolves':'wolverhampton wanderers','wolverhampton':'wolverhampton wanderers',
 'barca':'barcelona','psg':'paris saint germain','paris saint-germain':'paris saint germain','paris saint germain':'paris saint germain',
 'ath madrid':'atletico madrid','athletico madrid':'atletico madrid','atlético madrid':'atletico madrid','atletico de madrid':'atletico madrid',
 'inter milan':'internazionale','inter':'internazionale',
 'borussia dortmund':'dortmund','bvb':'dortmund',
 'bayer 04 leverkusen':'bayer leverkusen','leverkusen':'bayer leverkusen',
 'rb leipzig':'leipzig','rasenballsport leipzig':'leipzig',
 'eintracht frankfurt':'frankfurt','sp praha':'slavia praha','slavia prague':'slavia praha',
 'fc koln':'koln','1 fc koln':'koln',
 'sporting cp':'sporting','real sociedad':'real sociedad'
});
const norm=n=>{const k=teamKey(n);return ALIASES[k]||k};

/**
 * Resolve a fixture team name to a pool Elo key (alias + safe unambiguous prefix).
 * Never merges distinct clubs: prefix match only when exactly one pool key qualifies.
 */
function resolveToPoolKey(name,keys){
  const k=norm(name);if(!k)return null;
  if(keys.has(k))return k;
  const cands=[...keys].filter(rk=>rk.length>=4&&(rk===k||rk.startsWith(k+' ')||k.startsWith(rk+' ')));
  return cands.length===1?cands[0]:null;
}

/**
 * Compute chronological Elo ratings over a multi-league match set (keyed by normalized name).
 * @param {object[]} matches - {date, home, away, homeGoals, awayGoals}
 * @returns {Map<string,{rating:number,games:number}>}
 */
export function eloRatings(matches,opts={}){
  const {k,homeAdv,init}=Object.assign({},DEFAULTS,opts);
  const ratings=new Map();
  const sorted=[...matches].filter(m=>Number.isInteger(m.homeGoals)&&Number.isInteger(m.awayGoals)&&m.homeGoals>=0&&m.awayGoals>=0&&m.home!==m.away&&Number.isFinite(Date.parse(m.date))).sort((a,b)=>a.date.localeCompare(b.date));
  for(const m of sorted){
    const kh=norm(m.home),ka=norm(m.away);if(!kh||!ka||kh===ka)continue;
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
 * @returns {object|null} {homeGoals,awayGoals,games,elo,leagueMatches,model} or null
 */
export function crossLeagueEstimate(matches,home,away,cutoff,opts={}){
  const cfg=Object.assign({},DEFAULTS,opts);
  const limit=typeof cutoff==='number'?cutoff:Date.parse(cutoff);
  if(!Number.isFinite(limit))return null;
  const day=new Date(limit).toISOString().slice(0,10);
  const prior=matches.filter(m=>Number.isFinite(Date.parse(m.date))&&Date.parse(m.date)<limit&&m.date<day);
  if(prior.length<20)return null;
  const ratings=eloRatings(prior,cfg);
  const keys=new Set(ratings.keys());
  const hk=resolveToPoolKey(home,keys),ak=resolveToPoolKey(away,keys);
  if(hk&&ak&&hk===ak)return null;
  if(!hk||!ak){if(!opts.allowHistoricalPrior)return null;}
  const h=ratings.get(hk),a=ratings.get(ak);
  const shrink=(r,n)=>r+(cfg.init-r)*Math.max(0,1-n/cfg.minGames);
  const hRating=h?shrink(h.rating,h.games):cfg.init;
  const aRating=a?shrink(a.rating,a.games):cfg.init;
  const diff=hRating-aRating+cfg.homeAdv;
  const expectedGD=diff/cfg.eloPerGoal;
  let homeGoals=(cfg.totalGoals+expectedGD)/2;
  let awayGoals=(cfg.totalGoals-expectedGD)/2;
  homeGoals=Math.max(cfg.clampMin,Math.min(cfg.clampMax,homeGoals));
  awayGoals=Math.max(cfg.clampMin,Math.min(cfg.clampMax,awayGoals));
  return {homeGoals,awayGoals,games:[h?.games||0,a?.games||0],elo:[Math.round(hRating),Math.round(aRating)],leagueMatches:prior.length,model:'cross-league-elo-v1'};
}

/** Cross-league shadow forecast (never qualifies). */
export function crossLeagueForecast(matches,home,away,cutoff,opts={}){
  const estimate=crossLeagueEstimate(matches,home,away,cutoff,opts);
  if(!estimate)return null;
  const p=probabilityForecast(home,away,estimate);
  return {...estimate,...p,mode:'shadow',eligibleForRanking:false,recommendation:{...p.recommendation,qualifies:false}};
}

// Exported for tests.
export const _resolve={norm,resolveToPoolKey};
