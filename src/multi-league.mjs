import {cleanTeamName} from './team-name.mjs';
import {teamStatistics} from './historical.mjs';
const aliases={'rcd espanyol':'espanyol','getafe cf':'getafe','besiktas jk':'besiktas','trabzonspor as':'trabzonspor','goztepe sk':'goztepe','galatasaray sk':'galatasaray','ac milan':'milan','fc famalicao':'famalicao','sporting cp':'sporting','sporting lisbon':'sporting','fc porto':'porto','internazionale':'inter milan','as roma':'roma','as monaco':'monaco','stade rennais':'rennes','aj auxerre':'auxerre','ajax amsterdam':'ajax','feyenoord rotterdam':'feyenoord','fc utrecht':'utrecht','az alkmaar':'az','sc freiburg':'freiburg','tsg hoffenheim':'hoffenheim','fc augsburg':'augsburg','bayer leverkusen':'leverkusen','borussia dortmund':'dortmund','rb leipzig':'leipzig','vfb stuttgart':'stuttgart','brighton hove albion':'brighton hove albion','man united':'manchester united','man utd':'manchester united','man city':'manchester city','tottenham':'tottenham hotspur','spurs':'tottenham hotspur','brighton':'brighton hove albion','brighton and hove albion':'brighton hove albion','afc bournemouth':'bournemouth','newcastle':'newcastle united','leeds':'leeds united','nott m forest':'nottingham forest','ath madrid':'atletico madrid','ath bilbao':'athletic bilbao','bayern munich':'bayern munchen','bayern':'bayern munchen','inter':'inter milan','psg':'paris saint germain'};
export function teamKey(name){const k=cleanTeamName(name).normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();return aliases[k]||k}
export function estimateGoals(matches,home,away,cutoff){
 const limit=Date.parse(cutoff);if(!Number.isFinite(limit))throw Error('Invalid cutoff');
 const rows=matches.filter(m=>Date.parse(m.date)<limit&&m.date<new Date(limit).toISOString().slice(0,10));
 if(rows.length<40||new Set(rows.map(m=>m.league)).size!==1)return null;
 const stats=teamStatistics(rows);const resolve=name=>{const keys=Object.keys(stats).filter(k=>teamKey(k)===teamKey(name));return keys.length===1?keys[0]:null};
 const h=resolve(home),a=resolve(away);if(!h||!a||h===a)return null;
 const hs=stats[h].home,as=stats[a].away;if(Math.min(hs.played,as.played)<4)return null;
 const hg=rows.reduce((s,m)=>s+m.homeGoals,0)/rows.length,ag=rows.reduce((s,m)=>s+m.awayGoals,0)/rows.length;if(hg<=0||ag<=0)return null;
 const smooth=(sum,n,mean)=>(sum+5*mean)/(n+5);
 const recent=(name,mean)=>{const games=rows.filter(m=>m.home===name||m.away===name).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);return smooth(games.reduce((s,m)=>s+(m.home===name?m.homeGoals:m.awayGoals),0),games.length,mean)/mean};
 const mean=(hg+ag)/2;
 return {strength:{homeAttack:smooth(hs.scored,hs.played,hg)/hg,homeDefensiveConcession:smooth(hs.conceded,hs.played,ag)/ag,awayAttack:smooth(as.scored,as.played,ag)/ag,awayDefensiveConcession:smooth(as.conceded,as.played,hg)/hg,leagueHomeGoals:hg,leagueAwayGoals:ag},homeGoals:hg*(smooth(hs.scored,hs.played,hg)/hg)*(smooth(as.conceded,as.played,hg)/hg)*(0.8+0.2*recent(h,mean)),awayGoals:ag*(smooth(as.scored,as.played,ag)/ag)*(smooth(hs.conceded,hs.played,ag)/ag)*(0.8+0.2*recent(a,mean)),games:[hs.played,as.played],leagueMatches:rows.length,model:'venue-poisson-v1',cutoff};
}
