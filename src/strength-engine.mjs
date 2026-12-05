// Advanced team-strength engine (Phases 3-8).
//
// Implements a chronological, incremental multi-model strength system:
//   1. Time-decayed venue-split attack/defence ratings (Dixon-Coles style
//      exponential decay, shrunk toward league averages for small samples).
//   2. Margin-of-victory Elo with home advantage, poolable across leagues.
//   3. Dixon-Coles low-score correlation (rho) estimated with decay weights.
//   4. Recency-form and head-to-head nudges with bounded influence.
//
// Invariants:
//   - Forecasts use only matches dated strictly BEFORE the cutoff (no leakage).
//   - Deterministic: same input -> same output.
//   - Output probabilities are normalised to sum exactly to 1.
//   - Never fabricates: returns null when evidence is insufficient.
//
// The streaming aggregates age exponentially toward each new match date, so a
// single forward pass yields every team's decayed state at any cutoff in O(1).
//
// Status: validated by training/backtest-ensemble.mjs (walk-forward,
// chronological, untouched holdout). Registered in model-policy.mjs.

import {teamKey} from './multi-league.mjs';

export const STRENGTH_DEFAULTS=Object.freeze({
 halfLifeDays:210,          // Exponential decay half-life for rating evidence.
 eloK:24,                   // Elo update factor.
 eloHomeAdvantage:65,       // Elo home advantage in rating points.
 eloInit:1500,              // New-team Elo.
 eloPerGoalDiff:320,        // Elo difference per unit of expected goal difference.
 poolTotalGoals:2.62,       // Pooled expected total goals when league unknown.
 poolHomeAdvantageFactor:0.6, // Cups: neutral-ish venues and two-leg ties damp home advantage.
 minimumLeagueMatches:40,   // Minimum same-league matches before forecasting.
 minimumPoolMatches:20,     // Minimum pooled matches before cross-competition forecasts.
 minimumVenueGames:4,       // Minimum venue samples per team (league mode).
 minimumPoolGames:5,        // Minimum pooled games per team (cross mode).
 shrinkGames:10,            // Sample weight at which ratings reach full strength.
 formWindow:10,             // Recent-form window (matches).
 formWeight:0.15,           // Maximum multiplicative form nudge.
 h2hWindow:6,               // Head-to-head meetings considered.
 h2hWeight:0.10,            // Maximum multiplicative head-to-head nudge.
 h2hMinimumMeetings:3,      // Fewer meetings -> head-to-head ignored.
 rhoClamp:0.15,             // Dixon-Coles rho bounds (+/-).
 drawInflation:1.0,         // Draw recalibration factor: fitted on the tuning window by log loss;
                            // the best factor was exactly 1.0 (draw probabilities already calibrated:
                            // predicted 25.7% vs observed 26.2%), so no adjustment ships. Kept as a
                            // parameter for future re-validation (training/draw-calibration-analysis.mjs).
 goalClampMin:0.15,goalClampMax:4.0,
 leagueGoalsMin:0.3,leagueGoalsMax:4.5
});

const DAY=86400000;
const dayOf=value=>new Date(value).toISOString().slice(0,10);
const validGoals=g=>Number.isInteger(g)&&g>=0&&g<=30;
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));

function cleanKeyed(matches){
 return (Array.isArray(matches)?matches:[]).filter(m=>m&&typeof m.date==='string'
  &&Number.isFinite(Date.parse(m.date))&&typeof m.home==='string'&&typeof m.away==='string'
  &&teamKey(m.home)&&teamKey(m.away)&&teamKey(m.home)!==teamKey(m.away)
  &&validGoals(m.homeGoals)&&validGoals(m.awayGoals))
  .map(m=>({date:m.date,home:m.home,away:m.away,homeGoals:m.homeGoals,awayGoals:m.awayGoals,
   league:typeof m.league==='string'?m.league:null,homeKey:teamKey(m.home),awayKey:teamKey(m.away)}));
}

