import {probabilityForecast} from './probability.mjs';

export const cupCompetitions=Object.freeze(['UEFA Champions League','UEFA Europa League','UEFA Conference League','FA Cup','EFL Cup','Copa del Rey','Coppa Italia','DFB Pokal','Coupe de France','KNVB Beker','Taca de Portugal','Turkiye Kupasi','Scottish Cup','Belgian Cup','Kings Cup','UEFA Nations League','UEFA European Championship','Copa Libertadores','Copa Sudamericana','AFC Asian Cup']);
const domesticCups=Object.freeze(['FA Cup','EFL Cup','Copa del Rey','Coppa Italia','DFB Pokal','Coupe de France','KNVB Beker','Taca de Portugal','Turkiye Kupasi','Scottish Cup','Belgian Cup','Kings Cup']);

export function competitionStage(league,stage){
 if(typeof stage!=='string')return null;
 const value=stage.toLowerCase().replace(/[^a-z0-9]+/g,' ');
 if(/\b(second leg|leg 2|2nd leg)\b/.test(value))return null;
 if(domesticCups.includes(league)){
  if(/\b(semi final|semifinal|final)\b/.test(value))return 'neutral-knockout';
  return /\b(round|qualifying|knockout|replay)\b/.test(value)?'single-leg':null;
 }
 if(/\b(league phase|group stage|group phase)\b/.test(value))return 'league-phase';
 if(/\b(final)\b/.test(value))return 'neutral-final';
 return null;
}

function teamVenueStats(rows,id,venue){
 const games=rows.filter(row=>venue==='home'?row.homeProviderTeamId===id:row.awayProviderTeamId===id);
 return {played:games.length,scored:games.reduce((sum,row)=>sum+(venue==='home'?row.homeGoals:row.awayGoals),0),conceded:games.reduce((sum,row)=>sum+(venue==='home'?row.awayGoals:row.homeGoals),0)};
}

export function cupShadow(match,history,now=Date.now()){
 if(!cupCompetitions.includes(match?.league)||match.status!=='upcoming'||match.stale||!(Date.parse(match.kickoff)>now))return null;
 if(history?.league!==match.league||!Array.isArray(history.matches))return null;
 const age=now-Date.parse(history.retrievedAt);
 if(!Number.isFinite(age)||age<0||age>86400000)return null;
 const stage=competitionStage(match.league,match.stage);
 if(!stage||match.neutralSite!==false||!/^\d+$/.test(String(match.homeProviderTeamId||''))||!/^\d+$/.test(String(match.awayProviderTeamId||''))||match.homeProviderTeamId===match.awayProviderTeamId)return null;
 const cutoff=Math.min(now,Date.parse(match.kickoff)),day=new Date(cutoff).toISOString().slice(0,10);
 const rows=history.matches.filter(row=>row.league===match.league&&row.date<day&&Date.parse(row.date)>=now-730*86400000&&competitionStage(row.league,row.stage)===stage&&row.neutralSite===false&&/^\d+$/.test(String(row.homeProviderTeamId||''))&&/^\d+$/.test(String(row.awayProviderTeamId||''))&&row.homeProviderTeamId!==row.awayProviderTeamId&&Number.isInteger(row.homeGoals)&&Number.isInteger(row.awayGoals)&&row.homeGoals>=0&&row.awayGoals>=0&&row.homeGoals<=30&&row.awayGoals<=30);
 const seasons=new Set(rows.map(row=>row.season).filter(Number.isInteger));
 const teams=new Set(rows.flatMap(row=>[row.homeProviderTeamId,row.awayProviderTeamId]));
 if(rows.length<60||seasons.size<2||teams.size<12)return null;
 const homeRows=rows.filter(row=>row.homeProviderTeamId===match.homeProviderTeamId),awayRows=rows.filter(row=>row.awayProviderTeamId===match.awayProviderTeamId);
 const homeAwayRows=rows.filter(row=>row.awayProviderTeamId===match.homeProviderTeamId),awayHomeRows=rows.filter(row=>row.homeProviderTeamId===match.awayProviderTeamId);
 if(Math.min(homeRows.length,awayRows.length,homeAwayRows.length,awayHomeRows.length)<3)return null;
 const meanHome=rows.reduce((sum,row)=>sum+row.homeGoals,0)/rows.length,meanAway=rows.reduce((sum,row)=>sum+row.awayGoals,0)/rows.length;
 if(!(meanHome>0&&meanAway>0))return null;
 const smooth=(sum,n,mean)=>(sum+5*mean)/(n+5)/mean;
 const hHome=teamVenueStats(rows,match.homeProviderTeamId,'home'),hAway=teamVenueStats(rows,match.homeProviderTeamId,'away');
 const aHome=teamVenueStats(rows,match.awayProviderTeamId,'home'),aAway=teamVenueStats(rows,match.awayProviderTeamId,'away');
 const homeGoals=meanHome*smooth(hHome.scored,hHome.played,meanHome)*smooth(aAway.conceded,aAway.played,meanHome);
 const awayGoals=meanAway*smooth(aAway.scored,aAway.played,meanAway)*smooth(hHome.conceded,hHome.played,meanAway);
 const estimate={model:'cup-cross-league-shadow-v1',homeGoals:Math.max(.15,Math.min(4,homeGoals)),awayGoals:Math.max(.15,Math.min(4,awayGoals))};
 const forecast=probabilityForecast(match.home,match.away,estimate);
 return {...estimate,...forecast,recommendation:{...forecast.recommendation,qualifies:false},mode:'shadow',eligibleForRanking:false,competitionFormat:stage,crossLeagueResults:rows.length,homeAdvantage:meanHome-meanAway,sampleQuality:{matches:rows.length,seasons:seasons.size,teams:teams.size}};
}
