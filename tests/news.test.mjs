import test from 'node:test';
import assert from 'node:assert/strict';
import {publishNews,readNews} from '../src/news.mjs';
const article={id:'a',category:'news',title:'Football update',summary:'Test summary',sourceName:'Test source',sourceUrl:'https://example.com/a',publishedAt:'2024-01-01T00:00:00Z'};
test('publisher validates and deduplicates articles and reader separates categories',async()=>{
 let stored=[];const env={LIVE_CACHE:{get:async()=>stored,put:async(k,v)=>{stored=JSON.parse(v)}}};
 assert.equal((await publishNews(env,[article,{...article,id:'b'},{...article,id:'c',sourceUrl:'javascript:alert(1)'},{...article,id:'d',category:'rumor',sourceUrl:'https://example.com/d'}])).published,2);
 assert.equal((await publishNews(env,[article])).published,0);
 const response=await readNews(new Request('https://example.com/news?category=rumor'),env);
 assert.deepEqual((await response.json()).articles.map(a=>a.id),['d']);
});
