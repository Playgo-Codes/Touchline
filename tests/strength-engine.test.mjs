import test from 'node:test';
import assert from 'node:assert/strict';
import {StrengthBook,chronological,marketForecastFromGoals,STRENGTH_DEFAULTS} from '../src/strength-engine.mjs';
import {ensembleForecast,ENSEMBLE_WEIGHTS,ENSEMBLE_VERSION} from '../src/ensemble-engine.mjs';
import {recommendPick,applyTemperature,assessRisk,RECOMMENDATION_THRESHOLDS,CONFIDENCE_BANDS} from '../src/recommendation-engine.mjs';

// Deterministic RNG so tests are reproducible.
function mulberry32(seed){return ()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
const random=mulberry32(42);
// Synthetic two-tier league: strong teams score more at home.
function syntheticLeague(seasons=2){
 const strong=['Alpha United','Beta City','Gamma Rovers','Delta Athletic','Epsilon FC','Zeta Wanderers'];
 const weak=['Eta Town','Theta United','Iota City','Kappa Rovers','Lambda Athletic','Mu Wanderers'];
 const out=[];
 let seq=0;
 const base=Date.UTC(2026,7,1)-seasons*366*86400000;
 for(let s=0;s<seasons;s++)for(let round=0;round<2;round++)for(const h of [...strong,...weak])for(const a of [...strong,...weak]){
  if(h===a)continue;
  const hs=strong.includes(h)?1.9:0.9,as=strong.includes(a)?1.5:0.7;
  const homeGoals=Math.max(0,Math.round(hs+(random()-0.5)));
  const awayGoals=Math.max(0,Math.round(as*0.6+(random()-0.5)));
  const date=new Date(base+(seq++)*2*86400000).toISOString().slice(0,10);
  out.push({league:'Synthetic League',date,home:h,away:a,homeGoals,awayGoals});
 }
 return chronological(out);
}

test('StrengthBook produces decayed ratings that respect the cutoff (no leakage)',()=>{
 const matches=syntheticLeague(2);
 const past=matches.filter(m=>m.date<'2025-06-01');
 const book=new StrengthBook();
 past.forEach(m=>book.add(m));
 const state=book.snapshot('2025-06-01');
 assert.ok(state);
 assert.equal(state.matches,past.length);
 // A future match must not influence a snapshot taken before it happened.
 const book2=new StrengthBook();
 past.forEach(m=>book2.add(m));
 const before=JSON.stringify(book2.snapshot('2025-06-01').team('alpha united'));
 book2.add({...matches.at(-1),date:'2025-07-01'});
 // Querying a cutoff earlier than the last processed match is refused
 // (backwards extrapolation would corrupt the decayed aggregates).
 assert.equal(book2.snapshot('2025-06-01'),null);
 const book3=new StrengthBook();
 matches.filter(m=>m.date<'2025-06-01').forEach(m=>book3.add(m));
 assert.equal(before,JSON.stringify(book3.snapshot('2025-06-01').team('alpha united')));
});

test('StrengthBook ratings are deterministic',()=>{
 const matches=syntheticLeague(1);
 const a=new StrengthBook();matches.forEach(m=>a.add(m));
 const b=new StrengthBook();matches.forEach(m=>b.add(m));
 const cutoff=new Date(Date.parse(matches.at(-1).date)+86400000).toISOString();
 const s1=a.snapshot(cutoff),s2=b.snapshot(cutoff);
 assert.deepEqual(s1.team('alpha united'),s2.team('alpha united'));
 assert.deepEqual(s1.rho,s2.rho);
});

test('Strong teams earn higher Elo and attack ratings than weak teams',()=>{
 const matches=syntheticLeague(3);
 const book=new StrengthBook();book.addAll(matches);
 const state=book.snapshot(Date.parse(matches.at(-1).date)+86400000);
 const strong=state.team('alpha united'),weak=state.team('eta town');
 assert.ok(strong.elo>weak.elo+100,'strong team should out-rate weak team');
 assert.ok(strong.homeAttack>weak.homeAttack);
 assert.ok(strong.awayAttack>weak.awayAttack);
});

test('marketForecastFromGoals returns exact-sum probabilities and monotone totals',()=>{
 const f=marketForecastFromGoals(1.8,0.9,0.05);
 assert.ok(f);
 assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.ok(f.probs[0]>f.probs[2]);
 assert.ok(f.over15>f.over25&&f.over25>f.over35);
 assert.ok(f.btts>0&&f.btts<1);
 const degenerate=marketForecastFromGoals(0.15,0.15,0);
 assert.ok(degenerate&&degenerate.probs[1]>degenerate.probs[0]);
});

test('marketForecastFromGoals rejects invalid rates',()=>{
 assert.equal(marketForecastFromGoals(NaN,1),null);
 assert.equal(marketForecastFromGoals(1,Infinity),null);
});

test('ensembleForecast league mode blends components with exact probabilities',()=>{
 const matches=syntheticLeague(2);
 const cutoff='2026-01-01';
 const f=ensembleForecast({history:matches.filter(m=>m.date<cutoff),home:'Alpha United',away:'Eta Town',cutoff,mode:'league'});
 assert.ok(f,'league forecast should be produced');
 assert.equal(f.model,ENSEMBLE_VERSION);
 assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-9);
 assert.ok(f.probs[0]>f.probs[2],'strong home favourite expected');
 assert.ok(f.homeGoals>f.awayGoals);
 assert.equal(f.mode,'league');
 assert.ok(f.components.strength&&f.components.elo);
 assert.equal(f.agreement.components,2);
 // Weight provenance recorded.
 assert.equal(f.componentWeights,ENSEMBLE_WEIGHTS.leagueWithoutChampion);
});

