import {feedLeagues} from './live.mjs';
const KEY='learning-registry:v1';
export async function readLearningRegistry(storage){
 const saved=await storage.get(KEY);
 return saved??{version:1,revision:0,competitions:feedLeagues.map(([name,code])=>({name,code,state:'legacy',provider:'ESPN'})),updatedAt:null};
}
export async function registerDiscoveries(storage,candidates,now=Date.now()){
 const registry=await readLearningRegistry(storage),byCode=new Map(registry.competitions.map(r=>[r.code,r]));
 let added=0,conflicts=0;
 for(const c of candidates.slice(0,100)){
 if(typeof c?.code!=='string'||!/^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(c.code)||c.code.length>80||typeof c.name!=='string'||!c.name.trim()||c.name.length>150||c.provider!=='ESPN')continue;
 const prior=byCode.get(c.code);
 if(prior){if(prior.name!==c.name)conflicts++;continue;}
 if(byCode.size>=1000)break;
 byCode.set(c.code,{code:c.code,name:c.name.trim(),provider:'ESPN',state:'candidate',discoveredAt:new Date(now).toISOString()});added++;
 }
 const next={...registry,revision:registry.revision+(added?1:0),competitions:[...byCode.values()],updatedAt:new Date(now).toISOString()};
 if(added)await storage.put(KEY,next);
 return {revision:next.revision,added,conflicts,candidates:next.competitions.filter(c=>c.state==='candidate').length};
}
