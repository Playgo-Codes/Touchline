const cups=['CAF Champions League','CAF Confederation Cup','Africa Cup of Nations'];
const id=m=>JSON.stringify([m.league,String(m.providerId)]);
function init(sql){sql.exec('CREATE TABLE IF NOT EXISTS caf_forecasts (id TEXT PRIMARY KEY, league TEXT NOT NULL, kickoff TEXT NOT NULL, forecast TEXT NOT NULL, result TEXT)');}
export function recordCAF(sql,matches,now=Date.now()){
 init(sql);let inserted=0;
 for(const m of matches){const p=m.cafShadow;if(!cups.includes(m.league)||m.stale||m.status!=='upcoming'||!/^\d{1,20}$/.test(String(m.providerId))||!(Date.parse(m.kickoff)>now)||p?.model!=='caf-neutral-shadow-v1'||!Array.isArray(p.probs)||p.probs.length!==3||!p.probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(p.probs.reduce((s,v)=>s+v,0)-1)>1e-6)continue;
 const forecast={home:m.home,away:m.away,kickoff:m.kickoff,probs:p.probs,model:p.model,recordedAt:new Date(now).toISOString()};
 inserted+=sql.exec('INSERT OR IGNORE INTO caf_forecasts(id,league,kickoff,forecast) VALUES(?,?,?,?)',id(m),m.league,m.kickoff,JSON.stringify(forecast)).rowsWritten;
 }return inserted;
}
export function reconcileCAF(sql,matches,now=Date.now()){
 init(sql);let settled=0;
 for(const m of matches){if(!cups.includes(m.league)||m.stale||m.provider!=='ESPN'||m.status!=='finished'||m.regulationFinal!==true||!Array.isArray(m.score)||m.score.length!==2||!m.score.every(v=>Number.isInteger(v)&&v>=0&&v<=30))continue;
 const row=sql.exec('SELECT forecast FROM caf_forecasts WHERE id=? AND result IS NULL',id(m)).toArray()[0];if(!row)continue;
 const p=JSON.parse(row.forecast);if(p.home!==m.home||p.away!==m.away||p.kickoff!==m.kickoff||!(Date.parse(p.kickoff)<now))continue;
 const actual=m.score[0]>m.score[1]?0:m.score[0]===m.score[1]?1:2;
 const maxProb=Math.max(...p.probs),winners=p.probs.reduce((a,v,i)=>v===maxProb?[...a,i]:a,[]);
 const result={actual,score:m.score,correct:winners.length===1&&winners[0]===actual,abstained:winners.length!==1,brier:p.probs.reduce((s,v,i)=>s+(v-Number(i===actual))**2,0),logLoss:-Math.log(Math.max(1e-15,p.probs[actual])),settledAt:new Date(now).toISOString(),verification:'single-source'};
 settled+=sql.exec('UPDATE caf_forecasts SET result=? WHERE id=? AND result IS NULL',JSON.stringify(result),id(m)).rowsWritten;
 }return settled;
}
export function cafLedgerHealth(sql){init(sql);return cups.map(league=>{const r=sql.exec("SELECT COUNT(*) AS recorded,COUNT(result) AS settled,AVG(json_extract(result,'$.correct')) AS accuracy,AVG(json_extract(result,'$.brier')) AS brier,AVG(json_extract(result,'$.logLoss')) AS logLoss FROM caf_forecasts WHERE league=?",league).one();return {league,...r,pending:r.recorded-r.settled,mode:'prospective-shadow',modelEnabled:false};});}
