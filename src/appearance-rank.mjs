const metrics={GK:{saves:1,goalsConceded:-1},DF:{totalGoals:2,goalAssists:2,yellowCards:-0.25,redCards:-1},MF:{totalGoals:3,goalAssists:4,shotsOnTarget:0.25,yellowCards:-0.25,redCards:-1},FW:{totalGoals:4,goalAssists:2,shotsOnTarget:0.5}};
export function rankAppearances(rows,minAppearances=10){
 const unique=new Map(),conflicts=new Set();
 for(const r of rows){
 const weights=Object.hasOwn(metrics,r.position)?metrics[r.position]:null;
 if(!weights||!r.id||!r.name||!r.season||!r.league||!Number.isInteger(r.stats?.appearances)||r.stats.appearances<=0||!Object.keys(weights).every(k=>Number.isFinite(r.stats[k])&&r.stats[k]>=0))continue;
 const key=JSON.stringify([r.id,r.season,r.league]),signature=JSON.stringify([r.position,r.stats.appearances,...Object.keys(weights).map(k=>r.stats[k])]);
 if(unique.has(key)&&unique.get(key).signature!==signature)conflicts.add(key);
 else unique.set(key,{r,signature});
 }
 const totals=new Map(),invalid=new Set();
 for(const [key,{r}] of unique){
 const id=JSON.stringify([r.id,r.season]);
 if(conflicts.has(key)){invalid.add(id);continue;}
 const t=totals.get(id)||{id:r.id,name:r.name,season:r.season,position:r.position,appearances:0,stats:{},competitions:[]};
 if(t.position!==r.position){invalid.add(id);continue;}
 t.appearances+=r.stats.appearances;t.competitions.push(r.league);
 for(const k of Object.keys(metrics[r.position]))t.stats[k]=(t.stats[k]||0)+r.stats[k];
 totals.set(id,t);
 }
 const groups=new Map();
 for(const [id,t] of totals){if(invalid.has(id)||t.appearances<minAppearances)continue;
 t.score=Object.entries(metrics[t.position]).reduce((s,[k,w])=>s+t.stats[k]*w,0)/t.appearances;
 const key=JSON.stringify([t.season,t.position]);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(t);
 }
 return {method:'experimental-per-appearance-v2',minAppearances,groups:[...groups.values()].map(g=>g.sort((a,b)=>b.score-a.score||String(a.id).localeCompare(String(b.id))).map((r,i)=>({...r,rank:i+1}))),scope:'Position-specific limited contribution score; DF/MF omit defensive and creation metrics unavailable from provider; not per-90 or cross-position'};
}
