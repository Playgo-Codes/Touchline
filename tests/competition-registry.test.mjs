import test from 'node:test';
import assert from 'node:assert/strict';
import {registryStates,createRegistryEntry,applyRegistryTransition,applyEvidence,recoverRegistryEntry,registrySummary,registryFilter,competitionEligibility,populationOf,validRegistryEntry,evidenceGates,registryEntryId} from '../src/competition-registry.mjs';

const now=Date.UTC(2026,11,3);
const base=()=>createRegistryEntry({name:'Tanzanian Premier League',country:'Tanzania',confederation:'CAF',type:'league',gender:'men',age:'senior',division:1,provider:'espn',providerSlug:'tan.1'},now);

test('registry entries carry the full competition contract',()=>{
 const entry=base();
 assert.equal(entry.id,'espn:tan.1');
 assert.equal(entry.state,'discovered');
 assert.equal(populationOf(entry),'men-senior');
 assert.equal(competitionEligibility(entry).predictionEligibility,false);
 assert.equal(validRegistryEntry(entry),true);
 assert.throws(()=>createRegistryEntry({name:'',country:'x',provider:'espn',providerSlug:'x'}));
 assert.throws(()=>createRegistryEntry({name:'x',country:'y',confederation:'MARS',provider:'espn',providerSlug:'x'}));
});

test('the lifecycle only advances one validated step at a time',()=>{
 let entry=base();
 assert.throws(()=>applyRegistryTransition(entry,'active','skip'),/one step at a time|Active requires/);
 assert.throws(()=>applyRegistryTransition(entry,'collecting','skip'),/one step at a time|Collecting requires/);
 entry=applyEvidence(entry,{fixtureCount:1,teamCount:14},now+1);
 entry=applyRegistryTransition(entry,'researching','probe verified',now+2);
 assert.throws(()=>applyRegistryTransition(entry,'validating','skip'),/one step at a time|Validating requires/);
 entry=applyEvidence(entry,{historicalMatchCount:1,teamCount:14},now+3);
 entry=applyRegistryTransition(entry,'collecting','matches flowing',now+4);
 assert.throws(()=>applyRegistryTransition(entry,'shadow','skip'),/Shadow|one step/);
});

test('validation gates require evidence and calibration before activation',()=>{
 let entry=base();
 entry=applyEvidence(entry,{fixtureCount:1,teamCount:14},now);
 entry=applyRegistryTransition(entry,'researching','',now);
 entry=applyEvidence(entry,{historicalMatchCount:100,teamCount:12},now);
 entry=applyRegistryTransition(entry,'collecting','',now);
 entry=applyRegistryTransition(entry,'validating','evidence gates met',now);
 assert.throws(()=>applyRegistryTransition(entry,'shadow',''),/Shadow evaluation requires/);
 entry={...entry,validation:{status:'complete',matchesEvaluated:120,brier:.19,logLoss:.95,calibrationError:.04,passedAt:new Date(now).toISOString()}};
 entry=applyRegistryTransition(entry,'shadow','',now);
 assert.throws(()=>applyRegistryTransition({...entry,validation:{status:'running',matchesEvaluated:120,calibrationError:null,passedAt:null}},'verified',''),/Verified requires/);
 assert.throws(()=>applyRegistryTransition({...entry,validation:{...entry.validation,calibrationError:.25}},'verified',''),/Verified requires/);
 entry=applyRegistryTransition(entry,'verified','gates passed',now);
 assert.throws(()=>applyRegistryTransition(entry,'active','no operator'),/operator promotion/i);
 entry={...entry,operatorPromotion:true};
 entry=applyRegistryTransition(entry,'active','promoted by operator',now);
 const eligibility=competitionEligibility(entry);
 assert.equal(eligibility.predictionEligibility,true); // active competitions may forecast
 assert.equal(eligibility.recommendationEligibility,false); // recommendations stay gated separately
 assert.equal(entry.recommendationEligibility,false);
});

