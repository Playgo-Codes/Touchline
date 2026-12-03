import test from 'node:test';
import assert from 'node:assert/strict';
import {collectExternalNews} from '../src/external-news.mjs';
test('unconfigured external feed performs no requests',async()=>assert.deepEqual(await collectExternalNews({}),{state:'not configured',articles:[]}));
test('rejects unapproved hosts and insecure feeds',async()=>{
 await assert.rejects(collectExternalNews({NEWS_FEED_URL:'https://example.org/news',NEWS_FEED_HOST:'example.com'}),/Unapproved/);
 await assert.rejects(collectExternalNews({NEWS_FEED_URL:'http://example.com/news',NEWS_FEED_HOST:'example.com'}),/Unapproved/);
});
