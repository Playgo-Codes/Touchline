import test from 'node:test';
import assert from 'node:assert/strict';
import {cafBacktestHealth} from '../src/caf-backtest.mjs';
test('cup health exposes current evidence before scheduled evaluation',async()=>{
 const league='UEFA Champions League';
 const history={matches:[{league,date:'2025-10-01',homeGoals:1,awayGoals:0,homeProviderTeamId:'1',awayProviderTeamId:'2',neutralSite:null,stage:'league phase'}]};
 const env={LIVE_CACHE:{get:async key=>key==='expanded-history:'+league?history:null}};
 const result=(await cafBacktestHealth(env)).find(row=>row.league===league);
 assert.equal(result.available,1);
 assert.equal(result.evidenceDiagnostics.unknownVenue,1);
 assert.equal(result.backtestState,'awaiting-scheduled-backtest');
 assert.equal(result.modelEnabled,false);
});
