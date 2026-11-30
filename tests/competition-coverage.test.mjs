import test from 'node:test';import assert from 'node:assert/strict';import {feedLeagues} from '../src/live.mjs';import {fixtureURL} from '../src/fixtures.mjs';
test('expanded competition registry has unique names and provider IDs',()=>{assert.equal(feedLeagues.length,20);assert.equal(new Set(feedLeagues.map(x=>x[0])).size,20);assert.equal(new Set(feedLeagues.map(x=>x[1])).size,20);for(const [name,id] of feedLeagues){assert.ok(name);assert.ok(fixtureURL(id,Date.UTC(2026,10,30)).includes('/'+id+'/scoreboard?dates=20261130'))}});

test('African and Saudi competitions are registered',()=>{for(const name of ['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations','Saudi Pro League'])assert.ok(feedLeagues.some(([n])=>n===name),name)});
