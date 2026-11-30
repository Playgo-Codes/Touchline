export function evidenceScore({verification,games,historyDate,consensus,h2hCount},now=Date.now()){
 const age=now-Date.parse(historyDate);
 const components={internalChecks:verification?.passed===true?30:0,venueSample:Array.isArray(games)&&games.length===2&&games.every(n=>Number.isInteger(n)&&n>=0)?Math.min(30,Math.min(...games)*3):0,freshness:Number.isFinite(age)&&age>=0&&age<=86400000?20*(1-age/86400000):0,agreement:consensus?.state==='agreement'?10:0,headToHead:Number.isInteger(h2hCount)?Math.max(0,Math.min(10,h2hCount*2)):0};
 return {score:Math.round(Object.values(components).reduce((a,b)=>a+b,0)),components,eligible:verification?.passed===true,version:'evidence-v1',scope:'Heuristic evidence coverage; not a probability of winning or independent verification'};
}
