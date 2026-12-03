import {compareModels} from './model-comparison.mjs';
export function futureHoldout(rows,field='challenger'){
 const eligible=rows.filter(r=>r.result?.secondary?.state!=='conflict'&&[0,1,2].includes(r.result?.actual)&&Number.isFinite(Date.parse(r.forecast?.kickoff))&&Date.parse(r.forecast.recordedAt)<Date.parse(r.forecast.kickoff)).sort((a,b)=>Date.parse(a.forecast.kickoff)-Date.parse(b.forecast.kickoff));
 const boundary=Date.parse(eligible[Math.floor(eligible.length*.7)]?.forecast.kickoff);
 const earlier=eligible.filter(r=>Date.parse(r.forecast.kickoff)<boundary),later=eligible.filter(r=>Date.parse(r.forecast.kickoff)>=boundary);
 const development=compareModels(earlier,field),holdout=compareModels(later,field);
 return {boundary:Number.isFinite(boundary)?new Date(boundary).toISOString():null,development,holdout,state:development.paired>=100&&holdout.paired>=100?'retrospective-review':'collecting',futureHoldoutValidated:false,scope:'Retrospective chronological diagnostic only; prospective frozen-model validation still required'};
}
