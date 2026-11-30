import {summarize} from './ledger-analytics.mjs';
export function snapshot(m,now=Date.now()){
 if(!m.verification?.passed||m.stale||m.status!=='upcoming'||!/^\d{1,20}$/.test(String(m.providerId||''))||!(Date.parse(m.kickoff)>now)||!Array.isArray(m.probs)||m.probs.length!==3||!m.probs.every(p=>Number.isFinite(p)&&p>=0&&p<=1)||Math.abs(m.probs.reduce((a,b)=>a+b,0)-1)>1e-6)return null;
 return {id:JSON.stringify([m.league,String(m.providerId)]),league:m.league,providerId:String(m.providerId),home:m.home,away:m.away,kickoff:m.kickoff,recordedAt:new Date(now).toISOString(),model:m.model,probs:m.probs,recommendation:m.recommendation,games:m.games,historyDate:m.historyDate};
}
export function settle(p,m,now=Date.now()){
 if(m.stale||m.status!=='finished'||p.league!==m.league||p.providerId!==String(m.providerId)||p.home!==m.home||p.away!==m.away||p.kickoff!==m.kickoff||!(Date.parse(p.kickoff)<now)||!Array.isArray(m.score)||m.score.length!==2||!m.score.every(n=>Number.isInteger(n)&&n>=0))return null;
 const [h,a]=m.score,actual=h>a?0:h===a?1:2;
 return {score:m.score,actual,settledAt:new Date(now).toISOString(),correct:p.recommendation?.team=== (actual===0?p.home:actual===2?p.away:null)&&actual!==1,brier:p.probs.reduce((s,v,i)=>s+(v-Number(i===actual))**2,0),logLoss:-Math.log(Math.max(1e-15,p.probs[actual]))};
}
export class PredictionLedger{
 constructor(sql){this.sql=sql;sql.exec('CREATE TABLE IF NOT EXISTS recovery (id TEXT PRIMARY KEY, checked INTEGER NOT NULL, state TEXT NOT NULL)');sql.exec('CREATE TABLE IF NOT EXISTS predictions (id TEXT PRIMARY KEY, kickoff TEXT NOT NULL, forecast TEXT NOT NULL, result TEXT)');}
 record(matches,now=Date.now()){let inserted=0;for(const m of matches){const p=snapshot(m,now);if(!p)continue;const r=this.sql.exec('INSERT OR IGNORE INTO predictions (id,kickoff,forecast) VALUES (?,?,?)',p.id,p.kickoff,JSON.stringify(p));inserted+=r.rowsWritten;}return inserted;}
 reconcile(matches,now=Date.now()){let settled=0;for(const m of matches){if(m.status!=='finished'||m.stale||!m.providerId)continue;const id=JSON.stringify([m.league,String(m.providerId)]);const row=this.sql.exec('SELECT forecast FROM predictions WHERE id=? AND result IS NULL',id).toArray()[0];if(!row)continue;const r=settle(JSON.parse(row.forecast),m,now);if(r)settled+=this.sql.exec('UPDATE predictions SET result=? WHERE id=? AND result IS NULL',JSON.stringify(r),id).rowsWritten;}return settled;}
 recoveryCandidates(now){return this.sql.exec('SELECT p.forecast FROM predictions p LEFT JOIN recovery r ON p.id=r.id WHERE p.result IS NULL AND p.kickoff<=? AND (r.checked IS NULL OR r.checked<=?) ORDER BY COALESCE(r.checked,0),p.kickoff LIMIT 2',new Date(now-10800000).toISOString(),now-3600000).toArray().map(r=>JSON.parse(r.forecast));}
 noteRecovery(id,now,state){this.sql.exec('INSERT INTO recovery(id,checked,state) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,state=excluded.state',id,now,state);}
 analytics(){const rows=this.sql.exec('SELECT forecast,result FROM predictions WHERE result IS NOT NULL ORDER BY kickoff DESC LIMIT 1000').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:JSON.parse(r.result)}));return {scope:'Latest 1000 settled recorded forecasts, not backtests',...summarize(rows)};}
 report(){const counts=this.sql.exec('SELECT COUNT(*) AS total, COUNT(result) AS settled FROM predictions').one();const rows=this.sql.exec('SELECT forecast,result FROM predictions ORDER BY kickoff DESC LIMIT 100').toArray().map(r=>({forecast:JSON.parse(r.forecast),result:r.result?JSON.parse(r.result):null}));return {...counts,pending:counts.total-counts.settled,rows};}
}
