export function reportDay(now=Date.now()){return new Date(now+3*3600000).toISOString().slice(0,10)}
export async function captureDailyReport(storage,ledger,now=Date.now()){
 const day=reportDay(now),previous=await storage.get('daily-learning-latest');
 if(previous?.day===day&&now-Date.parse(previous.generatedAt)>=0&&now-Date.parse(previous.generatedAt)<900000)return {state:'checked',day};
 const r=ledger.report(),report={day,generatedAt:new Date(now).toISOString(),timezone:'Africa/Dar_es_Salaam',scope:'Cumulative snapshot at capture time, refreshed at most every 15 minutes; not daily-only results; analytics limited to latest 1000 settled forecasts',counts:{total:r.total,settled:r.settled,pending:r.pending},analytics:ledger.analytics(),automaticPromotion:false};
 await storage.put('daily-learning-latest',report);
 return {state:'completed',day};
}
