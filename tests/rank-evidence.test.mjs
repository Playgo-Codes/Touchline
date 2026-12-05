import test from 'node:test';
import assert from 'node:assert/strict';
import {readTeamRank,monitorTeamRank} from '../src/rank-feed.mjs';
import {RANK_SLOT_MS} from '../src/rank-run.mjs';
import {feedLeagues} from '../src/live.mjs';

const espnRow=(id,home,away,homeGoals,awayGoals,date)=>({league:'Premier League',providerId:String(id),date,home,away,homeProviderTeamId:'h'+id,awayProviderTeamId:'a'+id,season:2026,homeGoals,awayGoals,provenance:{provider:'ESPN',url:'https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/scoreboard',recordId:String(id),retrievedAt:'2026-12-01T00:00:00Z'}});
const footballDataRow={league:'Premier League',date:'2026-08-16',home:'A',away:'B',homeGoals:1,awayGoals:1,provenance:{provider:'football-data.co.uk',url:'https://www.football-data.co.uk/x.csv',recordId:'["2026-08-16","A","B"]'}};

test('readTeamRank reports verified evidence diagnostics alongside the table',async()=>{
 const store=new Map();
 store.set('expanded-history:Premier League',JSON.stringify({matches:[espnRow(1,'A','B',2,1,'2026-08-16'),espnRow(2,'C','D',0,0,'2026-08-16'),footballDataRow]}));
 store.set('expanded-history-status:Premier League',JSON.stringify({state:'collecting',lastSuccessfulProcessing:'2026-12-01T00:05:00Z'}));
 const env={LIVE_CACHE:{get:async key=>store.has(key)?JSON.parse(store.get(key)):null}};
 const response=await readTeamRank(new Request('https://internal/team-rank?league=Premier%20League'),env,Date.UTC(2026,11,3));
 const p=await response.json();
 assert.equal(response.status,200);
 assert.equal(p.verifiedMatches,2);
 assert.equal(p.teamsWithRecords,4);
 assert.equal(p.lastCollectedAt,'2026-12-01T00:05:00Z');
 assert.equal(p.minMatches,10);
 assert.equal(p.teams.length,4);
 assert.ok(p.teams.every(t=>t.rank===null));
});

test('readTeamRank stays honest when the history collection status is absent',async()=>{
 const env={LIVE_CACHE:{get:async()=>null}};
 const p=await (await readTeamRank(new Request('https://internal/team-rank?league=Premier%20League'),env,Date.UTC(2026,11,3))).json();
 assert.equal(p.verifiedMatches,0);
 assert.equal(p.teamsWithRecords,0);
 assert.equal(p.lastCollectedAt,null);
 assert.deepEqual(p.teams,[]);
});

test('monitorTeamRank writes a per-league receipt next to the global monitor',async()=>{
 const kv=new Map(),doStore=new Map();
 const now=feedLeagues.length*RANK_SLOT_MS;
 const env={LIVE_CACHE:{get:async key=>kv.has(key)?JSON.parse(kv.get(key)):null,put:async(key,value)=>kv.set(key,value)}};
 const storage={get:async key=>doStore.has(key)?JSON.parse(doStore.get(key)):null,put:async(key,value)=>doStore.set(key,JSON.stringify(value))};
 const receipt=await monitorTeamRank(env,storage,now);
 assert.equal(receipt.league,feedLeagues[0][0]);
 assert.equal(receipt.state,'insufficient evidence');
 const global=JSON.parse(doStore.get('rank-monitor'));
 assert.equal(global.league,receipt.league);
 const perLeague=JSON.parse(doStore.get('rank-monitor:'+feedLeagues[0][0]));
 assert.equal(perLeague.state,'insufficient evidence');
 assert.equal(perLeague.ranked,0);
 assert.ok(perLeague.checkedAt);
});
