import {compareModels} from './model-comparison.mjs';
export const holdoutPolicy=Object.freeze({id:'prospective-v1',start:'2026-12-01T00:00:00.000Z',end:'2027-03-01T00:00:00.000Z',production:'venue-poisson-v1'});
export function holdoutReport(rows,now=Date.now()){
 const start=Date.parse(holdoutPolicy.start),end=Date.parse(holdoutPolicy.end);
 const cohort=rows.filter(({forecast:f})=>f?.holdoutId===holdoutPolicy.id&&f.model===holdoutPolicy.production&&Date.parse(f.recordedAt)>=start&&Date.parse(f.recordedAt)<Date.parse(f.kickoff)&&Date.parse(f.kickoff)<end);
 const settled=cohort.filter(r=>r.result&&r.result.secondary?.state!=='conflict');
 return {policy:holdoutPolicy,windowClosed:now>=end,recorded:cohort.length,settled:settled.length,pending:cohort.filter(r=>!r.result).length,conflicts:cohort.filter(r=>r.result?.secondary?.state==='conflict').length,comparisons:Object.fromEntries(['challenger','h2hShadow','ensembleShadow'].map(field=>[field,compareModels(settled,field)])),futureHoldoutValidated:false,automaticPromotion:false};
}
