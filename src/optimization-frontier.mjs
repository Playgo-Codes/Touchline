// Joint optimization frontier evaluator (mission §9). Given a set of settled
// predictions (each with the model's top-outcome probability and whether it was
// correct), sweep recommendation coverage from 10% to 100% and report the
// accuracy + Wilson 95% CI + settled count at each level. This is the
// accuracy-coverage frontier: it shows where accuracy degrades as coverage
// rises and whether the 85/90/99 joint target is reachable.
//
// Pure + side-effect free. No fabrication: a level with no predictions above the
// implied threshold reports null accuracy. Predictions are ranked by descending
// top-outcome probability (the most confident picks are recommended first).

import {wilsonInterval} from './confidence-interval.mjs';

export const FRONTIER_COVERAGE_LEVELS=Object.freeze([0.10,0.20,0.30,0.40,0.50,0.60,0.70,0.75,0.80,0.85,0.90,0.95,1.00]);

// Compute the accuracy-coverage frontier. Each prediction: {probability, correct}.
// `probability` is the calibrated probability assigned to the recommended (top)
// outcome; `correct` is whether that outcome happened. At each coverage level the
// most-confident `level * N` predictions are treated as recommended.
export function frontier(predictions,levels=FRONTIER_COVERAGE_LEVELS){
 const preds=(Array.isArray(predictions)?predictions:[])
  .filter(p=>p&&Number.isFinite(p.probability)&&typeof p.correct==='boolean');
 const sorted=[...preds].sort((a,b)=>b.probability-a.probability);
 const total=sorted.length;
 return (Array.isArray(levels)?levels:FRONTIER_COVERAGE_LEVELS).map(level=>{
  const n=Math.round(level*total);
  const slice=sorted.slice(0,n);
  const settled=slice.length;
  const won=slice.filter(p=>p.correct).length;
  const accuracy=settled?won/settled:null;
  const ci=settled?wilsonInterval(won,settled):null;
  return {
   coverageTarget:level,
   coverage:total?settled/total:0,
   settled,
   won,
   lost:settled-won,
   accuracy,
   confidence95:ci,
   meets85:accuracy!=null&&accuracy>=0.85,
  };
 });
}

// Summarize the frontier vs the 85/90/99 joint target. Reports the best win
// rate achievable at >=90% coverage, whether the joint target is reached, and
// the largest single accuracy drop between consecutive levels (where coverage
// hurts accuracy most). Used by the iteration report (mission §13).
export function frontierSummary(points){
 const list=Array.isArray(points)?points:[];
 const at90Plus=list.filter(p=>p.coverageTarget>=0.90).sort((a,b)=>a.coverageTarget-b.coverageTarget);
 const at90=at90Plus[0]||null;
 const jointReached=Boolean(at90&&at90.accuracy!=null&&at90.accuracy>=0.85&&at90.coverage>=0.90&&at90.settled>=500);
 const bestWinRateAt90Coverage=at90&&Number.isFinite(at90.accuracy)?at90.accuracy:null;
 let worstDrop=null;
 for(let i=1;i<list.length;i++){
  const a=list[i-1].accuracy,b=list[i].accuracy;
  if(Number.isFinite(a)&&Number.isFinite(b)){
   const drop=a-b;
   if(!worstDrop||drop>worstDrop.drop)worstDrop={from:list[i-1].coverageTarget,to:list[i].coverageTarget,drop:Math.round(drop*1e6)/1e6};
  }
 }
 return {
  joint85x90x99Reached:jointReached,
  bestWinRateAt90Coverage,
  at90,
  worstAccuracyDrop:worstDrop,
  note:jointReached
   ?'Joint 85/90/99 target reached on this frontier (>=500 settled at >=90% coverage).'
   :'Joint 85/90/99 target NOT reached on this frontier; report the measured frontier and the scientific limitation.',
 };
}
