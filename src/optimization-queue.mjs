const KEY='optimization-queue:v1';
export async function reconcileResearchQueue(storage,tasks,now=Date.now()){
 const old=await storage.get(KEY),previous=new Map((old?.tasks??[]).map(t=>[t.id,t]));
 const next=new Map();
 for(const t of tasks??[]){
 if(typeof t?.league!=='string'||!['collect-evidence','calibration-review','paired-candidate-review','monitor'].includes(t.task))continue;
 const id=JSON.stringify([t.league,t.task]),p=previous.get(id);
 next.set(id,{...p,id,league:t.league,task:t.task,sample:t.sample,state:p?.state??'pending',attempts:p?.attempts??0,createdAt:p?.createdAt??now,updatedAt:now,nextAttemptAt:p?.nextAttemptAt??now});
 }
 const result={tasks:[...next.values()],updatedAt:now,automaticPromotion:false};
 await storage.put(KEY,result);return result;
}
// Call only inside a serialized coordinator; this is not a distributed lock.
export async function executeResearchTask(storage,handlers,now=Date.now()){
 const q=await storage.get(KEY);if(!q)return {state:'empty'};
 const t=q.tasks.find(t=>(t.state==='pending'||t.state==='retry'||(t.state==='running'&&t.leaseUntil<=now))&&t.nextAttemptAt<=now&&t.attempts<3&&typeof handlers?.[t.task]==='function');
 if(!t)return {state:'idle'};
 t.state='running';t.attempts++;t.leaseUntil=now+300000;await storage.put(KEY,q);
 try{await handlers[t.task]({...t});t.state='completed';}
 catch{t.state=t.attempts>=3?'failed':'retry';t.nextAttemptAt=now+60000*2**(t.attempts-1);}
 t.updatedAt=now;delete t.leaseUntil;await storage.put(KEY,q);
 return {state:t.state,id:t.id,attempts:t.attempts,automaticPromotion:false};
}
