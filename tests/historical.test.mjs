import test from 'node:test';
import assert from 'node:assert/strict';
import {historicalURL,parseHistorical,teamStatistics,fetchHistorical} from '../src/historical.mjs';
const csv='Date,HomeTeam,AwayTeam,FTHG,FTAG\n01/08/2026,A,B,2,1\n02/08/2026,B,A,0,0\n01/08/2026,A,B,2,1\n03/08/2026,A,C,,\n31/02/2027,A,C,2,0\n01/12/2026,A,C,1,0';
const now=Date.UTC(2026,10,30);
test('source mapping',()=>{assert.match(historicalURL('La Liga',2026),/2627\/SP1.csv$/);assert.throws(()=>historicalURL('UEFA Champions League',2026))});
test('completed unique results only',()=>{const m=parseHistorical(csv,'La Liga',2026,now);assert.equal(m.length,2);assert.deepEqual(teamStatistics(m).A,{home:{played:1,scored:2,conceded:1},away:{played:1,scored:0,conceded:0}})});
test('invalid schema rejected',()=>assert.throws(()=>parseHistorical('bad,header','La Liga',2026,now)));
test('fetch provenance and failure',async()=>{const data=await fetchHistorical('La Liga',2026,{now,fetcher:async()=>new Response(csv)});assert.equal(data.matches.length,2);assert.equal(data.matches[0].provenance.provider,'football-data.co.uk');assert.match(data.matches[0].provenance.url,/2627\/SP1.csv$/);assert.equal(data.matches[0].provenance.recordId,JSON.stringify([data.matches[0].date,data.matches[0].home,data.matches[0].away]));await assert.rejects(fetchHistorical('La Liga',2026,{now,fetcher:async()=>new Response('',{status:503})}))});
