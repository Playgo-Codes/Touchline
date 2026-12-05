import {taskIds} from './agents.mjs';
import {summarizeHistory} from './history-summary.mjs';
import {expandedHistoryHealth} from './competition-history.mjs';

export async function publicHealthReport(storage,env){
 const records=await Promise.all(taskIds.map(id=>storage.get('agent:'+id)));
 const states={};for(const r of records){const s=r?.state||'waiting';states[s]=(states[s]||0)+1;}
 const rank=await Promise.all(['rank-monitor','player-rank-monitor','competition-strength-monitor'].map(k=>storage.get(k)));
 const history=summarizeHistory(await expandedHistoryHealth(env));
 return Response.json({generatedAt:new Date().toISOString(),agents:{total:taskIds.length,states},rank:{team:rank[0]?.state??'waiting',player:rank[1]?.state??'waiting',competition:rank[2]?.state??'waiting'},history},{headers:{'Cache-Control':'no-store'}});
}

export function forwardPublicHealth(env){
 const stub=env.SYNC_COORDINATOR.get(env.SYNC_COORDINATOR.idFromName('global'));
 return stub.fetch('https://internal/public-health');
}