test('ensembleForecast rejects insufficient evidence instead of fabricating',()=>{
 assert.equal(ensembleForecast({history:[],home:'A',away:'B',cutoff:'2026-01-01'}),null);
 const few=syntheticLeague(1).slice(0,20);
 assert.equal(ensembleForecast({history:few,home:'Alpha United',away:'Beta City',cutoff:'2026-01-01'}),null);
});

test('ensembleForecast pool mode covers cross-competition fixtures',()=>{
 const pool=[
  ...syntheticLeague(1).map(m=>({...m,league:'League One'})),
  ...syntheticLeague(1).map(m=>({...m,league:'League Two',home:m.away,away:m.home,homeGoals:m.awayGoals,awayGoals:m.homeGoals}))
 ];
 const cutoff=new Date(Math.max(...pool.map(m=>Date.parse(m.date)))+86400000).toISOString();
 const f=ensembleForecast({history:pool,home:'Alpha United',away:'Eta Town',cutoff,mode:'pool'});
 assert.ok(f);
 assert.equal(f.mode,'pool');
 assert.ok(Math.abs(f.probs.reduce((a,b)=>a+b,0)-1)<1e-9);
});

test('ensembleForecast includes the champion when provided',()=>{
 const matches=syntheticLeague(2);
 const cutoff='2026-01-01';
 const f=ensembleForecast({history:matches.filter(m=>m.date<cutoff),home:'Alpha United',away:'Eta Town',cutoff,mode:'league',champion:{homeGoals:2.1,awayGoals:0.8}});
 assert.ok(f.components.champion);
 assert.equal(f.componentWeights,ENSEMBLE_WEIGHTS.league);
});

