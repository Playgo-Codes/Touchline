import {teamKey} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
const cups=new Set(['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations']);
export function cafShadow(match,history,now=Date.now()){
 if(!cups.has(match.league)||match.status!=='upcoming'||match.stale||!(Date.parse(match.kickoff)>now))return null;
 if(history?.league!==match.league||!Array.isArray(history.matches))return null;
 const age=now-Date.parse(history.retrievedAt);
 if(!Number.isFinite(age)||age<0||age>86400000)return null;
 const h=teamKey(match.home),a=teamKey(match.away);
 if(!h||!a||h===a)return null;
 const unique=new Map();for(const row of history.matches){if(row.league!==match.league)continue;const id=row.providerId||JSON.stringify([row.date,row.home,row.away]);const prior=unique.get(id);if(prior&&JSON.stringify([prior.date,prior.home,prior.away,prior.homeGoals,prior.awayGoals])!==JSON.stringify([row.date,row.home,row.away,row.homeGoals,row.awayGoals]))return null;unique.set(id,row);}
 const rows=[...unique.values()].filter(r=>r.league===match.league&&Date.parse(r.date)>=now-730*86400000&&r.date<new Date(now).toISOString().slice(0,10)&&Number.isInteger(r.homeGoals)&&Number.isInteger(r.awayGoals)&&r.homeGoals>=0&&r.awayGoals>=0&&r.homeGoals<=30&&r.awayGoals<=30&&teamKey(r.home)!==teamKey(r.away));
 if(rows.length<60)return null;
 const names=[...new Set(rows.flatMap(r=>[r.home,r.away]))];if(names.filter(n=>teamKey(n)===h).length!==1||names.filter(n=>teamKey(n)===a).length!==1)return null;
 const stats=k=>{const games=rows.filter(r=>teamKey(r.home)===k||teamKey(r.away)===k);return {n:games.length,gf:games.reduce((s,r)=>s+(teamKey(r.home)===k?r.homeGoals:r.awayGoals),0),ga:games.reduce((s,r)=>s+(teamKey(r.home)===k?r.awayGoals:r.homeGoals),0)}};
 const x=stats(h),y=stats(a);if(Math.min(x.n,y.n)<6)return null;
 const mean=rows.reduce((s,r)=>s+r.homeGoals+r.awayGoals,0)/(2*rows.length);if(!(mean>0))return null;
 const rate=(v,n)=>(v+6*mean)/(n+6);
 const clamp=v=>Math.max(.15,Math.min(4,v));
 const homeGoals=clamp(rate(x.gf,x.n)*rate(y.ga,y.n)/mean),awayGoals=clamp(rate(y.gf,y.n)*rate(x.ga,x.n)/mean);
 return {model:'caf-neutral-shadow-v1',mode:'shadow',homeGoals,awayGoals,games:[x.n,y.n],leagueMatches:rows.length,venueAssumption:'No home advantage; venue unverified',eligibleForRanking:false};
}

export function cafProbabilities(match,history,now=Date.now()){
 const estimate=cafShadow(match,history,now);if(!estimate)return null;
 const p=probabilityForecast(match.home,match.away,estimate);
 return {...estimate,...p,recommendation:{...p.recommendation,qualifies:false},mode:'shadow',eligibleForRanking:false};
}