test('side states remember the path state and recover to it',()=>{
 let entry=base();
 entry=applyEvidence(entry,{fixtureCount:1,teamCount:14},now);
 entry=applyRegistryTransition(entry,'researching','',now);
 entry=applyEvidence(entry,{historicalMatchCount:5,teamCount:14},now);
 entry=applyRegistryTransition(entry,'collecting','',now);
 const degraded=applyRegistryTransition(entry,'provider-unavailable','scoreboard down',now);
 assert.equal(degraded.state,'provider-unavailable');
 assert.equal(degraded.lastPathState,'collecting');
 const recovered=recoverRegistryEntry(degraded,now);
 assert.equal(recovered.state,'collecting');
 const discontinued=applyRegistryTransition(recovered,'discontinued','league folded',now);
 assert.throws(()=>applyRegistryTransition(discontinued,'researching',''),/Discontinued/);
});

test('summary and filters power the discovery dashboard',()=>{
 const entries=[
  base(),
  createRegistryEntry({name:'Kenyan Premier League',country:'Kenya',confederation:'CAF',type:'league',provider:'espn',providerSlug:'ken.1'},now),
  createRegistryEntry({name:"Women's Super League",country:'England',confederation:'UEFA',type:'league',gender:'women',age:'senior',provider:'espn',providerSlug:'eng.w.1'},now)
 ];
 const summary=registrySummary(entries);
 assert.equal(summary.competitions,3);
 assert.equal(summary.countries,3);
 assert.equal(summary.byConfederation.CAF,2);
 assert.equal(summary.byPopulation['women-senior'],1);
 assert.equal(summary.active,0);
 const caf=registryFilter(entries,{confederation:'CAF'});
 assert.equal(caf.total,2);
 assert.equal(caf.competitions.map(e=>e.name).includes('Kenyan Premier League'),true);
 const search=registryFilter(entries,{q:'kenyan'});
 assert.equal(search.total,1);
 const population=registryFilter(entries,{population:'women-senior'});
 assert.equal(population.total,1);
 const page=registryFilter(entries,{confederation:'CAF',limit:1,offset:1});
 assert.equal(page.total,2);
 assert.equal(page.competitions.length,1);
});

test('evidence updates never reduce collected counts',()=>{
 let entry=base();
 entry=applyEvidence(entry,{historicalMatchCount:50,teamCount:16,fixtureCount:10},now);
 entry=applyEvidence(entry,{historicalMatchCount:undefined,teamCount:3},now+1);
 assert.equal(entry.evidence.historicalMatchCount,50);
 assert.equal(entry.evidence.teamCount,3);
 assert.ok(Date.parse(entry.evidence.lastEvidenceAt)>now);
});

test('evidence gates are floors that never auto-activate',()=>{
 assert.equal(evidenceGates.validatingMinMatches>=100,true);
 assert.equal(evidenceGates.verifiedMaxCalibrationError<=0.1,true);
 for(const state of registryStates){
  const entry={...base(),state};
  assert.equal(competitionEligibility(entry).predictionEligibility,false,'state '+state+' must never predict without promotion');
 }
});

test('unknown population and stale activation evidence fail closed',()=>{const unknown=createRegistryEntry({name:'Unknown league',providerSlug:'unknown.1'},now);assert.equal(populationOf(unknown),'unknown-unknown');assert.equal(competitionEligibility({...unknown,state:'active',operatorPromotion:true,predictionEligibility:true}).predictionEligibility,false);assert.equal(competitionEligibility({...base(),state:'active',operatorPromotion:true,predictionEligibility:true}).predictionEligibility,false);const recovered=recoverRegistryEntry({...base(),state:'degraded',lastPathState:'active',predictionEligibility:true},now);assert.equal(recovered.state,'validating');assert.equal(recovered.predictionEligibility,false);});
