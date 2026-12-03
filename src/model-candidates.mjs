const validProbabilityVector=values=>Array.isArray(values)&&values.length===3&&values.every(value=>Number.isFinite(value)&&value>=0&&value<=1)&&Math.abs(values.reduce((sum,value)=>sum+value,0)-1)<1e-8;

function poisson(mean){
 const values=[Math.exp(-mean)];
 const limit=Math.min(100,Math.max(20,Math.ceil(mean+10*Math.sqrt(mean+1))));
 for(let goals=1;goals<=limit;goals++)values.push(values[goals-1]*mean/goals);
 return values;
}

function adjustedRho(matches){
 if(matches.length<40)return null;
 const lowScores={'0-0':0,'0-1':0,'1-0':0,'1-1':0};
 let homeTotal=0,awayTotal=0;
 for(const match of matches){
  homeTotal+=match.homeGoals;awayTotal+=match.awayGoals;
  const score=match.homeGoals+'-'+match.awayGoals;
  if(Object.hasOwn(lowScores,score))lowScores[score]++;
 }
 const homeMean=homeTotal/matches.length,awayMean=awayTotal/matches.length;
 if(homeMean<=0||awayMean<=0)return null;
 if(Object.values(lowScores).every(count=>count===0))return 0;
 let best={rho:0,logLikelihood:-Infinity};
 for(let step=-15;step<=15;step++){
  const rho=step/100,tau00=1-homeMean*awayMean*rho,tau01=1+homeMean*rho,tau10=1+awayMean*rho,tau11=1-rho;
  const logLikelihood=[['0-0',tau00],['0-1',tau01],['1-0',tau10],['1-1',tau11]].reduce((sum,[score,tau])=>tau>0?sum+lowScores[score]*Math.log(tau):-Infinity,0);
  if(logLikelihood>best.logLikelihood)best={rho,logLikelihood};
 }
 return best.rho;
}

function outcomeVector(homeGoals,awayGoals,rho=0){
 const home=poisson(homeGoals),away=poisson(awayGoals),probabilities=[0,0,0];
 for(let h=0;h<home.length;h++)for(let a=0;a<away.length;a++){
  let adjustment=1;
  if(h===0&&a===0)adjustment=1-homeGoals*awayGoals*rho;
  else if(h===0&&a===1)adjustment=1+homeGoals*rho;
  else if(h===1&&a===0)adjustment=1+awayGoals*rho;
  else if(h===1&&a===1)adjustment=1-rho;
  const weight=home[h]*away[a]*Math.max(0,adjustment);
  probabilities[h>a?0:h===a?1:2]+=weight;
 }
 const sum=probabilities.reduce((total,value)=>total+value,0);
 return probabilities.map(value=>value/sum);
}

function recommendation(home,away,probs){
 const tied=Math.abs(probs[0]-probs[2])<1e-10,index=tied?null:probs[0]>probs[2]?0:2,probability=index===null?Math.max(probs[0],probs[2]):probs[index];
 return {team:index===null?null:index===0?home:away,winProbability:probability,qualifies:index!==null&&probability>=.5&&probability>probs[1],drawMostLikely:probs[1]>=probability};
}

export function dixonColesCandidate(training,home,away,estimate){
 const rho=adjustedRho(training);
 if(rho===null)return null;
 const probs=outcomeVector(estimate.homeGoals,estimate.awayGoals,rho);
 return {model:'dixon-coles-shadow-v1',mode:'shadow',rho,probs,recommendation:recommendation(home,away,probs),trainingMatches:training.length,trainingThrough:training.at(-1)?.date||null};
}

