// Global competition registry: a persistent, data-driven catalogue of every
// competition Touchline has discovered, verified and (only after validation)
// activated. Discovery is automatic; activation never is.
//
// Lifecycle: DISCOVERED -> RESEARCHING -> COLLECTING -> VALIDATING -> SHADOW
//            -> VERIFIED -> ACTIVE, with side states INSUFFICIENT-EVIDENCE,
//            PROVIDER-UNAVAILABLE, DEGRADED, SUSPENDED and terminal
//            DISCONTINUED. A side state remembers the path state it fell from
//            so recovery returns to the right step.

export const registryStates=Object.freeze(['discovered','researching','collecting','validating','shadow','verified','active','insufficient-evidence','provider-unavailable','degraded','suspended','discontinued']);
export const promotionPath=Object.freeze(['discovered','researching','collecting','validating','shadow','verified','active']);
const sideStates=new Set(['insufficient-evidence','provider-unavailable','degraded','suspended']);
const termini=new Set(['discontinued']);

// Evidence gates mirror the existing model-policy review criteria. They are
// floors, never targets: a competition below them is reported as unready.
export const evidenceGates=Object.freeze({
 researchMinFixtures:1,
 collectingMinMatches:1,
 validatingMinMatches:100,
 validatingMinTeams:12,
 shadowMinEvaluated:100,
 verifiedMaxCalibrationError:.1
});

export const populationOf=entry=>[entry?.gender||'unknown',entry?.age||'unknown'].join('-');

export function registryEntryId(provider,slug){return provider+':'+slug;}

const confederations=new Set(['UEFA','CAF','AFC','CONMEBOL','CONCACAF','OFC','FIFA','GLOBAL']);
const types=new Set(['league','cup','supercup','continental','international','qualifier','friendly']);
const genders=new Set(['men','women','unknown']);
const ages=new Set(['senior','u23','u21','u20','u19','u18','u17','u16','u15','u13','youth','unknown']);

export function validRegistryEntry(entry){
 if(!entry||typeof entry!=='object')return false;
 if(typeof entry.id!=='string'||!/^[a-z0-9._-]+:[a-z0-9._-]+$/i.test(entry.id))return false;
 if(typeof entry.name!=='string'||!entry.name.trim()||entry.name.length>120)return false;
 if(typeof entry.country!=='string'||!entry.country.trim()||entry.country.length>60)return false;
 if(!confederations.has(entry.confederation))return false;
 if(!types.has(entry.type))return false;
 if(!genders.has(entry.gender))return false;
 if(!ages.has(entry.age))return false;
 if(!Number.isInteger(entry.division)||entry.division<0)return false;
 if(typeof entry.provider!=='string'||!entry.provider)return false;
 if(typeof entry.providerSlug!=='string'||!entry.providerSlug)return false;
 if(!registryStates.includes(entry.state))return false;
 if(entry.altNames&&( !Array.isArray(entry.altNames)||entry.altNames.some(n=>typeof n!=='string')))return false;
 if(entry.currentSeason&&!(Number.isInteger(entry.currentSeason.year)))return false;
 if(!Number.isFinite(Date.parse(entry.discoveredAt)))return false;
 return true;
}

