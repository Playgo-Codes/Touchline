import {stageHistoricalResults} from './history-import.mjs';
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// Only the observed country-tagged format is supported. Unknown rows stay excluded.
export function parseOpenFootballSeason(text,{league,season,source,resolveTeam,now=Date.now()}={}){
 if(typeof text!=='string'||!Number.isInteger(season)||typeof resolveTeam!=='function')throw Error('Invalid season configuration');
 const files={'UEFA Champions League':'cl','UEFA Europa League':'el','UEFA Conference League':'conf'};
 const code=files[league],folder=season+'-'+String(season+1).slice(-2);
 if(!code||source!=='https://raw.githubusercontent.com/openfootball/champions-league/master/'+folder+'/'+code+'.txt')throw Error('Unexpected season source');
 if(!text.split(/\r?\n/).some(l=>l.trim()==='= '+league+' '+season+'/'+String(season+1).slice(-2)))throw Error('Competition header mismatch');
 let date=null,stage=null;const rows=[],excluded=[];
 for(const [i,raw] of text.split(/\r?\n/).entries()){
  const line=raw.trim();
  if(line.startsWith('▪')){stage=line.slice(1).trim();date=null;continue;}
  const d=line.match(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) (\d{1,2})(?: (\d{4}))?$/);
  if(d){const m=months.indexOf(d[2]),y=m>=6?season:season+1;date=null;if(m>=0&&(!d[4]||Number(d[4])===y)){const dt=new Date(Date.UTC(y,m,Number(d[3])));if(dt.getUTCMonth()===m&&dt.getUTCDate()===Number(d[3]))date=dt.toISOString().slice(0,10);}continue;}
  if(!line.includes(' v '))continue;
  const match=line.match(/^(?:\d{2}:\d{2}\s+)?(.+? \([A-Z]{3}\))\s+v\s+(.+? \([A-Z]{3}\))\s+(\d{1,2})-(\d{1,2})(?:\s+\(\d{1,2}-\d{1,2}\))?$/);
  const recordId=folder+'/'+code+':'+(i+1);
  if(!match||!date||!stage){excluded.push({recordId,reason:'unsupported-or-ambiguous-format'});continue;}
  const resolvedHome=resolveTeam(match[1]),resolvedAway=resolveTeam(match[2]);
  const home=typeof resolvedHome==='string'?{providerName:resolvedHome}:resolvedHome;
  const away=typeof resolvedAway==='string'?{providerName:resolvedAway}:resolvedAway;
  if(typeof home?.providerName!=='string'||!home.providerName.trim()||typeof away?.providerName!=='string'||!away.providerName.trim()){excluded.push({recordId,reason:'unverified-team'});continue;}
  rows.push({league,date,home:home.providerName,away:away.providerName,homeTeamIdentity:home.providerTeamId?home:undefined,awayTeamIdentity:away.providerTeamId?away:undefined,homeGoals:Number(match[3]),awayGoals:Number(match[4]),recordId,status:'finished',regulationFinal:true});
 }
 const staged=stageHistoricalResults(rows,{league,source,now});
 return {...staged,excluded,completeness:'unverified'};
}
