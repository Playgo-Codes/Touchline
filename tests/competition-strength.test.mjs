import test from 'node:test';
import assert from 'node:assert/strict';
import {competitionStrength} from '../src/competition-strength.mjs';
test('unverified memberships cannot establish strength',()=>assert.equal(competitionStrength([{id:'1',season:'2026',homeLeague:'A',awayLeague:'B',homeGoals:2,awayGoals:0}]).groups.length,0));
test('verified distinct matches count once and insufficient samples remain unranked',()=>{
 const m={id:'1',season:'2026',homeLeague:'A',awayLeague:'B',homeGoals:2,awayGoals:0,verifiedMembership:true,verifiedResult:true};
 const r=competitionStrength([m,m]);assert.equal(r.groups[0].rows[0].played,1);assert.equal(r.groups[0].rows[0].strengthRank,null);
});

import {monitorCompetitionStrength} from '../src/rank-feed.mjs';
test('domestic ESPN finals establish persistent season-specific club memberships',async()=>{
 const now=Date.UTC(2026,11,3),storage=new Map();
 const game={status:'finished',provider:'ESPN',season:2026,providerId:'10',league:'Premier League',homeProviderTeamId:'1',awayProviderTeamId:'2'};
 storage.set('scoreboard-v1',{games:[game,{...game,providerId:'11',league:'La Liga',homeProviderTeamId:'3',awayProviderTeamId:'4'}]});
 const match={league:'UEFA Champions League',providerId:'12',season:2026,homeProviderTeamId:'1',awayProviderTeamId:'3',homeGoals:1,awayGoals:0,provenance:{provider:'ESPN',recordId:'12'}};
 const env={LIVE_CACHE:{get:key=>key==='expanded-history:'+match.league?{matches:[match]}:null}};
 const adapter={get:key=>storage.get(key),put:(key,value)=>storage.set(key,value)};
 const result=await monitorCompetitionStrength(env,adapter,now);
 assert.equal(result.membershipRecords,4);
 assert.equal(result.matchedRecords,1);
 storage.delete('scoreboard-v1');
 assert.equal((await monitorCompetitionStrength(env,adapter,now+3600000)).matchedRecords,1);
});
