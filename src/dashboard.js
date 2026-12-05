const simStorageKey='touchline.simulations.v1';
let simDraft={date:null,mode:'manual',count:3,legs:[],message:''};
let telemetry=null,telemetryBusy=false;
const roles=[
 ['Fixtures','▦','Real match discovery','fixtures'],['Market Data','▥','Football statistics collection','market'],['Team Analysis','△','Team strengths and weaknesses'],['Players','♙','Provider-reported player performance','players'],['Injury','✚','Injury and suspension data'],['Lineup','⊞','Identity-checked provider lineups','lineup'],['Form','↗','Recent match performance'],['Matches','⇄','Head-to-head analysis'],['Tactical','◎','Formations and tactical factors'],['Goals','⚽','Expected goals and BTTS'],['Predict','◉','Outcome probabilities'],['AI','✧','Evidence synthesis'],['Verification','✓','Source and data validation'],['Research','⌕','Corroborated historical sources and team identities','research'],['Live Feed','◉','Live scores and final results','live'],['Learning','⌁','Historical prediction evaluation','learning'],['Archive','▤','Previous-season statistics','archive'],['Prediction Ledger','▥','Prediction recording and result recovery','ledger'],['Calibration','⚖','Model calibration and challenger evaluation','calibration'],['Audit','⌬','Data integrity and audit monitoring','audit'],['Ranking','⬆','Team, player and competition rankings','rank'],['News Desk','✉','Free football RSS aggregation — 8 feeds','news'],['Breaking','⚡','Priority headline sweep every 2 min','breaking'],['Rumors','✱','Transfer gossip curation every 15 min','rumors']
];
const $=s=>document.querySelector(s);
const escapeHTML=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const format=(value,options)=>new Intl.DateTimeFormat('en-GB',{...options,timeZone:'Africa/Dar_es_Salaam'}).format(new Date(value));
const day=t=>format(t,{day:'numeric',month:'short'}),dayLong=t=>format(t,{weekday:'short',day:'numeric',month:'short'}),time=t=>format(t,{hour:'2-digit',minute:'2-digit'})+' EAT';
const pct=v=>Math.round(100*v)+'%';
const skeleton=(lines=3)=>'<div class="skeleton-stack" aria-hidden="true">'+Array.from({length:lines},()=>'<span class="skeleton-line"></span>').join('')+'</div><span class="sr-only">Loading</span>';
const keyOf=m=>m.providerId?(m.league+'|'+m.providerId):(m.league||'Premier League')+'|'+m.home+'|'+m.away+'|'+m.kickoff;
let data=JSON.parse($('#schedule-data').textContent);
let team='',query='',league='',date='',shortcut='all',status='upcoming',predictionFilter='all';
const dateKey=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Dar_es_Salaam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const currentSeason=()=>{const d=new Date(),y=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);return y+'/'+String(y+1).slice(-2)};
const normalize=s=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
function matchStatus(m){
 if(m.stale&&m.status==='live')return 'unknown';
 if(m.status==='unknown'||(m.status==='upcoming'&&Date.parse(m.kickoff)<=Date.now()))return 'unknown';
 if(['live','finished','postponed','cancelled','suspended','upcoming'].includes(m.status))return m.status;
 return 'unknown';
}
function statusBadge(m){
 const k=matchStatus(m);
 const clock=typeof m.matchClock==='string'&&/^\d{1,3}(?:\+\d{1,2})?$/.test(m.matchClock)?m.matchClock:Number.isInteger(m.minute)?String(m.minute):null;
 const half=['H1','H2','HT','ET1','ET2'].includes(m.half)?m.half:null;
 const score=Array.isArray(m.score)&&m.score.length===2&&m.score.every(Number.isInteger)?m.score.join(':'):null;
 let text;
 if(k==='live')text=['◉ Live',half==='HT'?'HT':clock?clock+"'":null,half==='HT'?null:half,score].filter(Boolean).join(' · ');
 else if(k==='upcoming'){const ko=time(m.kickoff);const pick=m.recommendation?.team?' · '+m.recommendation.team:(m.analysisPending||m.predictionReason?'':'');text='◷ '+ko+pick;}
 else if(k==='finished')text='FT'+(score?' · '+score:'');
 else text={postponed:'Postponed',cancelled:'Cancelled',suspended:'Suspended',unknown:'TBC'}[k]||k;
 return '<span class="status '+k+'">'+escapeHTML(text)+'</span>';
}
function chosenDate(){return shortcut==='today'?dateKey(Date.now()):shortcut==='tomorrow'?dateKey(Date.now()+86400000):date}
const baseline=new Map(); // match key -> probabilities as last shown or analysed
const changes=new Map();  // match key -> {before, after} from the latest analysis
let notice='', syncing=false, nextRefresh=Date.now()+60000;
let scheduleState=data.matches.length?'ready':'loading';
const scoreChanges=new Set();
function acceptSchedule(next){scoreChanges.clear();const old=new Map(data.matches.map(m=>[keyOf(m),m]));for(const m of next.matches){const prior=old.get(keyOf(m));if(prior?.score&&m.score&&prior.score.join(':')!==m.score.join(':'))scoreChanges.add(keyOf(m));}data=next;scheduleState='ready';remember();}
function snap(m){return {probs:m.probs,over25:m.over25,pick:m.pick,confidence:m.confidence}}
function remember(){for(const m of data.matches)if(!baseline.has(keyOf(m)))baseline.set(keyOf(m),snap(m))}
function valid(next){
 if(!next||!Array.isArray(next.matches))return false;
 const validRows=next.matches.filter(m=>m&&typeof m.home==='string'&&m.home.trim()&&typeof m.away==='string'&&m.away.trim()&&Number.isFinite(Date.parse(m.kickoff)));
 if(validRows.length!==next.matches.length)return false;
 if(!validRows.length&&data.matches.length&&(!next.feed?.online||next.feed.state==='stale'||next.feed.state==='waiting'))return false;
 next.matches=validRows.map(m=>{
 return validWinProbabilities(m.probs)?m:{...m,analysisPending:true,verification:{passed:false}};
 });
 return true;
}
function teamIdentity(name,match=null){
 const rows=match?[match]:data.matches;
 const ids=new Set();for(const m of rows){if(m.home===name&&/^\d+$/.test(m.homeProviderTeamId||''))ids.add(String(m.homeProviderTeamId));if(m.away===name&&/^\d+$/.test(m.awayProviderTeamId||''))ids.add(String(m.awayProviderTeamId));}
 if(!ids.size&&match)return teamIdentity(name);
 return ids.size===1?[...ids][0]:null;
}
function crest(name,match=null){
 const slug=name.toLowerCase().replaceAll(' ','-'),id=teamIdentity(name,match);
 const image=Object.hasOwn(crestImages,slug)?crestImages[slug]:id?'https://a.espncdn.com/i/teamlogos/soccer/500/'+id+'.png':'';
 const initials=escapeHTML(name.split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase());
 return '<span class="crest-slot" style="display:inline-grid;place-items:center;position:relative;width:26px;height:29px;flex:none"><span aria-hidden="true" style="font-size:10px;color:#65786d">'+initials+'</span>'+(image?'<img class="club-crest" alt="" width="26" height="29" style="position:absolute;inset:0;object-fit:contain" loading="lazy" src="'+escapeHTML(image)+'" onerror="this.remove()">':'')+'</span>';
}
function teamBlock(name,score,match){return '<div class="team">'+crest(name,match)+'<span class="team-name">'+escapeHTML(name)+'</span>'+(Number.isInteger(score)?'<b class="team-score">'+score+'</b>':'')+'</div>'}
const NAME_ABBR={'manchester united':'Man Utd','manchester city':'Man City','tottenham hotspur':'Tottenham','tottenham':'Tottenham','newcastle united':'Newcastle','wolverhampton':'Wolves','wolverhampton wanderers':'Wolves','brighton & hove albion':'Brighton','brighton and hove albion':'Brighton','real sociedad':'R. Sociedad','real betis':'R. Betis','real madrid':'Real Madrid','atletico madrid':'Atlético','athletic bilbao':'Athletic','athletic club':'Athletic','borussia dortmund':'B. Dortmund','borussia mönchengladbach':'B. M\'gladbach','borussia monchengladbach':'B. M\'gladbach','paris saint-germain':'PSG','paris saint germain':'PSG','bayern munich':'Bayern','bayern münchen':'Bayern','eintracht frankfurt':'Eintracht','bayer leverkusen':'Leverkusen','vfl wolfsburg':'Wolfsburg','sc freiburg':'Freiburg','vfb stuttgart':'Stuttgart','1. fc union berlin':'Union Berlin','rasenballsport leipzig':'RB Leipzig','rb leipzig':'RB Leipzig','ac milan':'Milan','inter milan':'Inter','internazionale':'Inter','as roma':'Roma','juventus':'Juventus','ssc napoli':'Napoli','ss lazio':'Lazio','atalanta':'Atalanta','fiorentina':'Fiorentina','olympique lyonnais':'Lyon','olympique de marseille':'Marseille','paris fc':'Paris FC','as monaco':'Monaco','lille osc':'Lille','stade rennais':'Rennes','ogc nice':'Nice','rc lens':'Lens','fc copenhagen':'Copenhagen','rangers':'Rangers','celtic':'Celtic','ajax':'Ajax','psv eindhoven':'PSV','feyenoord':'Feyenoord','benfica':'Benfica','fc porto':'Porto','sporting cp':'Sporting','sporting braga':'Braga','club brugge':'Club Brugge','anderlecht':'Anderlecht','galatasaray':'Galatasaray','fenerbahçe':'Fenerbahçe','besiktas':'Beşiktaş','shakhtar donetsk':'Shakhtar','dynamo kyiv':'Dynamo Kyiv','maccabi tel aviv':'Maccabi','al hilal':'Al Hilal','al nassr':'Al Nassr','al ahli':'Al Ahli','young boys':'Young Boys','red bull salzburg':'Salzburg','sturm graz':'Sturm Graz','rapid wien':'Rapid Wien','slavia praha':'Slavia','sparta praha':'Sparta','legia warsaw':'Legia','rakow czestochowa':'Raków','panathinaikos':'Panathinaikos','paok':'PAOK','olympiacos':'Olympiacos','aek athens':'AEK','malmö ff':'Malmö','djurgårdens':'Djurgården','ferencváros':'Ferencváros','qarabağ':'Qarabağ','dinamo zagreb':'Dinamo Zagreb','hajduk split':'Hajduk','crvena zvezda':'Crvena Zvezda','partizan':'Partizan','luftëtari':'Luftëtari','auckland city':'Auckland City','al jazeera':'Al Jazeera'};
function shortName(name){const key=String(name||'').toLowerCase().trim();return NAME_ABBR[key]||name}
function countdownText(m){
 const status=matchStatus(m);
 if(status==='live'){const clock=typeof m.matchClock==='string'&&/^\d{1,3}(?:\+\d{1,2})?$/.test(m.matchClock)?m.matchClock:Number.isInteger(m.minute)?String(m.minute):'';return {label:'LIVE',detail:clock?clock+"'":m.half==='HT'?'HT':'',cls:'is-live'}}
 if(status==='finished')return {label:'FT',detail:m.score&&m.score.every(Number.isInteger)?m.score.join(' – '):'',cls:'is-ft'};
 const left=Date.parse(m.kickoff)-Date.now();if(left<=0)return {label:'Kick-off',detail:'',cls:'is-live'};
 const d=Math.floor(left/86400000),h=Math.floor(left%86400000/3600000),mi=Math.floor(left%3600000/60000),s=Math.floor(left%60000/1000),pad=n=>String(n).padStart(2,'0');
 return {label:d>0?d+'d '+pad(h)+':'+pad(mi)+':'+pad(s):pad(h)+':'+pad(mi)+':'+pad(s),detail:'to kick-off',cls:'is-soon'};
}
function pickPct(v){return Number.isFinite(v)&&v>=0&&v<=1?pct(v):'—'}
function heroHTML({match:m,team:pick,probability:prob,recorded}){
 const c=countdownText(m),probs=recorded?m.recordedWinForecast.probs:m.probs;
 const teamHref=n=>'#team/'+(teamIdentity(n,m)||'')+'/'+encodeURIComponent(n).replace(/'/g,'%27');
 return '<span class="kicker">Match of the day</span>'
  +'<div class="hero-comp">'+escapeHTML(m.league||'Premier League')+' · '+day(m.kickoff)+' · '+time(m.kickoff)+'</div>'
  +'<div class="hero-teams">'
   +'<a class="hero-side" href="'+teamHref(m.home)+'" data-team-profile>'+crest(m.home,m)+'<span class="hero-name">'+escapeHTML(shortName(m.home))+'</span></a>'
   +'<div class="hero-vs"><span class="hero-countdown '+c.cls+'" data-hero-countdown="'+data.matches.indexOf(m)+'" aria-live="off">'+escapeHTML(c.label)+'</span>'+(c.detail?'<small>'+escapeHTML(c.detail)+'</small>':'')+'</div>'
   +'<a class="hero-side" href="'+teamHref(m.away)+'" data-team-profile>'+crest(m.away,m)+'<span class="hero-name">'+escapeHTML(shortName(m.away))+'</span></a>'
  +'</div>'
  +(pick?'<div class="hero-pick"><span class="pick-badge">Pick · '+escapeHTML(shortName(pick))+'</span><span class="hero-prob">'+pickPct(prob)+'</span></div>'+probabilityBar({probs}):'<p class="hero-pending">Prediction pending · verified forecast not yet available</p>')
  +'<button type="button" data-match="'+data.matches.indexOf(m)+'">Match review</button>';
}
function topPicksHTML(list,ranked){
 return list.map(({match:m,team,probability,recorded},i)=>{
  const kickoff=m.status==='finished'?'Full time':m.status==='live'?'Live':time(m.kickoff);
  const side=name=>'<span class="daily-team">'+crest(name,m)+'<span>'+escapeHTML(shortName(name))+'</span></span>';
  return '<button type="button" class="pick-row daily-pick" data-match="'+data.matches.indexOf(m)+'" aria-label="'+escapeHTML(m.home+' vs '+m.away+', '+team+' win probability '+pickPct(probability)+', '+kickoff+', open match review')+'">'
   +'<span class="daily-meta"><b>#'+(ranked.indexOf(list[i])+1)+'</b> '+escapeHTML(m.league)+' · '+escapeHTML(kickoff)+'</span>'
   +'<span class="daily-fixture">'+side(m.home)+side(m.away)+'</span>'
   +'<span class="daily-chance"><strong>'+pickPct(probability)+'</strong><small>win chance</small></span>'
   +'<span class="daily-selection">'+(recorded?'Recorded pick':'Pick')+' · <b>'+escapeHTML(shortName(team))+'</b><span aria-hidden="true">›</span></span></button>';
 }).join('');
}
function renderHero(hero){
 const feature=$('#feature');if(!feature)return;
 if(!data.matches.length){feature.hidden=false;feature.innerHTML='<div class="hero hero-match">'+heroSkeleton()+'</div>';return;}
 if(!hero){feature.hidden=true;feature.innerHTML='';return;}
 feature.hidden=false;
 feature.innerHTML='<div class="hero hero-match">'+heroHTML(hero)+'</div>';
 updateHeroCountdown();
}
let boardWinBand='all',pickWinBand='all';
function winChanceControl(id,value){
 const options=winBands.map(([low,high])=>'<option value="'+low+'"'+(value===String(low)?' selected':'')+'>'+low+'–'+high+'%</option>').join('');
 return '<label class="chance-filter">Win chance<select id="'+id+'"><option value="all">All chances</option>'+options+'</select></label>';
}
function renderTopPicks(picks){
 const panel=$('#topPicks');if(!panel)return;
 const filtered=picks.filter(p=>inWinBand(p.probability,pickWinBand));
 panel.hidden=false;
 panel.innerHTML='<div class="sectionhead"><h2>Today’s best picks</h2><span class="meta">'+escapeHTML(day(Date.now()))+' · EAT · Top 10 · '+pct(dailyPickMinimum)+' minimum</span></div>'+winChanceControl('pickWinBand',pickWinBand)+(filtered.length?'<div class="picks-list">'+topPicksHTML(filtered,picks)+'</div>':'<p class="match-note">'+(picks.length?'No daily picks in this win-chance range.':syncing?'Checking today’s forecasts…':'No team meets today’s '+pct(dailyPickMinimum)+' win probability minimum.')+'</p>');
}
function updateHeroCountdown(){const el=document.querySelector('[data-hero-countdown]');if(!el)return;const m=data.matches[Number(el.dataset.heroCountdown)];if(!m)return;const c=countdownText(m);el.textContent=c.label;el.className='hero-countdown '+c.cls}
function heroSkeleton(){return '<span class="skeleton-line" style="display:inline-block;height:14px;width:120px;border-radius:999px"></span><div class="hero-teams"><span class="skeleton-line" style="height:36px;width:30%"></span><span class="skeleton-line" style="height:48px;width:130px"></span><span class="skeleton-line" style="height:36px;width:30%"></span></div><div class="skeleton-line" style="height:9px;width:100%"></div>'}
function topPicksSkeleton(){return Array.from({length:5},()=>'<div class="pick-row skeleton-row"><span class="skeleton-line" style="height:18px;flex:1"></span><span class="skeleton-line" style="height:18px;width:64px"></span></div>').join('')}
function newsCardSkeleton(n=6){return Array.from({length:n},()=>'<article class="news-card skeleton-card"><div class="skeleton-line" style="height:0;padding-top:56.25%;border-radius:8px"></div><div class="news-card-body"><span class="skeleton-line" style="height:12px;width:50%"></span><span class="skeleton-line" style="height:18px;width:90%"></span><span class="skeleton-line" style="height:18px;width:70%"></span></div></article>').join('')}
function rankSkeleton(){return '<div class="table-wrap"><table class="standings">'+Array.from({length:8},()=>'<tr>'+Array.from({length:12},()=>'<td><span class="skeleton-line" style="height:16px"></span></td>').join('')+'</tr>').join('')+'</table></div>'}
function roundedProbs(probs){const total=probs.reduce((a,b)=>a+b,0);const raw=probs.map(x=>100*x/total),out=raw.map(Math.floor);const order=[0,1,2].sort((a,b)=>(raw[b]-out[b])-(raw[a]-out[a]));for(let i=0;i<100-out.reduce((a,b)=>a+b,0);){const missing=100-out.reduce((a,b)=>a+b,0);for(let j=0;j<missing;j++)out[order[j]]++;break}return out}
function probabilityBar(m){const p=roundedProbs(m.probs),names=['Home','Draw','Away'];return '<div class="prob-labels">'+names.map((n,i)=>'<span><i class="prob-dot prob-'+i+'"></i>'+escapeHTML(n)+'<b>'+p[i]+'%</b></span>').join('')+'</div><div class="prob-track">'+p.map((v,i)=>'<i class="prob-'+i+'" style="width:'+v+'%"></i>').join('')+'</div>'}
function fixtureEvidenceHTML(m){
 if(matchStatus(m)!=='upcoming')return '';
 const state=m.fixtureCorroboration?.state;
 const label=({corroborated:'Secondary source agrees',conflict:'Fixture sources disagree','not-found':'No secondary match found',unavailable:'Secondary source unavailable'})[state]||'Secondary verification pending';
 return '<p class="meta">'+escapeHTML(label)+'</p>';
}
function predictionVerdict(m){return ['won','lost','pending','not-recorded','conflict','unavailable'].includes(m.predictionReview)?m.predictionReview:'unavailable'}
function marketResultsHTML(m){
 const labels={oneXTwo:'1X2',btts:'BTTS',over25:'Total 2.5'};
 return Object.entries(m.marketResults||{}).filter(([k,v])=>labels[k]&&typeof v?.correct==='boolean').map(([k,v])=>{const pick=k==='oneXTwo'?['Home','Draw','Away'][v.pick]:k==='btts'?(v.pick?'Yes':'No'):(v.pick?'Over':'Under');return '<p class="market-result '+(v.correct?'market-won':'market-lost')+'">'+labels[k]+' · '+escapeHTML(pick||'Unknown')+' · '+(v.correct?'✓ WON':'✕ LOST')+'</p>'}).join('');
}
function predictionResultHTML(m){
 if(matchStatus(m)==='live'){
  const state=predictionVerdict(m);
  if(!m.predictedTeam||state==='conflict')return '<div class="prediction-result"><strong>'+ (state==='not-recorded'?'No recorded pre-match prediction':state==='conflict'?'Prediction under review':'Pre-match prediction unavailable')+'</strong></div>';
  const p=m.originalProbability;
  const probability=typeof p==='number'&&Number.isFinite(p)&&p>=0&&p<=100?' · '+(p<=1?p*100:p).toFixed(1)+'%':'';
  return '<div class="prediction-result verdict-pending"><strong>Original prediction: '+escapeHTML(m.predictedTeam)+probability+'</strong><p>Pending final result</p></div>';
 }
 if(matchStatus(m)!=='finished')return '';
 const state=predictionVerdict(m),labels={won:'✓ Prediction WON',lost:'✕ Prediction LOST',pending:'Awaiting settlement','not-recorded':'No recorded prediction',conflict:'Result under review',unavailable:'Prediction review unavailable'};
 return '<div class="prediction-result verdict-'+state+'"><strong>'+labels[state]+(m.retroactive?' (retroactive)':'')+'</strong>'+(m.predictedTeam?'<p>'+(m.retroactive?'Retrospective pick: ':'Original pick: ')+''+escapeHTML(m.predictedTeam)+'</p>':'')+'</div>';
}
function predictionSummary(list){
 const finished=list.filter(m=>matchStatus(m)==='finished');if(!finished.length)return '';
 const won=finished.filter(m=>predictionVerdict(m)==='won').length,lost=finished.filter(m=>predictionVerdict(m)==='lost').length,pending=finished.filter(m=>predictionVerdict(m)==='pending').length;
 return '<p class="match-note"><strong class="summary-won">Won '+won+'</strong> · <strong class="summary-lost">Lost '+lost+'</strong> · Pending '+pending+' · Other '+(finished.length-won-lost-pending)+' · Accuracy '+(won+lost?(100*won/(won+lost)).toFixed(1)+'%':'—')+'</p>';
}
function matchesBoardScope(m){
 if(boardWinBand!=='all'){
  const state=matchStatus(m);
  const probs=state==='upcoming'?fixtureWinProbs(m):m.recordedWinForecast?.probs;
  const chance=state==='live'&&Number.isFinite(m.originalProbability)?m.originalProbability:validWinProbabilities(probs)?Math.max(probs[0],probs[2]):null;
  if(!inWinBand(chance,boardWinBand))return false;
 }
 return inPerformancePeriod(m)&&(!team||m.home===team||m.away===team)&&(!query||[m.home,m.away].some(n=>normalize(n).includes(normalize(query))))&&(!league||(m.league||'Premier League')===league);
}
function matchesPrediction(m){
 return predictionFilter==='all'||(matchStatus(m)==='finished'&&(predictionFilter==='settled'?['won','lost'].includes(predictionVerdict(m)):predictionVerdict(m)===predictionFilter));
}
function updateBoardCounts(){
 const days={all:0,today:0,tomorrow:0},statuses={all:0};
 const today=dateKey(Date.now()),tomorrow=dateKey(Date.now()+86400000),selectedDay=chosenDate();
 let verified=0,estimates=0,awaiting=0;
 for(const m of data.matches){
  if(!matchesBoardScope(m))continue;
  const day=dateKey(m.kickoff),state=matchStatus(m);
  if((status==='all'||state===status)&&matchesPrediction(m)){
   days.all++;
   if(day===today)days.today++;
   if(day===tomorrow)days.tomorrow++;
  }
  if(selectedDay&&day!==selectedDay)continue;
  statuses.all++;statuses[state]=(statuses[state]||0)+1;
  if(state!=='upcoming'||(status!=='all'&&status!=='upcoming'))continue;
  if(!fixtureWinLabel(m))awaiting++;
  else if(m.verification?.passed&&!m.stale&&!m.analysisPending&&!m.predictionReason)verified++;
  else estimates++;
 }
 for(const badge of document.querySelectorAll('.filter-count')){
  const {day,status}=badge.parentElement.dataset;
  badge.textContent=day?days[day]:statuses[status]||0;
 }
 const selectedExtra=document.querySelector('.status-more-menu [aria-pressed="true"]');
 $('.status-more summary').textContent=selectedExtra?selectedExtra.firstChild.textContent.trim():'More';
 $('#boardPrediction').textContent=[verified&&verified+' verified',estimates&&estimates+' estimated or recorded',awaiting&&awaiting+' awaiting analysis'].filter(Boolean).join(' · ');
}
function countdown(kickoff){
 const ms=Date.parse(kickoff)-Date.now();
 if(!Number.isFinite(ms)||ms<=0)return null;
 const days=Math.floor(ms/86400000),hours=Math.floor(ms/3600000)%24,mins=Math.floor(ms/60000)%60;
 if(days>=1)return '◷ In '+days+'d '+(hours>0?hours+'h':'');
 if(hours>=1)return '◷ In '+hours+'h '+mins+'m';
 return '◷ In '+mins+'m';
}
function cardClasses(m){const k=matchStatus(m),cls=['card'];if(scoreChanges.has(keyOf(m)))cls.push('score-changed');if(k==='live')cls.push('is-live');if(k==='finished'&&predictionVerdict(m)==='won')cls.push('won');if(k==='finished'&&predictionVerdict(m)==='lost')cls.push('lost');if(k==='upcoming'&&(m.analysisPending||m.predictionReason))cls.push('is-pending');return cls.join(' ')}
function evidenceGrade(m){const g=m.confidenceGrade?.grade;return g==='stronger-evidence'?'<span class="evidence-grade grade-strong">stronger evidence</span>':g==='moderate-evidence'?'<span class="evidence-grade grade-moderate">moderate evidence</span>':g==='limited-evidence'?'<span class="evidence-grade grade-limited">limited evidence</span>':''}
function pendingLabel(m){
 const prediction=fixtureWinLabel(m);
 if(prediction)return prediction;
 const reason=String(m.predictionReason||'').trim();
 if(!reason)return 'Awaiting analysis';
 // Keep the footer on one line; the full reason stays in the title attribute.
 return reason.length<=28?reason:reason.slice(0,27)+'…';
}
function card(m,_i){
 const state=matchStatus(m),verdict=predictionVerdict(m),finished=state==='finished';
 const labels={won:'WON',lost:'LOST',pending:'Pending','not-recorded':'Not recorded',conflict:'Under review',unavailable:'Unavailable'};
 const result=finished?(labels[verdict]||'Unavailable'):state==='upcoming'?pendingLabel(m):state==='live'?(m.predictedTeam?('Pre-match · '+m.predictedTeam+(Number.isFinite(m.originalProbability)&&m.originalProbability>=0&&m.originalProbability<=1?' · '+pickPct(m.originalProbability)+' win chance':'')):m.liveForecast?.experimental&&Number.isFinite(m.liveForecast.probability)?('Live estimate · '+m.liveForecast.team+' · '+pickPct(m.liveForecast.probability)):'Prediction unavailable'):'View details';
 const fullReason=state==='upcoming'&&(m.analysisPending||m.predictionReason)?String(m.predictionReason||'Awaiting background analysis'):'';
 const cd=state==='upcoming'?countdown(m.kickoff):null;
 const cdPill=cd?(Date.parse(m.kickoff)-Date.now()<3600000?'<span class="countdown-pill urgent">'+escapeHTML(cd)+'</span>':'<span class="countdown-pill">'+escapeHTML(cd)+'</span>'):'';
 return '<article class="'+cardClasses(m)+' compact-match" tabindex="0" role="button" aria-label="'+escapeHTML(m.home+' vs '+m.away+', '+result+', view details')+'" data-match="'+data.matches.indexOf(m)+'" data-kickoff="'+(state==='upcoming'?m.kickoff:'')+'"><div class="row match-card-top"><span class="comp">'+escapeHTML(m.league||'Premier League')+'</span>'+statusBadge(m)+'</div><div class="teams">'+teamBlock(m.home,m.score?.[0],m)+teamBlock(m.away,m.score?.[1],m)+'</div><p class="match-card-time">'+day(m.kickoff)+' · <strong class="kickoff">'+time(m.kickoff)+'</strong>'+cdPill+'</p>'+(state==='upcoming'?oddsLine(m):'')+'<div class="match-card-footer '+(finished?'verdict-'+verdict:'')+'"'+(fullReason?' title="'+escapeHTML(fullReason)+'"':'')+'><strong>'+escapeHTML(result)+'</strong><span aria-hidden="true">›</span></div></article>';
}
function teams(){return [...new Set(data.matches.flatMap(m=>[m.home,m.away]))].sort()}
let historyPage=1,historySignature='';const historyPageSize=20;
function inPerformancePeriod(m){
 if(status!=='finished')return true;
 const period=$('#performancePeriod')?.value||'allTime',day=dateKey(m.kickoff),today=dateKey(Date.now());
 if(period==='today')return day===today;
 if(period==='yesterday')return day===dateKey(Date.now()-86400000);
 if(period==='monthly')return day.slice(0,7)===today.slice(0,7);
 if(period==='currentWeek'){const n=(new Date(today+'T00:00:00Z').getUTCDay()+6)%7;return day>=dateKey(Date.now()-n*86400000)&&day<=dateKey(Date.now()+(6-n)*86400000);}
 if(period==='season'){const d=new Date(),year=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);return Date.parse(m.kickoff)>=Date.UTC(year,6,1);}
 return true;
}
function kickoffOrder(a,b){return Date.parse(a.kickoff)-Date.parse(b.kickoff)||String(a.league??'').localeCompare(String(b.league??''))||String(a.home??'').localeCompare(String(b.home??''))}
function visible(){const d=chosenDate();return data.matches.filter(m=>matchesBoardScope(m)&&(!d||dateKey(m.kickoff)===d)&&(status==='all'||matchStatus(m)===status)&&matchesPrediction(m)).sort((a,b)=>status==='finished'?kickoffOrder(b,a):kickoffOrder(a,b))}
function fillTeams(){
 const select=$('#team'),names=teams();
 select.innerHTML='<option value="">All teams</option>'+names.map(n=>'<option>'+escapeHTML(n)+'</option>').join('');
 team=names.includes(team)?team:'';
 select.value=team;
}
function nextMatchdayKey(){const now=Date.now();const next=data.matches.filter(m=>matchStatus(m)==='upcoming'&&Date.parse(m.kickoff)>now).sort(kickoffOrder)[0];return next?dateKey(next.kickoff):''}
function zoneOf(rank,n){const r=Number(rank);if(!Number.isInteger(r)||r<1||!n)return '';if(r<=4)return 'top';if(r<=6)return 'upper';if(n>=18&&r>n-3)return 'drop';return ''}
function fixtureList(page){
 const candidates=visible();
 const ranked=candidates.filter(m=>['venue-poisson-v1','ensemble-v2'].includes(m.model)&&m.verification?.passed===true&&!m.stale&&!m.analysisPending&&!m.predictionReason&&m.status==='upcoming'&&Date.parse(m.kickoff)>Date.now()&&Date.parse(m.kickoff)<=Date.now()+14*86400000&&m.recommendation?.team).sort((a,b)=>Number(b.recommendation.qualifies)-Number(a.recommendation.qualifies)||b.recommendation.winProbability-a.recommendation.winProbability||Math.min(...b.games)-Math.min(...a.games)||Date.parse(a.kickoff)-Date.parse(b.kickoff));
 const signature=JSON.stringify([page,status,team,query,league,chosenDate(),predictionFilter,boardWinBand,$('#performancePeriod')?.value]);
 if(signature!==historySignature){historySignature=signature;historyPage=1;}
 const all=candidates;
 // Verified picks headline the board; baseline/shadow forecasts (probs + pick, not pending) count as predictions too,
 // so the "no ranking" banner only appears when upcoming fixtures have NO usable prediction at all.
 const hasPrediction=candidates.some(m=>m.status==='upcoming'&&!m.analysisPending&&!m.predictionReason&&Array.isArray(m.probs)&&m.probs.length===3&&m.probs.every(p=>Number.isFinite(p)&&p>=0)&&m.recommendation?.team);
 const fallbackBanner=page==='overview'&&status==='upcoming'&&!ranked.length&&!hasPrediction&&candidates.some(m=>m.status==='upcoming')?'<div class="info-banner">No predictions available yet — verified forecasts will appear as evidence accumulates.</div>':'';
 const pages=Math.max(1,Math.ceil(all.length/historyPageSize));
 historyPage=Math.min(historyPage,pages);
 const offset=(historyPage-1)*historyPageSize;
 const list=status==='finished'?all.slice(offset,offset+historyPageSize):all;
 const pageButton=(n,label,disabled=false)=>'<button type="button" data-history-page="'+n+'" '+(disabled?'disabled ':'')+(n===historyPage&&label===String(n)?'aria-current="page" style="background:#174c39;color:white" ':'')+'>'+label+'</button>';
 const firstPage=Math.max(1,Math.min(historyPage-2,pages-4)),lastPage=Math.min(pages,firstPage+4);
 const numbers=Array.from({length:lastPage-firstPage+1},(_,i)=>firstPage+i).map(n=>pageButton(n,String(n))).join(' ');
 const more=status==='finished'?'<div class="match-note" style="display:flex;flex-wrap:wrap;align-items:center;gap:8px"><span>Showing '+(all.length?offset+1:0)+'–'+(offset+list.length)+' of '+all.length+' finished matches · Page '+historyPage+' of '+pages+'</span><div role="navigation" aria-label="Finished match pages" style="display:flex;flex-wrap:wrap;gap:6px">'+pageButton(1,'First',historyPage===1)+pageButton(historyPage-1,'Previous',historyPage===1)+numbers+pageButton(historyPage+1,'Next',historyPage===pages)+pageButton(pages,'Last',historyPage===pages)+'</div></div>':'';


 if(!list.length&&scheduleState!=='ready')return '<p class="empty" role="status">'+(scheduleState==='loading'?'Loading fixtures…':'Fixture data is temporarily unavailable. Retrying automatically.')+'</p>';
 if(!list.length){const next=nextMatchdayKey();return '<div class="empty-state"><p>No matches for this status, date, league or team.</p>'+(next?'<button type="button" class="primary" data-next-matchday="'+next+'">Jump to next matchday</button>':'')+'</div>';}
 if(page==='overview')return fallbackBanner+predictionSummary(all)+list.map(card).join('')+more;
 const groups=[];
 for(const m of list){const label=dayLong(m.kickoff),last=groups.at(-1);if(last&&last.label===label)last.items.push(m);else groups.push({label,items:[m]})}
 return fallbackBanner+predictionSummary(all)+groups.map(g=>'<div class="daygroup"><h3>'+g.label+'</h3>'+g.items.map(card).join('')+'</div>').join('')+more;
}
const teamProfileCache=new Map(),teamProfilePending=new Set();
function honoursHTML(records){
 const esc=v=>escapeHTML(String(v??''));
 const rows=(Array.isArray(records)?records:[]).filter(r=>typeof r.source==='string'&&r.source.startsWith('https://'));
 if(!rows.length)return '<p class="match-note">Verified honours not yet available.</p>';
 return '<div class="honours-list">'+rows.map(r=>'<div class="report"><b>'+esc(r.competition)+'</b><p>'+(Number.isInteger(r.titles)?esc(r.titles)+' titles':esc(r.season)+' · '+esc(r.team))+'</p>'+(r.asOf?'<small>As of '+esc(r.asOf)+'</small> ':'')+'<a href="'+esc(r.source)+'" target="_blank" rel="noopener noreferrer">Source</a></div>').join('')+'</div>';
}
function teamProviderSection(id,league){
 const key=league+'|'+id,p=(teamProfileCache.get(key)?.retryAt<=Date.now()?(teamProfileCache.delete(key),undefined):teamProfileCache.get(key));
 if(!id||!league)return '<p class="match-note">Verified team identity unavailable.</p>';
 if(!p){if(!teamProfilePending.has(key)){teamProfilePending.add(key);fetch('/team-profile?'+new URLSearchParams({id,league}),{signal:AbortSignal.timeout(15000)}).then(async r=>{if(!r.ok)throw Error('Provider unavailable');return r.json()}).then(d=>teamProfileCache.set(key,d)).catch(()=>teamProfileCache.set(key,{error:true,retryAt:Date.now()+60000})).finally(()=>{teamProfilePending.delete(key);if(location.hash.startsWith('#team/')||location.hash.startsWith('#player/'))render();});}return skeleton(4);}
 if(p.error)return '<p class="match-note">Club provider information unavailable.</p>';
 return '';
}
function profileCard(title,body){
 return '<section class="ath-card"><h3>'+escapeHTML(title)+'</h3>'+body+'</section>';
}
function profileFacts(rows){
 return '<dl class="ath-facts">'+rows.map(([k,v])=>'<div><dt>'+escapeHTML(k)+'</dt><dd>'+escapeHTML(v??'—')+'</dd></div>').join('')+'</dl>';
}
function profileTabs(labels,active){
 const base=location.hash.split('?')[0],params=new URLSearchParams(location.hash.split('?')[1]);
 return '<nav class="ath-tabs" aria-label="Profile sections">'+Object.entries(labels).map(([key,label])=>{
  params.set('tab',key);return '<a href="'+escapeHTML(base+'?'+params)+'"'+(key===active?' aria-current="page"':'')+'>'+escapeHTML(label)+'</a>';
 }).join('')+'</nav>';
}
function activeProfileTab(labels){
 const key=new URLSearchParams(location.hash.split('?')[1]).get('tab');
 return Object.hasOwn(labels,key)?key:'overview';
}
function profileLayout(panel,profile,back,hero,tabs,body){
 const color=/^#[a-f0-9]{6}$/i.test(profile?.color)?profile.color:'#168976';
 panel.innerHTML='<div class="ath-profile" style="--club:'+color+'">'+back+'<div class="ath-hero">'+hero+'</div>'+tabs+'<div class="ath-grid">'+body+'</div></div>';
}
function profileTable(headers,rows){
 return '<div class="ath-scroll"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+escapeHTML(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+escapeHTML(v??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function squadList(profile,league,id){
 if(!profile?.players?.length)return '<p>Squad data unavailable.</p>';
 return '<div class="ath-squad">'+profile.players.map(x=>'<a href="#player/'+encodeURIComponent(league)+'/'+id+'/'+encodeURIComponent(x.id)+'"><b>'+escapeHTML(x.number??'—')+'</b><span>'+escapeHTML(x.name)+'<small>'+escapeHTML(x.position||'Position unavailable')+'</small></span></a>').join('')+'</div>';
}
function profileBadge(text){return text?'<span class="ath-tag">'+escapeHTML(text)+'</span>':''}
function clubMark(name,id){return crest(name,{home:name,homeProviderTeamId:id})}
function positionMap(position){
 const pos=String(position||'').toLowerCase(),spot=pos.includes('keeper')?90:pos.includes('defen')||pos.includes('back')?72:pos.includes('midfield')?50:pos.includes('forward')||pos.includes('striker')||pos.includes('wing')?23:null;
 return spot===null?'':'<div class="position-pitch" role="img" aria-label="'+escapeHTML(position)+' position zone"><i style="top:'+spot+'%"></i></div>';
}
const profileHistoryCache=new Map(),profileHistoryPending=new Set();
function profileHistoryHTML(league,id){
 if(!league)return '<p class="match-note">Competition unavailable.</p>';
 const key=JSON.stringify([league,id||null]),p=(profileHistoryCache.get(key)?.retryAt<=Date.now()?(profileHistoryCache.delete(key),undefined):profileHistoryCache.get(key));
 if(!p){if(!profileHistoryPending.has(key)){profileHistoryPending.add(key);fetch('/profile-history?'+new URLSearchParams(id?{league,id}:{league}),{signal:AbortSignal.timeout(12000)}).then(async r=>{if(!r.ok)throw Error('Unavailable');return r.json()}).then(d=>profileHistoryCache.set(key,d)).catch(()=>profileHistoryCache.set(key,{error:true,retryAt:Date.now()+60000})).finally(()=>{profileHistoryPending.delete(key);if(/^#(team|league)\//.test(location.hash))render()});}return skeleton(3);}
 if(p.error||!p.matchCount)return '<p class="match-note">Verified historical records unavailable.</p>';
 const esc=v=>escapeHTML(String(v));
 const form=p.form?'<h3>Historical team form</h3><p class="match-note">Available completed matches in this competition only.</p><div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Period</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th></tr></thead><tbody>'+[['Last 5',p.form.last5],['Last 10',p.form.last10],['Last 20',p.form.last20],['Home',p.form.home],['Away',p.form.away]].map(([label,v])=>'<tr><td>'+esc(label)+'</td>'+['played','won','draw','lost','goalsFor','goalsAgainst'].map(k=>'<td>'+esc(v[k])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'';
 return form+'<p class="match-note">'+esc(p.scope)+' · '+esc(p.matchCount)+' matches · '+esc(p.conflicts)+' conflicting records excluded</p><div class="performance-metrics">'+Object.entries(p.years).sort((a,b)=>b[0].localeCompare(a[0])).map(([y,n])=>'<div class="performance-metric"><small>'+esc(y)+'</small><strong>'+esc(n)+'</strong></div>').join('')+'</div><div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Date</th><th>Home</th><th>Score</th><th>Away</th></tr></thead><tbody>'+p.recent.map(m=>'<tr><td>'+esc(m.date)+'</td><td>'+esc(m.home)+'</td><td>'+esc(m.homeGoals)+' – '+esc(m.awayGoals)+'</td><td>'+esc(m.away)+'</td></tr>').join('')+'</tbody></table></div>';
}
const profileRanks=new Map();
function teamRankSection(id,leagues){
 if(!id||!leagues.length)return '<p class="meta">Touchline Rank: Not ranked — competition or identity unavailable.</p>';
 return leagues.slice(0,5).map(league=>{
 const cached=profileRanks.get(league);
 if(!cached||cached.expires<Date.now()){
 profileRanks.set(league,{loading:true,expires:Date.now()+30000});
 fetch('/team-rank?league='+encodeURIComponent(league),{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(p=>profileRanks.set(league,{teams:p.teams,expires:Date.now()+300000})).catch(()=>profileRanks.set(league,{error:true,expires:Date.now()+30000})).finally(()=>{if(location.hash.startsWith('#team/'))render()});
 return skeleton(1);
 }
 const t=cached.teams?.find(t=>String(t.id)===String(id));
 return cached.loading?skeleton(1):'<p class="meta"><a href="#rank">Touchline Rank</a> · '+escapeHTML(league)+' · '+(cached.error?'Unavailable':t?.rank?'#'+Number(t.rank)+' · '+(100*t.winRate).toFixed(1)+'% wins · '+t.played+' matches':'Not ranked')+'</p>';
 }).join('');
}
function renderTeamProfile(id,name){
 const matches=data.matches.filter(m=>id?(String(m.homeProviderTeamId)===id||String(m.awayProviderTeamId)===id):m.home===name||m.away===name);
 const finals=matches.filter(m=>matchStatus(m)==='finished'&&m.score?.length===2&&m.score.every(Number.isInteger));
 let won=0,draw=0,lost=0,gf=0,ga=0;
 const split={home:{p:0,w:0,d:0,l:0,gf:0,ga:0},away:{p:0,w:0,d:0,l:0,gf:0,ga:0}};
 for(const m of finals){const home=id?String(m.homeProviderTeamId)===id:m.home===name;const [a,b]=home?m.score:[m.score[1],m.score[0]];gf+=a;ga+=b;if(a>b)won++;else if(a===b)draw++;else lost++;const s=home?split.home:split.away;s.p++;s.gf+=a;s.ga+=b;if(a>b)s.w++;else if(a===b)s.d++;else s.l++;}
 const splitRow=(label,s)=>'<div class="stat-row"><b>'+s.p+'</b><span>'+label+'</span><b>'+s.w+'-'+s.d+'-'+s.l+'</b></div><div class="stat-compare"><i style="width:'+((s.gf/(s.gf+s.ga||1))*100)+'%"></i><i style="width:'+((s.ga/(s.gf+s.ga||1))*100)+'%"></i></div>';
 const recentForm=finals.slice().sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff)).slice(0,5).map(m=>{const home=id?String(m.homeProviderTeamId)===id:m.home===name;const [a,b]=home?m.score:[m.score[1],m.score[0]];return a>b?'W':a===b?'D':'L'});
 const formPills='<span class="form-pills" aria-label="Recent form">'+(recentForm.length?recentForm.map(r=>'<i class="form-'+r+'">'+r+'</i>').join(''):'<i class="form-N" title="Recent form unavailable">—</i>')+'</span>';
 const leagueHint=new URLSearchParams(location.hash.split('?')[1]).get('league');
 const leagues=[...new Set([...(rankingLeagues.includes(leagueHint)?[leagueHint]:[]),...matches.map(m=>m.league),...[...leagueCache.entries()].filter(([n,p])=>p.groups?.some(g=>g.teams.some(t=>t.id===id))).map(([n])=>n)])];
 $('#title').textContent=name;$('#feature').hidden=true;$('#fixturesPanel').hidden=true;$('#agentsPanel').hidden=true;const hero=$('#siteHero');if(hero)hero.hidden=true;const perf=$('#overviewPerformance');if(perf)perf.hidden=true;const tp=$('#topPicks');if(tp)tp.hidden=true;
 let panel=$('#teamProfile');if(!panel){panel=document.createElement('section');panel.id='teamProfile';$('main').append(panel);}panel.hidden=false;
 const league=leagues[0],loading=teamProviderSection(id,league),club=teamProfileCache.get(league+'|'+id);
 const labels={overview:'Overview',squad:'Squad',fixtures:'Fixtures & Results',standings:'Standings',stats:'Stats'},active=activeProfileTab(labels);
 const rank=teamRankSection(id,leagues);
 const rankForm=profileRanks.get(league)?.teams?.find(t=>String(t.id)===id)?.form;
 const heroContent='<div class="ath-emblem">'+clubMark(name,id)+'</div><div><div class="ath-tags">'+profileBadge(league)+profileBadge(club?.country)+'</div><h2>'+escapeHTML(name)+'</h2><p>'+escapeHTML(club?.stadium||'Stadium unavailable')+'</p>'+(recentForm.length?formPills:teamFormPills({form:rankForm}))+'</div>';
 let body='';
 if(active==='overview'){
  body=profileCard('Club information',loading||profileFacts([['Manager',club?.manager],['Founded',club?.founded],...(club?.record||[]).map(r=>[r.label,r.summary])]))+profileCard('Touchline Rank',rank)+profileCard('Honours',honoursHTML(club?.honours));
 }else if(active==='squad')body=profileCard('First-team squad',loading||squadList(club,league,id));
 else if(active==='fixtures'){
  const matchesHTML=list=>list.length?'<div class="ath-matches">'+list.map(m=>card(m,data.matches.indexOf(m))).join('')+'</div>':'<p>No matches in the current fixture window.</p>';
  body=profileCard('Upcoming fixtures',matchesHTML(matches.filter(m=>matchStatus(m)!=='finished').sort((a,b)=>Date.parse(a.kickoff)-Date.parse(b.kickoff))))+profileCard('Results',matchesHTML(finals.sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff))));
 }else if(active==='standings')body=profileCard(league||'Standings',league?leagueStandings(league):'<p>Competition unavailable.</p>');
 else{
  const metrics=[['Played',finals.length],['Won',won],['Drawn',draw],['Lost',lost],['Goals for',gf],['Goals against',ga]];
  const fields=[['Goals','goals'],['Assists','assists'],['Appearances','appearances'],['Minutes','minutesPlayed']];
  const players=(club?.players||[]).filter(x=>fields.some(([,key])=>Number.isFinite(x.statistics?.[key])));
  body=profileCard('Available fixture results',finals.length?profileFacts(metrics)+splitRow('Home',split.home)+splitRow('Away',split.away):'<p>No completed fixtures in this window.</p>')+profileCard('Squad performance',players.length?profileTable(['Player',...fields.map(f=>f[0])],players.map(x=>[x.name,...fields.map(([,k])=>x.statistics?.[k])])):'<p>No squad statistics available.</p>')+profileCard('Historical results',id?profileHistoryHTML(league,id):'<p>Verified team identity unavailable.</p>');
 }
 profileLayout(panel,club,'<a class="ath-back" href="#fixtures">← Fixtures</a>',heroContent,profileTabs(labels,active),body);
}
function leagueLink(name){return '<a href="#league/'+encodeURIComponent(name).replace(/'/g,'%27')+'" data-league-profile>'+escapeHTML(name)+'</a>';}
const leagueCache=new Map(),leaguePending=new Set();
function leagueStandings(name){
 const p=(leagueCache.get(name)?.retryAt<=Date.now()?(leagueCache.delete(name),undefined):leagueCache.get(name));
 if(!p){if(!leaguePending.has(name)){leaguePending.add(name);fetch('/league-profile?'+new URLSearchParams({league:name}),{signal:AbortSignal.timeout(15000)}).then(async r=>{if(!r.ok)throw Error('Unavailable');return r.json()}).then(d=>leagueCache.set(name,d)).catch(()=>leagueCache.set(name,{error:true,retryAt:Date.now()+60000})).finally(()=>{leaguePending.delete(name);if(/^#(league|team)\//.test(location.hash))render()});}return skeleton(5);}
 if(p.error)return '<p class="match-note">Provider standings unavailable for this competition.</p>';
 const columns=[['rank','#'],['gamesPlayed','P'],['wins','W'],['ties','D'],['losses','L'],['pointDifferential','GD'],['points','Pts']];
 return (p.standingsUnavailable?'<p class="match-note">Current standings temporarily unavailable.</p>':'')+p.groups.map(g=>'<h3>'+escapeHTML(g.name)+'</h3><div class="table-wrap"><table class="standings"><thead><tr><th>#</th><th>Team</th>'+columns.slice(1).map(([k,n])=>'<th>'+n+'</th>').join('')+'</tr></thead><tbody>'+g.teams.map(t=>'<tr data-zone="'+zoneOf(t.stats.rank,g.teams.length)+'"><td>'+escapeHTML(String(t.stats.rank??'—'))+'</td><td><a href="#team/'+encodeURIComponent(t.id)+'/'+encodeURIComponent(t.name).replace(/'/g,'%27')+'">'+escapeHTML(t.name)+'</a></td>'+columns.slice(1).map(([k])=>'<td>'+escapeHTML(String(t.stats[k]??'—'))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>').join('')+'<p class="meta">Source: '+escapeHTML(p.source||'ESPN')+' · '+escapeHTML(p.retrievedAt)+'</p>'+((p.historicalHonours||[]).length?'<h3>All-time European Cup / Champions League titles</h3><p class="match-note">Historical title counts, not current standings or season-by-season results.</p><div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Club</th><th>Titles</th></tr></thead><tbody>'+[...p.historicalHonours].sort((a,b)=>b.titles-a.titles||a.club.localeCompare(b.club)).map(h=>'<tr><td>'+escapeHTML(h.club)+'</td><td>'+escapeHTML(String(h.titles))+'</td></tr>').join('')+'</tbody></table></div><p class="meta"><a href="https://www.uefa.com/uefachampionsleague/history/" target="_blank" rel="noopener noreferrer">UEFA historical records</a></p>':'');
}
function renderLeagueProfile(name){
 const matches=data.matches.filter(m=>m.league===name),clubs=new Map();
 for(const m of matches)for(const side of ['home','away']){const n=m[side];if(!clubs.has(n)||teamIdentity(n,m))clubs.set(n,m);}
 $('#title').textContent=name;$('#feature').hidden=true;$('#fixturesPanel').hidden=true;$('#agentsPanel').hidden=true;const hero=$('#siteHero');if(hero)hero.hidden=true;const perf=$('#overviewPerformance');if(perf)perf.hidden=true;const tp=$('#topPicks');if(tp)tp.hidden=true;
 let panel=$('#teamProfile');if(!panel){panel=document.createElement('section');panel.id='teamProfile';$('main').append(panel);}panel.hidden=false;
 panel.innerHTML='<p><a href="#fixtures">← Fixtures</a></p><h2>Competition overview</h2><p class="match-note">Available Touchline fixture coverage; not official season standings.</p><div class="performance-metrics">'+[['Teams',clubs.size],['Finished',matches.filter(m=>matchStatus(m)==='finished').length],['Upcoming',matches.filter(m=>matchStatus(m)==='upcoming').length]].map(([k,v])=>'<div class="performance-metric"><small>'+k+'</small><strong>'+v+'</strong></div>').join('')+'</div><h2>League standings</h2>'+leagueStandings(name)+'<h2>Competition top scorers</h2>'+competitionScorersHTML(leagueCache.get(name)?.scoring)+'<h2>Season-by-season champions</h2>'+honoursHTML(leagueCache.get(name)?.champions)+'<h2>Historical results</h2>'+profileHistoryHTML(name,null)+'<h2>Participating teams</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px">'+[...clubs].sort(([a],[b])=>a.localeCompare(b)).map(([n,m])=>'<div class="report">'+crest(n,m)+teamProfileLink(n,m)+'</div>').join('')+'</div><h2>Recent results</h2><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:12px">'+matches.filter(m=>matchStatus(m)==='finished').sort((a,b)=>Date.parse(b.kickoff)-Date.parse(a.kickoff)).slice(0,10).map(m=>card(m,data.matches.indexOf(m))).join('')+'</div>';
}
const playerRankCache=new Map();
function playerRankSection(league,id){
 league='All competitions';const c=playerRankCache.get(league);
 if(!c||c.expires<Date.now()){playerRankCache.set(league,{loading:true,expires:Date.now()+30000});fetch('/player-rank?league='+encodeURIComponent(league),{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(p=>playerRankCache.set(league,{groups:p.groups,appearanceGroups:p.appearanceRanking?.groups,expires:Date.now()+300000})).catch(()=>playerRankCache.set(league,{error:true,expires:Date.now()+30000})).finally(()=>{if(location.hash.startsWith('#player/'))render()});return skeleton(1);}
 const rows=(c.groups||[]).flat().filter(p=>String(p.id)===String(id));
 const appearance=(c.appearanceGroups||[]).flat().filter(p=>String(p.id)===String(id));
 return c.loading?skeleton(1):'<p class="meta"><a href="#rank/players">Touchline Rank</a> · '+(c.error?'Unavailable':rows.length?rows.map(p=>escapeHTML(p.season+' '+p.position+' #'+p.rank+' (experimental)')).join(' · '):'Not ranked')+'</p>'+appearance.map(p=>'<p class="meta">'+escapeHTML(p.season+' '+p.position+' #'+p.rank+' · '+p.appearances+' appearances · '+p.competitions.join(', ')+' · Experimental per appearance')+'</p>').join('');
}
const playerLogs=new Map();
function playerLogHTML(league,id){
 const key=league+'|'+id,entry=playerLogs.get(key);
 if(!entry||entry.expires<Date.now()){
  playerLogs.set(key,{loading:true,expires:Date.now()+30000});
  fetch('/player-match-log?'+new URLSearchParams({league,id}),{signal:AbortSignal.timeout(12000)}).then(async r=>{if(!r.ok)throw Error();const data=await r.json();playerLogs.set(key,{rows:data.rows,expires:Date.now()+1800000})}).catch(()=>playerLogs.set(key,{error:true,expires:Date.now()+60000})).finally(()=>{if(location.hash.startsWith('#player/'))render()});
  return skeleton(3);
 }
 if(entry.loading)return skeleton(3);
 return entry.rows?.length?profileTable(['Date','Opponent','Result','Score','Goals','Assists'],entry.rows.map(r=>[dayLong(r.date),r.opponent,r.result,r.score,r.goals,r.assists])) :'<p>'+ (entry.error?'Match log temporarily unavailable.':'No recorded player appearances available.')+'</p><a href="https://www.espn.com/soccer/player/matches/_/id/'+encodeURIComponent(id)+'" target="_blank" rel="noopener noreferrer">View match log on ESPN</a>';
}
function renderPlayerProfile(league,id,playerId){
 $('#feature').hidden=true;$('#fixturesPanel').hidden=true;$('#agentsPanel').hidden=true;const hero=$('#siteHero');if(hero)hero.hidden=true;const perf=$('#overviewPerformance');if(perf)perf.hidden=true;const tp=$('#topPicks');if(tp)tp.hidden=true;
 let panel=$('#teamProfile');if(!panel){panel=document.createElement('section');panel.id='teamProfile';$('main').append(panel);}panel.hidden=false;
 const p=teamProfileCache.get(league+'|'+id),player=p?.players?.find(x=>x.id===playerId);
 $('#title').textContent=player?.name||'Player profile';
 if(!p){panel.innerHTML=teamProviderSection(id,league);return;}
 if(!player){panel.textContent='Player information unavailable from current squad.';return;}
 const labels={overview:'Overview',stats:'Season Stats',career:'Career History',log:'Match Log'},active=activeProfileTab(labels);
 const clubURL='#team/'+id+'/'+encodeURIComponent(p.name)+'?league='+encodeURIComponent(league);
 const flag=player.flag&&/^https:\/\//.test(player.flag)?'<img class="ath-flag" alt="" src="'+escapeHTML(player.flag)+'">':'';
 const heroContent='<div class="ath-avatar">'+playerPortrait(player)+(player.number!=null?'<b>#'+escapeHTML(player.number)+'</b>':'')+'</div><div><div class="ath-tags">'+profileBadge(player.position)+(player.nationality?'<span class="ath-tag">'+flag+escapeHTML(player.nationality)+'</span>':'')+'</div><h2>'+escapeHTML(player.name)+'</h2><a class="ath-club" href="'+escapeHTML(clubURL)+'">'+clubMark(p.name,id)+escapeHTML(p.name)+'</a></div>';
 const metrics=Object.entries(player.statistics||{}),statName=k=>k.replace(/([a-z])([A-Z])/g,'$1 $2');
 let body='';
 if(active==='overview')body=profileCard('Player bio',profileFacts([['Age',player.age],['Height',player.height],['Preferred foot',player.foot],['Contract ends',player.contract]]))+profileCard('Position',positionMap(player.position)+profileBadge(player.position))+profileCard('Touchline Rank',playerRankSection(league,playerId));
 if(active==='stats')body=profileCard('Season stats',metrics.length?'<p class="meta">ESPN roster totals · Competition and season coverage may vary.</p>'+profileFacts(metrics.map(([k,v])=>[statName(k),v])):'<p>No individual statistics available.</p>');
 if(active==='career')body=profileCard('Career history',playerCareerHTML(player.career))+profileCard('Achievements','<p>No verified individual awards available.</p>');
 if(active==='log')body=profileCard('Match log',playerLogHTML(league,playerId));
 profileLayout(panel,p,'<a class="ath-back" href="'+escapeHTML(clubURL)+'">← '+escapeHTML(p.name)+'</a>',heroContent,profileTabs(labels,active),body);
}
const newsCache=new Map();
let newsHealthCache=null;
function fetchNewsHealth(){
 if(newsHealthCache&&newsHealthCache.expires>Date.now())return newsHealthCache.promise;
 const promise=fetch('/news-health',{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).catch(()=>null);
 newsHealthCache={promise,expires:Date.now()+60000};
 return promise;
}
let rankHealthCache=null;
function fetchRankHealth(){
 if(rankHealthCache&&rankHealthCache.expires>Date.now())return rankHealthCache.promise;
 const promise=fetch('/rank-health',{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).catch(()=>null);
 rankHealthCache={promise,expires:Date.now()+60000};
 return promise;
}
function renderNewsHealthLine(route){
 const el=$('#newsHealthLine');if(!el)return;
 fetchNewsHealth().then(h=>{
  if(location.hash!=='#'+route||!$('#newsHealthLine'))return;
  const s=newsFeedSummary(h);
  if(!s.known){el.textContent='News service status unavailable.';return;}
  const parts=['Feed: '+s.feedLabel+(s.stale?' (behind)':'')];
  if(!s.disabled&&s.published!=null)parts.push('Published '+s.published+' this check');
  if(s.retained!=null)parts.push('Retained '+s.retained);
  if(s.checkedAt)parts.push('Checked '+day(s.checkedAt)+' '+time(s.checkedAt));
  el.textContent=parts.join(' · ');
 });
}
const NEWS_CATEGORIES=[['all','All'],['transfers','Transfers'],['report','Match Reports'],['video','Video'],['leagues','Leagues']];
let newsTag='all',newsCategory='news';
function newsFallback(a){const initial=String((a&&a.sourceName)||'T').trim().charAt(0).toUpperCase()||'T';return '<span class="news-card-fallback" aria-hidden="true">'+escapeHTML(initial)+'</span>'}
function newsHref(a){return '#news/'+(a.category==='rumor'?'rumors/':'')+encodeURIComponent(a.id)}
function newsMediaBlock(a){
 const fallback=newsFallback(a);
 if(a.video){
  if(a.video.type==='youtube')return '<div class="news-media-16x9">'+fallback+'<iframe src="https://www.youtube.com/embed/'+escapeHTML(a.video.id)+'" title="Video player" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy"></iframe></div>';
  if(a.video.type==='file')return '<div class="news-media-16x9">'+fallback+'<video src="'+escapeHTML(a.video.url)+'" controls preload="metadata"></video></div>';
 }
 if(a.image)return '<div class="news-media-16x9">'+fallback+'<img src="'+escapeHTML(a.image)+'" alt="" loading="lazy" onerror="this.remove()"></div>';
 return '<div class="news-media-16x9 no-media">'+fallback+'</div>';
}
function newsTagBadge(a){const tagLabel=({transfers:'Transfers',report:'Match Report',video:'Video',general:'News'})[a.tag]||a.tag;return a.tag?'<span class="news-tag news-tag-'+escapeHTML(a.tag)+'">'+escapeHTML(tagLabel)+'</span>':''}
function newsCardHTML(a){
 const videoMark=a.video?'<span class="news-video-mark" aria-hidden="true">▶</span>':'';
 return '<article class="news-card'+(a.video?' has-video':'')+'">'
  +'<a class="news-card-media" href="'+newsHref(a)+'" aria-label="'+escapeHTML(a.title)+'">'+newsFallback(a)+(a.image?'<img src="'+escapeHTML(a.image)+'" alt="" loading="lazy" onerror="this.remove()">':'')+videoMark+'</a>'
  +'<div class="news-card-body"><div class="news-card-meta"><span class="news-source">'+escapeHTML(a.sourceName)+'</span><span class="news-time">'+escapeHTML(day(a.publishedAt)+' · '+time(a.publishedAt))+'</span></div><a class="news-card-title" href="'+newsHref(a)+'">'+escapeHTML(a.title)+'</a>'+newsTagBadge(a)+'</div></article>';
}
function newsFeaturedHTML(a){
 const videoMark=a.video?'<span class="news-video-mark large" aria-hidden="true">▶</span>':'';
 return '<article class="news-featured'+(a.video?' has-video':'')+'"><span class="news-featured-flag">Featured</span>'
  +'<a class="news-featured-media" href="'+newsHref(a)+'" aria-label="'+escapeHTML(a.title)+'">'+newsFallback(a)+(a.image?'<img src="'+escapeHTML(a.image)+'" alt="" loading="lazy" onerror="this.remove()">':'')+videoMark+'</a>'
  +'<div class="news-featured-body"><div class="news-card-meta"><span class="news-source">'+escapeHTML(a.sourceName)+'</span><span class="news-time">'+escapeHTML(dayLong(a.publishedAt)+' · '+time(a.publishedAt))+'</span></div><a class="news-featured-title" href="'+newsHref(a)+'">'+escapeHTML(a.title)+'</a>'+(a.summary?'<p class="news-featured-summary">'+escapeHTML(a.summary)+'</p>':'')+'<div class="news-featured-badges">'+newsTagBadge(a)+(a.league?'<span class="news-league-pill">'+escapeHTML(a.league)+'</span>':'')+'</div></div></article>';
}
function newsTickerHTML(items){
 return '<div class="news-ticker" role="region" aria-label="Latest headlines"><span class="news-ticker-label" aria-hidden="true">Latest</span><div class="news-ticker-track">'+items.map(a=>'<a class="news-ticker-item" href="'+newsHref(a)+'"><span class="news-ticker-time">'+escapeHTML(time(a.publishedAt))+'</span><span class="news-ticker-source">'+escapeHTML(a.sourceName)+'</span><span class="news-ticker-headline">'+escapeHTML(a.title)+'</span></a>').join('')+'</div></div>';
}
function newsSection(title,items,moreTag){
 return '<div class="news-section"><div class="news-section-head"><h3>'+escapeHTML(title)+'</h3>'+(moreTag?'<button type="button" class="news-section-more" data-news-tag-link="'+moreTag+'">View all</button>':'')+'</div><div class="news-grid">'+items.map(newsCardHTML).join('')+'</div></div>';
}
function newsReadingView(a){
 const source='News credit: '+a.sourceName+(a.author?' · '+a.author:'')+' · '+format(a.publishedAt,{day:'numeric',month:'short',year:'numeric'})+' · '+time(a.publishedAt)+' EAT';
 const keyPoints=Array.isArray(a.keyPoints)&&a.keyPoints.length?'<h4>Key points</h4><ul class="news-keypoints">'+a.keyPoints.map(p=>'<li>'+escapeHTML(p)+'</li>').join('')+'</ul>':'';
 return '<article class="news-story news-article">'+newsMediaBlock(a)+'<h3>'+escapeHTML(a.title)+'</h3><p class="meta">'+escapeHTML(source)+'</p><div class="news-article-badges">'+newsTagBadge(a)+(a.league?'<span class="news-league-pill">'+escapeHTML(a.league)+'</span>':'')+'</div><p class="news-summary">'+escapeHTML(a.summary)+'</p>'+keyPoints+'<div class="news-actions" id="newsArticleActions"></div><p class="meta news-disclaimer">Excerpt aggregated from the publisher\'s public feed. Read the original for the full report.</p></article>';
}
function wireNewsActions(panel,a){
 const actions=panel.querySelector('#newsArticleActions');if(!actions)return;
 const share=document.createElement('button');share.type='button';share.textContent='Share';share.addEventListener('click',async()=>{const url=new URL(newsHref(a),location.href).href;try{if(navigator.share)await navigator.share({title:a.title,url});else{await navigator.clipboard.writeText(url);share.textContent='Copied';}}catch{share.textContent='Share unavailable';}});
 const link=document.createElement('a');try{const u=new URL(a.sourceUrl);if(u.protocol==='https:'){link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Read original source';}}catch{}
 actions.append(share,link);
 const counts=document.createElement('span');counts.className='meta';counts.textContent='Loading engagement…';
 fetch('/news-engagement-batch?ids='+encodeURIComponent(a.id),{signal:AbortSignal.timeout(5000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(r=>{const p=(r.articles||[]).find(x=>x.id===a.id);if(Number.isSafeInteger(p?.likes)&&Number.isSafeInteger(p?.comments))counts.textContent=p.likes+' likes · '+p.comments+' comments';else throw Error();}).catch(()=>{counts.textContent='Engagement unavailable';});
 actions.append(counts);
}
function renderNews(route){
 const hero=$('#siteHero');if(hero)hero.hidden=true;
 for(const id of ['feature','topPicks','fixturesPanel','agentsPanel','teamProfile','overviewPerformance']){const el=document.getElementById(id);if(el)el.hidden=true;}
 $('#title').textContent='News Room';
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#news'));
 let panel=$('#newsPanel');if(!panel){panel=document.createElement('section');panel.id='newsPanel';$('main').append(panel);}
 panel.hidden=false;
 const rumors=route==='news/rumors'||route.startsWith('news/rumors/');
 const articleId=route.split('/')[rumors?2:1];const selectedId=articleId&&articleId!=='rumors'?articleId:null;
 const category=rumors?'rumor':'news';
 if(category!==newsCategory){newsCategory=category;newsTag='all';}
 const cacheKey=category;
 let state=newsCache.get(cacheKey);
 if(!state||state.expires<Date.now()){state={loading:true,expires:Date.now()+30000};newsCache.set(cacheKey,state);fetch('/news?category='+category,{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error('News unavailable');return r.json()}).then(p=>newsCache.set(cacheKey,{articles:Array.isArray(p.articles)?p.articles:[],expires:Date.now()+60000})).catch(()=>newsCache.set(cacheKey,{error:true,expires:Date.now()+30000})).finally(()=>{if(location.hash==='#'+route)renderNews(route)});}
 const catToggle='<div class="news-cat-toggle"><a href="#news" aria-current="'+(!rumors?'page':'false')+'">Latest</a><a href="#news/rumors" aria-current="'+(rumors?'page':'false')+'">Rumors</a></div>';
 const pills=NEWS_CATEGORIES.map(([key,label])=>'<button type="button" class="news-pill" data-news-tag="'+key+'" '+(newsTag===key?'aria-pressed="true"':'')+'>'+escapeHTML(label)+'</button>').join('');
 const header='<div class="report news-health" role="status"><h2>'+(rumors?'Transfer rumors':'Latest football news')+'</h2><p id="newsHealthLine" class="meta"></p></div>';
 panel.innerHTML=catToggle+(selectedId?'<p class="news-back"><a href="#news'+(rumors?'/rumors':'')+'">← Back to '+(rumors?'rumors':'news')+'</a></p>':'<div class="news-filters" role="group" aria-label="News categories">'+pills+'</div>')+header+'<div id="newsFeed" aria-live="polite"></div>';
 renderNewsHealthLine(route);
 panel.querySelectorAll('[data-news-tag]').forEach(b=>b.onclick=()=>{newsTag=b.dataset.newsTag;renderNews(route);});
 panel.querySelectorAll('[data-news-tag-link]').forEach(b=>b.onclick=e=>{e.preventDefault();newsTag=b.dataset.newsTagLink;renderNews(route);});
 const feed=$('#newsFeed');
 if(state.loading){feed.innerHTML=selectedId?skeleton(4):newsCardSkeleton(6);return;}
 if(state.error){feed.textContent='News temporarily unavailable. Please try again shortly.';return;}
 let articles=state.articles;
 if(selectedId)articles=articles.filter(a=>a.id===selectedId);
 else articles=articles.filter(a=>newsTag==='all'?true:newsTag==='leagues'?Boolean(a.league):a.tag===newsTag);
 if(!articles.length){
  if(selectedId){feed.textContent='Article unavailable in the current feed.';return;}
  feed.innerHTML=skeleton(1);
  fetchNewsHealth().then(h=>{if(location.hash!=='#'+route||!$('#newsFeed'))return;const reason=newsEmptyReason(h,rumors?'rumors':'articles');feed.innerHTML='<div class="empty-state"><strong>'+escapeHTML(reason.headline)+'</strong><p>'+escapeHTML(reason.detail)+'</p></div>';});
  return;
 }
 if(selectedId){feed.innerHTML=articles.map(newsReadingView).join('');wireNewsActions(panel,articles[0]);return;}
 // Busy list view: featured hero + latest ticker + dense grid + tag sections.
 if(newsTag==='all'&&articles.length>4){
  const featured=articles.find(a=>a.image||a.video)||articles[0];
  const rest=articles.filter(a=>a!==featured);
  const ticker=rest.slice(0,8);const tickerIds=new Set(ticker.map(a=>a.id));
  const gridItems=rest.filter(a=>!tickerIds.has(a.id));
  const sectionFor=(tag,label)=>{const items=gridItems.filter(a=>a.tag===tag);return items.length?{items,label}:null};
  const transfers=sectionFor('transfers','Transfers'),reports=sectionFor('report','Match Reports'),video=sectionFor('video','Video & Highlights');
  const usedIds=new Set([...(transfers?.items||[]),...(reports?.items||[]),...(video?.items||[])].map(a=>a.id));
  const general=gridItems.filter(a=>!usedIds.has(a.id)).slice(0,12);
  const sectionHTML=s=>s?newsSection(s.label+' ('+s.items.length+')',s.items.slice(0,6),s.items[0].tag):'';
  feed.innerHTML='<div class="news-top">'+newsFeaturedHTML(featured)+'</div>'+newsTickerHTML(ticker)
   +(general.length?'<div class="news-section"><div class="news-section-head"><h3>Latest stories ('+general.length+')</h3></div><div class="news-grid">'+general.map(newsCardHTML).join('')+'</div></div>':'')
   +sectionHTML(transfers)+sectionHTML(reports)+sectionHTML(video);
  return;
 }
 feed.innerHTML='<div class="news-grid">'+articles.map(newsCardHTML).join('')+'</div>';
}
let rankLeague='Premier League',playerRankLeague='All competitions';
let rankRequest=0,playerRankMode='appearance',playerRankPosition='All';
function rankTeamLink(t){
 const id=/^\d+$/.test(String(t.id))?t.id:teamIdentity(t.name);
 return id?'<a href="#team/'+encodeURIComponent(id)+'/'+encodeURIComponent(t.name)+'?league='+encodeURIComponent(t.league||t.competitions?.[0]||'')+'">'+escapeHTML(t.name)+'</a>':escapeHTML(t.name);
}
function teamFormPills(t){
 const form=Array.isArray(t?.form)?t.form:[];
 if(!form.length)return '<span class="rank-move flat">—</span>';
 return '<span class="form-pills">'+form.map(r=>'<i class="form-'+r+'">'+r+'</i>').join('')+'</span>';
}
function playerPortrait(player){
 const initials=String(player?.name||'?').split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase()||'?';
 const img=player?.photo?'<img src="'+escapeHTML(player.photo)+'" alt="" loading="lazy" onerror="this.remove()">':'';
 return '<span class="portrait-slot" aria-hidden="true"><span class="portrait-initials">'+escapeHTML(initials)+'</span>'+img+'</span>';
}
const rankCountry={'Premier League':'ENG','La Liga':'ESP','Serie A':'ITA','Bundesliga':'GER','Ligue 1':'FRA','Saudi Pro League':'KSA','A-League':'AUS','Scottish Premiership':'SCO','Eredivisie':'NED','Primeira Liga':'POR','Süper Lig':'TUR','MLS':'USA'};
function leagueMark(name){return String(name||'?').replace(/\(.*\)/,'').split(/\s+/).filter(Boolean).map(w=>w[0]).join('').slice(0,3).toUpperCase()||'?'}
function leagueCell(name){return '<span class="name-cell"><span class="league-badge" aria-hidden="true">'+escapeHTML(leagueMark(name))+'</span><span><a href="#league/'+encodeURIComponent(name)+'">'+escapeHTML(name)+'</a>'+(rankCountry[name]?'<span class="sub">'+rankCountry[name]+'</span>':'')+'</span></span>'}
function rankTeamHref(t){const id=/^\d+$/.test(String(t.id))?t.id:teamIdentity(t.name);return id?'#team/'+encodeURIComponent(id)+'/'+encodeURIComponent(t.name)+'?league='+encodeURIComponent(t.league||t.competitions?.[0]||''):null}
function teamCell(t){const href=rankTeamHref(t),name=escapeHTML(t.name);return '<span class="name-cell">'+crest(t.name)+'<span>'+(href?'<a href="'+escapeHTML(href)+'">'+name+'</a>':name)+'</span></span>'}
function playerCell(p){return '<span class="name-cell">'+playerPortrait(p)+'<span>'+escapeHTML(p.name)+'</span></span>'}
function rankToolbar(placeholder,updated){return '<div class="rank-toolbar"><label class="rank-search"><span class="sr-only">'+escapeHTML(placeholder)+'</span><input type="search" placeholder="'+escapeHTML(placeholder)+'" data-rank-search></label>'+(updated?'<span class="updated-badge">Updated '+escapeHTML(updated)+'</span>':'')+'</div>'}
function rankTable(cols,rows){
 const head=cols.map((c,i)=>'<th scope="col" class="'+(c.num?'num':'')+(c.minor?' minor-col':'')+'"><button type="button" class="sort-btn" data-sort-col="'+i+'" data-sort-type="'+(c.num?'num':'text')+'">'+escapeHTML(c.label)+'<span class="sort-ind" aria-hidden="true"></span></button></th>').join('');
 const body=rows.map(r=>'<tr'+(r.attrs?' '+r.attrs:'')+(r.cls?' class="'+r.cls+'"':'')+(r.href?' data-href="'+escapeHTML(r.href)+'" tabindex="0"':'')+' data-search="'+escapeHTML(r.search||'')+'">'+r.cells.map((h,i)=>'<td class="'+(cols[i]?.num?'num':'')+(cols[i]?.minor?' minor-col':'')+'">'+h+'</td>').join('')+'</tr>').join('');
 return '<div class="table-wrap rank-wrap"><table class="rank-table"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>';
}
function wireRankTables(root){
 const search=root.querySelector('[data-rank-search]');
 if(search)search.oninput=()=>{const q=search.value.trim().toLowerCase();root.querySelectorAll('table.rank-table tbody tr').forEach(r=>{r.hidden=!!q&&!String(r.dataset.search||'').toLowerCase().includes(q);});};
 root.querySelectorAll('table.rank-table').forEach(table=>{
  const tbody=table.tBodies[0];
  table.querySelectorAll('[data-sort-col]').forEach(btn=>btn.onclick=()=>{
   const col=Number(btn.dataset.sortCol),num=btn.dataset.sortType==='num',dir=btn.dataset.dir==='asc'?'desc':'asc';
   table.querySelectorAll('[data-sort-col]').forEach(b=>{b.dataset.dir='';b.closest('th').removeAttribute('aria-sort');});
   btn.dataset.dir=dir;btn.closest('th').setAttribute('aria-sort',dir==='asc'?'ascending':'descending');
   const val=r=>{const t=r.cells[col]?.textContent.trim()||'';if(!num)return t.toLowerCase();const n=parseFloat(t.replace(/[^0-9.\-]/g,''));return Number.isFinite(n)?n:Number.NEGATIVE_INFINITY};
   [...tbody.rows].sort((a,b)=>{const x=val(a),y=val(b);const c=typeof x==='number'?x-y:x.localeCompare(y);return dir==='asc'?c:-c}).forEach(r=>tbody.append(r));
  });
  tbody.onclick=e=>{if(e.target.closest('a,button'))return;const r=e.target.closest('tr[data-href]');if(r)location.hash=r.dataset.href.slice(1)};
  tbody.onkeydown=e=>{if(e.key!=='Enter')return;const r=e.target.closest('tr[data-href]');if(r)location.hash=r.dataset.href.slice(1)};
 });
}
function globalSwitch(tab){return '<div class="scope-switch" role="group" aria-label="Global view"><a href="#rank/global"'+(tab==='teams'?' aria-current="page"':'')+'>Teams</a><a href="#rank/global/players"'+(tab==='players'?' aria-current="page"':'')+'>Players</a></div>'}
function renderRank(){
 const token=++rankRequest;
 for(const id of ['siteHero','feature','topPicks','fixturesPanel','agentsPanel','teamProfile','overviewPerformance','newsPanel']){const el=document.getElementById(id);if(el)el.hidden=true;}
 $('#title').textContent='Touchline Rank';
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#rank'));
 let panel=$('#rankPanel');if(!panel){panel=document.createElement('section');panel.id='rankPanel';$('main').append(panel);}
 panel.hidden=false;
 const global=location.hash.split('/')[1]==='global';
 const tab=global?(location.hash.split('/')[2]||'teams'):(location.hash.split('/')[1]||'teams');
 const playerScope=global?'All competitions':playerRankLeague;
 panel.innerHTML='<div class="news-actions"><a href="#rank"'+(!global&&tab==='teams'?' aria-current="page"':'')+'>Teams</a><a href="#rank/players"'+(!global&&tab==='players'?' aria-current="page"':'')+'>Players</a><a href="#rank/competitions"'+(tab==='competitions'?' aria-current="page"':'')+'>Competitions</a><a href="#rank/global"'+(global?' aria-current="page"':'')+'>Global</a></div><div id="rankContent" class="report"></div>';
 const host=$('#rankContent');
 if(global&&tab==='teams'){
  host.innerHTML='<div class="rank-controls">'+globalSwitch(tab)+'</div><p class="meta"></p><div class="rank-body">'+skeleton(4)+'</div>';
  const note=host.querySelector('p.meta'),body=host.querySelector('.rank-body');
  fetch('/global-team-rank',{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(p=>{
   if(token!==rankRequest)return;
   const cols=[{label:'Rank'},{label:'Team'},{label:'Competitions',minor:1},{label:'MP',num:1,minor:1},{label:'W',num:1,minor:1},{label:'D',num:1,minor:1},{label:'L',num:1,minor:1},{label:'Form'},{label:'PPG',num:1},{label:'Trend',num:1,minor:1}];
   const rows=(p.teams||[]).map(t=>({cells:['#'+escapeHTML(String(t.rank??'—')),teamCell(t),escapeHTML((t.competitions||[]).join(', ')),escapeHTML(String(t.played)),escapeHTML(String(t.wins)),escapeHTML(String(t.draws)),escapeHTML(String(t.losses)),teamFormPills(t),'<span class="ppg-badge">'+Number(t.pointsPerGame).toFixed(2)+'</span>','<span class="rank-move flat">—</span>'],href:rankTeamHref(t),search:t.name}));
   host.querySelector('.rank-controls').insertAdjacentHTML('beforeend',rankToolbar('Search teams'));
   note.textContent=p.season+' · Results from '+p.covered+' of '+p.tracked+' tracked competitions · Ranked by points per game, '+p.minMatches+'-match minimum · Competition strength unadjusted.';
   body.innerHTML=rows.length?rankTable(cols,rows):'<p>No team results available for this season.</p>';
   wireRankTables(host);
  }).catch(()=>{if(token===rankRequest)host.textContent='Global team rankings temporarily unavailable.';});
  return;
 }
 if(tab==='competitions'){
  host.innerHTML=skeleton(3);
  fetch('/competition-rank',{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(p=>{
   if(token!==rankRequest)return;
   const list=p.competitions||[],max=Math.max(0,...list.map(c=>Number.isFinite(c.pointsEfficiencySpread)?c.pointsEfficiencySpread:0));
   const cols=[{label:'Competition'},{label:'Eligible teams',num:1},{label:'Observed teams',num:1,minor:1},{label:'Points efficiency spread'},{label:'Status'}];
   const rows=list.map(c=>{const unavailable=!c.eligibleTeams;const v=Number.isFinite(c.pointsEfficiencySpread)?c.pointsEfficiencySpread:null;const w=v!=null&&max>0?Math.round(100*v/max):0;
    return {cls:unavailable?'is-unavailable':'',attrs:'',href:unavailable?null:'#league/'+encodeURIComponent(c.league),search:c.league,cells:[leagueCell(c.league),escapeHTML(String(c.eligibleTeams??'—')),escapeHTML(String(c.observedTeams??'—')),'<span class="spread-bar"><span class="spread-track"><i style="width:'+w+'%"></i></span><span class="spread-value">'+(v!=null?(100*v).toFixed(1)+' pp':'Unavailable')+'</span></span>',unavailable?'<span class="pos-pill">Unavailable</span>':'<span class="pos-pill active">Active</span>']};});
   host.innerHTML='<div class="rank-head"><p class="meta">Domestic performance variation (not global strength).</p>'+rankToolbar('Search competitions')+'</div>'+rankTable(cols,rows);
   const strength=p.strength;const section=document.createElement('section');
   section.innerHTML='<h3>Cross-league strength · Experimental</h3><p class="meta">Results-based score; opponent mix and venue not adjusted.</p>'+((strength?.groups||[]).map(g=>'<h4>'+escapeHTML(String(g.season))+'</h4>'+rankTable([{label:'Rank'},{label:'League'},{label:'Matches',num:1},{label:'Opposing leagues',num:1},{label:'Score',num:1}],g.rows.map(t=>({cells:['#'+escapeHTML(String(t.strengthRank??'Not ranked')),leagueCell(t.league),escapeHTML(String(t.played)),escapeHTML(String(t.opponents??'—')),'<span class="score-badge">'+escapeHTML(String(t.score??'—'))+'</span>'],search:t.league})))).join('')||'<p>No cross-league strength evidence available.</p>');
   host.append(section);wireRankTables(host);
  }).catch(()=>{if(token===rankRequest)host.textContent='Competition rankings temporarily unavailable.';});
  return;
 }
 const select=document.createElement('select');select.setAttribute('aria-label','Competition');
 const leagues=[...rankingLeagues].sort();if(tab==='players')leagues.unshift('All competitions');
 for(const league of leagues){const option=document.createElement('option');option.value=league;option.textContent=league;select.append(option);}
 select.value=tab==='players'?playerRankLeague:rankLeague;select.onchange=()=>{if(tab==='players')playerRankLeague=select.value;else rankLeague=select.value;renderRank();};
 const note=document.createElement('p');note.className='meta';
 const controls=document.createElement('div');controls.className='rank-controls';
 const table=document.createElement('div');table.className='rank-body';
 if(global)controls.insertAdjacentHTML('beforeend',globalSwitch(tab));else controls.append(select);
 host.innerHTML='';host.append(controls,note,table);
 table.innerHTML=skeleton(4);
 Promise.all([fetch((tab==='players'?'/player-rank':'/team-rank')+'?league='+encodeURIComponent(tab==='players'?playerScope:rankLeague),{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json();}),fetchRankHealth()]).then(([p,health])=>{
  if(token!==rankRequest||!location.hash.startsWith('#rank'))return;
  if(tab==='players'){
   const modes=document.createElement('select');modes.className='mode-select';modes.setAttribute('aria-label','Ranking method');for(const [value,label] of [['appearance','Per appearance (experimental)'],['minutes','Per 90 (experimental)']]){const o=document.createElement('option');o.value=value;o.textContent=label;modes.append(o);}
   controls.append(modes);
   const pills=document.createElement('div');pills.className='pos-pills';pills.setAttribute('role','group');pills.setAttribute('aria-label','Position');
   pills.innerHTML=['All','GK','DF','MF','FW'].map(c=>'<button type="button" data-pos="'+c+'" aria-pressed="'+(playerRankPosition===c)+'">'+c+'</button>').join('');
   host.insertBefore(pills,note);
   const updated=p.lastCollectedAt?day(p.lastCollectedAt)+' '+time(p.lastCollectedAt):null;
   controls.insertAdjacentHTML('beforeend',rankToolbar('Search players',updated));
   const draw=()=>{playerRankMode=modes.value;pills.querySelectorAll('[data-pos]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.pos===playerRankPosition)));
    const appearance=modes.value==='appearance',model=appearance?p.appearanceRanking:p,groups=model?.groups||[],selectedMode=modes.value;
    note.textContent=appearance?'Experimental per appearance · Limited positional contribution (DF/MF defensive metrics unavailable) · Coverage '+(model?.coveredCompetitions||0)+'/'+p.requestedCompetitions+' competitions.':'Experimental per 90 · Minimum '+p.minMinutes+' minutes · Coverage '+p.coveredCompetitions+'/'+p.requestedCompetitions+' competitions.';
    const shown=groups.filter(g=>g.length&&(playerRankPosition==='All'||g[0].position===playerRankPosition));
    const cols=[{label:'Rank',num:1},{label:'Movement',num:1},{label:'Player'},{label:'Pos'},{label:appearance?'Apps':'Minutes',num:1,minor:1},{label:'Score',num:1},{label:'Competitions',minor:1}];
    table.innerHTML=(shown.length?shown.map(g=>'<h3 class="rank-group-title">'+escapeHTML(g[0].season+' · '+g[0].position)+'</h3>'+rankTable(cols,g.map(t=>({search:t.name+' '+t.position,cells:['#'+Number(t.rank),'<span class="move-cell" data-movement="'+escapeHTML(String(t.id))+'" data-season="'+escapeHTML(String(t.season))+'" data-position="'+escapeHTML(t.position)+'">—</span>',playerCell(t),'<span class="pos-pill '+escapeHTML(t.position)+'">'+escapeHTML(t.position)+'</span>',escapeHTML(String(appearance?t.appearances:t.minutes)),'<span class="score-badge">'+Number(t.score).toFixed(2)+'</span>',escapeHTML((t.competitions||[]).join(', '))]})))).join(''):'<div class="empty-state"><strong>No eligible player evidence</strong><p>No player meets the minimum for '+escapeHTML(playerRankPosition==='All'?'this competition':playerRankPosition)+'.</p></div>');
    wireRankTables(host);
    if(!shown.length)return;
    for(const group of shown){
     const q=new URLSearchParams({type:appearance?'appearance':'player',league:playerScope,season:String(group[0].season),position:group[0].position});
     fetch('/rank-movement?'+q,{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(m=>{
      if(token!==rankRequest||modes.value!==selectedMode||!m.previousDay)return;
      const byId=new Map((m.movement||[]).map(x=>[String(x.id),x]));
      for(const cell of table.querySelectorAll('[data-movement]')){if(cell.dataset.season!==String(group[0].season)||cell.dataset.position!==group[0].position)continue;const x=byId.get(cell.dataset.movement);const current=group.find(t=>String(t.id)===cell.dataset.movement);if(!x||x.rank!==current?.rank)continue;cell.innerHTML=x.isNew?'<span class="rank-move new">New</span>':x.change===null?'<span class="rank-move flat">—</span>':x.change>0?'<span class="rank-move up">↑ '+x.change+'</span>':x.change<0?'<span class="rank-move down">↓ '+Math.abs(x.change)+'</span>':'<span class="rank-move flat">0</span>';cell.title='Compared with '+m.previousDay;}
     }).catch(()=>{});
    }
   };
   pills.onclick=e=>{const b=e.target.closest('[data-pos]');if(!b)return;playerRankPosition=b.dataset.pos;draw();};
   modes.onchange=draw;modes.value=playerRankMode;draw();
   return;
  }
  const monitor=health?.leagues?.[rankLeague];
  const monitorLabel=monitor?monitor.state+(monitor.checkedAt?' · '+day(monitor.checkedAt)+' '+time(monitor.checkedAt):''):'not run yet';
  const windowLabel=format(p.from,{day:'numeric',month:'short',year:'numeric'})+' – '+format(p.to,{day:'numeric',month:'short',year:'numeric'});
  const gap=rankEvidenceGap(p,{windowLabel,monitorLabel});
  const ranked=(p.teams||[]).filter(t=>t.rank!==null).length;
  const updated=p.lastCollectedAt?day(p.lastCollectedAt)+' '+time(p.lastCollectedAt):(monitor?.checkedAt?day(monitor.checkedAt)+' '+time(monitor.checkedAt):null);
  note.textContent=(p.provider||'ESPN')+' · '+windowLabel+' · Minimum '+p.minMatches+' matches · Available records only; coverage incomplete.';
  controls.insertAdjacentHTML('beforeend',rankToolbar('Search teams',updated));
  if(!p.teams?.length){table.innerHTML='<div class="empty-state"><strong>'+escapeHTML(gap.headline)+'</strong>'+gap.lines.map(line=>'<p>'+escapeHTML(line)+'</p>').join('')+'</div>';return;}
  const cols=[{label:'Rank',num:1},{label:'Team'},{label:'MP',num:1,minor:1},{label:'W',num:1,minor:1},{label:'D',num:1,minor:1},{label:'L',num:1,minor:1},{label:'GF',num:1,minor:1},{label:'GA',num:1,minor:1},{label:'Win %',num:1,minor:1},{label:'Pts %',num:1,minor:1},{label:'Form'},{label:'Change',num:1,minor:1}];
  const rows=p.teams.map(t=>{const zone=t.rank&&Number.isInteger(t.rank)&&t.rank>0?zoneOf(t.rank,p.teams.length):'';return {attrs:'data-zone="'+zone+'" data-team-id="'+escapeHTML(String(t.id))+'"',href:rankTeamHref(t),search:t.name,cells:[t.rank===null?'—':'#'+Number(t.rank),teamCell(t),escapeHTML(String(t.played)),escapeHTML(String(t.wins)),escapeHTML(String(t.draws)),escapeHTML(String(t.losses)),escapeHTML(String(t.gf)),escapeHTML(String(t.ga)),(100*t.winRate).toFixed(1)+'%',(100*t.pointsEfficiency).toFixed(1)+'%',teamFormPills(t),'<span class="change-cell" data-change="'+escapeHTML(String(t.id))+'"><span class="rank-move flat">—</span></span>']};});
  table.innerHTML=(ranked?'':'<p class="match-note">'+escapeHTML(gap.headline)+'</p>')+rankTable(cols,rows);
  wireRankTables(host);
  if(ranked){fetch('/rank-movement?'+new URLSearchParams({type:'team',league:rankLeague}),{signal:AbortSignal.timeout(10000)}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(m=>{if(token!==rankRequest||!location.hash.startsWith('#rank'))return;const byId=new Map((m.movement||[]).map(x=>[String(x.id),x]));for(const cell of table.querySelectorAll('[data-change]')){const x=byId.get(cell.dataset.change);cell.innerHTML=!x||(!x.isNew&&(x.change===null||x.change===0))?'<span class="rank-move flat">—</span>':x.isNew?'<span class="rank-move new">New</span>':x.change>0?'<span class="rank-move up">↑ '+x.change+'</span>':'<span class="rank-move down">↓ '+Math.abs(x.change)+'</span>';}}).catch(()=>{});}
 }).catch(()=>{if(token===rankRequest){table.innerHTML='';note.textContent='Ranking evidence temporarily unavailable.';}});
}
function render(){
 const predictionsPanel=$('#predictionsPanel');if(predictionsPanel&&location.hash!=='#predictions')predictionsPanel.hidden=true;
 if(location.hash==='#predictions'){renderPredictions();return;}
 const rank=$('#rankPanel');if(rank)rank.hidden=true;
 if(['#rank','#rank/teams','#rank/players','#rank/competitions','#rank/global','#rank/global/players'].includes(location.hash)){renderRank();return;}
 const news=$('#newsPanel');if(news)news.hidden=true;
 if(/^#news(?:\/(?:rumors(?:\/[a-zA-Z0-9_-]+)?|[a-zA-Z0-9_-]+))?$/.test(location.hash)){renderNews(location.hash.slice(1));return;}

 const route=location.hash.slice(1).split('?')[0];if(route.startsWith('player/')){const parts=route.split('/');try{if(parts.length===4&&/^\d+$/.test(parts[2])&&/^\d+$/.test(parts[3])){renderPlayerProfile(decodeURIComponent(parts[1]),parts[2],parts[3]);return;}}catch(error){console.error('Player profile unavailable',error);}}if(route.startsWith('league/')){try{renderLeagueProfile(decodeURIComponent(route.slice(7)));return;}catch(error){console.error('League profile unavailable',error);}}if(route.startsWith('team/')){const parts=route.split('/');try{renderTeamProfile(parts[1],decodeURIComponent(parts.slice(2).join('/')));return;}catch(error){console.error('Team profile unavailable',error);}}
 const profile=$('#teamProfile');if(profile)profile.hidden=true;
 const page=['fixtures','agents'].includes(location.hash.slice(1))?location.hash.slice(1):'overview';
 const hero=$('#siteHero');if(hero)hero.hidden=page!=='overview';
 $('#title').textContent={overview:'Match overview',fixtures:'Fixtures',agents:'Agent lineup'}[page];
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#'+page));
 if(page==='overview'){const picks=topWinPicks(data.matches);renderHero(picks[0]);renderTopPicks(picks);}else{$('#feature').hidden=true;const tp=$('#topPicks');if(tp)tp.hidden=true;}
 $('#fixturesPanel').hidden=page==='agents';$('#agentsPanel').hidden=page!=='agents';
 fillTeams();
 const leagues=[...new Set([...data.matches.map(m=>m.league||'Premier League'),...(data.feed?.providers||[]).map(p=>p.league)])].sort();
 $('#league').innerHTML='<option value="">All leagues</option>'+leagues.map(n=>'<option>'+escapeHTML(n)+'</option>').join('');$('#league').value=league;
 $('#date').value=chosenDate();document.querySelectorAll('[data-day]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.day===shortcut)));document.querySelectorAll('[data-status]').forEach(b=>{b.setAttribute('aria-pressed',String(b.dataset.status===status));});$('#feed-note').textContent='Football fixtures · '+(data.fresh?'Fixtures refreshed':'Saved fixtures')+' · '+feedText();
 updateBoardCounts();$('#predictionFilter').value=predictionFilter;$('#boardWinBand').value=boardWinBand;$('#cards').innerHTML=fixtureList(page);
 renderAgents();
}
let agentReceivedAt=0,agentConnection='waiting',nextAgentPoll=0;
function updateAgentClock(){
 const el=$('#agentClock');if(!el)return;
 const left=Math.max(0,nextAgentPoll-Date.now());
 el.textContent=telemetryBusy?'Checking live telemetry…':agentConnection==='offline'?'Connection unavailable · retry in '+Math.ceil(left/1000)+'s':'Next telemetry check in '+Math.ceil(left/1000)+'s';
 const bar=$('#agentPollProgress');if(bar)bar.style.width=(telemetryBusy?100:Math.max(0,Math.min(100,100-left/5000*100)))+'%';
}
function activityHTML(record){
 const activity=record?.lastActivity||{},labels={forecastCount:'Verified forecasts',qualifiedCount:'Qualified top picks',inserted:'New records',settled:'Settled',processedCount:'Processed',matchCount:'Matches',matchesChecked:'Matches checked',verifiedMatches:'Verified matches',importedMatches:'Imported matches',playersWithStatistics:'Players with statistics',lineupTeams:'Lineup teams',datesProcessed:'Dates processed',datesRemaining:'Dates remaining',unverifiedDates:'Unverified dates',sourceMatches:'Source matches',sourceHttpStatus:'Source HTTP',providerHttpStatus:'Provider HTTP',duplicates:'Duplicates',quarantined:'Quarantined',excludedRecords:'Excluded records',requestCount:'Requests'};
 const rows=Object.entries(labels).filter(([k])=>Number.isSafeInteger(activity[k])&&activity[k]>=0).map(([k,label])=>label+': '+activity[k]);
 if(activity.snapshotPublished===true)rows.unshift('Snapshot published');
 return '<span class="agent-receipt">Last completed work: '+(record?.lastSuccess?escapeHTML(dayLong(record.lastSuccess)+' '+time(record.lastSuccess)):'Not recorded')+'</span>'+(rows.length?'<span class="agent-activity">'+escapeHTML(rows.join(' · '))+'</span>':'');
}
let newsHealth=null,rankHealth=null;
const onDemandRoles=[2,6,7,8,9,10,11,12];
function agentDisplayName(id){const role=roles.find(r=>r[3]===id);if(role)return role[0]+' Agent';const extra=extraAgents.find(e=>e[0]===id);return extra?extra[1]:String(id)}
function friendlyState(state){return {completed:'Finished',checked:'Checked',skipped:'Not due yet',degraded:'Partly failed',failed:'Failed',stale:'Not reporting',running:'Running',waiting:'Waiting to start','insufficient evidence':'Waiting for data',cached:'Up to date',online:'Online',offline:'Offline'}[state]||String(state||'Unknown')}
function plainProblem(id,state,reason){
 const why=String(reason||'');
 if(state==='stale')return 'This agent has not reported recently. It may be stopped or blocked.';
 if(id==='fixtures')return "The provider rejected today's fixture request. The agent retries automatically.";
 if(id==='live'){const m=why.match(/Offline leagues: (.*)/);const n=m?m[1].split(',').length:0;return n?n+' league'+(n===1?'':'s')+' not responding. Live scores still come from the others.':'Some live sources did not respond on the last run.'}
 if(id==='rank')return 'Player data for one league could not be collected. Team rankings are not affected.';
 if(id==='breaking')return 'The breaking-news sweep had a problem. Headlines may be a little behind until the next run.';
 if(state==='failed')return 'The last run could not finish. It retries automatically.';
 return 'Partly working. Some sources failed on the last run.';
}
function attentionHTML(records){
 const items=records.filter(([,r])=>['failed','stale','degraded'].includes(r.state));
 if(!items.length)return '<div class="agent-attention ok"><strong>No problems right now.</strong></div>';
 return '<div class="agent-attention" id="agentAttention"><h3>Needs attention ('+items.length+')</h3>'+items.map(([id,r])=>{const idx=roles.findIndex(x=>x[3]===id);const target=idx>=0?idx:id;return '<div class="attention-item '+escapeHTML(r.state)+'"><div><strong>'+escapeHTML(agentDisplayName(id))+'</strong> <span class="agent-state state-'+escapeHTML(r.state)+'">'+escapeHTML(friendlyState(r.state))+'</span><p>'+escapeHTML(plainProblem(id,r.state,r.failureReason))+'</p>'+(r.failureReason?'<small>Technical detail: '+escapeHTML(String(r.failureReason).slice(0,140))+'</small>':'')+'</div><button type="button" class="analyse" data-agent-open="'+escapeHTML(String(target))+'">Details</button></div>'}).join('')+'</div>';
}
function activityHTML(logs){
 if(!logs.length)return '<p>No activity recorded yet.</p>';
 return logs.map(l=>{const bad=['failed','degraded','stale'].includes(l.state);const detail=bad?plainProblem(l.id,l.state,l.failureReason):l.state==='completed'?'Finished normally.':l.skipReason?'Waiting for its next scheduled run.':'';return '<div class="activity-row'+(bad?' needs-attention':'')+'"><span class="activity-time">'+escapeHTML(l.finishedAt?dayLong(l.finishedAt)+' '+time(l.finishedAt):'')+'</span><strong>'+escapeHTML(agentDisplayName(l.id))+'</strong><span class="agent-state state-'+escapeHTML(l.state)+'">'+escapeHTML(friendlyState(l.state))+'</span>'+(detail?'<p>'+escapeHTML(detail)+'</p>':'')+'</div>'}).join('');
}
const extraAgents=[['team','Team Monitoring Agent','⌕'],['player','Player Monitoring Agent','♙'],['competition','Competition Strength Monitoring Agent','▥']];
let openAgent=null;
function agentState(i){const key=roles[i][3];return key?(telemetry?.[key]?.state||'waiting'):(onDemandRoles.includes(i)?'on-demand analysis':'not configured')}
function extraRecord(k){return k==='news'?newsHealth:rankHealth?.[k]}
function stateLabel(state,r){
 if(state==='skipped'){const why=String(r?.skipReason||'');if(/backoff/i.test(why))return 'Retrying later';if(/fresh|cache|reserved|not due|slot|already/i.test(why))return 'Up to date';return 'Skipped';}
 if(state==='insufficient evidence')return 'Awaiting history';
 if(state==='on-demand analysis')return 'On-demand';
 const text=String(state);return text.charAt(0).toUpperCase()+text.slice(1);
}
function statePill(state,r){return '<span class="agent-state state-'+String(state).replace(/[^a-z-]/g,'-')+'">'+escapeHTML(stateLabel(state,r))+'</span>'}
function agentCardHTML(i){
 const [name,icon]=roles[i],key=roles[i][3],state=agentState(i),r=key?telemetry?.[key]:null;
 const hint=state==='skipped'&&r?.nextScheduledAt?'Next '+escapeHTML(time(r.nextScheduledAt)):key?(r?.finishedAt?'Last run '+escapeHTML(time(r.finishedAt)):'No completed run'):(state==='not configured'?'Provider required':'Runs on request');
 return '<button type="button" class="agent agent-live'+(state==='running'&&agentConnection==='online'?' sync-active':'')+'" data-agent-open="'+i+'"><span class="symbol" aria-hidden="true">'+icon+'</span><span class="agent-body"><b>'+escapeHTML(name)+' Agent</b>'+statePill(state,r)+'<span class="agent-receipt">'+hint+'</span></span></button>';
}
function extraCardHTML([k,name,icon]){
 const r=extraRecord(k),state=r?.state||'waiting';
 return '<button type="button" class="agent agent-live" data-agent-open="'+k+'"><span class="symbol" aria-hidden="true">'+icon+'</span><span class="agent-body"><b>'+escapeHTML(name)+'</b>'+statePill(state)+'<span class="agent-receipt">'+(r?.checkedAt?'Checked '+escapeHTML(time(r.checkedAt)):'Not checked yet')+'</span></span></button>';
}
function progressHTML(state,active,done){
 const cls=active?'working':done?'done':'';
 const label=active?'Running now · refreshes every few seconds':done?'Completed':state==='not configured'?'Provider required':state==='on-demand analysis'||state==='waiting'&&!active?'Waiting for next run':'Idle';
 return '<div class="agent-progress"><div class="agent-work-track '+cls+'" role="progressbar" aria-label="Agent progress" aria-valuetext="'+escapeHTML(label)+'"><i></i></div><p class="meta">'+escapeHTML(label)+'</p></div>';
}
function factsHTML(rows){return '<dl class="outcomes">'+rows.map(([k,v])=>'<div><dt>'+escapeHTML(k)+'</dt><dd>'+escapeHTML(v)+'</dd></div>').join('')+'</dl>'}
function logsHTML(logs){
 if(!logs.length)return '<p class="match-note">No runs recorded yet.</p>';
 return logs.map(l=>'<div class="agent-event"><strong>'+escapeHTML(l.state||'unknown')+'</strong><span>'+escapeHTML(l.finishedAt?dayLong(l.finishedAt)+' '+time(l.finishedAt):'')+'</span></div>').join('');
}
function agentDetailHTML(id){
 if(/^\d+$/.test(id)){
  const i=Number(id),[name,icon,desc]=roles[i],key=roles[i][3],state=agentState(i),r=key?telemetry?.[key]:null;
  const active=state==='running'&&agentConnection==='online',done=['checked','completed'].includes(state);
  const logs=key?(r?.logs||[]).slice(0,8):[];
  return '<div class="agent-detail-head"><span class="symbol" aria-hidden="true">'+icon+'</span><div><h2>'+escapeHTML(name)+' Agent</h2><p class="meta">'+escapeHTML(desc)+'</p></div></div>'
   +'<div class="agent-detail-status">'+statePill(state,r)+'</div>'
   +progressHTML(state,active,done)
   +factsHTML([['Last run',r?.finishedAt?dayLong(r.finishedAt)+' '+time(r.finishedAt):'No completed run'],['Duration',Number.isFinite(r?.durationMs)?r.durationMs+' ms':'—'],['Last completed work',r?.lastSuccess?dayLong(r.lastSuccess)+' '+time(r.lastSuccess):'Not recorded'],['Reason',r?.failureReason||r?.skipReason||'None']])
   +(key?'<h3>Activity</h3>'+activityHTML(r):'<p class="match-note">This agent runs on request and has no scheduled telemetry.</p>')
   +(key?'<h3>Recent runs</h3>'+logsHTML(logs):'');
 }
 const entry=extraAgents.find(([k])=>k===id);if(!entry)return '<p class="match-note">Agent unavailable.</p>';
 const [k,name,icon]=entry,r=extraRecord(k),state=r?.state||'waiting';
 const rows=k==='news'
  ?[['Last cycle',r?.checkedAt?dayLong(r.checkedAt)+' '+time(r.checkedAt):'Unavailable'],['Published',String(r?.published??'—')],['Retained',String(r?.retained??'—')]]
  :[['Last check',r?.checkedAt?dayLong(r.checkedAt)+' '+time(r.checkedAt):'Unavailable'],['Competition',r?.league||'No competition checked'],['Ranked',String(r?.ranked??'—')],['Cross-league matches',String(r?.matchedRecords??'—')],['Club memberships',String(r?.membershipRecords??'—')]];
 return '<div class="agent-detail-head"><span class="symbol" aria-hidden="true">'+icon+'</span><div><h2>'+escapeHTML(name)+'</h2></div></div>'
  +'<div class="agent-detail-status">'+statePill(state,r)+'</div>'
  +progressHTML(state,state==='running',['checked','completed','ok'].includes(state))
  +factsHTML(rows);
}
function openAgentDetail(id){
 openAgent=String(id);const d=$('#agentDetail');
 $('#agentDetailBody').innerHTML=agentDetailHTML(openAgent);
 if(!d.open)d.showModal();
}
function renderAgents(){
 const rc=$('#roleCount');if(rc)rc.textContent=(roles.length+extraAgents.length)+' roles';
 const records=Object.entries(telemetry||{}),reporting=records.filter(([,r])=>r.startedAt||r.finishedAt).length,running=agentConnection==='online'?records.filter(([,r])=>r.state==='running').length:0,attention=records.filter(([,r])=>['failed','stale','degraded'].includes(r.state)).length;
 $('#agentSummary').innerHTML='<div class="agent-summary command-center"><div class="command-heading"><strong>Central orchestrator</strong><span class="connection '+(agentConnection==='online'?'connected':'')+'">'+escapeHTML(agentConnection)+'</span></div><div class="command-metrics"><div><b>'+reporting+' / '+records.length+'</b><span>Reporting</span></div><div><b>'+running+'</b><span>Running</span></div><div><b>'+attention+'</b><span>Attention</span></div></div><div class="poll-caption"><span id="agentClock"></span><span>'+(agentReceivedAt?'Last received '+time(agentReceivedAt):'Awaiting telemetry')+'</span></div><div class="poll-track"><i id="agentPollProgress"></i></div></div>';
 $('#agentSummary').insertAdjacentHTML('beforeend',attentionHTML(records));
 const logs=records.flatMap(([id,r])=>(r.logs||[]).map(l=>({...l,id}))).sort((a,b)=>String(b.finishedAt).localeCompare(String(a.finishedAt))).slice(0,12);
 $('#agentTimeline').innerHTML=activityHTML(logs);
 $('#agents').innerHTML=roles.map((_,i)=>agentCardHTML(i)).join('')+extraAgents.map(extraCardHTML).join('');
 if(openAgent!==null&&$('#agentDetail')?.open)$('#agentDetailBody').innerHTML=agentDetailHTML(openAgent);
 updateAgentClock();
}
document.addEventListener('click',e=>{
 const card=e.target.closest('[data-agent-open]');
 if(card){openAgentDetail(card.dataset.agentOpen);return;}
 if(e.target.closest('#agentDetail .close'))$('#agentDetail').close();
});
$('#agentDetail').addEventListener('close',()=>{openAgent=null});
async function refreshAgents(){
 if(telemetryBusy||document.hidden||location.hash!=='#agents')return;
 telemetryBusy=true;updateAgentClock();
 const rankRequest=fetch('/rank-health',{signal:AbortSignal.timeout(8000),cache:'no-store'}).then(r=>{if(!r.ok)throw Error();return r.json()}).then(v=>{rankHealth=v}).catch(()=>{rankHealth={team:{state:'unavailable'},player:{state:'unavailable'},competition:{state:'unavailable'}}});
 const newsRequest=fetch('/news-health',{signal:AbortSignal.timeout(8000),cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Unavailable');return r.json()}).then(v=>{newsHealth=v}).catch(()=>{newsHealth={state:'unavailable'}});
 try{const r=await fetch('/agent-status',{signal:AbortSignal.timeout(8000),cache:'no-store'});if(!r.ok)throw Error('Unavailable');const result=await r.json();if(!result.tasks||typeof result.tasks!=='object')throw Error('Invalid telemetry');telemetry=result.tasks;agentReceivedAt=Date.now();agentConnection='online';}catch{agentConnection='offline';}finally{await Promise.all([newsRequest,rankRequest]);telemetryBusy=false;nextAgentPoll=Date.now()+5000;renderAgents();}
}
function aiText(m){
 if(m.model==='venue-poisson-v1')return 'Venue-specific Poisson model using historical league scoring and recent form. Player availability is not included.';
 const ev=data.evaluation;
 if(!m.ai)return 'The baseline model is used here: the average of each side\'s scoring rate and the opponent\'s conceding rate. The learned candidate is experimental and is not selected for production.';
 if(![ev?.tested,ev?.model?.correct,ev?.baseline?.correct,ev?.model?.logLoss,ev?.baseline?.logLoss].every(Number.isFinite))return 'The learned model is used here. Evaluation statistics are unavailable.';
 return 'The learned model is used here. On '+ev.tested+' matches from a later season it picked '+ev.model.correct+' results correctly, against '+ev.baseline.correct+' for the baseline. Log loss was '+ev.model.logLoss.toFixed(3)+' against '+ev.baseline.logLoss.toFixed(3)+'. That is a small edge, so treat it as one input rather than a verdict.';
}
function gapText(m){
 const [hg,ag]=m.goals.map(Number);
 if(Math.abs(hg-ag)<0.05)return 'Expected goals are level.';
 return 'Expected goal gap of '+Math.abs(hg-ag).toFixed(2)+' in favour of '+(hg>ag?m.home:m.away)+'.';
}
function reliability(n){return n>=15?'strong':n>=8?'moderate':'limited'}
function report(m,i){
 const [ph,pd,pa]=m.probs,top=Math.max(ph,pd,pa),n=m.games,weakest=Math.min(...n);
 return [
  'Kick-off is '+dayLong(m.kickoff)+' at '+time(m.kickoff)+'.',
  m.home+' is expected to score '+m.goals[0]+' and '+m.away+' '+m.goals[1]+'. '+gapText(m),
  'Forecast uses season form: '+m.home+' has '+n[0]+' league matches on record and '+m.away+' has '+n[1]+'.',
  'Squad news and injuries are not included, so player availability is unverified.',
  'Evidence is '+reliability(weakest)+': the weaker side has '+weakest+' league matches on record.',
  'Both teams to score: '+m.outcomes[3][1]+'. Over 2.5 goals: '+pct(m.over25)+'.',
  'The most likely result has a '+pct(top)+' chance, so there is a '+pct(1-top)+' chance of a different outcome.',
  roundedProbs(m.probs).map((v,i)=>[m.home,'Draw',m.away][i]+' '+v+'%').join(' · ')+'.',
  m.pick+' at '+m.confidence+' estimated win probability. Treat this as a lean, and check team news before relying on it.',
  aiText(m)
 ][i];
}
function changeHTML(ch){
 if(!ch)return '<p class="meta">Check the latest available forecast. Probabilities may change when new evidence is processed.</p>';
 const a=ch.before,b=ch.after;
 const rows=[['Home win',a.probs[0],b.probs[0]],['Draw',a.probs[1],b.probs[1]],['Away win',a.probs[2],b.probs[2]],['Over 2.5 goals',a.over25,b.over25]];
 const moved=rows.some(([,x,y])=>Math.round(100*x)!==Math.round(100*y))||a.pick!==b.pick;
 if(!moved)return '<p class="meta">No change since the previous analysis.</p>';
 const lean=a.pick!==b.pick?'<p>Lean changed from '+escapeHTML(a.pick)+' to '+escapeHTML(b.pick)+'.</p>':'';
 return '<h3>Changes since previous analysis</h3>'+lean+'<dl class="outcomes">'+rows.map(([k,x,y])=>{const d=Math.round(100*(y-x));return '<div><dt>'+k+'</dt><dd>'+pct(x)+' → '+pct(y)+(d?' ('+(d>0?'+':'')+d+' pts)':' (no change)')+'</dd></div>'}).join('')+'</dl>';
}
function teamProfileLink(name,m){return '<a style="color:inherit;text-decoration:underline" href="#team/'+(teamIdentity(name,m)||'')+'/'+encodeURIComponent(name).replace(/'/g,'%27')+'" data-team-profile>'+escapeHTML(name)+'</a>';}
function matchHeader(m){const score=m.score?.every(Number.isInteger)?m.score.join(' – '):'vs';const k=matchStatus(m);const meta=[leagueLink(m.league||'Football'),dayLong(m.kickoff)];if(k!=='finished')meta.push(time(m.kickoff));const ft=k==='finished'?'<span class="ft-tag">FT</span> ':'';return '<div class="match-centre"><div class="match-centre-meta">'+meta.join(' · ')+'</div>'+statusBadge(m)+'<div class="match-centre-score"><div>'+crest(m.home,m)+'<b>'+teamProfileLink(m.home,m)+'</b></div><strong>'+ft+escapeHTML(score)+'</strong><div>'+crest(m.away,m)+'<b>'+teamProfileLink(m.away,m)+'</b></div></div></div>'}
function cafDetail(m){const p=m.cafShadow;if(!p||p.mode!=='shadow'||m.stale||matchStatus(m)!=='upcoming'||Date.parse(m.kickoff)<=Date.now()||!Array.isArray(p.probs)||p.probs.length!==3||!p.probs.every(v=>Number.isFinite(v)&&v>=0&&v<=1)||Math.abs(p.probs.reduce((a,b)=>a+b,0)-1)>1e-6)return '';const pct=v=>Number.isFinite(v)?(v*100).toFixed(1)+'%':'Unavailable';const rows=[['Home win',pct(p.probs[0])],['Draw',pct(p.probs[1])],['Away win',pct(p.probs[2])],['BTTS Yes',pct(p.btts)],['BTTS No',pct(1-p.btts)],['Over 1.5',pct(p.over15)],['Over 2.5',pct(p.over25)],['Over 3.5',pct(p.over35)],['Expected goals',Number(p.homeGoals).toFixed(2)+' – '+Number(p.awayGoals).toFixed(2)],['Most probable score',p.exactScore],['Strongest team',p.recommendation?.team||'None'],['Historical matches',p.leagueMatches],['Team samples',p.games?.join(' / ')||'Unavailable']];return '<section class="prematch-content"><h3>Experimental '+escapeHTML(m.league)+' analysis</h3><p class="match-note">Uncalibrated regulation-time estimates. '+(m.league==='Saudi Pro League'?'Venue-based model awaiting league validation.':'Venue unverified; no home advantage assumed.')+' Not eligible for verified rankings.</p><dl>'+rows.map(([k,v])=>'<dt>'+escapeHTML(k)+'</dt><dd>'+escapeHTML(String(v))+'</dd>').join('')+'</dl></section>';}
function headToHeadHTML(m){
 const norm=v=>String(v||'').trim().toLowerCase(),home=norm(m.home),away=norm(m.away),seen=new Set();
 const rows=(Array.isArray(m.headToHead)?m.headToHead:[]).filter(r=>{const h=norm(r.home),a=norm(r.away),date=Date.parse(r.date),key=JSON.stringify([date,h,a]);if(!((h===home&&a===away)||(h===away&&a===home))||!Number.isFinite(date)||date>=Date.parse(m.kickoff)||!Array.isArray(r.score)||r.score.length!==2||!r.score.every(v=>Number.isInteger(v)&&v>=0)||seen.has(key))return false;seen.add(key);return true;}).sort((a,b)=>Date.parse(b.date)-Date.parse(a.date)).slice(0,20);
 const esc=escapeHTML;
 function summary(n){const subset=rows.slice(0,n);let w=0,d=0,l=0,btts=0,over=0,total=0;for(const r of subset){const [a,b]=norm(r.home)===home?r.score:[r.score[1],r.score[0]];if(a>b)w++;else if(a===b)d++;else l++;if(a>0&&b>0)btts++;if(a+b>2)over++;total+=a+b;}return [subset.length,w,d,l,btts,over,subset.length?(total/subset.length).toFixed(2):'—'];}
 return '<section class="h2h-results"><h3>Head to head</h3><p class="meta">Last '+rows.length+' recorded meetings before kickoff · descriptive statistics only</p>'+(rows.length?'<p class="meta">Wins and losses from '+esc(m.home)+' perspective. BTTS and Over 2.5 are counts.</p><div style="overflow-x:auto"><table style="width:100%"><thead><tr><th>Window</th><th>P</th><th>W</th><th>D</th><th>L</th><th>BTTS</th><th>O2.5</th><th>Avg goals</th></tr></thead><tbody>'+[5,10,20].map(n=>'<tr><td>Last '+n+'</td>'+summary(n).map(v=>'<td>'+esc(String(v))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+rows.map(r=>{const [hg,ag]=norm(r.home)===home?r.score:[r.score[1],r.score[0]];const outcome=hg>ag?'W':hg===ag?'D':'L';const comp=r.competition?'<span class="comp-badge">'+esc(r.competition)+'</span>':'';return '<div class="h2h-row"><div class="h2h-meta">'+comp+'<time datetime="'+esc(r.date)+'">'+esc(dayLong(r.date))+'</time><span class="result-pill result-'+outcome.toLowerCase()+'">'+outcome+'</span></div><div class="stat-row"><span>'+esc(r.home)+'</span><b><span class="ft-tag">FT</span> '+esc(r.score.join(' – '))+'</b><span>'+esc(r.away)+'</span></div></div>';}).join(''):'<p class="match-note">No recorded meetings available.</p>')+'</section>';
}
function details(m){if((m.cafShadow||m.mode==='shadow')&&matchStatus(m)==='upcoming'){const detail=cafDetail(m.mode==='shadow'?{...m,cafShadow:m}:m);if(detail)return matchHeader(m)+detail+headToHeadHTML(m);}if(matchStatus(m)==='finished'||matchStatus(m)==='live')return matchHeader(m)+predictionResultHTML(m)+marketResultsHTML(m)+fixtureEvidenceHTML(m)+headToHeadHTML(m);if(m.analysisPending||m.predictionReason||matchStatus(m)!=='upcoming')return matchHeader(m)+(matchStatus(m)==='upcoming'&&fixtureWinLabel(m)?'<p><strong>'+escapeHTML(fixtureWinLabel(m))+'</strong></p>':'')+'<p class="match-note">'+(matchStatus(m)==='upcoming'?escapeHTML(m.predictionReason||'Awaiting background analysis'):'Pre-match forecast not displayed for this match status.')+'</p>'+headToHeadHTML(m);
 const key=keyOf(m),[ph,pd,pa]=m.probs;
 const rows=(Array.isArray(m.outcomes)?m.outcomes:[]).filter(row=>Array.isArray(row)&&row.length===2);
 return matchHeader(m)+'<div class="prematch-content">'
  +''+(m.score?'<p>Final score: '+m.score.join(' – ')+'</p>':'')+(notice?'<p class="notice">'+notice+'</p>':'')
  +probabilityBar(m)+'<h3>Predicted outcomes</h3><dl class="outcomes">'+rows.map(([k,v])=>'<div><dt>'+escapeHTML(k)+'</dt><dd>'+escapeHTML(v)+'</dd></div>').join('')+'</dl>'
  +headToHeadHTML(m)
  +'<section class="forecast-review"><details class="forecast-disclosure"><summary>Prediction evidence</summary><p class="meta">Prospective calibration not established. Evidence quality: '+escapeHTML(m.confidenceGrade?.grade?.replaceAll('-',' ')||'Not assessed')+' · '+escapeHTML(String(m.evidenceScore?.score??'Unavailable'))+' / 100. Not a guarantee of correctness.</p></details>'
+'<div class="forecast-refresh"><div class="forecast-refresh-heading"><h3>Forecast updates</h3><button type="button" class="forecast-refresh-button" data-analyse="'+escapeHTML(key)+'">↻ Refresh forecast</button></div><p class="meta">Last analysis: '+dayLong(data.analysedAt)+' at '+time(data.analysedAt)+(data.fresh?'':' · live fixture feed unavailable, showing saved fixtures')+'</p>'+changeHTML(changes.get(key))+'</div>'
  +'<details class="forecast-disclosure"><summary>AI Agent analysis</summary><p>'+escapeHTML(aiText(m))+'</p></details><div class="forecast-sources"><span>Data sources</span><a href="'+escapeHTML(data.fixtureURL)+'">Fixture source · '+day(data.fixtureDate)+'</a><a href="'+escapeHTML(data.statsURL)+'">Forecast inputs · '+day(data.statsDate)+'</a></div></section></div>';
}
async function loadIntelligence(m,host){
 if(host.dataset.busy==='true')return;
 if(!m?.providerId){host.textContent='Provider match identity unavailable.';return;}
 host.dataset.busy='true';
 try{
 const r=await fetch('/match-intelligence?'+new URLSearchParams({league:m.league,event:m.providerId}),{signal:AbortSignal.timeout(10000)});
 const d=await r.json();if(!r.ok||d.error)throw Error('Provider data unavailable');
 if(!host.isConnected)return;
 const selected=host.querySelector('[data-intel-tab][aria-pressed=true]')?.dataset.intelTab||'events';
 const opened=[...host.querySelectorAll('details.roster[open]')].map(x=>x.querySelector('summary')?.textContent);
 const esc=escapeHTML, label=s=>String(s).replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,x=>x.toUpperCase());
 const stats=d.tactical?.statistics||[], home=stats.find(t=>t.team===m.home)||stats[0], away=stats.find(t=>t.team===m.away)||stats.find(t=>t!==home);
 const keys=[...new Set([...(home?.statistics||[]),...(away?.statistics||[])].map(s=>s.name))];
 const statRows=keys.map(k=>{const h=home?.statistics?.find(s=>s.name===k)?.value,a=away?.statistics?.find(s=>s.name===k)?.value;const numeric=v=>typeof v==='string'&&/^\d+(?:\.\d+)?%?$/.test(v.trim())?Number(v.replace('%','')):null;const x=numeric(h),y=numeric(a);const bar=x!==null&&y!==null&&x+y>0?'<div class="stat-compare" aria-hidden="true"><i style="width:'+(100*x/(x+y))+'%"></i><i style="width:'+(100*y/(x+y))+'%"></i></div>':'';return '<div class="stat-row"><b>'+esc(String(h??'—'))+'</b><span>'+esc(label(k))+'</span><b>'+esc(String(a??'—'))+'</b></div>'+bar}).join('');
 const lineupSummary=(d.lineups?.teams||[]).map(t=>{const starters=t.players.filter(p=>p.starter);const groups=[...new Set(starters.map(p=>p.position||'Unspecified'))];return '<div class="lineup-board"><h4>'+esc(t.team||'Team')+' · '+esc(t.formation||'Formation unavailable')+'</h4><small>'+starters.length+' reported starters · grouped by provider position, not exact pitch coordinates</small>'+groups.map(g=>'<div class="lineup-group"><strong>'+esc(g)+'</strong><div>'+starters.filter(p=>(p.position||'Unspecified')===g).map(p=>'<span>'+esc(p.name)+'</span>').join('')+'</div></div>').join('')+'</div>'}).join('');
 const roster=k=>(d[k]?.teams||[]).map(t=>'<details class="roster"><summary>'+esc(t.team)+' <span>'+t.players.length+' players</span></summary>'+t.players.map(p=>'<div class="player-row"><div><b>'+esc(p.name)+'</b><small>'+esc(p.position||'Position unavailable')+'</small></div><span>'+ (p.starter?'Starter':'Non-starter')+'</span>'+(k==='players'&&p.statistics?.length?'<div class="player-stats">'+p.statistics.map(s=>'<span>'+esc(label(s.name))+': '+esc(String(s.value))+'</span>').join('')+'</div>':'')+'</div>').join('')+'</details>').join('')||'<p class="match-note">Provider data unavailable</p>';
 const eventMinute=e=>{const m=String(e.clock||'').match(/^(\d+)(?:\+(\d+))?/);return m?Number(m[1])+Number(m[2]||0):Infinity};
 const events=[...(d.events?.items||[])].sort((a,b)=>eventMinute(a)-eventMinute(b));
 const eventKey=e=>JSON.stringify([e.clock,e.type,e.team,e.description]);const prior=host.eventKeys;const nextKeys=new Set(events.map(eventKey));
 const eventHTML=events.length?'<div class="event-timeline">'+events.map(e=>{const type=String(e.type||'Event');const mark=/yellow/i.test(type)?'YC':/red/i.test(type)?'RC':/substitut/i.test(type)?'SUB':/goal/i.test(type)?'G':'•';return '<div class="event-row'+(prior&&!prior.has(eventKey(e))?' new-event':'')+'"><time>'+esc(e.clock||'—')+'</time><span class="event-mark" data-mark="'+mark+'">'+mark+'</span><div><b>'+esc(type)+'</b><small>'+esc(e.team||'')+'</small><p>'+esc(e.description)+'</p></div></div>'}).join('')+'</div>':'<p class="match-note">No match events reported by the provider yet.</p>';
 const panels=[['events','Timeline',eventHTML],['stats','Match stats','<div class="formation-grid">'+(d.tactical?.formations||[]).map(t=>'<div><small>'+esc(t.team)+'</small><b>'+esc(t.formation)+'</b></div>').join('')+'</div>'+(keys.length?'<div class="stat-row stat-heading"><b>'+esc(home?.team||'Home')+'</b><span>Statistics</span><b>'+esc(away?.team||'Away')+'</b></div>'+statRows:'<p class="match-note">Match statistics unavailable</p>')],['lineups','Lineups',lineupSummary+roster('lineups')],['players','Players',roster('players')],['injuries','Injuries','<p class="match-note">'+esc(d.injuries?.reason||d.injuries?.state||'Unavailable')+'</p>']];
 host.eventKeys=nextKeys;
 host.innerHTML='<p class="intel-update" role="status">Provider update: '+esc(d.checkedAt&&Number.isFinite(Date.parse(d.checkedAt))?dayLong(d.checkedAt)+' '+time(d.checkedAt):'Time unavailable')+'</p>'+(d.coverage?'<p class="match-note">'+esc(String(d.coverage.playersWithStatistics))+' players with match statistics · '+esc(String(d.coverage.formationTeams))+' formations. Provider-reported evidence is not used in forecast probabilities.</p>':'')+'<div class="match-tabs" role="group" aria-label="Match intelligence">'+panels.map(([id,title],i)=>'<button type="button" data-intel-tab="'+id+'" aria-pressed="'+(id===selected)+'">'+title+'</button>').join('')+'</div>'+panels.map(([id,title,html],i)=>'<div class="intel-panel" data-intel-panel="'+id+'" '+(id!==selected?'hidden':'')+'>'+html+'</div>').join('');
 host.querySelectorAll('[data-intel-tab]').forEach(b=>b.onclick=()=>{host.querySelectorAll('[data-intel-tab]').forEach(t=>t.setAttribute('aria-pressed',String(t===b)));host.querySelectorAll('[data-intel-panel]').forEach(p=>p.hidden=p.dataset.intelPanel!==b.dataset.intelTab)});

 for(const detail of host.querySelectorAll('details.roster'))if(opened.includes(detail.querySelector('summary')?.textContent))detail.open=true;
 }catch{const status=host.querySelector('.intel-update');if(status)status.textContent='Refresh failed · showing last available intelligence';else host.textContent='Match intelligence currently unavailable. Statistical forecast unchanged.';}finally{host.dataset.busy='false';}
}
async function loadMatchReview(m,host){
 if(!m?.providerId||host.dataset.busy==='true')return;
 host.dataset.busy='true';
 try{const r=await fetch('/match-review?'+new URLSearchParams({league:m.league,event:m.providerId}),{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Unavailable');const d=await r.json();if(!host.isConnected)return;
 const p=d.forecast,v=d.result,esc=escapeHTML;
 if(!p){host.textContent='No original forecast recorded for this match.';return}
 if(p.home!==m.home||p.away!==m.away||p.kickoff!==m.kickoff){host.textContent='Recorded fixture identity differs; comparison withheld.';return}
 const verdict=d.state==='conflict'?'Result conflict — under review':d.state!=='settled'?'Awaiting verified settlement':!p.team?'No team recommendation recorded':v.correct?'Correct team prediction':'Incorrect team prediction';
 host.innerHTML='<div class="match-note"><strong>'+esc(verdict)+'</strong><p>Original recommendation: '+esc(p.team||'None')+'</p><p>Recorded: '+esc(dayLong(p.recordedAt)+' '+time(p.recordedAt))+' EAT</p><p>Home / Draw / Away: '+p.probs.map(n=>esc((n*100).toFixed(1)+'%')).join(' / ')+'</p>'+(v?'<p>Final score: '+esc(v.score.join(':'))+' · '+esc(v.secondaryState==='corroborated'?'Secondary source corroborated':v.verification||'Verification unavailable')+'</p>':'')+'</div>';
 }catch{host.textContent='Recorded prediction review temporarily unavailable.'}finally{host.dataset.busy='false'}
}
let activeMatchKey=null;
function updateOpenMatch(){if(!$('#matchDetail').open||!activeMatchKey)return;const header=$('#detail').querySelector('.match-centre');if(!header)return;const m=data.matches.find(x=>keyOf(x)===activeMatchKey);if(!m){const badge=header.querySelector('.status');if(badge){badge.className='status unknown';badge.textContent='Score update unavailable'}return}header.outerHTML=matchHeader(m);const forecast=$('#detail').querySelector('.prematch-content');if(forecast&&matchStatus(m)!=='upcoming')forecast.hidden=true;}
$('#matchDetail').addEventListener('close',()=>{activeMatchKey=null});
function openDetail(key){
 activeMatchKey=key;
 const m=data.matches.find(x=>keyOf(x)===key);
 $('#detail').innerHTML=m?details(m):'<p>This fixture is no longer upcoming.</p>';
 if(m){const section=document.createElement('section');const heading=document.createElement('h3');heading.textContent='Match intelligence';section.append(heading);const host=document.createElement('div');host.dataset.intelligence='true';host.textContent='Checking provider data…';section.append(host);$('#detail').append(section);loadIntelligence(m,host);const review=document.createElement('section');const title=document.createElement('h3');title.textContent='Original prediction review';review.append(title);const body=document.createElement('div');body.dataset.matchReview='true';body.textContent='Checking recorded forecast…';review.append(body);$('#detail').append(review);loadMatchReview(m,body);}
 if(!$('#matchDetail').open)$('#matchDetail').showModal();
}
let analysisBusy=false;
async function analyse(key){
 if(analysisBusy)return;
 analysisBusy=true;
 const current=data.matches.find(m=>keyOf(m)===key);
 const before=current&&!current.analysisPending&&validWinProbabilities(current.probs)?snap(current):null;
 const button=$('#detail').querySelector('[data-analyse]');
 if(button){button.disabled=true;button.textContent='Checking latest forecast…';button.setAttribute('aria-busy','true');}
 notice='';
 try{
  const response=await fetch('/schedule',{signal:AbortSignal.timeout(30000)});
  const next=await response.json();
  if(!response.ok||!valid(next))throw Error('Invalid analysis');
  acceptSchedule(next);
  const after=data.matches.find(m=>keyOf(m)===key);
  if(after&&!after.analysisPending&&validWinProbabilities(after.probs)){
   baseline.set(key,snap(after));
   if(before)changes.set(key,{before,after:snap(after)});
   notice='Latest available forecast retrieved.';
  }else notice='Updated forecast unavailable.';
  render();
 }catch{
  notice='Could not refresh right now. Showing the last available analysis.';
 }finally{
  analysisBusy=false;
  if($('#matchDetail').open&&activeMatchKey===key)openDetail(key);
 }
}
function feedText(){if(syncing)return 'Checking latest feed…';if(data.feed?.state==='waiting')return 'Waiting for first scheduled feed';if(data.feed?.state==='stale'||(data.feed?.checkedAt&&Date.now()-Date.parse(data.feed.checkedAt)>150000))return 'Score feed stale · waiting for scheduled recovery';return data.feed?.online?'Score feed '+(data.feed.state||'online')+(Number.isFinite(Date.parse(data.feed.checkedAt))?' · '+time(data.feed.checkedAt):''):'Score feed offline or not yet checked'+(data.feed?.lastSuccess?' · Last success '+time(data.feed.lastSuccess):'')}
function agentDetail(i){
 activeMatchKey=null;
 const key=roles[i][3],r=telemetry?.[key];
 const state=r?.state||(key?'waiting for telemetry':[2,6,7,8,9,10,11,12].includes(i)?'on-demand analysis':'not configured');
 const activity=activityHTML(r);
 $('#detail').innerHTML='<small>AGENT LINEUP</small><h2>'+escapeHTML(roles[i][0])+' Agent</h2><p>'+escapeHTML(roles[i][2])+'</p><p>Execution status: '+escapeHTML(state)+'</p>'+(r?.startedAt?'<p>Started: '+escapeHTML(r.startedAt)+'</p>':'')+(r?.finishedAt?'<p>Finished: '+escapeHTML(r.finishedAt)+'</p>':'')+(r?.skipReason?'<p>Skipped: '+escapeHTML(r.skipReason)+'</p>':'')+(r?.failureReason?'<p>Failure: '+escapeHTML(r.failureReason)+'</p>':'')+(r?.nextScheduledAt?'<p>Next scheduled: '+escapeHTML(r.nextScheduledAt)+'</p>':'')+activity+'<h3>Recent executions</h3>'+ (r?.logs||[]).map(l=>'<p>'+escapeHTML(l.state)+' · '+escapeHTML(l.finishedAt)+' '+escapeHTML(l.error||l.failureReason||'')+'</p>').join('');
 if(!$('#matchDetail').open)$('#matchDetail').showModal();
}
document.addEventListener('keydown',e=>{const card=e.target.closest('.compact-match');if(card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();card.click();}});
document.addEventListener('click',e=>{if(e.target.closest('[data-team-profile],[data-league-profile]')){$('#matchDetail')?.close();return;}
 const pageControl=e.target.closest('[data-history-page]');if(pageControl&&!pageControl.disabled){historyPage=Math.max(1,Number(pageControl.dataset.historyPage)||1);render();document.getElementById('cards')?.scrollIntoView({block:'start'});return;}
 const metric=e.target.closest('[data-history-filter]');if(metric){boardWinBand='all';team='';query='';league='';date='';shortcut='all';status='finished';predictionFilter=metric.dataset.historyFilter;$('#search').value='';render();$('#cards').scrollIntoView({block:'start'});return;}
 if(e.target.closest('.close'))return $('#matchDetail').close();
 const an=e.target.closest('[data-analyse]');
 if(an)return analyse(an.dataset.analyse);
 const mt=e.target.closest('[data-match]');
 if(mt){notice='';return openDetail(keyOf(data.matches[Number(mt.dataset.match)]))}
 const ag=e.target.closest('[data-agent]');
 if(ag)agentDetail(Number(ag.dataset.agent));
});
async function refresh(){
 if(syncing)return;syncing=true;if(!data.matches.length)scheduleState='loading';nextRefresh=Date.now()+60000;render();
 try{const response=await fetch('/schedule',{signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Schedule unavailable');
  const next=await response.json();
  if(!valid(next))throw Error('Invalid schedule');
  acceptSchedule(next);render();
 }catch(error){console.error('Touchline schedule refresh failed',error);scheduleState='error';data.feed={...data.feed,online:false,state:'stale'};data.matches=data.matches.map(m=>m.status==='live'?{...m,status:'unknown',stale:true}:m);render();}finally{syncing=false;render();updateOpenMatch();const active=data.matches.find(m=>keyOf(m)===activeMatchKey);const intel=$('#detail').querySelector('[data-intelligence]');if($('#matchDetail').open&&active&&intel&&!document.hidden&&['live','upcoming','finished'].includes(matchStatus(active)))loadIntelligence(active,intel);const review=$('#detail').querySelector('[data-match-review]');if(active&&review&&$('#matchDetail').open&&!document.hidden)loadMatchReview(active,review);setTimeout(()=>{scoreChanges.clear();document.querySelectorAll('.score-changed').forEach(el=>el.classList.remove('score-changed'))},2500);}
}
window.onhashchange=()=>{render();refreshAgents()};
$('#search').oninput=()=>{query=$('#search').value;render()};$('#league').onchange=()=>{league=$('#league').value;render()};$('#date').onchange=()=>{date=$('#date').value;shortcut='custom';render()};document.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{shortcut=b.dataset.day;date='';render()});document.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{status=b.dataset.status;predictionFilter='all';const menu=b.closest('details.status-more');if(menu){menu.open=false;menu.querySelector('summary').focus()}render()});
$('#team').onchange=()=>{team=$('#team').value;render()};
$('#date').parentElement.insertAdjacentHTML('afterend','<label>Prediction result<select id="predictionFilter"><option value="all">All predictions</option><option value="settled">Settled</option><option value="won">Won</option><option value="lost">Lost</option><option value="pending">Pending</option><option value="not-recorded">Not recorded</option><option value="conflict">Under review</option><option value="unavailable">Unavailable</option></select></label>');
$('#predictionFilter').parentElement.insertAdjacentHTML('afterend',winChanceControl('boardWinBand',boardWinBand));
$('#boardWinBand').onchange=e=>{boardWinBand=e.target.value;render()};
document.addEventListener('change',e=>{if(e.target.id==='pickWinBand'){pickWinBand=e.target.value;renderTopPicks(topWinPicks(data.matches));$('#pickWinBand').focus()}});
$('#predictionFilter').onchange=()=>{predictionFilter=$('#predictionFilter').value;if(predictionFilter!=='all')status='finished';render()};
$('#clearFilters').onclick=()=>{boardWinBand='all';team='';query='';league='';date='';shortcut='all';status='all';predictionFilter='all';$('#search').value='';$('#league').value='';$('#team').value='';$('#date').value='';render()};
const performancePanel=document.createElement('section');
performancePanel.id='overviewPerformance';
performancePanel.innerHTML='<div class="sectionhead"><h2>Prediction performance</h2><label>Period <select id="performancePeriod"><option value="season" selected>This season</option><option value="allTime">All time</option><option value="currentWeek">This week</option><option value="monthly">This month</option><option value="yesterday">Yesterday</option><option value="today">Today</option></select></label></div><div id="performanceMetrics" class="performance-metrics" aria-live="polite"></div>';
const toppicksPanel=document.createElement('section');
toppicksPanel.id='topPicks';
toppicksPanel.setAttribute('aria-live','polite');
toppicksPanel.hidden=true;
$('#feature').after(toppicksPanel);
toppicksPanel.after(performancePanel);
let performanceData=null,performanceBusy=false,performanceUpdatedAt=null,performanceFailed=false;
function renderPerformance(){
 const period=$('#performancePeriod').value;
 const original=performanceData?.[period];
 const retro=performanceData?.retrospective?.[period];
 const keys=['won','lost','pending','overdue','excluded','conflicting'];
 const validBucket=b=>b&&keys.every(k=>Number.isSafeInteger(b[k]??0)&&(b[k]??0)>=0);
 const c=validBucket(original)&&(!retro||validBucket(retro))?Object.fromEntries(keys.map(k=>[k,(original[k]??0)+(retro?.[k]??0)])):null;
 const valid=c&&['won','lost','pending','excluded'].every(k=>Number.isSafeInteger(c[k])&&c[k]>=0);
 const settled=valid?c.won+c.lost:0;
 const rate=n=>settled?(100*n/settled).toFixed(1)+'%':'—';
 const metrics=[['Total predictions',valid?settled+c.pending+c.overdue:'—',''],['Settled predictions',valid?settled:'—',''],['Pending predictions',valid?c.pending:'—',''],['Overdue predictions',valid?(c.overdue||0):'—',''],['Won predictions',valid?c.won:'—','won'],['Lost predictions',valid?c.lost:'—','lost'],['Win rate',valid?rate(c.won):'—','won'],['Loss rate',valid?rate(c.lost):'—','lost']];
 $('#performanceMetrics').innerHTML=metrics.map(([label,value,kind])=>{const filter=({'Settled predictions':'settled','Won predictions':'won','Lost predictions':'lost'})[label];return filter?'<button type="button" class="performance-metric '+kind+'" data-history-filter="'+filter+'"><small>'+label+'</small><strong>'+value+'</strong></button>':'<div class="performance-metric '+kind+'"><small>'+label+'</small><strong>'+value+'</strong></div>';}).join('');

 document.getElementById('settlementRecovery')?.remove();
}
function updatePerformanceStatus(){
 let up=document.getElementById('performanceUpdated');
 if(!up){up=document.createElement('p');up.id='performanceUpdated';up.className='perf-updated';up.setAttribute('aria-live','polite');$('#performanceMetrics').after(up);}
 const at=performanceUpdatedAt?time(new Date(performanceUpdatedAt).toISOString()):null;
 up.textContent=performanceBusy?'Refreshing…':performanceFailed?(at?'Last updated '+at+' · refresh failed, retrying':'Refresh failed, retrying'):(at?'Updated '+at+' · refreshes every 30 seconds':'Loading…');
}
async function refreshPerformance(){
 if(performanceBusy||performancePanel.hidden||document.hidden)return;
 performanceBusy=true;updatePerformanceStatus();
 try{const r=await fetch('/performance-summary',{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Unavailable');const d=await r.json();if(!['today','yesterday','currentWeek','monthly','allTime'].every(p=>['won','lost','pending','excluded'].every(k=>Number.isSafeInteger(d?.[p]?.[k])&&d[p][k]>=0)))throw Error('Invalid summary');performanceData=d;performanceUpdatedAt=Date.now();performanceFailed=false;renderPerformance();}
 catch(error){performanceFailed=true;console.error('Touchline performance refresh failed',error);}
 finally{performanceBusy=false;updatePerformanceStatus();}
}
$('#performancePeriod').onchange=()=>{renderPerformance();render();};
function showPerformance(){performancePanel.hidden=!['','#overview'].includes(location.hash);if(!performancePanel.hidden)refreshPerformance();}
window.addEventListener('hashchange',showPerformance);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshPerformance()});
renderPerformance();showPerformance();setInterval(refreshPerformance,30000);
remember();render();refresh();
setInterval(()=>{if(!document.hidden&&(!$('#matchDetail').open||activeMatchKey)&&Date.now()>=nextRefresh&&!syncing)refresh();const note=$('#feed-note');if(note)note.textContent='Football fixtures · '+feedText()+' · '+(syncing?'Checking dashboard':'Next dashboard check '+Math.max(0,Math.ceil((nextRefresh-Date.now())/1000))+'s');document.querySelectorAll('[data-kickoff]').forEach(el=>{const ko=el.dataset.kickoff;if(!ko)return;const pill=el.querySelector('.countdown-pill');if(!pill)return;const cd=countdown(ko);if(cd){pill.textContent=cd;pill.classList.toggle('urgent',Date.parse(ko)-Date.now()<3600000);}else{pill.remove();}});updateHeroCountdown();},1000);

refreshAgents();setInterval(()=>{if(location.hash==='#agents'&&!document.hidden){updateAgentClock();if(Date.now()>=nextAgentPoll)refreshAgents()}},250);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshAgents()});

function competitionScorersHTML(scoring){if(!scoring?.rows?.length)return '<p class="match-note">Competition scoring leaderboard unavailable from provider.</p>';const esc=v=>escapeHTML(String(v));return '<p class="match-note">'+esc(scoring.scope)+' · Season: '+esc(scoring.season??'Unconfirmed')+'</p><table style="width:100%"><thead><tr><th>Player</th><th>Club</th><th>Goals</th></tr></thead><tbody>'+scoring.rows.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+esc(x.club)+'</td><td>'+esc(x.goals)+'</td></tr>').join('')+'</tbody></table>';}

function playerCareerHTML(rows){if(!Array.isArray(rows)||!rows.length)return '<p class="match-note">Verified previous clubs and season history unavailable from provider.</p>';const esc=v=>escapeHTML(String(v));return '<table style="width:100%"><thead><tr><th>Season</th><th>Club</th><th>Statistics</th></tr></thead><tbody>'+rows.map(x=>'<tr><td>'+esc(x.season)+'</td><td>'+esc(x.club)+'</td><td>'+esc(Object.entries(x.statistics||{}).map(([k,v])=>k+': '+v).join(' · ')||'Unavailable')+'</td></tr>').join('')+'</tbody></table>';}
document.addEventListener('click',e=>{
 const jump=e.target.closest('[data-next-matchday]');
 if(jump){date=jump.dataset.nextMatchday;shortcut='custom';status='upcoming';if(location.hash!=='#fixtures')location.hash='fixtures';else render();return;}
 const sub=e.target.closest('[data-subnav]');
 if(sub)document.getElementById(sub.dataset.subnav)?.scrollIntoView({behavior:'smooth',block:'start'});
});

// Fixture board: on phones the filters open from a single "Filters" button; on desktop they stay open.
(function(){
 const filters=document.querySelector('#fixturesPanel .filters');
 if(!filters||filters.closest('details'))return;
 const wrap=document.createElement('details');
 wrap.className='filters-wrap';
 wrap.open=!matchMedia('(max-width:640px)').matches;
 const summary=document.createElement('summary');
 summary.textContent='Filters';
 wrap.append(summary);
 filters.before(wrap);
 wrap.append(filters);
 matchMedia('(max-width:640px)').addEventListener('change',e=>{wrap.open=!e.matches;});
})();

// ===== Odds engine: model-implied odds, no bookmaker margin =====
function fairOdds(p){return Number.isFinite(p)&&p>0&&p<=1?1/p:null}
function oddsText(p){const o=fairOdds(p);return o?o.toFixed(2):'—'}
function oddsLine(m){
 if(!Array.isArray(m.probs)||m.probs.length!==3)return '';
 return '<div class="odds-line" aria-label="Model odds: home '+oddsText(m.probs[0])+', draw '+oddsText(m.probs[1])+', away '+oddsText(m.probs[2])+'"><span class="odds-cap">Model odds</span><span>H <b>'+oddsText(m.probs[0])+'</b></span><span>D <b>'+oddsText(m.probs[1])+'</b></span><span>A <b>'+oddsText(m.probs[2])+'</b></span></div>';
}

// ===== Predictions: simulated bets only (no real money) =====
function loadSims(){try{const v=JSON.parse(localStorage.getItem(simStorageKey)||'{"bets":[]}');return Array.isArray(v.bets)?v:{bets:[]}}catch(e){return {bets:[]}}}
function saveSims(v){try{localStorage.setItem(simStorageKey,JSON.stringify({bets:v.bets.slice(0,200)}))}catch(e){}}
function simBetId(){return 'SIM-'+Date.now().toString(36).toUpperCase()+'-'+Math.random().toString(36).slice(2,5).toUpperCase()}
function matchesForDay(day){return data.matches.filter(m=>dateKey(Date.parse(m.kickoff))===day&&matchStatus(m)==='upcoming')}
function outcomeOptions(m){
 if(!Array.isArray(m.probs)||m.probs.length!==3)return [];
 return [['home',m.home,m.probs[0]],['draw','Draw',m.probs[1]],['away',m.away,m.probs[2]]].filter(o=>Number.isFinite(o[2])&&o[2]>=0&&o[2]<=1);
}
function legFrom(m,outcome,label,p){return {key:keyOf(m),home:m.home,away:m.away,league:m.league,kickoff:m.kickoff,outcome,outcomeLabel:label,probability:p,result:'pending'}}
function automatedLegs(day,count){
 const best=new Map();
 for(const m of matchesForDay(day)){
  for(const [outcome,label,p] of outcomeOptions(m)){
   if(p<dailyPickMinimum)continue;
   const k=keyOf(m);if(!best.has(k)||p>best.get(k).p)best.set(k,{m,outcome,label,p});
  }
 }
 return [...best.values()].sort((a,b)=>b.p-a.p).slice(0,count).map(o=>legFrom(o.m,o.outcome,o.label,o.p));
}
function betStats(legs){return {probability:legs.reduce((a,l)=>a*l.probability,1),odds:legs.reduce((a,l)=>a*(fairOdds(l.probability)||0),1)}}
function settleSims(){
 const v=loadSims();let changed=false;
 for(const bet of v.bets){
  if(bet.status!=='pending')continue;
  for(const leg of bet.legs){
   if(leg.result!=='pending')continue;
   const m=data.matches.find(x=>keyOf(x)===leg.key);if(!m)continue;
   const st=matchStatus(m);
   if(['postponed','cancelled','suspended'].includes(st)){leg.result='void';changed=true;continue}
   if(st==='finished'&&Array.isArray(m.score)&&m.score.length===2&&m.score.every(Number.isInteger)){
    const [h,a]=m.score,actual=h>a?'home':h<a?'away':'draw';
    leg.actual=actual;leg.finalScore=h+'–'+a;leg.result=actual===leg.outcome?'won':'lost';changed=true;
   }
  }
  const results=bet.legs.map(l=>l.result);
  if(results.includes('lost')){bet.status='lost';bet.settledAt=Date.now();changed=true}
  else if(results.every(r=>r==='void')){bet.status='void';bet.settledAt=Date.now();changed=true}
  else if(results.every(r=>r!=='pending')){bet.status='won';bet.settledAt=Date.now();changed=true}
 }
 if(changed)saveSims(v);
}
function betNextKickoff(bet){const ks=bet.legs.filter(l=>l.result==='pending').map(l=>Date.parse(l.kickoff)).filter(Number.isFinite).sort((a,b)=>a-b);return ks[0]??null}
function statusWord(s){return {pending:'Pending',won:'Won',lost:'Lost',void:'Void'}[s]||s}
function legHTML(l){
 const res=l.result==='won'?'<span class="sim-res won">Won</span>':l.result==='lost'?'<span class="sim-res lost">Lost</span>':l.result==='void'?'<span class="sim-res void">Void</span>':'<span class="sim-res">Pending</span>';
 return '<li><span class="sim-leg-team">'+escapeHTML(l.outcome==='draw'?'Draw':l.outcomeLabel)+'</span><span class="sim-leg-match">'+escapeHTML(l.home)+' vs '+escapeHTML(l.away)+' · '+escapeHTML(day(l.kickoff))+' '+escapeHTML(time(l.kickoff))+'</span><span class="sim-leg-p">'+pickPct(l.probability)+' · '+oddsText(l.probability)+'</span>'+res+(l.finalScore?'<span class="sim-final">Final '+escapeHTML(l.finalScore)+'</span>':'')+'</li>';
}
function betCardHTML(bet){
 const next=betNextKickoff(bet);
 const cd=bet.status==='pending'&&next?'<span class="sim-cd" data-ts="'+next+'">'+escapeHTML(countdown(new Date(next).toISOString()))+'</span>':'<span class="sim-cd">'+(bet.settledAt?'Settled '+escapeHTML(day(bet.settledAt))+' '+escapeHTML(time(bet.settledAt)):'')+'</span>';
 return '<article class="sim-bet '+bet.status+'"><header><b class="sim-id">'+escapeHTML(bet.id)+'</b><span class="sim-status '+bet.status+'">'+escapeHTML(statusWord(bet.status))+'</span></header><p class="sim-meta">Placed '+escapeHTML(day(bet.placedAt))+' '+escapeHTML(time(bet.placedAt))+' · '+escapeHTML(bet.mode)+' · '+bet.legs.length+' match'+(bet.legs.length===1?'':'es')+'</p><ul class="sim-legs">'+bet.legs.map(legHTML).join('')+'</ul><footer><span>Win chance '+pickPct(bet.probability)+'</span><span>Odds '+(bet.odds?bet.odds.toFixed(2):'—')+'</span>'+cd+'</footer></article>';
}
function renderPredictions(){
 for(const id of ['siteHero','feature','topPicks','fixturesPanel','agentsPanel','teamProfile','overviewPerformance','newsPanel','rankPanel']){const el=document.getElementById(id);if(el)el.hidden=true;}
 $('#title').textContent='Predictions';
 document.querySelectorAll('nav a').forEach(a=>a.classList.toggle('on',a.hash==='#predictions'));
 let panel=$('#predictionsPanel');if(!panel){panel=document.createElement('section');panel.id='predictionsPanel';$('main').append(panel);}
 panel.hidden=false;
 settleSims();
 simDraft.date=simDraft.date||dateKey(Date.now());
 const day_=simDraft.date;
 const dayMatches=matchesForDay(day_);
 const legs=simDraft.mode==='automated'?automatedLegs(day_,simDraft.count):simDraft.legs;
 const stats=betStats(legs);
 const complete=legs.length===simDraft.count&&legs.length>0;
 const pickedKeys=new Map(simDraft.legs.map(l=>[l.key,l.outcome]));
 const matchRows=dayMatches.length?dayMatches.map(m=>{
  const k=keyOf(m);const opts=outcomeOptions(m);
  return '<div class="sim-match"><div class="sim-match-head"><span class="sim-league">'+escapeHTML(m.league||'')+' · '+escapeHTML(time(m.kickoff))+'</span><span class="sim-teams">'+escapeHTML(m.home)+' vs '+escapeHTML(m.away)+'</span></div>'+
   '<div class="sim-outcomes">'+opts.map(([o,label,p])=>{const ok=p>=dailyPickMinimum;const on=simDraft.mode==='manual'&&pickedKeys.get(k)===o;return '<button type="button" class="sim-outcome'+(on?' on':'')+'" data-sim-pick="'+escapeHTML(k)+'" data-outcome="'+o+'"'+(ok&&simDraft.mode==='manual'?'':' disabled')+' title="'+(ok?'':'Below 60% model win chance')+'"><span>'+escapeHTML(o==='draw'?'Draw':label)+'</span><b>'+pickPct(p)+'</b><small>'+oddsText(p)+'</small></button>'}).join('')+'</div></div>';
 }).join(''):'<p class="match-note">No upcoming matches on this day. Choose another date.</p>';
 const countOpts=[1,2,3,4,5,6,7,8].map(n=>'<option value="'+n+'"'+(n===simDraft.count?' selected':'')+'>'+n+'</option>').join('');
 const slip=legs.map(l=>'<li><span>'+escapeHTML(l.outcome==='draw'?'Draw':l.outcomeLabel)+' · '+escapeHTML(l.home)+' vs '+escapeHTML(l.away)+'</span><b>'+pickPct(l.probability)+'</b>'+(simDraft.mode==='manual'?'<button type="button" class="sim-remove" data-sim-remove="'+escapeHTML(l.key)+'" aria-label="Remove">×</button>':'')+'</li>').join('');
 panel.innerHTML=
  '<div class="sim-head"><span class="meta">Simulation only · no real money</span></div>'+
  '<p class="sim-note">Odds are model-implied (1 ÷ probability), with no bookmaker margin. Only outcomes with a model win chance of '+pct(dailyPickMinimum)+' or more can be picked.</p>'+
  '<div class="sim-controls"><label>Date<input type="date" data-sim-day value="'+escapeHTML(day_)+'"></label><label>Matches<select data-sim-count>'+countOpts+'</select></label><div class="sim-mode" role="group" aria-label="Selection mode"><button type="button" data-sim-mode="manual" aria-pressed="'+(simDraft.mode==='manual')+'">Manual</button><button type="button" data-sim-mode="automated" aria-pressed="'+(simDraft.mode==='automated')+'">Automated</button></div></div>'+
  '<section class="sim-slip" aria-live="polite"><div class="sim-slip-top"><b>'+legs.length+' of '+simDraft.count+' matches</b><span>Win chance '+(legs.length?pickPct(stats.probability):'—')+'</span><span>Odds '+(legs.length?stats.odds.toFixed(2):'—')+'</span></div>'+
  (slip?'<ul class="sim-slip-list">'+slip+'</ul>':'<p class="match-note">'+(simDraft.mode==='manual'?'Pick outcomes below until the slip has '+simDraft.count+' matches.':'No matches on this day reach '+pct(dailyPickMinimum)+' yet. Try another date or fewer matches.')+'</p>')+
  '<div class="sim-actions"><button type="button" class="primary" data-sim-place'+(complete?'':' disabled')+'>Place simulated bet</button><button type="button" class="analyse" data-sim-clear>Clear</button></div>'+
  (simDraft.message?'<p class="sim-message" role="status">'+escapeHTML(simDraft.message)+'</p>':'')+'</section>'+
  '<h3 class="sim-h">Matches on '+escapeHTML(day(Date.parse(day_+'T12:00:00+03:00')))+'</h3><div class="sim-matches">'+matchRows+'</div>'+
  '<h3 class="sim-h">Simulated bets</h3><div class="sim-history">'+(loadSims().bets.length?loadSims().bets.map(betCardHTML).join(''):'<p class="match-note">No simulated bets yet.</p>')+'</div>';
 if(!panel.dataset.wired){
  panel.dataset.wired='1';
  panel.addEventListener('change',e=>{
   if(e.target.matches('[data-sim-day]')){simDraft.date=e.target.value||dateKey(Date.now());simDraft.legs=[];simDraft.message='';renderPredictions();}
   if(e.target.matches('[data-sim-count]')){simDraft.count=Number(e.target.value)||3;simDraft.legs=simDraft.legs.slice(0,simDraft.count);simDraft.message='';renderPredictions();}
  });
  panel.addEventListener('click',e=>{
   const mode=e.target.closest('[data-sim-mode]');if(mode){simDraft.mode=mode.dataset.simMode;simDraft.legs=[];simDraft.message='';renderPredictions();return}
   const pick=e.target.closest('[data-sim-pick]');if(pick&&!pick.disabled){
    const key=pick.dataset.simPick,outcome=pick.dataset.outcome;
    const m=data.matches.find(x=>keyOf(x)===key);if(!m)return;
    const existing=simDraft.legs.find(l=>l.key===key);
    if(existing&&existing.outcome===outcome){simDraft.legs=simDraft.legs.filter(l=>l.key!==key)}
    else{
     const opt=outcomeOptions(m).find(o=>o[0]===outcome);
     if(!opt)return;
     simDraft.legs=simDraft.legs.filter(l=>l.key!==key);
     if(simDraft.legs.length>=simDraft.count){simDraft.message='Slip is full. Remove a match or raise the number of matches.';renderPredictions();return}
     simDraft.legs.push(legFrom(m,outcome,opt[1],opt[2]));
    }
    simDraft.message='';renderPredictions();return;
   }
   const remove=e.target.closest('[data-sim-remove]');if(remove){simDraft.legs=simDraft.legs.filter(l=>l.key!==remove.dataset.simRemove);renderPredictions();return}
   if(e.target.closest('[data-sim-clear]')){simDraft.legs=[];simDraft.message='';renderPredictions();return}
   if(e.target.closest('[data-sim-place]')){
    const day2=simDraft.date;
    const chosen=simDraft.mode==='automated'?automatedLegs(day2,simDraft.count):simDraft.legs.slice();
    if(chosen.length!==simDraft.count){simDraft.message='Add '+(simDraft.count-chosen.length)+' more match'+(simDraft.count-chosen.length===1?'':'es')+' first.';renderPredictions();return}
    const st=betStats(chosen);
    const bet={id:simBetId(),placedAt:Date.now(),mode:simDraft.mode,legs:chosen.map(l=>({...l,result:'pending'})),probability:st.probability,odds:st.odds,status:'pending'};
    const v=loadSims();v.bets.unshift(bet);saveSims(v);
    simDraft.legs=[];simDraft.message='Simulated bet '+bet.id+' placed. Results appear here when the matches finish.';
    renderPredictions();
   }
  });
  setInterval(()=>{if(location.hash!=='#predictions')return;document.querySelectorAll('[data-ts]').forEach(el=>{const t=Number(el.dataset.ts);el.textContent=countdown(new Date(t).toISOString())})},1000);
  setInterval(()=>{if(location.hash==='#predictions'&&!document.hidden&&!panel.contains(document.activeElement))renderPredictions()},30000);
 }
}
