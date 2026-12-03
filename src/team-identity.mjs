import {cleanTeamName} from './team-name.mjs';

export const teamProviders=Object.freeze({espn:'espn',footballData:'football-data.co.uk'});

const providerAliasesByLeague={
 'Premier League':{
  espn:{'nottingham forest':"nott'm forest",'coventry city':'coventry','ipswich town':'ipswich','hull city':'hull'},
  'football-data.co.uk':{'nott m forest':"nott'm forest"}
 },
 'EFL Championship':{espn:{'coventry city':'coventry','hull city':'hull','ipswich town':'ipswich','west ham united':'west ham'}},
 'La Liga':{espn:{'athletic club':'athletic bilbao'}},
 'Bundesliga':{espn:{'1 fc union berlin':'union berlin','borussia monchengladbach':"m'gladbach",'eintracht frankfurt':'ein frankfurt','fc cologne':'fc koln','hamburg sv':'hamburg','sc paderborn 07':'paderborn','sv elversberg':'elversberg'}},
 'Ligue 1':{espn:{'le havre ac':'le havre','paris saint germain':'paris sg'}},
 'Eredivisie':{espn:{'ado den haag':'den haag','fc groningen':'groningen','fc twente':'twente','fortuna sittard':'for sittard','nec nijmegen':'nijmegen','pec zwolle':'zwolle','sc cambuur':'cambuur'}},
 'Primeira Liga':{espn:{'academico de viseu':'academico viseu','c d nacional':'nacional','vitoria de guimaraes':'guimaraes'}},
 'Scottish Premiership':{espn:{'heart of midlothian':'hearts'}},
 'Belgian Pro League':{espn:{'waasland beveren':'beveren','cercle brugge ksv':'cercle brugge','kaa gent':'gent','kv kortrijk':'kortrijk','kv mechelen':'mechelen','kvc westerlo':'westerlo','oh leuven':'oud heverlee leuven','racing genk':'genk','royal charleroi sc':'charleroi','sint truidense':'st truiden','standard liege':'standard','union st gilloise':'st gilloise','zulte waregem':'waregem'}},
 'Turkish Super Lig':{espn:{'corum fk':'corum','amed sfk':'amedspor','caykur rizespor':'rizespor','erzurum bb':'erzurumspor','gaziantep fk':'gaziantep','istanbul basaksehir':'buyuksehyr'}}
};

const providerTeamIdsByLeague={
 'Premier League':{espn:{'388':'coventry','373':'ipswich','306':'hull'}},
 'La Liga':{espn:{'90':'la coruna'}},
 'Belgian Pro League':{espn:{'13450':'beveren'}}
};

export function normalizeTeamIdentity(value){
 if(typeof value!=='string')return '';
 return cleanTeamName(value).normalize('NFKC').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
}

const commonAliases=Object.fromEntries(Object.entries({
 'rayo vallecano':'vallecano','real sociedad':'sociedad','real betis':'betis','celta vigo':'celta','deportivo la coruna':'la coruna','deportivo alaves':'alaves','racing santander':'santander','fortuna sittard':'fortuna sittard','queens park rangers':'qpr','west bromwich albion':'west brom','wolverhampton wanderers':'wolves','sheffield utd':'sheffield united','preston north end':'preston','stoke city':'stoke','swansea city':'swansea','norwich city':'norwich','derby county':'derby','blackburn rovers':'blackburn','birmingham city':'birmingham','cardiff city':'cardiff','bolton wanderers':'bolton','charlton athletic':'charlton','lincoln city':'lincoln','goztep':'goztepe','espanol':'espanyol','sp braga':'braga','sp lisbon':'sporting','us lecce':'lecce','atalanta bc':'atalanta','cagliari calcio':'cagliari','rcd espanyol de barcelona':'espanyol','sport lisboa e benfica':'benfica','casa pia ac':'casa pia','sporting clube de braga':'braga','sc braga':'braga','rcd espanyol':'espanyol','getafe cf':'getafe','besiktas jk':'besiktas','trabzonspor as':'trabzonspor','goztepe sk':'goztepe','galatasaray sk':'galatasaray','ac milan':'milan','fc famalicao':'famalicao','sporting cp':'sporting','sporting lisbon':'sporting','fc porto':'porto','internazionale':'inter milan','as roma':'roma','as monaco':'monaco','stade rennais':'rennes','aj auxerre':'auxerre','ajax amsterdam':'ajax','feyenoord rotterdam':'feyenoord','fc utrecht':'utrecht','az alkmaar':'az','sc freiburg':'freiburg','tsg hoffenheim':'hoffenheim','fc augsburg':'augsburg','bayer leverkusen':'leverkusen','borussia dortmund':'dortmund','rb leipzig':'leipzig','vfb stuttgart':'stuttgart','brighton hove albion':'brighton hove albion','man united':'manchester united','man utd':'manchester united','man city':'manchester city','tottenham':'tottenham hotspur','spurs':'tottenham hotspur','brighton':'brighton hove albion','brighton and hove albion':'brighton hove albion','afc bournemouth':'bournemouth','newcastle':'newcastle united','leeds':'leeds united','nott m forest':'nottingham forest','ath madrid':'atletico madrid','ath bilbao':'athletic bilbao','bayern munich':'bayern munchen','bayern':'bayern munchen','inter':'inter milan','psg':'paris saint germain'
}).map(([name,target])=>[normalizeTeamIdentity(name),normalizeTeamIdentity(target)]));

