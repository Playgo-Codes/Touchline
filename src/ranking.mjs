export function rankPredictions(matches,now=Date.now()){
 const seen=new Set();
 return matches.filter(m=>m.status==='upcoming'&&!m.stale&&m.fixtureCorroboration?.state!=='conflict'&&!m.analysisPending&&!m.predictionReason&&m.verification?.passed===true&&['venue-poisson-v1','ensemble-v2'].includes(m.model)&&Date.parse(m.kickoff)>now&&Date.parse(m.kickoff)<=now+14*86400000&&m.recommendation?.team&&Array.isArray(m.probs)&&m.probs.length===3&&m.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)&&Math.abs(m.probs.reduce((a,b)=>a+b,0)-1)<1e-6&&Array.isArray(m.games)&&m.games.length===2&&m.games.every(n=>Number.isInteger(n)&&n>=4)&&[m.home,m.away].includes(m.recommendation.team)).map(m=>{
 const probability=m.probs[m.recommendation.team===m.home?0:2];
 return {...m,rankProbability:probability,qualified:probability>=.5&&probability>m.probs[1],evidenceMatches:Math.min(...m.games),probabilityDiagnostics:{highEstimate:probability>=.8,calibrated:false,minimumVenueSample:Math.min(...m.games),note:'Model estimate; prospective calibration not established'}};
 }).sort((a,b)=>Number(b.qualified)-Number(a.qualified)||b.rankProbability-a.rankProbability||b.evidenceMatches-a.evidenceMatches||Date.parse(a.kickoff)-Date.parse(b.kickoff)).filter(m=>{const key=JSON.stringify([m.league,m.home,m.away,m.kickoff]);if(seen.has(key))return false;seen.add(key);return true}).slice(0,15);
}
