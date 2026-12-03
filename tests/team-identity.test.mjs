import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalTeamId,normalizeTeamIdentity,resolveHistoricalTeam,teamProviders} from '../src/team-identity.mjs';
import {estimateGoals} from '../src/multi-league.mjs';
import {attachForecast} from '../src/predictions.mjs';

for(const [league,fixture,history] of [
 ['EFL Championship','Coventry City','Coventry'],
 ['EFL Championship','Ipswich Town','Ipswich'],
 ['EFL Championship','Hull City','Hull'],
 ['Premier League','Nottingham Forest',"Nott'm Forest"],
 ['Bundesliga','Borussia MÃ¶nchengladbach',"M'gladbach"],
 ['Belgian Pro League','Cercle Brugge KSV','Cercle Brugge'],
 ['Eredivisie','FC Groningen','Groningen'],
 ['La Liga','Athletic Club','Ath Bilbao'],
 ['Turkish Super Lig','Ã‡orum FK','Corum']
])test(`resolves ${fixture} to its league history identity`,()=>{
 const result=resolveHistoricalTeam(league,teamProviders.espn,fixture,[history]);
 assert.equal(result.status,'resolved');
 assert.equal(result.name,history);
 assert.equal(result.id,canonicalTeamId(league,teamProviders.footballData,history));
});

test('Unicode normalization repairs mojibake before identity lookup',()=>{
 assert.equal(normalizeTeamIdentity('Borussia MÃ¶nchengladbach'),'borussia monchengladbach');
});

test('promoted-team alias is known without inventing historical evidence',()=>{
 const result=resolveHistoricalTeam('EFL Championship',teamProviders.espn,'Coventry City',[]);
 assert.equal(result.status,'known-no-history');
 assert.equal(result.name,null);
});

test('verified Premier League provider IDs resolve promoted-team historical labels',()=>{
 for(const [fixture,providerId,history] of [
  ['Coventry City','388','Coventry'],
  ['Ipswich Town','373','Ipswich'],
  ['Hull City','306','Hull']
 ]){
  const result=resolveHistoricalTeam('Premier League',teamProviders.espn,fixture,[history],providerId);
  assert.equal(result.status,'resolved');
  assert.equal(result.name,history);
  assert.equal(result.id,canonicalTeamId('Premier League',teamProviders.footballData,history));
 }
});

test('duplicate historical labels mapping to one identity are rejected',()=>{
 const result=resolveHistoricalTeam('Premier League',teamProviders.espn,'Manchester United',['Man Utd','Manchester United']);
 assert.equal(result.status,'ambiguous');
});

test('ambiguous short names and cross-league identities do not auto-resolve',()=>{
 assert.equal(resolveHistoricalTeam('La Liga',teamProviders.espn,'Deportivo',['Alaves','La Coruna']).status,'unresolved');
 assert.equal(resolveHistoricalTeam('La Liga',teamProviders.espn,'Deportivo',['Alaves','La Coruna']).name,null);
 assert.notEqual(canonicalTeamId('Premier League',teamProviders.espn,'Coventry City'),canonicalTeamId('EFL Championship',teamProviders.espn,'Coventry City'));
});

test('verified La Liga provider ID resolves Deportivo without trusting its ambiguous name',()=>{
 const names=['Alaves','La Coruna'];
 const unresolved=resolveHistoricalTeam('La Liga',teamProviders.espn,'Deportivo',names);
 const resolved=resolveHistoricalTeam('La Liga',teamProviders.espn,'Deportivo',names,'90');
 assert.equal(unresolved.status,'unresolved');
 assert.equal(resolved.status,'resolved');
 assert.equal(resolved.name,'La Coruna');
});

test('verified Belgian provider ID and exact name alias resolve Waasland-Beveren to Beveren',()=>{
 for(const [name,id] of [['Waasland-Beveren','13450'],['Waasland-Beveren',null]]){
  const resolved=resolveHistoricalTeam('Belgian Pro League',teamProviders.espn,name,['Beveren'],id);
  assert.equal(resolved.status,'resolved');
  assert.equal(resolved.name,'Beveren');
 }
});

test('forecasting an aliased promoted team without rows remains pending for evidence',()=>{
 const now=Date.parse('2026-12-01T00:00:00Z');
 const matches=Array.from({length:40},(_,i)=>({league:'EFL Championship',date:new Date(now-(i+1)*86400000).toISOString().slice(0,10),home:'Other Home',away:'Other Away',homeGoals:2,awayGoals:1}));
 const history={league:'EFL Championship',retrievedAt:new Date(now).toISOString(),matches};
 const match={league:'EFL Championship',home:'Coventry City',away:'Ipswich Town',provider:'ESPN',status:'upcoming',kickoff:new Date(now+86400000).toISOString()};
 const result=attachForecast(match,history,now);
 assert.equal(result.analysisPending,true);
 assert.equal(result.predictionReason,'Insufficient team history');
});

test('estimateGoals resolves provider aliases within the league',()=>{
 const now=Date.parse('2026-12-01T00:00:00Z');
 const rows=Array.from({length:40},(_,i)=>({league:'EFL Championship',date:new Date(now-(i+1)*86400000).toISOString().slice(0,10),home:i%2?'Ipswich':'Coventry',away:i%2?'Coventry':'Ipswich',homeGoals:2,awayGoals:1}));
 const result=estimateGoals(rows,'Coventry City','Ipswich Town',new Date(now).toISOString(),{fixtureProvider:teamProviders.espn});
 assert.ok(result);
});

test('estimateGoals accepts verified provider IDs for promoted Premier League teams',()=>{
 const now=Date.parse('2026-12-01T00:00:00Z');
 const rows=Array.from({length:40},(_,i)=>({league:'Premier League',date:new Date(now-(i+1)*86400000).toISOString().slice(0,10),home:i%2?'Ipswich':'Coventry',away:i%2?'Coventry':'Ipswich',homeGoals:2,awayGoals:1}));
 const result=estimateGoals(rows,'Coventry City','Ipswich Town',new Date(now).toISOString(),{fixtureProvider:teamProviders.espn,homeProviderTeamId:'388',awayProviderTeamId:'373'});
 assert.ok(result);
});
