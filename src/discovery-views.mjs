// Presentation logic for the global competition discovery page. Pure
// functions only: no DOM, no fetch. src/build.mjs inlines this file into the
// dashboard bundle ahead of src/dashboard.js; tests import it directly from
// tests/discovery-views.test.mjs.

export function discoveryStateLabel(state){
 return {discovered:'Discovered',researching:'Researching',collecting:'Collecting',validating:'Validating',shadow:'Shadow',verified:'Verified',active:'Active','insufficient-evidence':'Insufficient evidence','provider-unavailable':'Provider unavailable',degraded:'Degraded',suspended:'Suspended',discontinued:'Discontinued'}[state]||String(state||'unknown');
}

export function discoveryStateTone(state){
 if(['active','verified','shadow'].includes(state))return 'good';
 if(['collecting','validating'].includes(state))return 'working';
 if(['researching'].includes(state))return 'neutral';
 if(['insufficient-evidence','degraded'].includes(state))return 'warn';
 if(['provider-unavailable','suspended','discontinued'].includes(state))return 'bad';
 return 'neutral';
}

export function discoverySummaryMetrics(model){
 if(!model||typeof model!=='object')return [];
 return [
  {label:'Competitions discovered',value:model.competitions??0},
  {label:'Countries',value:model.countries??0},
  {label:'Data available',value:model.dataAvailable??0},
  {label:'Awaiting evidence',value:(model.byState?.['insufficient-evidence']??0)+(model.byState?.['provider-unavailable']??0)},
  {label:'Validated',value:model.validated??0},
  {label:'Active predictions',value:model.active??0}
 ];
}

export function discoveryConfederationRows(model){
 if(!model||typeof model!=='object')return [];
 const order=['UEFA','CAF','AFC','CONMEBOL','CONCACAF','OFC','FIFA','GLOBAL'];
 return order.filter(conf=>model.byConfederation?.[conf]).map(conf=>({confederation:conf,competitions:model.byConfederation[conf]}));
}

export function discoveryEvidenceLine(entry){
 const evidence=entry?.evidence;
 if(!evidence||( !evidence.historicalMatchCount&&!evidence.teamCount&&!evidence.fixtureCount))return 'No collected evidence yet';
 const parts=[];
 if(evidence.historicalMatchCount)parts.push(evidence.historicalMatchCount+' matches');
 if(evidence.teamCount)parts.push(evidence.teamCount+' teams');
 if(evidence.fixtureCount)parts.push(evidence.fixtureCount+' probed fixtures');
 return parts.join(' · ');
}

export function discoveryReadinessLine(entry){
 if(!entry||typeof entry!=='object')return '';
 if(entry.state==='active')return 'Forecasting live; recommendations remain separately gated.';
 if(entry.state==='verified')return 'Validated; awaiting operator promotion to active.';
 if(entry.state==='shadow')return 'Walk-forward shadow evaluation running.';
 if(entry.state==='validating')return 'Evidence at the gates; statistical validation due.';
 if(entry.state==='collecting')return 'Collecting verified history automatically.';
 if(entry.state==='researching')return 'Provider verified; collection starts on the next slots.';
 if(entry.state==='discovered')return 'Queued for identity and provider verification.';
 if(entry.state==='insufficient-evidence')return 'No provider evidence found yet; rechecked weekly.';
 if(entry.state==='provider-unavailable')return 'Provider carries no data for this competition.';
 if(entry.state==='discontinued')return 'Competition discontinued at the source.';
 return entry.note||'';
}

export function discoveryPopulationLabel(population){
 return {men:'Men',women:'Women'}[String(population||'').split('-')[0]]+' · '+({senior:'Senior',u23:'Under-23',u21:'Under-21',u19:'Under-19',u17:'Under-17',youth:'Youth'}[String(population||'').split('-')[1]||'Senior']);
}
