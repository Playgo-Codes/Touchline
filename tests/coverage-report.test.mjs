import test from 'node:test';
import assert from 'node:assert/strict';
import {createRegistryEntry,applyRegistryTransition,applyEvidence,coverageReport,registrySummary,registryStates,recoverRegistryEntry} from '../src/competition-registry.mjs';

const now=Date.UTC(2026,11,3,12,0,0,0);

test('coverage report groups by confederation, country and state',()=>{
 const entries=[
  createRegistryEntry({name:'Premier League',country:'England',confederation:'UEFA',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'eng.1'},now),
  createRegistryEntry({name:'Tanzanian Premier League',country:'Tanzania',confederation:'CAF',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'tan.1'},now),
  createRegistryEntry({name:'WSL',country:'England',confederation:'UEFA',type:'league',gender:'women',age:'senior',division:1,provider:'espn',providerSlug:'eng.w.1'},now),
 ];
 // Advance one through the lifecycle with evidence at each gate
 let pl=entries[0];
 pl=applyEvidence(pl,{historicalMatchCount:1,teamCount:2,fixtureCount:1},now+100);
 pl=applyRegistryTransition(pl,'researching',null,now+200);
 pl=applyEvidence(pl,{historicalMatchCount:150,teamCount:16,fixtureCount:200},now+300);
 pl=applyRegistryTransition(pl,'collecting',null,now+400);
 pl=applyRegistryTransition(pl,'validating',null,now+500);
 pl.validation={status:'passed',matchesEvaluated:150,brier:0.38,logLoss:1.0,calibrationError:0.05,passedAt:new Date(now+600).toISOString()};
 pl=applyRegistryTransition(pl,'shadow',null,now+600);
 pl=applyRegistryTransition(pl,'verified',null,now+700);
 pl.operatorPromotion=true;
 pl=applyRegistryTransition(pl,'active','Activated after validation',now+800);
 const all=[pl,entries[1],entries[2]];
 const report=coverageReport(all);
 assert.equal(report.total,3);
 assert.equal(report.countries,2);
 assert.equal(report.summary.active,1);
 assert.equal(report.byConfederation.UEFA.total,2);
 assert.equal(report.byConfederation.CAF.total,1);
 assert.equal(report.byConfederation.UEFA.active,1);
 assert.equal(report.byCountry.England.total,2);
 assert.equal(report.byCountry.England.active,1);
 assert.equal(report.byCountry.Tanzania.total,1);
 assert.equal(report.byGender.men,2);
 assert.equal(report.byGender.women,1);
 assert.equal(report.countriesWithActive,1);
});

test('lifecycle transitions follow the promotion path one step at a time',()=>{
 let entry=createRegistryEntry({name:'Test League',country:'Test',confederation:'UEFA',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'test.1'},now);
 assert.equal(entry.state,'discovered');
 // Cannot skip steps
 assert.throws(()=>applyRegistryTransition(entry,'collecting'));
 assert.throws(()=>applyRegistryTransition(entry,'active'));
 // Add fixture evidence to pass researching gate
 entry=applyEvidence(entry,{historicalMatchCount:1,teamCount:2,fixtureCount:1},now+1);
 // Step through the full path
 entry=applyRegistryTransition(entry,'researching',null,now+2);
 assert.equal(entry.state,'researching');
 // Add historical evidence to pass collecting gate
 entry=applyEvidence(entry,{historicalMatchCount:150,teamCount:16,fixtureCount:200},now+3);
 entry=applyRegistryTransition(entry,'collecting',null,now+4);
 assert.equal(entry.state,'collecting');
 entry=applyRegistryTransition(entry,'validating',null,now+5);
 assert.equal(entry.state,'validating');
 // Set validation to pass shadow gate
 entry.validation={status:'passed',matchesEvaluated:150,brier:0.38,logLoss:1.0,calibrationError:0.05,passedAt:new Date(now+6).toISOString()};
 entry=applyRegistryTransition(entry,'shadow',null,now+6);
 assert.equal(entry.state,'shadow');
 entry=applyRegistryTransition(entry,'verified',null,now+7);
 assert.equal(entry.state,'verified');
 entry.operatorPromotion=true;
 entry=applyRegistryTransition(entry,'active','Ready',now+8);
 assert.equal(entry.state,'active');
 assert.equal(entry.note,'Ready');
});

test('side states remember path position and recover',()=>{
 let entry=createRegistryEntry({name:'Test Cup',country:'Test',confederation:'CAF',type:'cup',gender:'men',age:'senior',division:0,provider:'espn',providerSlug:'test.cup'},now);
 entry=applyEvidence(entry,{historicalMatchCount:1,teamCount:2,fixtureCount:1},now+1);
 entry=applyRegistryTransition(entry,'researching',null,now+2);
 entry=applyEvidence(entry,{historicalMatchCount:150,teamCount:16,fixtureCount:200},now+3);
 entry=applyRegistryTransition(entry,'collecting',null,now+4);
 // Fall to insufficient-evidence
 entry=applyRegistryTransition(entry,'insufficient-evidence','Not enough matches',now+5);
 assert.equal(entry.state,'insufficient-evidence');
 assert.equal(entry.lastPathState,'collecting');
 // Recover back to collecting
 entry=recoverRegistryEntry(entry,now+6);
 assert.equal(entry.state,'collecting');
});

test('evidence application updates counts',()=>{
 let entry=createRegistryEntry({name:'Test',country:'Test',confederation:'AFC',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'test.2'},now);
 entry=applyEvidence(entry,{historicalMatchCount:150,teamCount:16,fixtureCount:200,dataQualityScore:0.85},now+1000);
 assert.equal(entry.evidence.historicalMatchCount,150);
 assert.equal(entry.evidence.teamCount,16);
 assert.equal(entry.evidence.fixtureCount,200);
 assert.equal(entry.evidence.dataQualityScore,0.85);
 assert.ok(Date.parse(entry.evidence.lastEvidenceAt)>now);
});

test('registry summary aggregates correctly',()=>{
 const entries=[
  createRegistryEntry({name:'A',country:'X',confederation:'UEFA',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'a.1'},now),
  createRegistryEntry({name:'B',country:'Y',confederation:'CAF',type:'cup',gender:'women',age:'u20',division:0,provider:'espn',providerSlug:'b.1'},now),
 ];
 const summary=registrySummary(entries);
 assert.equal(summary.competitions,2);
 assert.equal(summary.countries,2);
 assert.equal(summary.byConfederation.UEFA,1);
 assert.equal(summary.byConfederation.CAF,1);
 assert.equal(summary.byPopulation['men-senior'],1);
 assert.equal(summary.byPopulation['women-u20'],1);
});

test('registry states include all lifecycle and side states',()=>{
 assert.ok(registryStates.includes('discovered'));
 assert.ok(registryStates.includes('active'));
 assert.ok(registryStates.includes('insufficient-evidence'));
 assert.ok(registryStates.includes('provider-unavailable'));
 assert.ok(registryStates.includes('discontinued'));
});
