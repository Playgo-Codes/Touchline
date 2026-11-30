import {teamKey} from './multi-league.mjs';
export function corroborateFixture(match,secondary,{now=Date.now(),maxAge=7200000}={}){
 const age=now-Date.parse(secondary?.retrievedAt);
 if(!secondary?.source||secondary.source==='ESPN'||!Array.isArray(secondary.games)||!Number.isFinite(age)||age<0||age>maxAge)return {state:'unavailable',independent:false};
 const kickoff=Date.parse(match.kickoff);
 if(!Number.isFinite(kickoff)||typeof match.home!=='string'||typeof match.away!=='string')return {state:'unavailable',independent:false};
 const candidates=secondary.games.filter(g=>g.league===match.league&&typeof g.home==='string'&&typeof g.away==='string'&&teamKey(g.home)===teamKey(match.home)&&teamKey(g.away)===teamKey(match.away)&&Math.abs(Date.parse(g.kickoff)-kickoff)<=86400000);
 const exact=candidates.filter(g=>Date.parse(g.kickoff)===kickoff&&g.status==='upcoming');
 return {state:exact.length===1&&candidates.length===1?'corroborated':candidates.length?'conflict':'not-found',source:secondary.source,independent:false};
}