/** Matches sorted by date with deterministic identity tie-breaks. */
export function chronological(matches){
 return cleanKeyed(matches).sort((a,b)=>a.date.localeCompare(b.date)
  ||a.homeKey.localeCompare(b.homeKey)||a.awayKey.localeCompare(b.awayKey));
}

function newTeam(){
 return {sh:0,ch:0,wh:0,sa:0,ca:0,wa:0,games:0,elo:STRENGTH_DEFAULTS.eloInit,form:[]};
}

/**
 * Streaming strength book. add() each completed match in date order; snapshot()
 * produces decayed ratings for any cutoff >= last processed match date.
 */
export class StrengthBook{
 constructor(options={}){
  this.cfg={...STRENGTH_DEFAULTS,...options};
  this.rate=Math.LN2/this.cfg.halfLifeDays;
  this.teams=new Map();
  this.h2h=new Map();
  this.last=0;         // last processed timestamp
  this.totals={hg:0,ag:0,w:0};
  this.low={w00:0,w01:0,w10:0,w11:0,w:0};
  this.count=0;
  this.seen=new Set();
 }
 ageTo(t){
  if(t<=this.last||this.last===0)return;
  const factor=Math.exp(-this.rate*(t-this.last)/DAY);
  for(const team of this.teams.values()){
   team.sh*=factor;team.ch*=factor;team.wh*=factor;
   team.sa*=factor;team.ca*=factor;team.wa*=factor;
  }
  this.totals.hg*=factor;this.totals.ag*=factor;this.totals.w*=factor;
  this.low.w00*=factor;this.low.w01*=factor;this.low.w10*=factor;this.low.w11*=factor;this.low.w*=factor;
  this.last=t;
 }
 add(match){
  const t=Date.parse(match.date);
  if(!Number.isFinite(t))return;
  const homeKey=teamKey(match.home),awayKey=teamKey(match.away);
  if(!homeKey||!awayKey||homeKey===awayKey||t<this.last||!validGoals(match.homeGoals)||!validGoals(match.awayGoals))return;
  const key=JSON.stringify([dayOf(t),match.league??null,homeKey,awayKey]);
  if(this.seen.has(key))return;
  this.seen.add(key);
  this.ageTo(t);
  const h=this.teams.get(homeKey)??newTeam();
  const a=this.teams.get(awayKey)??newTeam();
  // Venue-split goal evidence (weight 1 at match date, decays going forward).
  h.sh+=match.homeGoals;h.ch+=match.awayGoals;h.wh+=1;
  a.sa+=match.awayGoals;a.ca+=match.homeGoals;a.wa+=1;
  h.games++;a.games++;
  // Recency form window (most recent first on query).
  h.form.unshift({t,gf:match.homeGoals,ga:match.awayGoals,venue:'home'});
  if(h.form.length>this.cfg.formWindow*2)h.form.length=this.cfg.formWindow*2;
  a.form.unshift({t,gf:match.awayGoals,ga:match.homeGoals,venue:'away'});
  if(a.form.length>this.cfg.formWindow*2)a.form.length=this.cfg.formWindow*2;
  // Margin-of-victory Elo.
  const expected=1/(1+10**(-((h.elo+this.cfg.eloHomeAdvantage-a.elo)/400)));
  const actual=match.homeGoals>match.awayGoals?1:match.homeGoals===match.awayGoals?0.5:0;
  const margin=Math.min(3,1+Math.abs(match.homeGoals-match.awayGoals)*0.15);
  const delta=this.cfg.eloK*margin*(actual-expected);
  h.elo+=delta;a.elo-=delta;
  this.teams.set(homeKey,h);this.teams.set(awayKey,a);
  // Head-to-head log (both orientations).
  const key1=homeKey+'|'+awayKey,key2=awayKey+'|'+homeKey;
  this.h2h.set(key1,(this.h2h.get(key1)||[]).concat({t,gf:match.homeGoals,ga:match.awayGoals}));
  this.h2h.set(key2,(this.h2h.get(key2)||[]).concat({t,gf:match.awayGoals,ga:match.homeGoals}));
  // League totals and low-score cells (decay-weighted).
  this.totals.hg+=match.homeGoals;this.totals.ag+=match.awayGoals;this.totals.w+=1;
  const score=match.homeGoals+'-'+match.awayGoals;
  if(['0-0','0-1','1-0','1-1'].includes(score)){
   this.low.w+=1;
   if(score==='0-0')this.low.w00+=1;
   else if(score==='0-1')this.low.w01+=1;
   else if(score==='1-0')this.low.w10+=1;
   else this.low.w11+=1;
  }
  this.count++;
  this.last=t;
 }
 addAll(matches){for(const m of chronological(matches))this.add(m);}
 /** Decayed snapshot at cutoff (ratings only reflect strictly prior matches). */
 snapshot(cutoff){
  const t=typeof cutoff==='number'?cutoff:Date.parse(cutoff);
  if(!Number.isFinite(t))return null;
  // Cannot reconstruct a state earlier than the last processed match: refuse
  // rather than extrapolate backwards (leakage and integrity guard).
  if(this.last>0&&t<=this.last)return null;
  const factor=this.last&&t>this.last?Math.exp(-this.rate*(t-this.last)/DAY):1;
  const totals={hg:this.totals.hg*factor,ag:this.totals.ag*factor,w:this.totals.w*factor};
  if(totals.w<=0)return null;
  const low={w00:this.low.w00*factor,w01:this.low.w01*factor,w10:this.low.w10*factor,w11:this.low.w11*factor,w:this.low.w*factor};
  const leagueHomeGoals=clamp(totals.hg/totals.w,this.cfg.leagueGoalsMin,this.cfg.leagueGoalsMax);
  const leagueAwayGoals=clamp(totals.ag/totals.w,this.cfg.leagueGoalsMin,this.cfg.leagueGoalsMax);
  
  // Decay-weighted Dixon-Coles rho grid search on low-score cells.
  let rho=0,best=-Infinity;
  for(let step=-15;step<=15;step++){
   const r=step/100;
   const tau00=1-leagueHomeGoals*leagueAwayGoals*r,tau01=1+leagueHomeGoals*r,tau10=1+leagueAwayGoals*r,tau11=1-r;
   const ll=[['00',tau00,low.w00],['01',tau01,low.w01],['10',tau10,low.w10],['11',tau11,low.w11]]
    .reduce((sum,[,tau,count])=>tau>0?sum+count*Math.log(tau):-Infinity,0);
   if(ll>best){best=ll;rho=clamp(r,-this.cfg.rhoClamp,this.cfg.rhoClamp);}
  }
  const cfg=this.cfg;
  const team=key=>{
   const s=this.teams.get(key);
   if(!s)return {present:false,games:0,elo:cfg.eloInit,
    homeAttack:leagueHomeGoals,homeDefence:leagueAwayGoals,awayAttack:leagueAwayGoals,awayDefence:leagueHomeGoals,
    weightedHomeGames:0,weightedAwayGames:0};
   const wh=s.wh*factor,wa=s.wa*factor;
   // Shrink a decayed rate toward the league mean by effective sample size.
   const shrink=(rate,weight,meanValue)=>(rate*weight+meanValue*cfg.shrinkGames)/(weight+cfg.shrinkGames);
   return {present:true,games:s.games,elo:s.elo,
    homeAttack:clamp(shrink(wh>0?s.sh/wh:leagueHomeGoals,wh,leagueHomeGoals),0.1,4.5),
    homeDefence:clamp(shrink(wh>0?s.ch/wh:leagueAwayGoals,wh,leagueAwayGoals),0.1,4.5),
    awayAttack:clamp(shrink(wa>0?s.sa/wa:leagueAwayGoals,wa,leagueAwayGoals),0.1,4.5),
    awayDefence:clamp(shrink(wa>0?s.ca/wa:leagueHomeGoals,wa,leagueHomeGoals),0.1,4.5),
    weightedHomeGames:wh,weightedAwayGames:wa};
  };
  const meetings=(homeKey,awayKey)=>{
   const rows=this.h2h.get(homeKey+'|'+awayKey)||[];
   if(!rows.length)return [];
   const decayed=rows.map(row=>{const age=Math.max(0,(t-row.t)/DAY);
    return {gf:row.gf,ga:row.ga,w:Math.exp(-this.rate*age*1.5),t:row.t};}).filter(row=>row.w>0.01);
   return decayed.slice(-this.cfg.h2hWindow);
  };
  const form=(key)=>{
   const s=this.teams.get(key);
   if(!s||!s.form.length)return null;
   let scored=0,conceded=0,points=0,weight=0;
   s.form.slice(0,this.cfg.formWindow).forEach((row,i)=>{const w=Math.exp(-this.rate*(t-row.t)/DAY);
    scored+=w*row.gf;conceded+=w*row.ga;points+=w*(row.gf>row.ga?3:row.gf===row.ga?1:0);weight+=w;});
   return weight>0?{games:Math.min(s.form.length,this.cfg.formWindow),scored:scored/weight,conceded:conceded/weight,points:points/weight}:null;
  };
  return {matches:this.count,leagueHomeGoals,leagueAwayGoals,leagueTotalGoals:leagueHomeGoals+leagueAwayGoals,rho,team,meetings,form,cutoff:t};
 }
}