export function teamIdentityKey(name){
 const normalized=normalizeTeamIdentity(name);
 return commonAliases[normalized]||normalized;
}

function providerKey(provider){
 return typeof provider==='string'?provider.trim().toLowerCase():'';
}

export function canonicalTeamId(league,provider,name,providerTeamId=null){
 const normalizedLeague=normalizeTeamIdentity(league);
 const normalizedName=normalizeTeamIdentity(name);
 const providerName=providerKey(provider);
 if(!normalizedLeague||!normalizedName||![teamProviders.espn,teamProviders.footballData].includes(providerName))return null;
 const leagueAliases=Object.entries(providerAliasesByLeague).find(([key])=>normalizeTeamIdentity(key)===normalizedLeague)?.[1];
 const providerAliases=leagueAliases?.[providerName]||{};
 const teamId=providerTeamId===null||providerTeamId===undefined?'':String(providerTeamId);
 const providerIdAliases=Object.entries(providerTeamIdsByLeague).find(([key])=>normalizeTeamIdentity(key)===normalizedLeague)?.[1]?.[providerName]||{};
 const target=normalizeTeamIdentity(providerIdAliases[teamId]||providerAliases[normalizedName]||commonAliases[normalizedName]||normalizedName);
 return target?`${normalizedLeague.replace(/\s+/g,'-')}:${target.replace(/\s+/g,'-')}`:null;
}

export function resolveHistoricalTeam(league,provider,name,historicalNames,providerTeamId=null){
 const id=canonicalTeamId(league,provider,name,providerTeamId);
 if(!id||!Array.isArray(historicalNames))return {id,status:'unresolved',name:null,candidates:[]};
 const candidates=[...new Set(historicalNames.filter(value=>typeof value==='string'&&canonicalTeamId(league,teamProviders.footballData,value)===id))];
 const normalizedLeague=normalizeTeamIdentity(league);
 const leagueAliases=Object.entries(providerAliasesByLeague).find(([key])=>normalizeTeamIdentity(key)===normalizedLeague)?.[1];
 const normalizedName=normalizeTeamIdentity(name);
 const providerName=providerKey(provider);
 const providerIdAliases=Object.entries(providerTeamIdsByLeague).find(([key])=>normalizeTeamIdentity(key)===normalizedLeague)?.[1]?.[providerName]||{};
 const teamId=providerTeamId===null||providerTeamId===undefined?'':String(providerTeamId);
 const hasExplicitAlias=Object.hasOwn(leagueAliases?.[providerName]||{},normalizedName)||Object.hasOwn(commonAliases,normalizedName)||Object.hasOwn(providerIdAliases,teamId);
 return {id,status:candidates.length===1?'resolved':candidates.length>1?'ambiguous':hasExplicitAlias?'known-no-history':'unresolved',name:candidates.length===1?candidates[0]:null,candidates};
}
