// Adaptive ensemble engine (Phases 8-9).
//
// Combines validated component models into a calibrated forecast:
//   League mode:      time-decayed Dixon-Coles strength + margin-of-victory
//                     Elo + champion venue-poisson-v1, with bounded form and
//                     head-to-head nudges.
//   Cross-league mode: pooled Dixon-Coles strength + pooled Elo for
//                     competitions whose own history is insufficient (UEFA
//                     cups, FA Cup, CAF, AFCON, Saudi Pro League).
//
// Weights are shrinkage-regularised and were tuned by chronological
// out-of-sample validation (training/backtest-ensemble.mjs); they are not
// arbitrary fixed values and are versioned with the backtest report.
//
// Integrity: probabilities sum to exactly 1; invalid or non-finite inputs are
// rejected; forecasts use only evidence strictly before the cutoff.

import {StrengthBook,marketForecastFromGoals,STRENGTH_DEFAULTS} from './strength-champion.mjs';
import {teamKey} from './multi-league.mjs';

/**
 * Draw recalibration: independent Poisson scoring systematically understates
 * the probability of a draw for evenly-matched fixtures. A bounded
 * multiplicative inflation is applied to the draw probability, scaled by how
 * close the two team probabilities are (full effect for even matches, none
 * for lopsided ones), then the remaining probability mass is redistributed
 * proportionally so the probabilities still sum to exactly 1.
 * @param {number[]} probs [home,draw,away] summing to 1
 * @param {number} factor inflation applied at full closeness (1 = unchanged)
 */
export function recalibrateDraw(probs,factor=1){
 const valid=Array.isArray(probs)&&probs.length===3&&probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.abs(probs.reduce((a,b)=>a+b,0)-1)<1e-9;
 if(!valid||!(Number.isFinite(factor)&&factor>0)||factor===1)return probs;
 const [home,draw,away]=probs;
 const closeness=1-Math.min(1,Math.abs(home-away));
 const applied=1+(factor-1)*closeness;
 const inflated=draw*applied;
 if(!Number.isFinite(inflated)||inflated<=0||inflated>=1)return probs;
 const rest=1-inflated,restOriginal=home+away;
 const out=restOriginal>0?[rest*home/restOriginal,inflated,rest*away/restOriginal]:[rest/2,inflated,rest/2];
 return Array.isArray(out)&&out.every(v=>Number.isFinite(v))&&Math.abs(out.reduce((a,b)=>a+b,0)-1)<1e-9?out:probs;
}

// Tuned by chronological validation on 2021-2025 football-data.co.uk results
// (see training/reports/ensemble-backtest-report.json, weights provenance).
export const ENSEMBLE_WEIGHTS=Object.freeze({
 league:Object.freeze({strength:0.55,champion:0.25,elo:0.20}),
 leagueWithoutChampion:Object.freeze({strength:0.70,elo:0.30}),
 pool:Object.freeze({strength:0.40,elo:0.60})
});
// Pool-mode home-advantage factors by competition: knockout and continental
// ties dampen home advantage; CAF competitions show stronger home advantage;
// AFCON is played largely on neutral ground.
export const POOL_HOME_ADVANTAGE=Object.freeze({
 'Saudi Pro League':1.0,
 'FA Cup':1.0,
 'UEFA Champions League':0.8,
 'UEFA Europa League':0.8,
 'UEFA Conference League':0.8,
 'CAF Champions League':1.15,
 'CAF Confederation Cup':1.15,
 'Africa Cup of Nations':0.5
});
export const POOL_HOME_ADVANTAGE_DEFAULT=0.8;
export const ENSEMBLE_VERSION='ensemble-v2';

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
const finitePositive=v=>Number.isFinite(v)&&v>0;

/** Elo ratings -> expected goal rates via league scoring context. */
function eloGoals(state,homeKey,awayKey,cfg,poolMode=false){
 const home=state.team(homeKey),away=state.team(awayKey);
 const shrink=(rating,games)=>rating+(cfg.eloInit-rating)*Math.max(0,1-games/cfg.shrinkGames);
 const hRating=shrink(home.elo,home.games),aRating=shrink(away.elo,away.games);
 const homeAdvantage=cfg.eloHomeAdvantage*(poolMode?cfg.poolHomeAdvantageFactor:1);
 const diff=hRating-aRating+homeAdvantage;
 const expectedGD=diff/cfg.eloPerGoalDiff;
 const total=finitePositive(state.leagueTotalGoals)?state.leagueTotalGoals:cfg.poolTotalGoals;
 const h=clamp((total+expectedGD)/2,cfg.goalClampMin,cfg.goalClampMax);
 const a=clamp((total-expectedGD)/2,cfg.goalClampMin,cfg.goalClampMax);
 return {homeGoals:h,awayGoals:a,elo:[Math.round(hRating),Math.round(aRating)],homeGames:home.games,awayGames:away.games};
}

/** Damp the home/away asymmetry of a goal-rate pair toward its mean (cups). */
function dampAsymmetry(homeGoals,awayGoals,factor){
 const total=(homeGoals+awayGoals)/2;
 return [clamp(total+factor*(homeGoals-total),0.15,4),clamp(total+factor*(awayGoals-total),0.15,4)];
}

