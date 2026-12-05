import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {rankPredictions} from '../src/ranking.mjs';

const now=Date.parse('2026-12-05T12:00:00Z');
const sizes=[100,500,1000,2000,5000];
const samples=20;
const percentile=(values,p)=>values[Math.min(values.length-1,Math.ceil(values.length*p)-1)];
const results=[];

for(const size of sizes){
 const initialRss=process.memoryUsage().rss;
 let peakRss=initialRss,errors=0;
 const fixtures=Array.from({length:size},(_,i)=>({
  league:'Synthetic Competition '+i,
  providerId:String(i),
  home:'Home '+i,
  away:'Away '+i,
  kickoff:new Date(now+((i%13)+1)*3600000).toISOString(),
  status:'upcoming',
  verification:{passed:true},
  model:'venue-poisson-v1',
  probs:[.58,.24,.18],
  games:[8,8],
  recommendation:{team:'Home '+i}
 }));
 for(let i=0;i<3;i++)rankPredictions(fixtures,now);
 const durations=[];
 for(let i=0;i<samples;i++){
  const started=performance.now();
  let ranked;
  try{ranked=rankPredictions(fixtures,now);}catch{errors++;}
  durations.push(performance.now()-started);
  if(!Array.isArray(ranked)||ranked.length!==Math.min(size,15))errors++;
  peakRss=Math.max(peakRss,process.memoryUsage().rss);
 }
 durations.sort((a,b)=>a-b);
 const timing={competitions:size,samples,errorRate:+(errors/samples).toFixed(3),p50Ms:+percentile(durations,.50).toFixed(3),p95Ms:+percentile(durations,.95).toFixed(3),p99Ms:+percentile(durations,.99).toFixed(3),peakRssDeltaMiB:+((peakRss-initialRss)/(1024*1024)).toFixed(2)};
 results.push(timing);
 assert.equal(errors,0,`${size}-competition workload had unexpected outputs`);
}

console.log(JSON.stringify({benchmark:'in-process synthetic prediction ranking',generatedAt:new Date().toISOString(),results},null,2));
assert.ok(results.at(-1).p95Ms<2000,'5,000-competition ranking p95 exceeded 2,000 ms');
