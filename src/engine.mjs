import {aiModel} from './generated.mjs';

export const fixtureURL='https://www.premierleague.com/en/news/4675097/all-380-fixtures-for-2026-27';
export const statsURL='https://www.football-data.co.uk/mmz4281/2627/E0.csv';
export const tableURL='https://www.premierleaguefixtures.net/';
export const snapshotDate='2026-11-29T19:00:00Z';
export const initialTable={
 'Arsenal':[11,17,7],'Brighton':[12,26,10],'Manchester City':[11,22,14],'Liverpool':[12,19,11],
 'Bournemouth':[12,20,15],'Brentford':[12,24,11],'Leeds United':[12,17,9],'Tottenham':[12,14,11],
 'Hull City':[12,16,13],'Everton':[12,13,15],'Chelsea':[12,22,23],'Newcastle United':[12,16,18],
 'Aston Villa':[12,16,19],'Nottingham Forest':[12,12,17],'Ipswich Town':[12,17,24],'Coventry City':[12,13,24],
 'Fulham':[12,12,15],'Sunderland':[12,8,19],'Manchester United':[12,14,27],'Crystal Palace':[12,14,30]
};
const aliases={'Spurs':'Tottenham','Tottenham Hotspur':'Tottenham','Man Utd':'Manchester United','Man United':'Manchester United','Man City':'Manchester City','Newcastle':'Newcastle United','Leeds':'Leeds United','Hull':'Hull City','Ipswich':'Ipswich Town','Coventry':'Coventry City','AFC Bournemouth':'Bournemouth','Brighton & Hove Albion':'Brighton',"Nott'm Forest":'Nottingham Forest'};
function club(name){const n=aliases[name]||name;return Object.hasOwn(initialTable,n)?n:null}
const months='January February March April May June July August September October November December'.split(' ');
export function parseSchedule(html){
 const lines=html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'').replace(/<br\b[^>]*>|<\/(?:p|li|h[1-6]|div)>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&nbsp;|&#160;/gi,' ').replace(/&amp;/g,'&').replace(/&apos;|&#0?39;|&#x27;|’/gi,"'").split('\n');
 let date=null;const matches=new Map();
 for(const raw of lines){
  const line=raw.trim().replace(/\s+/g,' ');
  const day=line.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (\d{1,2}) ([A-Za-z]+)(?: (\d{4}))?$/);
  if(day){const m=months.indexOf(day[3]);date=m<0?null:new Date(Date.UTC(m<6?2027:2026,m,Number(day[2])));continue}
  if(!date)continue;
  const game=line.match(/^(?:(\d\d):(\d\d)\s+)?(.+?) v (.+?)(?:\s*\([^)]*\))?$/);
  if(!game)continue;
  const home=club(game[3]),away=club(game[4]);if(!home||!away||home===away)continue;
  const weekend=[0,6].includes(date.getUTCDay());
  const hour=game[1]===undefined?(weekend?15:20):Number(game[1]);
  const local=date.getTime()+(hour*60+Number(game[2]||0))*60000;
  const bst=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',hourCycle:'h23'}).format(local);
  const kickoff=new Date(local-(Number(bst)-hour)*3600000).toISOString();
  matches.set(home+'|'+away,{home,away,kickoff});
 }
 return [...matches.values()].sort((a,b)=>a.kickoff.localeCompare(b.kickoff));
}
export function resultsTable(csv){
 const [head,...rows]=csv.trim().replace(/^\uFEFF/,'').split(/\r?\n/);
 const cols=['HomeTeam','AwayTeam','FTHG','FTAG'].map(key=>head.split(',').indexOf(key));if(cols.includes(-1))throw Error('Missing columns');
 const table={};
 for(const row of rows){const values=row.split(',');const [h,a,x,y]=cols.map(i=>values[i]);const home=club(h),away=club(a);if(!home||!away||!/^\d+$/.test(x)||!/^\d+$/.test(y))continue;
 for(const [team,gf,ga] of [[home,x,y],[away,y,x]]){const t=table[team]??=[0,0,0];t[0]++;t[1]+=Number(gf);t[2]+=Number(ga)}}
 if(Object.keys(initialTable).some(team=>!table[team]||table[team][0]===0))throw Error('Missing season results for one or more teams');
 return table;
}
function learnedGoals(played, scored, opponentPlayed, conceded, home) {
 const [bias, venue, attack, defence] = aiModel.weights;
 return Math.exp(bias + venue * Number(home)
  + attack * Math.log((scored + 7) / (played + 5))
  + defence * Math.log((conceded + 7) / (opponentPlayed + 5)));
}
export function evaluation(){const e=aiModel;return {tested:e.tested,train:e.train,model:e.model,baseline:e.baseline}}
function roundedOutcomeProbs(probs){
 const raw=probs.map(v=>100*v);
 const values=raw.map(Math.floor);
 let remaining=100-values.reduce((sum,v)=>sum+v,0);
 const order=[0,1,2].sort((a,b)=>(raw[b]-values[b])-(raw[a]-values[a]));
 for(let i=0;remaining>0;i++,remaining--)values[order[i%3]]++;
 return values;
}
function totalProbability(H,A,maximumTotal){
 let result=0;
 H.forEach((h,i)=>A.forEach((a,j)=>{if(i+j<=maximumTotal)result+=h*a}));
 return result;
}
export function predict(home,away,table){
 const [hp,hf,ha]=table[home],[ap,af,aa]=table[away];
 const useAI=false; // Learned candidate remains shadow-only pending independent prospective validation.
 const h=useAI?learnedGoals(hp,hf,ap,aa,true):(hf/hp+aa/ap)/2;
 const a=useAI?learnedGoals(ap,af,hp,ha,false):(af/ap+ha/hp)/2;
 const prob=rate=>{const v=[Math.exp(-rate)];for(let i=1;i<35;i++)v.push(v[i-1]*rate/i);return v};
 const p=[0,0,0];const H=prob(h),A=prob(a);
 H.forEach((x,i)=>A.forEach((y,j)=>p[i===j?1:i>j?0:2]+=x*y));
 const total=p.reduce((a,b)=>a+b,0); for(let i=0;i<3;i++)p[i]/=total;
 const raw=[p[0],p[1],p[2]];
 const displayed=roundedOutcomeProbs(raw);
 p[0]=displayed[0]/100;p[1]=displayed[1]/100;p[2]=displayed[2]/100;
 const best=Math.max(...p),k=p.indexOf(best),tie=p.filter(v=>Math.abs(v-best)<1e-10).length>1;
 const btts=(1-H[0])*(1-A[0]),pct=n=>Math.round(100*n)+'%';
 let exact=[0,0],exactProb=-1;
 H.forEach((x,i)=>A.forEach((y,j)=>{
  const probability=x*y;
  if(probability>exactProb){exactProb=probability;exact=[i,j]}
 }));
 const qualifies=!tie&&k!==1&&best>=0.5;
 const pick=team=>qualifies?team:'No clear winner';
 const over15=1-totalProbability(H,A,1),over25=1-totalProbability(H,A,2),over35=1-totalProbability(H,A,3);
 const outcomes=[
  ['Winner',pick(k===0?home:away)],
  ['Loser',k===1?'No clear winner':pick(k===0?away:home)],
  ['Draw',(k===1?'Yes':'No')+' · '+pct(p[1])+' draw chance'],
  ['Both teams to score',(btts>=.5?'Yes':'No')+' · '+pct(btts)],
  ['BTTS No',pct(1-btts)],
  ['Total expected goals',(h+a).toFixed(2)],
  ['Over 1.5 goals',pct(over15)],
  ['Under 1.5 goals',pct(1-over15)],
  ['Over 2.5 goals',pct(over25)],
  ['Under 2.5 goals',pct(1-over25)],
  ['Over 3.5 goals',pct(over35)],
  ['Under 3.5 goals',pct(1-over35)],
  ['Most probable exact score',exact[0]+'-'+exact[1]]
 ];
 return {outcomes, ai:useAI, pick:qualifies?(k===0?home:away)+' win':k===1&&!tie?'Draw most likely · No clear winner':'No clear winner', confidence:pct(best),
  goals:[h.toFixed(2),a.toFixed(2)],games:[hp,ap],probs:[p[0],p[1],p[2]],over25,btts,over15,over35,exactScore:exact[0]+'-'+exact[1]};
}

export function resultScores(csv){const [head,...rows]=csv.trim().replace(/^\uFEFF/,'').split(/\r?\n/);const cols=['HomeTeam','AwayTeam','FTHG','FTAG'].map(k=>head.split(',').indexOf(k));const scores=new Map();if(cols.includes(-1))return scores;for(const row of rows){const v=row.split(',');const [h,a,x,y]=cols.map(i=>v[i]);const home=club(h),away=club(a);if(home&&away&&/^\d+$/.test(x)&&/^\d+$/.test(y))scores.set(home+'|'+away,[Number(x),Number(y)])}return scores}