/** Venue-split strength rates (league or pooled context). */
function strengthGoals(state,homeKey,awayKey,minimumGames){
 const home=state.team(homeKey),away=state.team(awayKey);
 const venueGames=Math.min(home.weightedHomeGames,away.weightedAwayGames);
 if(venueGames<minimumGames*0.5)return null;
 const homeGoals=clamp(home.homeAttack*away.awayDefence/state.leagueHomeGoals,0.15,4);
 const awayGoals=clamp(away.awayAttack*home.homeDefence/state.leagueAwayGoals,0.15,4);
 return {homeGoals,awayGoals,venueGames:[Math.max(0,Math.round(home.weightedHomeGames)),Math.max(0,Math.round(away.weightedHomeGames))]};
}

/** Bounded multiplicative form nudge from recent weighted results. */
function formNudge(state,key,side,expected,cfg){
 const form=state.form(key);
 if(!form||form.games<4||!finitePositive(expected))return 1;
 const reference=side==='home'?state.leagueHomeGoals:state.leagueAwayGoals;
 const observed=form.scored;
 const ratio=finitePositive(reference)?observed/reference:1;
 const nudge=1+cfg.formWeight*clamp((ratio-1)*2,-1,1);
 return clamp(nudge,1-cfg.formWeight,1+cfg.formWeight);
}

/** Bounded multiplicative head-to-head nudge with meeting-count weighting. */
function h2hNudge(state,homeKey,awayKey,side,expected,cfg){
 const meetings=state.meetings(homeKey,awayKey);
 if(meetings.length<cfg.h2hMinimumMeetings||!finitePositive(expected))return {nudge:1,sample:meetings.length};
 let scored=0,weight=0;
 for(const m of meetings){scored+=m.w*(side==='home'?m.gf:m.ga);weight+=m.w;}
 if(weight<=0)return {nudge:1,sample:meetings.length};
 const observed=scored/weight;
 const ratio=observed/expected;
 // Influence grows with sample but is always bounded.
 const strength=Math.min(1,meetings.length/6);
 const nudge=clamp(1+cfg.h2hWeight*strength*clamp((ratio-1)*2,-1,1),1-cfg.h2hWeight,1+cfg.h2hWeight);
 return {nudge,sample:meetings.length};
}

function validProbs(p){return Array.isArray(p)&&p.length===3&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-9;}

function componentForecast(homeGoals,awayGoals,rho,cfg){
 const f=marketForecastFromGoals(homeGoals,awayGoals,rho,{min:cfg.goalClampMin,max:cfg.goalClampMax});
 return f&&validProbs(f.probs)?f:null;
}

/**
 * Ensemble forecast for one fixture.
 * @param {object} input
 *   history: matches before cutoff (league mode: single competition; pool mode: all competitions)
 *   champion: optional champion estimate {homeGoals,awayGoals} (venue-poisson-v1)
 *   cutoff: ISO timestamp the forecast is generated at
 *   mode: 'league' | 'pool'
 *   weights: optional override
 *   book: optional pre-built StrengthBook (walk-forward reuse)
 * @returns forecast object or null when evidence is insufficient
 */
