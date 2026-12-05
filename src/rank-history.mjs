export async function saveRankHistory(storage,scope,method,rows,now=Date.now()){
 const day=new Date(now).toISOString().slice(0,10),key='rank-history:v1:'+scope;
 const prior=await storage.get(key)||[];
 const current=rows.filter(r=>Number.isInteger(r.rank)&&r.rank>0).map(r=>({id:String(r.id),rank:r.rank}));
 if(!current.length)return {day,movement:[],state:'insufficient evidence'};
 const previous=prior.filter(p=>p.day<day&&p.method===method).sort((a,b)=>b.day.localeCompare(a.day))[0];
 const old=new Map((previous?.rows||[]).map(r=>[r.id,r.rank]));
 const movement=current.map(r=>({...r,change:old.has(r.id)?old.get(r.id)-r.rank:null,isNew:Boolean(previous&&!old.has(r.id))}));
 const history=[...prior.filter(p=>p.day!==day),{day,method,rows:current}].sort((a,b)=>b.day.localeCompare(a.day)).slice(0,30);
 await storage.put(key,history);
 return {day,previousDay:previous?.day??null,movement,state:'completed'};
}
