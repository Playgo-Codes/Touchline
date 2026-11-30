import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {sendPush} from '../src/web-push.mjs';
const c=globalThis.crypto||webcrypto;
const b=x=>Buffer.from(x), enc=x=>b(x).toString('base64url');
async function hkdf(secret,salt,info,len){const k=await c.subtle.importKey('raw',secret,'HKDF',false,['deriveBits']);return b(await c.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,len*8))}
test('push payload decrypts and VAPID signature verifies',async()=>{
 const ua=await c.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const vapid=await c.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const pub=b(await c.subtle.exportKey('raw',ua.publicKey)),auth=c.getRandomValues(new Uint8Array(16));
 const vp=await c.subtle.exportKey('raw',vapid.publicKey),vj=await c.subtle.exportKey('jwk',vapid.privateKey);
 const endpoint='https://fcm.googleapis.com/fcm/send/test',payload={title:'Kickoff',body:'Home vs Away'};
 const result=await sendPush({endpoint,keys:{p256dh:enc(pub),auth:enc(auth)}},payload,{VAPID_PUBLIC_KEY:enc(vp),VAPID_PRIVATE_KEY:vj.d},{fetcher:async(url,options)=>{
 assert.equal(url,endpoint);assert.equal(options.redirect,'error');
 const body=b(options.body),salt=body.subarray(0,16),server=body.subarray(21,86);
 assert.equal(body.readUInt32BE(16),4096);assert.equal(body[20],65);
 const peer=await c.subtle.importKey('raw',server,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=await c.subtle.deriveBits({name:'ECDH',public:peer},ua.privateKey,256);
 const ikm=await hkdf(shared,auth,Buffer.concat([b('WebPush: info\0'),pub,server]),32);
 const cek=await hkdf(ikm,salt,b('Content-Encoding: aes128gcm\0'),16),nonce=await hkdf(ikm,salt,b('Content-Encoding: nonce\0'),12);
 const key=await c.subtle.importKey('raw',cek,'AES-GCM',false,['decrypt']);
 const plain=b(await c.subtle.decrypt({name:'AES-GCM',iv:nonce},key,body.subarray(86)));
 assert.equal(plain.at(-1),2);assert.deepEqual(JSON.parse(plain.subarray(0,-1).toString()),payload);
 const jwt=options.headers.Authorization.split('t=')[1].split(',')[0],parts=jwt.split('.');
 assert.equal(JSON.parse(Buffer.from(parts[1],'base64url')).aud,new URL(endpoint).origin);
 assert.equal(await c.subtle.verify({name:'ECDSA',hash:'SHA-256'},vapid.publicKey,Buffer.from(parts[2],'base64url'),b(parts.slice(0,2).join('.'))),true);
 return new Response(null,{status:201});
 }});
 assert.equal(result.accepted,true);
});