/**
 * Poisson goal rates -> full market forecast with Dixon-Coles adjustment.
 * Returns probabilities that sum to exactly 1 (post normalisation).
 */
export function marketForecastFromGoals(homeGoals,awayGoals,rho=0,goalsClamp={min:0.15,max:4}){
 if(![homeGoals,awayGoals].every(x=>Number.isFinite(x)))return null;
 const h=clamp(homeGoals,goalsClamp.min,goalsClamp.max),a=clamp(awayGoals,goalsClamp.min,goalsClamp.max);
 const maxGoals=Math.min(15,Math.max(10,Math.ceil(Math.max(h,a)+10)));
 const P=rate=>{const values=[Math.exp(-rate)];for(let i=1;i<=maxGoals;i++)values.push(values[i-1]*rate/i);const sum=values.reduce((s,v)=>s+v,0);return values.map(v=>v/sum);};
 const H=P(h),A=P(a);
 const probs=[0,0,0];let btts=0,over15=0,over25=0,over35=0,exactProbability=-1,exactScore=[0,0];
 for(let i=0;i<H.length;i++)for(let j=0;j<A.length;j++){
  let adjustment=1;
  if(rho!==0){
   if(i===0&&j===0)adjustment=1-h*a*rho;
   else if(i===0&&j===1)adjustment=1+h*rho;
   else if(i===1&&j===0)adjustment=1+a*rho;
   else if(i===1&&j===1)adjustment=1-rho;
  }
  const q=H[i]*A[j]*Math.max(0,adjustment);
  probs[i>j?0:i===j?1:2]+=q;
  if(i>0&&j>0)btts+=q;
  if(i+j>1)over15+=q;
  if(i+j>2)over25+=q;
  if(i+j>3)over35+=q;
  if(q>exactProbability){exactProbability=q;exactScore=[i,j];}
 }
 const total=probs.reduce((s,v)=>s+v,0);
 if(!(total>0)||!Number.isFinite(total))return null;
 const normalized=probs.map(v=>v/total);
 // Exact-sum invariant: set the final element so the left-to-right sum
 // (the order every consumer uses) equals exactly 1.
 const partial=normalized[0]+normalized[1];
 const corrected=1-partial;
 if(corrected>0)normalized[2]=corrected;
 else normalized[2]=Math.max(0,normalized[2]);
 if(normalized.reduce((s,v)=>s+v,0)!==1){
  const largest=normalized.indexOf(Math.max(...normalized));
  normalized[largest]+=1-normalized.reduce((s,v)=>s+v,0);
 }
 return {
  probs:normalized,
  homeGoals:h,awayGoals:a,btts:btts/total,over15:over15/total,over25:over25/total,over35:over35/total,
  exactScore:exactScore.join('-'),exactProbability:exactProbability/total,rho
 };
}
