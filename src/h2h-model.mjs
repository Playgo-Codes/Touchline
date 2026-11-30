import {headToHead} from './evidence.mjs';
import {teamKey} from './multi-league.mjs';
import {probabilityForecast} from './probability.mjs';
export function h2hModel(rows,home,away,cutoff,base){
 if(!base)return null;
 const meetings=headToHead(rows,home,away,new Date(cutoff).getTime());
 if(meetings.length<3)return null;
 let h=0,a=0;
 for(const m of meetings){const same=teamKey(m.home)===teamKey(home);h+=m.score[same?0:1];a+=m.score[same?1:0]}
 const adjust=(mean,expected)=>Math.max(.9,Math.min(1.1,1+.1*(mean-expected)/Math.max(.5,expected)));
 const p=probabilityForecast(home,away,{...base,model:'h2h-shadow-v1',homeGoals:base.homeGoals*adjust(h/meetings.length,base.homeGoals),awayGoals:base.awayGoals*adjust(a/meetings.length,base.awayGoals)});
 return {model:p.model,mode:'shadow',probs:p.probs,recommendation:p.recommendation,sample:meetings.length};
}
