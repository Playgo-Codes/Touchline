import {h2hModel} from './h2h-model.mjs';
import {challenger} from './challenger.mjs';
import {compareModels} from './model-comparison.mjs';
import {estimateGoals} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
import {ensemble} from './ensemble.mjs';
import {dixonColesCandidate,eloCandidate,evaluateCandidates} from './model-candidates.mjs';

export function backtest(matches){
 const unique=new Map();
 for(const m of matches){
  if(!m.league||!m.home||!m.away||m.home===m.away||!/^\d{4}-\d{2}-\d{2}$/.test(m.date)||!Number.isFinite(Date.parse(m.date))||![m.homeGoals,m.awayGoals].every(x=>Number.isInteger(x)&&x>=0))throw Error('Invalid historical match');
  const key=JSON.stringify([m.league,m.date,m.home,m.away]);
  const old=unique.get(key);
  if(old&&(old.homeGoals!==m.homeGoals||old.awayGoals!==m.awayGoals))throw Error('Conflicting historical result');
  unique.set(key,m);
 }
 const rows=[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date));
 const leagues=new Map(),predictions=[],skipped=[];
 for(const m of rows){
  const prior=leagues.get(m.league)||[];
  const training=prior.filter(r=>r.date<m.date);
  const estimate=estimateGoals(training,m.home,m.away,m.date);
  if(estimate){
   const p=probabilityForecast(m.home,m.away,estimate);
   const shadow=challenger(training,m.home,m.away,m.date,estimate);
   const actual=m.homeGoals>m.awayGoals?0:m.homeGoals===m.awayGoals?1:2;
   const counts=[1,1,1];
   for(const r of training)counts[r.homeGoals>r.awayGoals?0:r.homeGoals===r.awayGoals?1:2]++;
   const h2hShadow=h2hModel(training,m.home,m.away,m.date,estimate);
   const ensembleShadow=ensemble({home:m.home,away:m.away,probs:p.probs,recommendation:p.recommendation},shadow,h2hShadow);
   predictions.push({league:m.league,date:m.date,home:m.home,away:m.away,actual,actualScore:m.homeGoals+'-'+m.awayGoals,actualBTTS:m.homeGoals>0&&m.awayGoals>0,probs:p.probs,challenger:shadow,h2hShadow,ensembleShadow,dixonColes:dixonColesCandidate(training,m.home,m.away,estimate),eloShadow:eloCandidate(training,m.home,m.away),baseline:counts.map(n=>n/(training.length+3)),recommendation:p.recommendation,exactScore:p.exactScore,btts:p.btts,trainingMatches:training.length,trainingThrough:training.at(-1)?.date||null,model:p.model});
  }else skipped.push({league:m.league,date:m.date,home:m.home,away:m.away,reason:'Insufficient pre-match evidence'});
  prior.push(m);leagues.set(m.league,prior);
 }
 const comparison=compareModels(predictions.map(p=>({forecast:p,result:{actual:p.actual}})));
 const competitionModels=Object.fromEntries([...new Set(rows.map(row=>row.league))].map(league=>[league,evaluateCandidates(predictions.filter(prediction=>prediction.league===league),rows.filter(row=>row.league===league).length)]));
 return {h2hComparison:compareModels(predictions.map(p=>({forecast:p,result:{actual:p.actual}})),'h2hShadow'),comparison,models:evaluateCandidates(predictions,rows.length),competitionModels,model:'venue-poisson-v1',method:'walk-forward-strict-date',total:rows.length,evaluated:predictions.length,skipped:skipped.length,predictions,exclusions:skipped};
}