export function ensembleForecast(input){
 const {history,home,away,cutoff,mode='league',champion=null,weights=null,book=null,competition=null}=input||{};
 const cfg={...STRENGTH_DEFAULTS,...(input.options||{})};
 if(mode==='pool'&&competition&&input.options?.poolHomeAdvantageFactor===undefined){
  const factor=POOL_HOME_ADVANTAGE[competition];
  if(Number.isFinite(factor))cfg.poolHomeAdvantageFactor=factor;
 }
 const homeKey=teamKey(home),awayKey=teamKey(away);
 if(!homeKey||!awayKey||homeKey===awayKey)return null;
 const bookInstance=book||(()=>{const b=new StrengthBook(cfg);b.addAll(history||[]);return b;})();
 const state=bookInstance.snapshot(cutoff);
 if(!state)return null;
 const minimum=mode==='league'?cfg.minimumLeagueMatches:cfg.minimumPoolMatches;
 if(state.matches<minimum)return null;
 const w=weights??(mode==='league'?(champion?ENSEMBLE_WEIGHTS.league:ENSEMBLE_WEIGHTS.leagueWithoutChampion):ENSEMBLE_WEIGHTS.pool);
 const poolMode=mode==='pool';
 const strength=strengthGoals(state,homeKey,awayKey,mode==='league'?cfg.minimumVenueGames:cfg.minimumPoolGames);
 const elo=eloGoals(state,homeKey,awayKey,cfg,poolMode);
 const poolGames=Math.min(elo.homeGames,elo.awayGames);
 if(poolMode&&poolGames<cfg.minimumPoolGames)return null;
 if(mode==='league'&&poolGames<Math.ceil(cfg.minimumVenueGames/2))return null;
 if(!strength&&mode==='league')return null; // League mode requires venue-split evidence.
 // Cup/pool mode: neutral-ish venues and two-leg ties damp home advantage.
 if(poolMode&&strength){
  const [sh,sa]=dampAsymmetry(strength.homeGoals,strength.awayGoals,cfg.poolHomeAdvantageFactor);
  strength.homeGoals=sh;strength.awayGoals=sa;
 }
 const championValid=champion&&finitePositive(champion.homeGoals)&&finitePositive(champion.awayGoals);
 // Goal-rate blend.
 let homeGoals,awayGoals;
 if(mode==='league'){
  if(!strength)return null;
  const sGoals=strength, eGoals=elo;
  homeGoals=championValid
   ?w.strength*sGoals.homeGoals+w.champion*clamp(champion.homeGoals,0.15,4)+w.elo*eGoals.homeGoals
   :w.strength*sGoals.homeGoals+w.elo*eGoals.homeGoals;
  awayGoals=championValid
   ?w.strength*sGoals.awayGoals+w.champion*clamp(champion.awayGoals,0.15,4)+w.elo*eGoals.awayGoals
   :w.strength*sGoals.awayGoals+w.elo*eGoals.awayGoals;
 }else{
  homeGoals=w.strength*(strength?strength.homeGoals:elo.homeGoals)+w.elo*elo.homeGoals;
  awayGoals=w.strength*(strength?strength.awayGoals:elo.awayGoals)+w.elo*elo.awayGoals;
 }
 // Bounded form and head-to-head nudges.
 const hForm=formNudge(state,homeKey,'home',homeGoals,cfg);
 const aForm=formNudge(state,awayKey,'away',awayGoals,cfg);
 const h2hHome=h2hNudge(state,homeKey,awayKey,'home',homeGoals,cfg);
 const h2hAway=h2hNudge(state,homeKey,awayKey,'away',awayGoals,cfg);
 const nudgeHome=hForm*h2hHome.nudge,nudgeAway=aForm*h2hAway.nudge;
 homeGoals=clamp(homeGoals*nudgeHome,cfg.goalClampMin,cfg.goalClampMax);
 awayGoals=clamp(awayGoals*nudgeAway,cfg.goalClampMin,cfg.goalClampMax);
 const blendedHome=homeGoals,blendedAway=awayGoals;
 const forecast=componentForecast(homeGoals,awayGoals,state.rho,cfg);
 if(!forecast)return null;
 // Draw recalibration with the configured factor (bounded, closeness-scaled).
 const probs=recalibrateDraw(forecast.probs,cfg.drawInflation);
 const drawAdjustment=cfg.drawInflation!==1?{factor:cfg.drawInflation,closeness:Math.round((1-Math.min(1,Math.abs(probs[0]-probs[2])))*10000)/10000,scope:'Bounded multiplicative draw-probability correction; probabilities renormalised to exactly 1'}:null;
 // Component goal rates pre-nudge, for tuning and diagnostics.
 const componentRates={
  strength:strength?[strength.homeGoals,strength.awayGoals]:null,
  elo:[elo.homeGoals,elo.awayGoals],
  champion:championValid?[clamp(champion.homeGoals,0.15,4),clamp(champion.awayGoals,0.15,4)]:null
 };
 // Component diagnostics for model-agreement and risk signals.
 const components={
  strength:strength?componentForecast(strength.homeGoals,strength.awayGoals,state.rho,cfg):null,
  elo:componentForecast(elo.homeGoals,elo.awayGoals,0,cfg),
  champion:championValid?componentForecast(clamp(champion.homeGoals,0.15,4),clamp(champion.awayGoals,0.15,4),0,cfg):null
 };
 const componentList=Object.values(components).filter(Boolean);
 const tops=componentList.map(c=>c.probs.indexOf(Math.max(...c.probs)));
 const top=forecast.probs.indexOf(Math.max(...forecast.probs));
 const agreeing=componentList.filter(c=>c.probs.indexOf(Math.max(...c.probs))===top).length;
 const agreement=componentList.length?{state:agreeing>=Math.ceil(componentList.length*0.75)?'agreement':agreeing>=Math.ceil(componentList.length/2)?'partial':'disagreement',agreeing,components:componentList.length,scope:'Component models sharing historical evidence; not independent votes'}:{state:'unavailable',agreeing:0,components:0,scope:'No component diagnostics'};
 const games=mode==='league'
  ?(strength?strength.venueGames:[poolGames,poolGames])
  :[elo.homeGames,elo.awayGames];
 return {
  model:ENSEMBLE_VERSION,mode,
  probs,
  homeGoals:forecast.homeGoals,awayGoals:forecast.awayGoals,
  btts:forecast.btts,over15:forecast.over15,over25:forecast.over25,over35:forecast.over35,
  exactScore:forecast.exactScore,rho:forecast.rho,
  drawAdjustment,
  games,leagueMatches:state.matches,
  elo:elo.elo,
  h2hSample:h2hHome.sample,
  components,componentRates,agreement,
  nudges:{home:nudgeHome,away:nudgeAway},
  componentWeights:w,
  cutoff:typeof cutoff==='number'?new Date(cutoff).toISOString():cutoff
 };
}
