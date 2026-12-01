import {parseCompetitionHistory} from './competition-history.mjs';
import {stageHistoricalResults} from './history-import.mjs';

// Use the existing ESPN parser and its regulation-time safeguards.
// This adapter stages evidence only; it never publishes a forecast.
export function stageScoreboard(payload,{league,source,now=Date.now(),existing=[]}={}){
 if(!Array.isArray(payload?.events))throw Error('Invalid scoreboard payload');
 if(payload.events.length>=500)throw Error('Potentially truncated scoreboard');
 const url=new URL(source);
 if(url.origin!=='https://site.api.espn.com'||!url.pathname.endsWith('/scoreboard'))throw Error('Unexpected scoreboard source');
 const parsed=parseCompetitionHistory(payload,league,now);
 const rows=parsed.map(r=>({...r,status:'finished',regulationFinal:true,recordId:String(r.providerId)}));
 return {...stageHistoricalResults(rows,{league,source,now,existing}),receivedEvents:payload.events.length,parsedResults:parsed.length,sourceState:parsed.length?'results-present':'no-usable-results',completeness:'unverified'};
}