export function createRegistryEntry(input,now=Date.now()){
 if(input.confederation&&!confederations.has(input.confederation))throw Error('Unknown confederation '+input.confederation);
 if(input.type&&!types.has(input.type))throw Error('Unknown competition type '+input.type);
 if(input.gender&&!genders.has(input.gender))throw Error('Unknown gender '+input.gender);
 if(input.age&&!ages.has(input.age))throw Error('Unknown age category '+input.age);
 const entry={
  id:registryEntryId(input.provider||'espn',input.providerSlug),
  name:String(input.name||'').trim().slice(0,120),
  altNames:Array.isArray(input.altNames)?input.altNames.map(n=>String(n).slice(0,120)).slice(0,5):[],
  country:String(input.country||'Unknown').trim().slice(0,60),
  countryCode:typeof input.countryCode==='string'?input.countryCode.slice(0,3).toUpperCase():null,
  confederation:confederations.has(input.confederation)?input.confederation:'GLOBAL',
  type:types.has(input.type)?input.type:'league',
  gender:genders.has(input.gender)?input.gender:'unknown',
  age:ages.has(input.age)?input.age:'unknown',
  division:Number.isInteger(input.division)&&input.division>=0?input.division:0,
  format:input.format||null,
  provider:input.provider||'espn',
  providerSlug:String(input.providerSlug||'').slice(0,60),
  providerName:typeof input.providerName==='string'?input.providerName.slice(0,120):null,
  state:'discovered',
  lastPathState:'discovered',
  note:null,
  currentSeason:input.currentSeason&&Number.isInteger(input.currentSeason.year)?{year:input.currentSeason.year,startDate:input.currentSeason.startDate||null,endDate:input.currentSeason.endDate||null}:null,
  evidence:{historicalMatchCount:0,teamCount:0,fixtureCount:0,lastEvidenceAt:null,dataQualityScore:null},
  validation:{status:'not-started',matchesEvaluated:0,brier:null,logLoss:null,calibrationError:null,passedAt:null},
  predictionEligibility:false,
  recommendationEligibility:false,
  discoveredAt:new Date(now).toISOString(),
  lastDiscoveryAt:new Date(now).toISOString(),
  lastSyncAt:null,
  updatedAt:new Date(now).toISOString()
 };
 if(!validRegistryEntry(entry))throw Error('Invalid registry entry');
 return entry;
}

// State machine. Forward moves may only advance one step and must satisfy the
// gate for the destination state; side states may be entered from anywhere on
// the path; recovery returns to lastPathState. ACTIVE additionally requires
// the operator promotion flag - discovery alone can never set it.
export function applyRegistryTransition(entry,next,note,now=Date.now()){
 if(!validRegistryEntry(entry))throw Error('Invalid registry entry');
 if(entry.state==='discontinued')throw Error('Discontinued competitions cannot transition');
 if(next===entry.state)return {...entry,note:note??entry.note,updatedAt:new Date(now).toISOString()};
 if(!registryStates.includes(next))throw Error('Unknown state '+next);
 const fromIndex=promotionPath.indexOf(entry.state),toIndex=promotionPath.indexOf(next);
 if(sideStates.has(next))return {...entry,state:next,predictionEligibility:false,recommendationEligibility:false,lastPathState:promotionPath.includes(entry.state)?entry.state:entry.lastPathState,note:String(note||'').slice(0,200)||null,updatedAt:new Date(now).toISOString()};
 if(termini.has(next))return {...entry,state:next,predictionEligibility:false,recommendationEligibility:false,note:String(note||'Competition discontinued').slice(0,200)||null,updatedAt:new Date(now).toISOString()};
 if(fromIndex<0||toIndex<0)throw Error('Side states must recover to the path before advancing');
 if(toIndex!==fromIndex+1)throw Error('Lifecycle must advance one step at a time from '+entry.state+' to '+next);
 const evidence=entry.evidence||{historicalMatchCount:0,teamCount:0,fixtureCount:0};
 if(next==='researching'&&evidence.fixtureCount+(entry.probeFixtureCount||0)<evidenceGates.researchMinFixtures)throw Error('Researching requires provider fixture evidence');
 if(next==='collecting'&&evidence.historicalMatchCount<evidenceGates.collectingMinMatches)throw Error('Collecting requires at least one collected historical match');
 if(next==='validating'&&(evidence.historicalMatchCount<evidenceGates.validatingMinMatches||evidence.teamCount<evidenceGates.validatingMinTeams))throw Error('Validating requires '+evidenceGates.validatingMinMatches+' matches across '+evidenceGates.validatingMinTeams+' teams');
 if(next==='shadow'&&!(entry.validation&&entry.validation.matchesEvaluated>=evidenceGates.shadowMinEvaluated))throw Error('Shadow evaluation requires '+evidenceGates.shadowMinEvaluated+' evaluated matches');
 if(next==='verified'&&!(entry.validation&&entry.validation.passedAt&&Number.isFinite(entry.validation.calibrationError)&&entry.validation.calibrationError<=evidenceGates.verifiedMaxCalibrationError))throw Error('Verified requires completed validation within the calibration gate');
 if(next==='active'&&(entry.state!=='verified'||!entry.operatorPromotion||entry.gender==='unknown'||entry.age==='unknown'||!readyForActivation(entry)))throw Error('Active requires a verified competition and an operator promotion');
 const updated={...entry,state:next,lastPathState:next,note:String(note||'').slice(0,200)||null,predictionEligibility:next==='active'||next==='verified'||next==='shadow',recommendationEligibility:false,updatedAt:new Date(now).toISOString()};
 return updated;
}

