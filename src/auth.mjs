// Constant-time-ish string comparison and bearer-token authorization.
// Kept in a standalone module so it can be unit-tested without loading the
// full Worker entry point (which depends on build-generated assets).
export function safeEqual(a,b){
 if(typeof a!=='string'||typeof b!=='string')return false;
 const enc=new TextEncoder(),x=enc.encode(a),y=enc.encode(b),limit=1024;
 let diff=((x.length>limit||y.length>limit)?1:0)|(x.length^y.length);
 for(let i=0;i<limit;i++)diff|=(x[i]||0)^(y[i]||0);
 return diff===0;
}
export function authorised(request,env){
 if(!env?.WORKER_SYNC_SECRET)return 'disabled';
 const auth=request.headers.get('Authorization')||'';
 const token=/^Bearer\s+([^\s]+)$/i.exec(auth)?.[1]||'';
 return safeEqual(token,env.WORKER_SYNC_SECRET)?'ok':'denied';
}
