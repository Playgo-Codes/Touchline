import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const manifest={"src/ensemble-champion.mjs":{"original":"src/ensemble-engine.mjs","blob":"bd61cf098c4bdab3f4ca6f9491b4593262c73b32"},"src/strength-champion.mjs":{"original":"src/strength-engine.mjs","blob":"3579be7a076d20eb0139d881c5e98a5f2b584725"}};
for(const [path,ref] of Object.entries(manifest))test('champion reference: '+path,()=>{const source=readFileSync(new URL('../'+path,import.meta.url),'utf8').replace("from './strength-champion.mjs'","from './strength-engine.mjs'");const bytes=Buffer.from(source);const hash=createHash('sha1').update('blob '+bytes.length+'\\0'.replace('\\0','\0')).update(bytes).digest('hex');assert.equal(hash,ref.blob);});
