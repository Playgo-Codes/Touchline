export const uefaHonours=[["Real Madrid",15],["AC Milan",7],["Liverpool",6],["Bayern Munich",6],["Barcelona",5],["Ajax",4],["Inter Milan",3],["Manchester United",3],["Chelsea",2],["Juventus",2],["Benfica",2],["Nottingham Forest",2],["Paris Saint-Germain",2],["Porto",2],["Borussia Dortmund",1],["Celtic",1],["Hamburg",1],["Marseille",1],["Steaua București",1],["Aston Villa",1],["Red Star Belgrade",1],["Feyenoord",1],["PSV Eindhoven",1],["Manchester City",1]].map(([club,titles])=>({club,titles}));
export const honoursSource='https://www.uefa.com/uefachampionsleague/news/0275-1541637ad1db-88aeeefefefd-1000--all-time-european-cup-honours-board/';
export function clubHonours(name){
 const normalize=s=>String(s||'').trim().toLowerCase();
 const aliases={'bayern münchen':'bayern munich','internazionale':'inter milan','inter':'inter milan','psv':'psv eindhoven','fc porto':'porto','paris sg':'paris saint-germain'};
 const n=normalize(name),row=uefaHonours.find(x=>normalize(x.club)===(aliases[n]||n));
 return row?[{competition:'European Cup / UEFA Champions League',titles:row.titles,source:honoursSource,asOf:'2026-05-30'}]:[];
}

const recentWinners=['Liverpool','Bayern Munich','Chelsea','Real Madrid','Manchester City','Real Madrid','Paris Saint-Germain','Paris Saint-Germain'];
export const uefaSeasonChampions=recentWinners.map((team,i)=>({competition:'UEFA Champions League',season:String(2018+i)+'/'+String(19+i),team,source:'https://www.uefa.com/uefachampionsleague/news/0275-15407684c988-5b733e851bf5-1000/'})).reverse();

export const premierLeagueChampions=["Manchester United","Manchester United","Blackburn Rovers","Manchester United","Manchester United","Arsenal","Manchester United","Manchester United","Manchester United","Arsenal","Manchester United","Arsenal","Chelsea","Chelsea","Manchester United","Manchester United","Manchester United","Chelsea","Manchester United","Manchester City","Manchester United","Manchester City","Chelsea","Leicester City","Chelsea","Manchester City","Manchester City","Liverpool","Manchester City","Manchester City","Manchester City","Manchester City","Liverpool","Arsenal"].map((team,i)=>({competition:'Premier League',season:String(1992+i)+'/'+String((1993+i)%100).padStart(2,'0'),team,source:'https://www.premierleague.com/en/premier-league-explained'})).reverse();
export function domesticHonours(name){const rows=premierLeagueChampions.filter(r=>r.team.toLowerCase()===String(name).trim().toLowerCase());return rows.length?[{competition:'Premier League (since 1992)',titles:rows.length,source:rows[0].source,asOf:'2026-05-24'}]:[];}

export const bundesligaChampions=["Bayern Munich","Bayern Munich","Bayern Munich","Bayern Munich","Bayern Munich","Bayer Leverkusen","Bayern Munich","Bayern Munich"].map((team,i)=>({competition:'Bundesliga',season:String(2018+i)+'/'+String(19+i),team,source:'https://www.bundesliga.com/en/faq/10-things-on-the-bundesliga/german-champions-in-the-bundesliga-10554'})).reverse();
export function bundesligaHonours(name){const n=String(name).trim().toLowerCase();const team=({'bayern münchen':'bayern munich','bayer 04 leverkusen':'bayer leverkusen'})[n]||n;const titles=({'bayern munich':34,'bayer leverkusen':1})[team];return titles?[{competition:'Bundesliga (since 1963)',titles,source:bundesligaChampions[0].source,asOf:'2025/26 season'}]:[];}
