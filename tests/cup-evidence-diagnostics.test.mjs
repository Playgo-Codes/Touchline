import test from 'node:test';
import assert from 'node:assert/strict';
import {cupEvidenceDiagnostics} from '../src/cup-backtest.mjs';
test('cup evidence diagnostics distinguish missing venue and unsupported stage without relaxing gates',()=>{
 const league='UEFA Champions League';
 const row={league,date:'2025-10-01',homeGoals:2,awayGoals:1,homeProviderTeamId:'1',awayProviderTeamId:'2',neutralSite:false,stage:'league phase'};
 const counts=cupEvidenceDiagnostics(league,{matches:[row,{...row,neutralSite:null},{...row,neutralSite:true},{...row,stage:null},{...row,stage:'regular season'},{...row,awayProviderTeamId:'1'},{...row,date:'2025-02-30'}]});
 assert.equal(counts.eligible,1);
 for(const key of ['unknownVenue','neutralVenue','missingStage','unsupportedStage','invalidIdentity','invalidDate'])assert.equal(counts[key],1);
});
