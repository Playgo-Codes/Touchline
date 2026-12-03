import test from 'node:test';
import assert from 'node:assert/strict';
import {safeEqual,authorised} from '../src/auth.mjs';

test('safeEqual matches identical strings and rejects mismatches',()=>{
 assert.equal(safeEqual('secret','secret'),true);
 assert.equal(safeEqual('secret','secreX'),false);
 assert.equal(safeEqual('',''),true);
});

test('safeEqual rejects non-strings',()=>{
 assert.equal(safeEqual('x',null),false);
 assert.equal(safeEqual(undefined,'x'),false);
 assert.equal(safeEqual(123,'123'),false);
});

test('safeEqual accepts secrets up to the 1024-byte cap',()=>{
 const long='a'.repeat(1000);
 assert.equal(safeEqual(long,long),true);
 // A 1024-byte secret still compares correctly (the previous 256-byte cap would have rejected this).
 const cap='b'.repeat(1024);
 assert.equal(safeEqual(cap,cap),true);
});

test('safeEqual rejects secrets exceeding the cap even when identical',()=>{
 const tooLong='c'.repeat(1025);
 assert.equal(safeEqual(tooLong,tooLong),false);
});

test('authorised returns disabled when no secret is configured',()=>{
 const req=new Request('https://t/sync',{method:'POST',headers:{Authorization:'Bearer whatever'}});
 assert.equal(authorised(req,{}),'disabled');
});

test('authorised returns ok only for the correct bearer token',()=>{
 const env={WORKER_SYNC_SECRET:'s3cr3t-token'};
 const ok=new Request('https://t/sync',{method:'POST',headers:{Authorization:'Bearer s3cr3t-token'}});
 const bad=new Request('https://t/sync',{method:'POST',headers:{Authorization:'Bearer wrong'}});
 const none=new Request('https://t/sync',{method:'POST'});
 assert.equal(authorised(ok,env),'ok');
 assert.equal(authorised(bad,env),'denied');
 assert.equal(authorised(none,env),'denied');
});
