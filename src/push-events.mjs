import {sendPush} from './web-push.mjs';
export function detectEvents(games,previous={},now=Date.now()){
 const next={},events=[];
 // Preserve recent state through partial provider outages; expire after 48 hours.
 for(const [id,p] of Object.entries(previous)){if(Number.isFinite(p.seenAt)&&now-p.seenAt<172800000&&now>=p.seenAt)next[id]=p;}
 for(const m of games){
 if(m.stale||!m.providerId||typeof m.home!=='string'||typeof m.away!=='string')continue;
 const id=JSON.stringify([m.league,m.providerId,m.kickoff]),p=previous[id],score=Array.isArray(m.score)&&m.score.length===2&&m.score.every(Number.isInteger)?m.score.join(':'):null;
 const state={status:m.status,score,half:m.half||null,sequence:p?.sequence||0,soon:p?.soon||false,seenAt:now};
 const add=(type,title)=>{state.sequence++;events.push({id:id+':'+state.sequence,type,home:m.home,away:m.away,title,body:m.home+' vs '+m.away+(score?' · '+score:''),tag:id+':'+type+':'+state.sequence})};
 const delta=Date.parse(m.kickoff)-now;
 if(m.status==='upcoming'&&delta>0&&delta<=900000&&!state.soon){add('soon','Match starting soon');state.soon=true}
 if(p?.status==='upcoming'&&m.status==='live')add('kickoff','Kickoff');
 if(p?.status==='live'&&m.status==='live'&&p.score!==null&&score!==null&&p.score!==score)add('score','Score update');
 if(p?.status==='live'&&p.half!=='HT'&&m.half==='HT')add('half','Half time');
 if(p?.status==='live'&&m.status==='finished')add('final','Full time');
 next[id]=state;
 }
 return {next,events};
}
export async function dispatchEvents(sql,storage,env,feed,now=Date.now()){
 if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)return {state:'unconfigured'};
 sql.exec('CREATE TABLE IF NOT EXISTS push_devices (id TEXT PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, payload TEXT NOT NULL, updated INTEGER NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS push_queue (id TEXT PRIMARY KEY, device TEXT NOT NULL, event TEXT NOT NULL, created INTEGER NOT NULL)');
 sql.exec('CREATE TABLE IF NOT EXISTS push_retry (id TEXT PRIMARY KEY, attempts INTEGER NOT NULL, due INTEGER NOT NULL)');
 sql.exec('DELETE FROM push_queue WHERE created<?',now-300000);
 sql.exec('DELETE FROM push_retry WHERE id NOT IN (SELECT id FROM push_queue)');
 const devices=[...sql.exec('SELECT id,payload FROM push_devices LIMIT 200')];
 if(!devices.length)return {state:'no-devices'};
 if(feed.online&&Array.isArray(feed.games)){
 const previous=await storage.get('push-match-state-v1')||{};
 const {next,events}=detectEvents(feed.games,previous,now);
 sql.exec('CREATE TABLE IF NOT EXISTS push_settled (id TEXT PRIMARY KEY, created INTEGER NOT NULL)');
 const recent=[...sql.exec("SELECT id,forecast,result FROM predictions WHERE result IS NOT NULL AND json_extract(result,'$.settledAt')>=? AND COALESCE(json_extract(result,'$.secondary.state'),'')!='conflict' AND id NOT IN (SELECT id FROM push_settled) ORDER BY kickoff LIMIT 20",new Date(now-300000).toISOString())];
 for(const row of recent){const p=JSON.parse(row.forecast),r=JSON.parse(row.result);if(!p.recommendation?.team||typeof r.correct!=='boolean'||!Array.isArray(r.score))continue;
 const id='prediction:'+row.id;events.push({id,type:'prediction',home:p.home,away:p.away,title:r.correct?'Prediction correct':'Prediction incorrect',body:p.home+' vs '+p.away+' · '+r.score.join(':')+' · Original pick: '+p.recommendation.team,tag:id});}
 for(const e of events)for(const d of devices){const p=JSON.parse(d.payload),teams=p.teams.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean);if(!p.types.includes(e.type)||(teams.length&&!teams.includes(e.home.toLowerCase())&&!teams.includes(e.away.toLowerCase())))continue;sql.exec('INSERT OR IGNORE INTO push_queue VALUES (?,?,?,?)',JSON.stringify([d.id,e.id]),d.id,JSON.stringify(e),now)}
 for(const row of recent)sql.exec('INSERT OR IGNORE INTO push_settled VALUES (?,?)',row.id,now);
 sql.exec('DELETE FROM push_settled WHERE created<?',now-86400000);
 await storage.put('push-match-state-v1',next);
 }
 let accepted=0,failed=0,expired=0;
 const rows=[...sql.exec('SELECT q.id,q.device,q.event,d.payload,COALESCE(r.attempts,0) AS attempts FROM push_queue q JOIN push_devices d ON d.id=q.device LEFT JOIN push_retry r ON r.id=q.id WHERE COALESCE(r.due,0)<=? ORDER BY q.created,q.id LIMIT 5',now)];
 await Promise.all(rows.map(async r=>{let retry=false;try{const e=JSON.parse(r.event),p=JSON.parse(r.payload),teams=p.teams.split(',').map(t=>t.trim().toLowerCase()).filter(Boolean);if(!p.types.includes(e.type)||(teams.length&&!teams.includes(e.home.toLowerCase())&&!teams.includes(e.away.toLowerCase())))return;const result=await sendPush(p.subscription,{title:e.title,body:e.body,tag:e.tag},env);if(result.accepted)accepted++;else if(result.expired){expired++;sql.exec('DELETE FROM push_devices WHERE id=?',r.device)}else {failed++;retry=result.status===429||result.status>=500}}catch{failed++;retry=true}finally{if(retry&&r.attempts<2){sql.exec('INSERT OR REPLACE INTO push_retry VALUES (?,?,?)',r.id,r.attempts+1,now+60000*(r.attempts+1))}else{sql.exec('DELETE FROM push_queue WHERE id=?',r.id);sql.exec('DELETE FROM push_retry WHERE id=?',r.id)}}}));
 sql.exec('DELETE FROM push_queue WHERE device NOT IN (SELECT id FROM push_devices)');
 return {state:'checked',devices:devices.length,accepted,failed,expired,queued:[...sql.exec('SELECT COUNT(*) AS n FROM push_queue')][0].n};
}
