const metrics={GK:{saves:1,cleanSheets:3,goalsConceded:-1},DF:{tackles:1,interceptions:1,clearances:0.5,goals:3},MF:{keyPasses:1,assists:3,interceptions:1,goals:3},FW:{goals:4,assists:2,shotsOnTarget:0.5}};
export function rankPlayers(rows,{minMinutes=900}={}){
 const groups=new Map(),seen=new Map(),conflicts=new Set();
 for(const r of rows||[]){
 const weights=metrics[r?.position];
 if(!weights||!r.id||!r.name||!r.league||!r.season||!r.provenance?.provider||!r.provenance?.recordId||!Number.isFinite(r.minutes)||r.minutes<minMinutes||!Object.keys(weights).every(k=>Number.isFinite(r.stats?.[k])&&r.stats[k]>=0))continue;
 const key=JSON.stringify([r.league,r.season,r.position,r.id]);
 const signature=JSON.stringify([r.minutes,...Object.keys(weights).map(k=>r.stats[k])]);
 if(seen.has(key)){if(seen.get(key).signature!==signature)conflicts.add(key);continue;}
 seen.set(key,{r,signature});
 }
 for(const [key,{r}] of seen){
 if(conflicts.has(key))continue;
 const score=90/r.minutes*Object.entries(metrics[r.position]).reduce((sum,[k,w])=>sum+w*r.stats[k],0);
 const group=JSON.stringify([r.league,r.season,r.position]);
 if(!groups.has(group))groups.set(group,[]);
 groups.get(group).push({id:r.id,name:r.name,league:r.league,season:r.season,position:r.position,minutes:r.minutes,score});
 }
 return {method:'experimental-position-per90-v1',minMinutes,conflicts:conflicts.size,groups:[...groups.values()].map(g=>g.sort((a,b)=>b.score-a.score||String(a.id).localeCompare(String(b.id))).map((p,i)=>({...p,rank:i+1})))};
}

export function rankGlobalPlayers(rows,{minMinutes=900}={}){
 const seen=new Map(),bad=new Set(),combined=new Map();
 for(const r of rows||[]){
 const w=metrics[r?.position];
 if(!w||!r.id||!r.name||!r.league||!r.season||r.provenance?.provider!=='ESPN'||!r.provenance.recordId||!Number.isFinite(r.minutes)||r.minutes<=0||!Object.keys(w).every(k=>Number.isFinite(r.stats?.[k])&&r.stats[k]>=0))continue;
 const key=JSON.stringify([r.id,r.season,r.league]),sig=JSON.stringify([r.position,r.minutes,...Object.keys(w).map(k=>r.stats[k])]);
 if(seen.has(key)){if(seen.get(key).sig!==sig)bad.add(key);continue;}seen.set(key,{r,sig});
 }
 for(const [key,{r}] of seen){
 const k=JSON.stringify([r.id,r.season]);const p=combined.get(k)||{...r,league:'All competitions',minutes:0,stats:Object.fromEntries(Object.keys(metrics[r.position]).map(k=>[k,0])),competitions:[],invalid:false};
 if(bad.has(key)||p.position!==r.position)p.invalid=true;
 else {p.minutes+=r.minutes;for(const m of Object.keys(p.stats))p.stats[m]+=r.stats[m];p.competitions.push(r.league);}
 combined.set(k,p);
 }
 const eligible=[...combined.values()].filter(p=>!p.invalid);
 const result=rankPlayers(eligible,{minMinutes});
 const lookup=new Map(eligible.map(p=>[JSON.stringify([p.id,p.season]),p]));
 for(const p of result.groups.flat()){const source=lookup.get(JSON.stringify([p.id,p.season]));p.competitions=source.competitions;p.stats=source.stats;}
 return {...result,method:'experimental-global-position-per90-v1',conflicts:bad.size,scope:'Combined supported competitions; same-position comparison only'};
}