export function eloCandidate(training,home,away){
 if(training.length<40)return null;
 const ratings=new Map(),homeAdvantage=65,kFactor=20;
 let draws=0;
 const rating=team=>ratings.get(team)||1500;
 for(let index=0;index<training.length;index++){
  const match=training[index];
  const homeRating=rating(match.home),awayRating=rating(match.away);
  const expected=1/(1+10**(-((homeRating+homeAdvantage-awayRating)/400)));
  const actual=match.homeGoals>match.awayGoals?1:match.homeGoals===match.awayGoals ? .5 : 0;
  const drawRate=Math.max(.12,Math.min(.4,(draws+2)/(index+8)));
  const expectedPoints=(1-drawRate)*expected+drawRate*.5;
  if(actual===.5)draws++;
  const adjustment=kFactor*(actual-expectedPoints);
  ratings.set(match.home,homeRating+adjustment);
  ratings.set(match.away,awayRating-adjustment);
 }
 const expected=1/(1+10**(-((rating(home)+homeAdvantage-rating(away))/400)));
 const drawRate=Math.max(.12,Math.min(.4,(draws+2)/(training.length+8)));
 const probs=[(1-drawRate)*expected,drawRate,(1-drawRate)*(1-expected)];
 return {model:'elo-shadow-v1',mode:'shadow',probs,recommendation:recommendation(home,away,probs),trainingMatches:training.length,trainingThrough:training.at(-1)?.date||null,homeRating:rating(home),awayRating:rating(away),drawRate};
}

export function evaluateCandidates(rows,total=rows.length){
 const candidates={poisson:'probs',dixonColes:'dixonColes',elo:'eloShadow',recency:'challenger',headToHead:'h2hShadow',ensemble:'ensembleShadow',baseline:'baseline'};
 const score=(predictions,field)=>{
  const probabilities=(row,key)=>key==='probs'||key==='baseline'?row[key]:row[key]?.probs;
  const eligible=predictions.filter(row=>validProbabilityVector(probabilities(row,field)));
  if(!eligible.length)return {sampleSize:0,coverage:0,accuracy:null,baselineAccuracy:null,brier:null,logLoss:null,calibration:[],calibrationError:null,mode:'chronological-shadow',productionRecommendationsEnabled:false};
  const metrics=(values,key)=>{
   let correct=0,brier=0,logLoss=0;
   for(const row of values){
     const probs=probabilities(row,key),actual=row.actual;
    const top=probs.indexOf(Math.max(...probs));
    correct+=Number(top===actual);
    brier+=probs.reduce((sum,value,index)=>sum+(value-Number(index===actual))**2,0);
    logLoss-=Math.log(Math.max(1e-15,probs[actual]));
   }
   return {accuracy:correct/values.length,brier:brier/values.length,logLoss:logLoss/values.length};
  };
  const measured=metrics(eligible,field);
  const baselineRows=eligible.filter(row=>validProbabilityVector(probabilities(row,'baseline')));
  const baseline=baselineRows.length?metrics(baselineRows,'baseline'):{accuracy:null,brier:null,logLoss:null};
  const calibration=Array.from({length:10},(_,index)=>{
   const sample=eligible.filter(row=>{
    const probs=probabilities(row,field);
    return Math.min(9,Math.floor(Math.max(...probs)*10))===index;
   });
   if(!sample.length)return {lower:index/10,count:0,predicted:null,observed:null};
   const predicted=sample.reduce((sum,row)=>sum+Math.max(...probabilities(row,field)),0)/sample.length;
   const observed=sample.reduce((sum,row)=>sum+Number(probabilities(row,field).indexOf(Math.max(...probabilities(row,field)))===row.actual),0)/sample.length;
   return {lower:index/10,count:sample.length,predicted,observed};
  });
  const calibrationError=calibration.reduce((sum,bin)=>sum+bin.count*(bin.predicted===null?0:Math.abs(bin.predicted-bin.observed)),0)/eligible.length;
  return {sampleSize:eligible.length,coverage:total?eligible.length/total:0,...measured,baselineAccuracy:baseline.accuracy,baselineBrier:baseline.brier,baselineLogLoss:baseline.logLoss,calibration,calibrationError,mode:'chronological-shadow',method:'Strict prior-date walk-forward; same-day results excluded',evidenceLimitations:['Historical source and fixture coverage may be incomplete','Calibration bins use the highest outcome probability'],modelEnabled:false,productionRecommendationsEnabled:false};
 };
 return Object.fromEntries(Object.entries(candidates).map(([name,field])=>[name,score(rows,field)]));
}