export function recoverRegistryEntry(entry,now=Date.now()){
 if(!sideStates.has(entry?.state))return entry;
 return {...entry,state:['active','verified','shadow'].includes(entry.lastPathState)?'validating':entry.lastPathState||'discovered',predictionEligibility:false,recommendationEligibility:false,note:'Recovered to previous lifecycle step',updatedAt:new Date(now).toISOString()};
}

export function applyEvidence(entry,{historicalMatchCount,teamCount,fixtureCount,dataQualityScore},now=Date.now()){
 const evidence={
  historicalMatchCount:Number.isFinite(historicalMatchCount)?Math.max(0,Math.round(historicalMatchCount)):entry.evidence.historicalMatchCount,
  teamCount:Number.isFinite(teamCount)?Math.max(0,Math.round(teamCount)):entry.evidence.teamCount,
  fixtureCount:Number.isFinite(fixtureCount)?Math.max(0,Math.round(fixtureCount)):entry.evidence.fixtureCount,
  lastEvidenceAt:new Date(now).toISOString(),
  dataQualityScore:Number.isFinite(dataQualityScore)?Math.min(1,Math.max(0,dataQualityScore)):entry.evidence.dataQualityScore
 };
 return {...entry,evidence,lastSyncAt:new Date(now).toISOString(),updatedAt:new Date(now).toISOString()};
}

function readyForActivation(entry){
 const v=entry.validation,e=entry.evidence;
 return entry.gender!=='unknown'&&entry.age!=='unknown'&&e?.historicalMatchCount>=evidenceGates.validatingMinMatches&&e?.teamCount>=evidenceGates.validatingMinTeams&&v?.matchesEvaluated>=evidenceGates.shadowMinEvaluated&&Number.isFinite(Date.parse(v?.passedAt))&&Number.isFinite(v?.calibrationError)&&v.calibrationError>=0&&v.calibrationError<=evidenceGates.verifiedMaxCalibrationError;
}
export function competitionEligibility(entry){
 return {
  population:populationOf(entry),
  predictionEligibility:entry.predictionEligibility===true&&entry.state==='active'&&entry.operatorPromotion===true&&readyForActivation(entry),
  recommendationEligibility:entry.recommendationEligibility===true&&entry.state==='active'&&entry.operatorPromotion===true&&readyForActivation(entry),
  gateReport:{
   matches:entry.evidence?.historicalMatchCount||0,
   minMatches:evidenceGates.validatingMinMatches,
   teams:entry.evidence?.teamCount||0,
   minTeams:evidenceGates.validatingMinTeams,
   validationPassed:Boolean(entry.validation?.passedAt),
   operatorPromotion:Boolean(entry.operatorPromotion)
  }
 };
}

export function registrySummary(entries){
 const list=Array.isArray(entries)?entries.filter(validRegistryEntry):[];
 const byState={},byConfederation={},byPopulation={};
 const countries=new Set();
 let dataAvailable=0,validated=0,active=0,historicalMatches=0,teams=0,fixtures=0;
 for(const entry of list){
  byState[entry.state]=(byState[entry.state]||0)+1;
  byConfederation[entry.confederation]=(byConfederation[entry.confederation]||0)+1;
  const population=populationOf(entry);
  byPopulation[population]=(byPopulation[population]||0)+1;
  countries.add(entry.country);
  historicalMatches+=entry.evidence?.historicalMatchCount||0;
  teams+=entry.evidence?.teamCount||0;
  fixtures+=entry.evidence?.fixtureCount||0;
  if(['collecting','validating','shadow','verified','active'].includes(entry.state))dataAvailable++;
  if(['verified','active'].includes(entry.state))validated++;
  if(entry.state==='active')active++;
 }
 return {competitions:list.length,countries:countries.size,teams,historicalMatches,fixtures,byState,byConfederation,byPopulation,dataAvailable,validated,active,generatedAt:null};
}

