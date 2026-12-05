import {feedLeagues} from './live.mjs';
export async function matchNews(matches,now=Date.now()){
 const articles=[];
 for(const m of Array.isArray(matches)?matches:[]){
 const code=feedLeagues.find(([name])=>name===m.league)?.[1],kickoff=Date.parse(m.kickoff);
 if(!code||m.provider!=='ESPN'||m.stale||!/^\d+$/.test(String(m.providerId||''))||!m.home||!m.away||!Number.isFinite(kickoff))continue;
 const final=m.status==='finished'&&kickoff<=now&&now-kickoff<86400000&&Array.isArray(m.score)&&m.score.length===2&&m.score.every(x=>Number.isInteger(x)&&x>=0);
 const preview=m.status==='upcoming'&&kickoff>now&&kickoff-now<=3600000;
 const live=m.status==='live'&&kickoff<=now&&now-kickoff<14400000&&Array.isArray(m.score)&&m.score.length===2&&m.score.every(x=>Number.isInteger(x)&&x>=0);
 if(!final&&!preview&&!live)continue;
 const kind=final?'final':live?'live-'+m.score.join('-'):'preview';
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([code,m.providerId,kind])));
 const id=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
 const title=live?'Live: '+m.home+' '+m.score[0]+'–'+m.score[1]+' '+m.away:final?m.home+' '+m.score[0]+'–'+m.score[1]+' '+m.away:m.home+' vs '+m.away+': match preview';
 const summary=live?'ESPN reports the current score in '+m.league+' as '+m.score.join('–')+'. Match in progress.':final?'The '+m.league+' fixture finished '+m.score[0]+'–'+m.score[1]+'. Final score reported by ESPN.':m.home+' are scheduled to face '+m.away+' in '+m.league+' at '+new Date(kickoff).toISOString()+'. Kickoff subject to change.';
 articles.push({id,category:'news',title,summary,sourceName:'ESPN',sourceUrl:'https://www.espn.com/soccer/match/_/gameId/'+m.providerId,publishedAt:new Date(now).toISOString(),kind});
 }
 return articles;
}
