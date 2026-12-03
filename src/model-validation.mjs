export function scoreChronologicalRows(rows){
 const scores=(field)=>{
  if(!rows.length)return {count:0,accuracy:null,brier:null,logLoss:null};
  let correct=0,brier=0,logLoss=0;
  for(const row of rows){
   const probs=row[field],pick=probs.indexOf(Math.max(...probs));
   correct+=Number(pick===row.actual);
   brier+=probs.reduce((sum,value,index)=>sum+(value-Number(index===row.actual))**2,0);
   logLoss-=Math.log(Math.max(1e-15,probs[row.actual]));
  }
  return {count:rows.length,accuracy:correct/rows.length,brier:brier/rows.length,logLoss:logLoss/rows.length};
 };
 const calibration=Array.from({length:3},(_,outcome)=>({outcome,bins:Array.from({length:10},(_,index)=>{
  const selected=rows.filter(row=>Math.min(9,Math.floor(row.probs[outcome]*10))===index);
  return {lower:index/10,count:selected.length,predicted:selected.length?selected.reduce((sum,row)=>sum+row.probs[outcome],0)/selected.length:null,observed:selected.length?selected.filter(row=>row.actual===outcome).length/selected.length:null};
 })}));
 const calibrationError=rows.length?calibration.reduce((sum,result)=>sum+result.bins.reduce((total,bin)=>total+bin.count*(bin.predicted===null?0:Math.abs(bin.predicted-bin.observed)),0),0)/(rows.length*3):null;
 return {model:scores('probs'),baseline:scores('baseline'),calibration,calibrationError};
}
