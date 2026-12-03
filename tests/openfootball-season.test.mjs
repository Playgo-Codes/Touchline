import test from 'node:test';
import assert from 'node:assert/strict';
import {parseOpenFootballSeason} from '../src/openfootball-season.mjs';
import {createOpenFootballIdentityResolver,createOpenFootballResolver} from '../src/openfootball-identity.mjs';
import {identityRegistryFor,openFootballIdentityRegistries} from '../src/openfootball-identities.mjs';

const now=Date.UTC(2026,11,1);

test('2025/26 UCL parser retains the verified ESPN team IDs and source provenance',()=>{
 const source='https://raw.githubusercontent.com/openfootball/champions-league/master/2025-26/cl.txt';
 const registry=identityRegistryFor('UEFA Champions League',2025);
 const resolveTeam=createOpenFootballIdentityResolver('UEFA Champions League',registry);
 const body='= UEFA Champions League 2025/26\n▪ League phase\nTue Sep 16 2025\nAthletic Club (ESP) v Arsenal FC (ENG) 0-2\n';
 const result=parseOpenFootballSeason(body,{league:'UEFA Champions League',season:2025,source,resolveTeam,now});
 assert.equal(result.accepted.length,1);
 assert.equal(result.accepted[0].teamIdentity.home.providerTeamId,'93');
 assert.equal(result.accepted[0].teamIdentity.away.providerTeamId,'359');
 assert.equal(result.accepted[0].provenance.recordId,'2025-26/cl:4');
 assert.equal(result.modelEnabled,false);
});

test('Conference League uses the actual conf.txt path and title',()=>{
 const source='https://raw.githubusercontent.com/openfootball/champions-league/master/2024-25/conf.txt';
 const body='= UEFA Conference League 2024/25\n▪ League phase\nThu Oct 3 2024\nFC Noah (ARM) v Mlada Boleslav (CZE) 2-0\n';
 const result=parseOpenFootballSeason(body,{league:'UEFA Conference League',season:2024,source,resolveTeam:name=>name,now});
 assert.equal(result.accepted.length,1);
 assert.throws(()=>parseOpenFootballSeason(body,{league:'UEFA Conference League',season:2024,source:source.replace('conf.txt','ecl.txt'),resolveTeam:name=>name,now}),/Unexpected season source/);
});

test('extra-time and penalty score lines stay quarantined',()=>{
 const source='https://raw.githubusercontent.com/openfootball/champions-league/master/2024-25/cl.txt';
 const body='= UEFA Champions League 2024/25\n▪ Knockout phase\nTue Mar 11 2025\nLiverpool FC (ENG) v Paris Saint-Germain FC (FRA) 1-4 pen. 0-1 a.e.t. (0-1, 0-1)\n';
 const result=parseOpenFootballSeason(body,{league:'UEFA Champions League',season:2024,source,resolveTeam:name=>name,now});
 assert.equal(result.accepted.length,0);
 assert.equal(result.excluded[0].reason,'unsupported-or-ambiguous-format');
});

test('identity lookup rejects ambiguous mappings and keeps the legacy name resolver',()=>{
 const entries=identityRegistryFor('UEFA Champions League',2025).filter(entry=>entry.sourceName==='Athletic Club (ESP)');
 const duplicated=[...entries,{...entries[0],providerTeamId:'99999'}];
 assert.equal(createOpenFootballIdentityResolver('UEFA Champions League',duplicated)('Athletic Club (ESP)'),null);
 assert.equal(createOpenFootballResolver('UEFA Champions League',entries)('Athletic Club (ESP)'),'Athletic Club');
 assert.equal(entries.length,1);
});

test('all configured UEFA season identity registries are complete and one-to-one',()=>{
 for(const [league,seasons] of Object.entries(openFootballIdentityRegistries))for(const entries of Object.values(seasons)){
  assert.equal(entries.length,36);
  assert.equal(new Set(entries.map(entry=>entry.providerTeamId)).size,36);
  const resolve=createOpenFootballIdentityResolver(league,entries);
  assert.ok(entries.every(entry=>resolve(entry.sourceName)?.providerTeamId===entry.providerTeamId));
 }
});
