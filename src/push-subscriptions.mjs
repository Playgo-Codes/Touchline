const hosts=new Set(['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com']);
const keyPattern=/^[A-Za-z0-9_-]+$/;
export function validSubscription(s){
 try{const u=new URL(s.endpoint);return s.endpoint.length<=2048&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&(hosts.has(u.hostname)||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com'))&&typeof s.keys?.p256dh==='string'&&s.keys.p256dh.length===87&&keyPattern.test(s.keys.p256dh)&&typeof s.keys?.auth==='string'&&s.keys.auth.length===22&&keyPattern.test(s.keys.auth);}catch{return false}
}
const types=new Set(['soon','kickoff','score','half','final','prediction']);
export async function subscriptionRequest(request,sql){
 const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='POST')return reply({error:'Method not allowed'},405);
 let data;try{const reader=request.body.getReader();let size=0;const decoder=new TextDecoder();let raw='';while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>8192){await reader.cancel();return reply({error:'Payload too large'},413)}raw+=decoder.decode(value,{stream:true})}data=JSON.parse(raw+decoder.decode())}catch{return reply({error:'Invalid payload'},400)}
 if(!data||typeof data.token!=='string'||!/^[a-f0-9]{64}$/.test(data.token))return reply({error:'Invalid device token'},400);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data.token));const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
 sql.exec('CREATE TABLE IF NOT EXISTS push_devices (id TEXT PRIMARY KEY, endpoint TEXT UNIQUE NOT NULL, payload TEXT NOT NULL, updated INTEGER NOT NULL)');
 if(data.action==='remove'){sql.exec('DELETE FROM push_devices WHERE id=?',id);return reply({ok:true})}
 if(data.action!=='save'||!validSubscription(data.subscription)||typeof data.teams!=='string'||data.teams.length>500||!Array.isArray(data.types)||data.types.length>6||!data.types.every(t=>types.has(t)))return reply({error:'Invalid subscription or preferences'},400);
 const existing=[...sql.exec('SELECT id FROM push_devices WHERE endpoint=?',data.subscription.endpoint)][0];if(existing&&existing.id!==id)return reply({error:'Subscription already registered'},409);
 const count=[...sql.exec('SELECT COUNT(*) AS n FROM push_devices')][0].n;
 if(count>=200&&![...sql.exec('SELECT id FROM push_devices WHERE id=?',id)].length)return reply({error:'Device capacity reached'},429);
 const payload=JSON.stringify({subscription:{endpoint:data.subscription.endpoint,keys:{p256dh:data.subscription.keys.p256dh,auth:data.subscription.keys.auth}},teams:data.teams,types:[...new Set(data.types)]});
 sql.exec('INSERT INTO push_devices (id,endpoint,payload,updated) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET endpoint=excluded.endpoint,payload=excluded.payload,updated=excluded.updated',id,data.subscription.endpoint,payload,Date.now());
 return reply({ok:true});
}