export function registryFilter(entries,{confederation,country,state,gender,type,population,q,limit=50,offset=0}={}){
 const needle=typeof q==='string'&&q.trim()?q.trim().toLowerCase():null;
 const list=(Array.isArray(entries)?entries:[]).filter(entry=>{
  if(confederation&&entry.confederation!==confederation)return false;
  if(country&&entry.country!==country)return false;
  if(state&&entry.state!==state)return false;
  if(gender&&entry.gender!==gender)return false;
  if(type&&entry.type!==type)return false;
  if(population&&populationOf(entry)!==population)return false;
  if(needle&&!(entry.name.toLowerCase().includes(needle)||entry.country.toLowerCase().includes(needle)||entry.providerSlug.toLowerCase().includes(needle)||(entry.altNames||[]).some(n=>n.toLowerCase().includes(needle))))return false;
  return true;
 }).sort((a,b)=>a.confederation.localeCompare(b.confederation)||a.country.localeCompare(b.country)||a.name.localeCompare(b.name));
 const start=Math.max(0,Math.min(offset,list.length));
 const end=Math.min(start+Math.max(1,limit),list.length);
 return {total:list.length,competitions:list.slice(start,end)};
}

export const REGISTRY_STORAGE_PREFIX='competition-registry:v1:';
export const REGISTRY_INDEX_KEY='competition-registry:v1:index';
export const REGISTRY_LIMIT=2000;

/**
 * Coverage report: structured breakdown of discovered, provider-supported,
 * fixture-active, evidence-ready and prediction-verified competitions by
 * confederation, country and state. Includes missing-competition reasons.
 */
export function coverageReport(entries){
 const list=Array.isArray(entries)?entries.filter(validRegistryEntry):[];
 const byConfederation={},byCountry=Object.create(null),byState={},byGender={},byAge={};
 let discovered=0,collecting=0,validated=0,active=0,insufficient=0,unavailable=0;
 const countriesWithActive=new Set(),countriesWithVerified=new Set();
 for(const e of list){
  byConfederation[e.confederation]=(byConfederation[e.confederation]||{total:0,active:0,verified:0,dataAvailable:0});
  byConfederation[e.confederation].total++;
  if(['collecting','validating','shadow','verified','active'].includes(e.state))byConfederation[e.confederation].dataAvailable++;
  if(['verified','active'].includes(e.state))byConfederation[e.confederation].verified++;
  if(e.state==='active')byConfederation[e.confederation].active++;

  byCountry[e.country]=(byCountry[e.country]||{total:0,active:0,verified:0,competitions:[]});
  byCountry[e.country].total++;
  byCountry[e.country].competitions.push({name:e.name,slug:e.providerSlug,state:e.state,gender:e.gender,age:e.age,division:e.division});
  if(['verified','active'].includes(e.state)){byCountry[e.country].verified++;countriesWithVerified.add(e.country);}
  if(e.state==='active'){byCountry[e.country].active++;countriesWithActive.add(e.country);}

  byState[e.state]=(byState[e.state]||0)+1;
  byGender[e.gender]=(byGender[e.gender]||0)+1;
  byAge[e.age]=(byAge[e.age]||0)+1;

  if(e.state==='discovered'||e.state==='researching')discovered++;
  if(['collecting','validating'].includes(e.state))collecting++;
  if(['verified','active'].includes(e.state))validated++;
  if(e.state==='active')active++;
  if(e.state==='insufficient-evidence')insufficient++;
  if(e.state==='provider-unavailable')unavailable++;
 }
 return {
  generatedAt:new Date().toISOString(),
  total:list.length,
  countries:Object.keys(byCountry).length,
  countriesWithVerified:countriesWithVerified.size,
  countriesWithActive:countriesWithActive.size,
  summary:{discovered,collecting,validated,active,insufficient,unavailable},
  byConfederation,
  byState,
  byGender,
  byAge,
  byCountry:Object.fromEntries(Object.entries(byCountry).sort(([a],[b])=>a.localeCompare(b)))
 };
}
