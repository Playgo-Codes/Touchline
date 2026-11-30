import {headToHead} from './evidence.mjs';
import {teamKey,estimateGoals} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
export function teamForm(matches,team,cutoff,venue=null){
 const day=new Date(cutoff).toISOString().slice(0,10),key=teamKey(team);
 const rows=matches.filter(m=>m.date<day&&((venue!=='away'&&teamKey(m.home)===key)||(venue!=='home'&&teamKey(m.away)===key))).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,8);
 let scored=0,conceded=0,points=0,weight=0;const outcomes=[];
 rows.forEach((m,i)=>{const home=teamKey(m.home)===key,g=home?m.homeGoals:m.awayGoals,c=home?m.awayGoals:m.homeGoals,w=.85**i;scored+=w*g;conceded+=w*c;points+=w*(g>c?3:g===c?1:0);weight+=w;outcomes.push(g>c?'W':g===c?'D':'L')});
 return {games:rows.length,outcomes,scored:weight?scored/weight:null,conceded:weight?conceded/weight:null,points:weight?points/weight:null};
}
export function challenger(matches,home,away,cutoff,base=estimateGoals(matches,home,away,cutoff)){
 if(!base)return null;
 const h=teamForm(matches,home,cutoff,'home'),a=teamForm(matches,away,cutoff,'away');
 if(Math.min(h.games,a.games)<4)return null;
 const bound=x=>Math.max(.85,Math.min(1.15,x));
 const adjustment=(attack,defence,expected)=>bound(1+.2*((attack+defence)/2-expected)/Math.max(.5,expected));
 const estimate={...base,homeGoals:base.homeGoals*adjustment(h.scored,a.conceded,base.homeGoals),awayGoals:base.awayGoals*adjustment(a.scored,h.conceded,base.awayGoals),model:'venue-form-challenger-v1'};
 const meetings=headToHead(matches,home,away,Date.parse(cutoff));
 const forecast=probabilityForecast(home,away,estimate);
 return {model:forecast.model,probs:forecast.probs,recommendation:forecast.recommendation,homeGoals:forecast.homeGoals,awayGoals:forecast.awayGoals,homeForm:h,awayForm:a,mode:'shadow',headToHeadSample:meetings.length,adjustments:[estimate.homeGoals/base.homeGoals||1,estimate.awayGoals/base.awayGoals||1]};
}
