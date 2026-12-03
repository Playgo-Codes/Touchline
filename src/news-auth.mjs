// Verify access tokens against the configured identity provider, never trust client user IDs.
export async function verifyNewsUser(request,env){
 if(!env.NEWS_AUTH_URL||!env.NEWS_AUTH_PUBLIC_KEY)return {status:503,error:'Account service not configured'};
 const token=/^Bearer ([A-Za-z0-9._-]{20,8192})$/.exec(request.headers.get('Authorization')||'')?.[1];
 if(!token)return {status:401,error:'Sign in required'};
 try{
 const base=new URL(env.NEWS_AUTH_URL);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)return {status:503,error:'Account service unavailable'};
 const response=await fetch(new URL('/auth/v1/user',base),{headers:{Authorization:'Bearer '+token,apikey:env.NEWS_AUTH_PUBLIC_KEY},redirect:'error',signal:AbortSignal.timeout(5000)});
 if(response.status===401||response.status===403)return {status:401,error:'Invalid session'};
 if(!response.ok)return {status:503,error:'Account service unavailable'};
 const user=await response.json();
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id||'')||!user.email_confirmed_at||user.is_anonymous)return {status:403,error:'Verified account required'};
 return {status:200,userId:user.id};
 }catch{return {status:503,error:'Account service unavailable'};}
}