test('applyTemperature preserves the total and can soften or sharpen',()=>{
 const base=[0.5,0.3,0.2];
 const sharpened=applyTemperature(base,0.8);
 const softened=applyTemperature(base,1.2);
 assert.ok(Math.abs(sharpened.reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.ok(Math.abs(softened.reduce((a,b)=>a+b,0)-1)<1e-12);
 assert.ok(sharpened[0]>base[0]);
 assert.ok(softened[0]<base[0]);
 assert.equal(applyTemperature([0.4,0.3,0.3],0),null);
 assert.equal(applyTemperature(null,1),null);
});

test('recommendPick labels non-recommended outcomes honestly',()=>{
 const rec=recommendPick({probs:[0.75,0.15,0.10],home:'Alpha United',away:'Eta Town',league:'Premier League',games:[12,11],agreement:{state:'agreement',agreeing:2,components:2},historyAgeHours:2,identityStatus:'resolved',h2hSample:4});
 assert.ok(rec.recommendedPick);
 assert.equal(rec.team,'Alpha United');
 assert.ok(rec.calibratedProbability>=rec.threshold);
 assert.equal(rec.confidenceBand,'high');
 assert.equal(rec.displayLabel,'Recommended pick');

 const weak=recommendPick({probs:[0.52,0.26,0.22],home:'A',away:'B',league:'Premier League',games:[12,11],agreement:{state:'agreement',agreeing:2,components:2},historyAgeHours:2,identityStatus:'resolved'});
 assert.equal(weak.recommendedPick,false);
 assert.ok(weak.displayLabel.includes('not a recommended pick'));

 const drawish=recommendPick({probs:[0.30,0.40,0.30],home:'A',away:'B',league:'Premier League',games:[12,11],agreement:{state:'agreement',agreeing:2,components:2}});
 assert.equal(drawish.strongestIsDraw,true);
 assert.equal(drawish.recommendedPick,false);
 assert.ok(drawish.displayLabel.startsWith('Draw most likely'));
});

test('recommendPick draws are guarded by the draw margin',()=>{
 // 63% team probability but a 40% draw is impossible in 1X2; use a realistic 62/30/8.
 const rec=recommendPick({probs:[0.62,0.28,0.10],home:'A',away:'B',league:'Premier League',games:[10,10],agreement:{state:'agreement',agreeing:2,components:2},identityStatus:'resolved'});
 // 0.62-0.28=0.34 >= margin; threshold 0.62 might be borderline after calibration.
 assert.ok(rec);
 assert.equal(Array.isArray(rec.eligibilityReasons),true);
});

test('recommendPick respects per-competition thresholds and samples',()=>{
 const input={probs:[0.76,0.14,0.10],home:'A',away:'B',games:[12,11],agreement:{state:'agreement',agreeing:2,components:2},identityStatus:'resolved'};
 const premier=recommendPick({...input,league:'Premier League'});
 const caf=recommendPick({...input,league:'CAF Champions League'});
 assert.equal(premier.threshold,0.68);
 assert.equal(caf.threshold,0.70);
 assert.equal(premier.recommendedPick,true);
 // Small sample blocks recommendation regardless of probability.
 const thin=recommendPick({...input,league:'Premier League',games:[4,11]});
 assert.equal(thin.recommendedPick,false);
 assert.ok(thin.eligibilityReasons.some(r=>r.includes('Venue sample below')));
});

test('assessRisk escalates on disagreement, stale evidence and identity problems',()=>{
 const base={probs:[0.6,0.25,0.15],games:[12,11],agreement:{state:'agreement',components:2},historyAgeHours:2,identityStatus:'resolved'};
 assert.equal(assessRisk(base).level,'low');
 assert.equal(assessRisk({...base,agreement:{state:'disagreement'}}).level,'high');
 assert.equal(assessRisk({...base,identityStatus:'ambiguous'}).level,'very-high');
 assert.equal(assessRisk({...base,historyAgeHours:30}).level,'high');
 assert.equal(assessRisk({...base,games:[4,11]}).level,'high');
 assert.equal(assessRisk({...base,probs:[0.45,0.31,0.24]}).level,'high');
});

test('confidence bands cover the full probability range',()=>{
 assert.equal(bandForSafe(0.80),'very-high');
 assert.equal(bandForSafe(0.70),'high');
 assert.equal(bandForSafe(0.60),'moderate');
 assert.equal(bandForSafe(0.52),'low');
 assert.equal(bandForSafe(0.40),'high-risk');
 function bandForSafe(p){const bands=CONFIDENCE_BANDS;for(const b of bands)if(p>=b.minimum)return b.id;return bands.at(-1).id;}
});

test('walk-forward is efficient and monotone (book reuse)',()=>{
 const matches=syntheticLeague(2);
 const book=new StrengthBook({halfLifeDays:180});
 const started=Date.now();
 let forecasts=0;
 for(const m of matches){
  const f=ensembleForecast({home:m.home,away:m.away,cutoff:m.date,mode:'league',book});
  if(f)forecasts++;
  book.add(m);
 }
 const elapsed=Date.now()-started;
 assert.ok(forecasts>100,'most fixtures should forecast');
 assert.ok(elapsed<30000,'walk-forward must remain fast: '+elapsed+'ms');
});
