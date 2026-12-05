const kinds=new Set(['attack','dangerous_attack','counterattack','goal','shot_on_target','shot_off_target','save','free_kick','corner','penalty','offside','yellow_card','red_card','substitution','var','possession','half_time','full_time']);
export function normalizeInstrumentEvent(raw,matchId){
 if(typeof matchId!=='string'||!matchId||!raw||raw.matchId!==matchId||typeof raw.id!=='string'||!raw.id||!kinds.has(raw.kind)||!Number.isSafeInteger(raw.revision)||raw.revision<0||!Number.isFinite(raw.timestamp)||raw.timestamp<0)return null;
 if(raw.side!==null&&raw.side!=='home'&&raw.side!=='away')return null;
 const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=100&&p.y>=0&&p.y<=100?{x:p.x,y:p.y}:null;
 return {matchId,id:raw.id,kind:raw.kind,revision:raw.revision,timestamp:raw.timestamp,side:raw.side,withdrawn:raw.withdrawn===true,from:point(raw.from),to:point(raw.to)};
}
export function reduceInstrumentEvents(previous, incoming, matchId){
 const events=new Map();
 for(const raw of [...previous,...incoming]){
  const e=normalizeInstrumentEvent(raw,matchId);if(!e)continue;
  const old=events.get(e.id);
  if(!old||e.revision>old.revision)events.set(e.id,e);
 }
 return [...events.values()].sort((a,b)=>a.timestamp-b.timestamp||a.id.localeCompare(b.id));
}
export function instrumentFrame(events,{now,observedAt,maxAgeMs=90000}){
 if(!Number.isFinite(now)||!Number.isFinite(observedAt)||observedAt>now||now-observedAt>maxAgeMs)return {mode:'stale',event:null};
 const event=events.filter(e=>!e.withdrawn&&e.timestamp<=now).at(-1);
 if(!event)return {mode:'basic',event:null};
 return {mode:event.from&&event.to?'coordinates':'illustrative',event};
}
