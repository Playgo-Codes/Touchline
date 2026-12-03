export const adminHistoryProgressScript=`<script>
(()=>{
 const panel=document.querySelector('[data-view="agents"]');
 const historyPanel=document.querySelector('[data-view="history"]');
 if(!panel||!historyPanel)return;
 const section=document.createElement('section'),title=document.createElement('h3'),status=document.createElement('p'),wrap=document.createElement('div'),table=document.createElement('table');
 section.className='history-progress';title.textContent='Historical collection progress';status.setAttribute('role','status');status.setAttribute('aria-live','polite');wrap.className='scroll';wrap.append(table);section.append(title,status,wrap);panel.insertBefore(section,panel.querySelector('details'));
 const modelSection=document.createElement('section'),modelTitle=document.createElement('h3'),modelNote=document.createElement('p'),modelWrap=document.createElement('div'),modelTable=document.createElement('table');
 modelSection.className='model-progress';modelTitle.textContent='Chronological competition model validation';modelNote.textContent='Shadow metrics only. Candidates remain disabled for production recommendations.';modelWrap.className='scroll';modelWrap.append(modelTable);modelSection.append(modelTitle,modelNote,modelWrap);historyPanel.append(modelSection);
 const style=document.createElement('style');style.textContent='@keyframes history-pulse{50%{opacity:.45}}.history-progress p[data-running="true"]:before{content:"";display:inline-block;width:8px;height:8px;margin-right:8px;border-radius:50%;background:#24845b;animation:history-pulse 1s ease-in-out infinite}';document.head.append(style);
 const fmt=value=>value==null?'—':String(value),time=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('en-GB',{timeZone:'Africa/Dar_es_Salaam'}):'—';
 function render(rows){
  table.replaceChildren();
  const headers=['Competition','Collection state','Matches total','Last batch','Dates scanned','Dates remaining','Throughput (dates/day)','ETA (days)','Provider freshness','Requests/window','Duration','CPU time','Last successful processing (EAT)','Next execution (EAT)','Failure / recovery'];
  for(const values of [headers,...rows.map(row=>[row.league,row.state,row.matches,(row.lastCollectedCount??'—'),(row.backfillDatesProcessed??0)+' / '+(row.backfillDatesTotal??'—'),row.backfillDatesRemaining,Number.isFinite(row.datesPerDay)?row.datesPerDay.toFixed(1):'—',Number.isFinite(row.estimatedCompletionDays)?row.estimatedCompletionDays.toFixed(1):'—',(row.source||'—')+' / '+(row.freshness?.state||'unavailable'),row.requestsUsed??'—',row.wallDurationMs==null?'—':row.wallDurationMs+' ms',row.cpuTimeMs==null?'Not exposed':row.cpuTimeMs+' ms',time(row.lastSuccessfulProcessing),time(row.nextScheduledAt),row.failureReason||row.error||row.recoveryState||row.skipReason||'None'])]){
   const tr=document.createElement('tr');if(values===headers){for(const value of values){const cell=document.createElement('th');cell.textContent=value;tr.append(cell)}}else for(const value of values){const cell=document.createElement('td');cell.textContent=fmt(value);tr.append(cell)}table.append(tr);
  }
 }
 function renderModels(performance,shadow){
  modelTable.replaceChildren();
  const rows=[];
  for(const competition of performance.leagues||[])if(competition.models)for(const [name,metrics] of Object.entries(competition.models))rows.push([competition.league,name,metrics.sampleSize,metrics.coverage,metrics.accuracy,metrics.baselineAccuracy,metrics.brier,metrics.logLoss,metrics.calibrationError,metrics.productionRecommendationsEnabled?'Enabled':'Disabled']);
  for(const competition of shadow.competitions||[])if(competition.models)for(const [name,metrics] of Object.entries(competition.models))rows.push([competition.league,name,metrics.sampleSize,metrics.coverage,metrics.accuracy,metrics.baselineAccuracy,metrics.brier,metrics.logLoss,metrics.calibrationError,metrics.productionRecommendationsEnabled?'Enabled':'Disabled']);
  const headers=['Competition','Candidate','Sample','Coverage','Accuracy','Baseline accuracy','Brier','Log loss','Calibration error','Production'];
  for(const [rowIndex,values] of [headers,...rows].entries()){const tr=document.createElement('tr');for(const [columnIndex,value] of values.entries()){const cell=document.createElement(rowIndex===0?'th':'td'),percentage=[3,4,5,8].includes(columnIndex),metric=[6,7].includes(columnIndex);cell.textContent=percentage?(Number.isFinite(value)?(value*100).toFixed(1)+'%':'—'):metric?(Number.isFinite(value)?value.toFixed(3):'—'):fmt(value);tr.append(cell)}modelTable.append(tr)}
 }
 async function refresh(){
  try{
   const [historyResponse,agentResponse,shadowResponse,performanceResponse]=await Promise.all([fetch('/history-health',{cache:'no-store'}),fetch('/agent-health',{cache:'no-store'}),fetch('/shadow-model-health',{cache:'no-store'}),fetch('/performance-data',{cache:'no-store'})]);
   if(!historyResponse.ok)throw Error('Historical health HTTP '+historyResponse.status);
   if(!agentResponse.ok)throw Error('Agent health HTTP '+agentResponse.status);
   if(!shadowResponse.ok)throw Error('Shadow model health HTTP '+shadowResponse.status);
   if(!performanceResponse.ok)throw Error('Performance data HTTP '+performanceResponse.status);
   const [history,agents,shadow,performance]=await Promise.all([historyResponse.json(),agentResponse.json(),shadowResponse.json(),performanceResponse.json()]);
   const rows=(history.leagues||[]).filter(row=>row.source==='ESPN'),archive=agents.tasks?.archive,running=archive?.state==='running';
   render(rows);
   renderModels(performance,shadow);
   status.dataset.running=String(running);
   status.textContent=running?'Historical collector is actively processing.':archive?.failureReason?'Last collector cycle failed: '+archive.failureReason:archive?.skipReason?'Last collector cycle skipped: '+archive.skipReason:'Showing persisted checkpoints and measured collection results; empty responses are provisional.';
  }catch(error){status.textContent='Historical progress unavailable: '+String(error?.message||error)}
 }
 refresh();setInterval(()=>{if(!document.hidden)refresh()},60000);
})();
</script>`;
