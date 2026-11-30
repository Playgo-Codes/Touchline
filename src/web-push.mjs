import {validSubscription} from './push-subscriptions.mjs';
const enc=new TextEncoder(), bytes=s=>enc.encode(s);
const join=(...xs)=>{const r=new Uint8Array(xs.reduce((n,x)=>n+x.length,0));let i=0;for(const x of xs){r.set(x,i);i+=x.length}return r};
const decode=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
async function hkdf(secret,salt,info,length){const k=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,length*8))}
export async function sendPush(subscription,payload,env,{fetcher=fetch,now=Date.now()}={}){
 if(!validSubscription(subscription))throw Error('Invalid push subscription');
 const ua=decode(subscription.keys.p256dh),auth=decode(subscription.keys.auth),pub=decode(env.VAPID_PUBLIC_KEY),priv=decode(env.VAPID_PRIVATE_KEY);
 if(ua.length!==65||ua[0]!==4||auth.length!==16||pub.length!==65||pub[0]!==4||priv.length!==32)throw Error('Invalid push keys');
 const message=bytes(JSON.stringify(payload));if(message.length>3000)throw Error('Push payload too large');
 const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const server=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const peer=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256);
 const ikm=await hkdf(shared,auth,join(bytes('WebPush: info\0'),ua,server),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const cek=await hkdf(ikm,salt,bytes('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,bytes('Content-Encoding: nonce\0'),12);
 const aes=await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt']);
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},aes,join(message,new Uint8Array([2]))));
 const body=join(salt,new Uint8Array([0,0,16,0,65]),server,cipher);
 const key=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',x:encode(pub.slice(1,33)),y:encode(pub.slice(33)),d:encode(priv),ext:true},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const jwt=encode(bytes(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+encode(bytes(JSON.stringify({aud:new URL(subscription.endpoint).origin,exp:Math.floor(now/1000)+3600,sub:env.VAPID_SUBJECT||'https://touchline.mgyf97n49t.workers.dev'})));
 const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes(jwt));
 const response=await fetcher(subscription.endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{Authorization:'vapid t='+jwt+'.'+encode(signature)+', k='+env.VAPID_PUBLIC_KEY,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'120',Urgency:'normal'},body});
 return {accepted:response.ok,expired:response.status===404||response.status===410,status:response.status};
}
