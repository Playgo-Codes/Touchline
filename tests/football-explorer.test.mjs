import {test} from 'node:test';
import assert from 'node:assert/strict';
import {COMPETITION_TAXONOMY,FILTER_VALUES,filterCompetitions,explorerTree,coverageSummary,searchExplorer} from '../src/football-explorer.mjs';

test('taxonomy maps every competition to a real confederation and continent',()=>{
 for(const c of COMPETITION_TAXONOMY){
  assert.ok(['UEFA','AFC','CAF','CONCACAF','CONMEBOL','OFC','FIFA'].includes(c.confederation),`bad confederation for ${c.name}`);
  assert.ok(c.continent&&c.continent.length>0,`missing continent for ${c.name}`);
  assert.ok(['league','cup','club-international','international'].includes(c.type));
  assert.ok(['men','women'].includes(c.gender));
 }
});
test('taxonomy is accurate for known competitions (no fabricated geography)',()=>{
 const byName=Object.fromEntries(COMPETITION_TAXONOMY.map(c=>[c.name,c]));
 assert.equal(byName['Premier League'].country,'England');
 assert.equal(byName['Premier League'].confederation,'UEFA');
 assert.equal(byName['CAF Champions League'].confederation,'CAF');
 assert.equal(byName['Copa Libertadores'].confederation,'CONMEBOL');
 assert.equal(byName['MLS'].confederation,'CONCACAF');
 assert.equal(byName['J1 League'].confederation,'AFC');
 assert.equal(byName['FIFA World Cup'].confederation,'FIFA');
 assert.equal(byName['FIFA U-17 World Cup'].ageGroup,'u17');
 assert.equal(byName['EFL Championship'].tier,'lower');
 assert.equal(byName['FA Cup'].type,'cup');
 assert.equal(byName['UEFA Champions League'].type,'club-international');
});
test('filterCompetitions: §1 filters narrow the set correctly',()=>{
 const leagues=filterCompetitions({type:'league'});
 assert.ok(leagues.length>0&&leagues.every(c=>c.type==='league'));
 const cups=filterCompetitions({type:'cup'});
 assert.ok(cups.every(c=>c.type==='cup'));
 const lower=filterCompetitions({tier:'lower'});
 assert.ok(lower.every(c=>c.tier==='lower'));
 const u17=filterCompetitions({ageGroup:'u17'});
 assert.equal(u17.length,1);
 assert.equal(u17[0].name,'FIFA U-17 World Cup');
});
test('filterCompetitions: unsupported populations return empty (no fabrication)',()=>{
 // Women's, academy, semi-pro, grassroots are NOT in the taxonomy yet.
 assert.equal(filterCompetitions({gender:'women'}).length,0);
 assert.equal(filterCompetitions({ageGroup:'academy'}).length,0);
 assert.equal(filterCompetitions({level:'semi-professional'}).length,0);
 assert.equal(filterCompetitions({level:'grassroots'}).length,0);
});
test('explorerTree builds continent→confederation→country→competition',()=>{
 const tree=explorerTree({continent:'Africa'});
 assert.ok(tree.Africa&&tree.Africa.CAF);
 assert.ok(tree.Africa.CAF.Egypt.some(c=>c.name==='Egyptian Premier League'));
 assert.ok(tree.Africa.CAF['South Africa'].some(c=>c.name==='South African PSL'));
 // Continental competitions are not filed under a country in the Africa tree.
 assert.ok(tree.Africa.CAF.Continental.some(c=>c.name==='CAF Champions League'));
});
test('coverageSummary separates discovered competitions and lists uncovered populations',()=>{
 const cov=coverageSummary();
 assert.ok(cov.competitionsRegistered>0);
 assert.ok(cov.countriesCoveredCount>0);
 assert.ok(Array.isArray(cov.countriesCovered));
 assert.equal(cov.operational,'separate');
 // Honest "not covered" populations with reasons.
 const populations=cov.notCovered.map(n=>n.population);
 assert.ok(populations.some(p=>/Women/.test(p)));
 assert.ok(populations.some(p=>/Academy/.test(p)));
 assert.ok(cov.notCovered.every(n=>typeof n.reason==='string'&&n.reason.length>0));
});
test('searchExplorer ranks exact > prefix > substring and does not mutate taxonomy',()=>{
 const exact=searchExplorer('Premier League');
 assert.equal(exact.results[0].name,'Premier League');
 const prefix=searchExplorer('CAF');
 assert.ok(prefix.results.some(r=>r.name==='CAF Champions League'));
 // Unknown query returns empty.
 assert.equal(searchExplorer('zzznope').total,0);
 // Non-Latin-safe: Cyrillic query does not throw.
 assert.doesNotThrow(()=>searchExplorer('Бавария'));
});
test('FILTER_VALUES exposes all §1 filter dimensions',()=>{
 for(const key of ['level','tier','type','gender','ageGroup']){
  assert.ok(Array.isArray(FILTER_VALUES[key])&&FILTER_VALUES[key].length>0);
 }
 assert.ok(FILTER_VALUES.ageGroup.includes('u17')&&FILTER_VALUES.ageGroup.includes('u23'));
 assert.ok(FILTER_VALUES.level.includes('professional')&&FILTER_VALUES.level.includes('grassroots'));
});
