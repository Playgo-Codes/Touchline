// Historical domestic league results. Cup competitions require separate sources.
export const historicalLeagues=Object.freeze({'Premier League':'E0','La Liga':'SP1','Bundesliga':'D1','Serie A':'I1','Ligue 1':'F1','Eredivisie':'N1','Primeira Liga':'P1','Turkish Super Lig':'T1','EFL Championship':'E1','Scottish Premiership':'SC0','Belgian Pro League':'B1','Greek Super League':'G1'});
export function seasonCode(year){if(!Number.isInteger(year)||year<2000||year>2098)throw Error('Invalid season');return String(year).slice(-2)+String(year+1).slice(-2)}
export function historicalURL(league,year){const code=historicalLeagues[league];if(!Object.hasOwn(historicalLeagues,league))throw Error('Unsupported league');return 'https://www.football-data.co.uk/mmz4281/'+seasonCode(year)+'/'+code+'.csv'}
function fields(line){const out=[];let value='',quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){out.push(value.trim());value=''}else value+=c}if(quoted)throw Error('Malformed CSV');out.push(value.trim());return out}
export function parseHistorical(csv,league,year,now=Date.now()){
 historicalURL(league,year);
 const [header,...lines]=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const cols=fields(header);const indexes=['Date','HomeTeam','AwayTeam','FTHG','FTAG'].map(k=>cols.indexOf(k));if(indexes.includes(-1))throw Error('Missing historical columns');
 const matches=new Map();
 for(const line of lines){if(!line.trim())continue;const row=fields(line);const [date,home,away,h,a]=indexes.map(i=>row[i]);const d=/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(date||'');if(!d||!home||!away||home===away||!/^\d+$/.test(h)||!/^\d+$/.test(a))continue;
 const y=Number(d[3])+(d[3].length===2?2000:0),m=Number(d[2]),day=Number(d[1]),ts=Date.UTC(y,m-1,day);const dt=new Date(ts);
 if(dt.getUTCMonth()!==m-1||dt.getUTCDate()!==day||ts>=now||ts<Date.UTC(year,6,1)||ts>=Date.UTC(year+1,6,1)||Number(h)>30||Number(a)>30)continue;
 const key=dt.toISOString().slice(0,10)+'|'+home+'|'+away;const match={league,season:year,date:dt.toISOString().slice(0,10),home,away,homeGoals:Number(h),awayGoals:Number(a)};
 if(matches.has(key)&&JSON.stringify(matches.get(key))!==JSON.stringify(match))throw Error('Conflicting result');matches.set(key,match);
 }
 if(!matches.size)throw Error('No completed historical matches');return [...matches.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export function teamStatistics(matches){const teams=Object.create(null);for(const m of matches){for(const [name,venue,gf,ga] of [[m.home,'home',m.homeGoals,m.awayGoals],[m.away,'away',m.awayGoals,m.homeGoals]]){const t=teams[name]??={home:{played:0,scored:0,conceded:0},away:{played:0,scored:0,conceded:0}};t[venue].played++;t[venue].scored+=gf;t[venue].conceded+=ga}}return teams}
export async function fetchHistorical(league,year,{fetcher=fetch,now=Date.now()}={}){const source=historicalURL(league,year);const response=await fetcher(source,{signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Historical source HTTP '+response.status);const retrievedAt=new Date(now).toISOString(),matches=parseHistorical(await response.text(),league,year,now).map(match=>({...match,provenance:{provider:'football-data.co.uk',url:source,recordId:JSON.stringify([match.date,match.home,match.away]),retrievedAt}}));return {league,season:year,source,retrievedAt,matches,teams:teamStatistics(matches)}}
