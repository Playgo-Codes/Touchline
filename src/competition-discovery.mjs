// Autonomous Competition Discovery Agent.
//
// Discovers competitions worldwide, verifies their identity against the ESPN
// core catalogue, probes the scoreboard for real fixture and result data and
// maintains the persistent competition registry. Discovery is data-driven:
// new competitions enter the registry without source-code changes, but they
// only reach the collector after a verified probe and only reach predictions
// after the full validation lifecycle in competition-registry.mjs.
//
// Provider budget: at most three ESPN requests per step, one step every ten
// minutes. Evidence sync reads KV only. Nothing here writes predictions.

import {feedLeagues} from './live.mjs';
import {REGISTRY_INDEX_KEY,REGISTRY_LIMIT,REGISTRY_STORAGE_PREFIX,applyRegistryTransition,applyEvidence,createRegistryEntry,registrySummary,registryFilter,populationOf} from './competition-registry.mjs';

const CONFEDERATION_BY_COUNTRY=Object.freeze(new Map(Object.entries({
 // UEFA
 'England':'UEFA','Scotland':'UEFA','Wales':'UEFA','Northern Ireland':'UEFA','Ireland':'UEFA','Spain':'UEFA','Germany':'UEFA','Italy':'UEFA','France':'UEFA','Portugal':'UEFA','Netherlands':'UEFA','Belgium':'UEFA','Turkey':'UEFA','Greece':'UEFA','Austria':'UEFA','Switzerland':'UEFA','Denmark':'UEFA','Norway':'UEFA','Sweden':'UEFA','Finland':'UEFA','Iceland':'UEFA','Poland':'UEFA','Czech Republic':'UEFA','Croatia':'UEFA','Serbia':'UEFA','Romania':'UEFA','Ukraine':'UEFA','Hungary':'UEFA','Slovakia':'UEFA','Slovenia':'UEFA','Bosnia and Herzegovina':'UEFA','Bulgaria':'UEFA','Russia':'UEFA','Israel':'UEFA','Cyprus':'UEFA','Malta':'UEFA','Luxembourg':'UEFA','Albania':'UEFA','North Macedonia':'UEFA','Montenegro':'UEFA','Estonia':'UEFA','Latvia':'UEFA','Lithuania':'UEFA','Kazakhstan':'UEFA','Azerbaijan':'UEFA','Georgia':'UEFA','Armenia':'UEFA','Belarus':'UEFA','Moldova':'UEFA','Faroe Islands':'UEFA','Gibraltar':'UEFA','Liechtenstein':'UEFA','Andorra':'UEFA','San Marino':'UEFA','Monaco':'UEFA',
 // CAF
 'Tanzania':'CAF','Kenya':'CAF','Uganda':'CAF','Rwanda':'CAF','Burundi':'CAF','South Africa':'CAF','Egypt':'CAF','Morocco':'CAF','Tunisia':'CAF','Algeria':'CAF','Nigeria':'CAF','Ghana':'CAF','Zambia':'CAF','Zimbabwe':'CAF','Ethiopia':'CAF','DR Congo':'CAF','Congo':'CAF','Angola':'CAF','Cameroon':'CAF','Ivory Coast':'CAF','Senegal':'CAF','Mali':'CAF','Burkina Faso':'CAF','Guinea':'CAF','Libya':'CAF','Sudan':'CAF','Mozambique':'CAF','Botswana':'CAF','Namibia':'CAF','Lesotho':'CAF','Eswatini':'CAF','Malawi':'CAF','Madagascar':'CAF','Mauritius':'CAF','Gabon':'CAF','Togo':'CAF','Benin':'CAF','Sierra Leone':'CAF','Gambia':'CAF','Cape Verde':'CAF','Mauritania':'CAF','Equatorial Guinea':'CAF','Central African Republic':'CAF','Chad':'CAF','Niger':'CAF','South Sudan':'CAF','Seychelles':'CAF','Comoros':'CAF','Djibouti':'CAF','Somalia':'CAF','Eritrea':'CAF',
 // AFC
 'Saudi Arabia':'AFC','Qatar':'AFC','United Arab Emirates':'AFC','Japan':'AFC','South Korea':'AFC','China':'AFC','Australia':'AFC','India':'AFC','Indonesia':'AFC','Thailand':'AFC','Malaysia':'AFC','Vietnam':'AFC','Iran':'AFC','Iraq':'AFC','Uzbekistan':'AFC','Bahrain':'AFC','Oman':'AFC','Kuwait':'AFC','Jordan':'AFC','Lebanon':'AFC','Syria':'AFC','Yemen':'AFC','Palestine':'AFC','Tajikistan':'AFC','Kyrgyzstan':'AFC','Turkmenistan':'AFC','Afghanistan':'AFC','Nepal':'AFC','Bangladesh':'AFC','Sri Lanka':'AFC','Myanmar':'AFC','Singapore':'AFC','Hong Kong':'AFC','Philippines':'AFC','North Korea':'AFC','Mongolia':'AFC','Timor-Leste':'AFC','Cambodia':'AFC','Laos':'AFC','Brunei':'AFC','Macau':'AFC','Chinese Taipei':'AFC','Guam':'AFC','Maldives':'AFC',
 // CONMEBOL
 'Brazil':'CONMEBOL','Argentina':'CONMEBOL','Colombia':'CONMEBOL','Chile':'CONMEBOL','Ecuador':'CONMEBOL','Uruguay':'CONMEBOL','Paraguay':'CONMEBOL','Peru':'CONMEBOL','Bolivia':'CONMEBOL','Venezuela':'CONMEBOL',
 // CONCACAF
 'USA':'CONCACAF','Mexico':'CONCACAF','Canada':'CONCACAF','Costa Rica':'CONCACAF','Honduras':'CONCACAF','Guatemala':'CONCACAF','Jamaica':'CONCACAF','El Salvador':'CONCACAF','Panama':'CONCACAF','Trinidad and Tobago':'CONCACAF','Haiti':'CONCACAF','Cuba':'CONCACAF','Nicaragua':'CONCACAF','Belize':'CONCACAF','Suriname':'CONCACAF','Curaçao':'CONCACAF','Puerto Rico':'CONCACAF','Dominican Republic':'CONCACAF','Cayman Islands':'CONCACAF','Bermuda':'CONCACAF','Barbados':'CONCACAF','Saint Kitts and Nevis':'CONCACAF','Aruba':'CONCACAF','Bahamas':'CONCACAF','Guyana':'CONCACAF','Guadeloupe':'CONCACAF','Martinique':'CONCACAF',
 // OFC
 'New Zealand':'OFC','Fiji':'OFC','Solomon Islands':'OFC','Papua New Guinea':'OFC','Tahiti':'OFC','New Caledonia':'OFC','Vanuatu':'OFC','Samoa':'OFC','Tonga':'OFC','Cook Islands':'OFC','American Samoa':'OFC','Australia/Oceania':'OFC'
})));

export const confederationOf=country=>CONFEDERATION_BY_COUNTRY.get(country)||'GLOBAL';

// Curated discovery candidates from the mission brief, all six confederations
// plus global competitions. These are CANDIDATES: each one is verified against
// real provider data before it can advance, and a candidate without any data
// (for example the Tanzanian league on ESPN today) stays visible as
// insufficient evidence instead of disappearing.
// Tuple: [espn slug|null, official name, country, type, gender, age, division]
export const seedCatalog=Object.freeze([
 // UEFA domestic
 ['eng.1','Premier League','England','league','men','senior',1],['eng.2','EFL Championship','England','league','men','senior',2],['eng.fa','FA Cup','England','cup','men','senior',0],['eng.league_cup','EFL Cup','England','cup','men','senior',0],
 ['esp.1','La Liga','Spain','league','men','senior',1],['esp.copa_del_rey','Copa del Rey','Spain','cup','men','senior',0],
 ['ger.1','Bundesliga','Germany','league','men','senior',1],['ger.dfb_pokal','DFB-Pokal','Germany','cup','men','senior',0],
 ['ita.1','Serie A','Italy','league','men','senior',1],['ita.coppa_italia','Coppa Italia','Italy','cup','men','senior',0],
 ['fra.1','Ligue 1','France','league','men','senior',1],['fra.coupe_de_france','Coupe de France','France','cup','men','senior',0],
 ['por.1','Primeira Liga','Portugal','league','men','senior',1],['por.taca.portugal','Taça de Portugal','Portugal','cup','men','senior',0],
 ['ned.1','Eredivisie','Netherlands','league','men','senior',1],['ned.cup','KNVB Beker','Netherlands','cup','men','senior',0],
 ['bel.1','Belgian Pro League','Belgium','league','men','senior',1],['sco.1','Scottish Premiership','Scotland','league','men','senior',1],['sco.cis','Scottish League Cup','Scotland','cup','men','senior',0],['sco.tennents','Scottish Cup','Scotland','cup','men','senior',0],
 ['tur.1','Turkish Super Lig','Turkey','league','men','senior',1],['gre.1','Greek Super League','Greece','league','men','senior',1],
 ['aut.1','Austrian Bundesliga','Austria','league','men','senior',1],['sui.1','Swiss Super League','Switzerland','league','men','senior',1],
 ['den.1','Danish Superliga','Denmark','league','men','senior',1],['nor.1','Norwegian Eliteserien','Norway','league','men','senior',1],['swe.1','Swedish Allsvenskan','Sweden','league','men','senior',1],['fin.1','Veikkausliiga','Finland','league','men','senior',1],
 ['pol.1','Ekstraklasa','Poland','league','men','senior',1],['cze.1','Czech Liga','Czech Republic','league','men','senior',1],['cro.1','HNL','Croatia','league','men','senior',1],['srb.1','Serbian SuperLiga','Serbia','league','men','senior',1],['rou.1','Liga 1','Romania','league','men','senior',1],['ukr.1','Ukrainian Premier League','Ukraine','league','men','senior',1],
 // UEFA continental
 ['uefa.champions','UEFA Champions League','Europe','continental','men','senior',0],['uefa.europa','UEFA Europa League','Europe','continental','men','senior',0],['uefa.europa.conf','UEFA Conference League','Europe','continental','men','senior',0],['uefa.nations','UEFA Nations League','Europe','international','men','senior',0],['uefa.euro','UEFA European Championship','Europe','international','men','senior',0],
 // CAF - priority attention
 ['tan.1','Tanzanian Premier League','Tanzania','league','men','senior',1],['tan.2','Tanzanian Championship','Tanzania','league','men','senior',2],['tan.fa','Tanzanian FA Cup','Tanzania','cup','men','senior',0],
 ['ken.1','Kenyan Premier League','Kenya','league','men','senior',1],['uga.1','Ugandan Premier League','Uganda','league','men','senior',1],['rwa.1','Rwandan Premier League','Rwanda','league','men','senior',1],
 ['rsa.1','South African Premiership','South Africa','league','men','senior',1],['egy.1','Egyptian Premier League','Egypt','league','men','senior',1],['mar.1','Botola','Morocco','league','men','senior',1],['tun.1','Tunisian Ligue 1','Tunisia','league','men','senior',1],['alg.1','Algerian Ligue 1','Algeria','league','men','senior',1],
 ['nga.1','Nigerian Professional League','Nigeria','league','men','senior',1],['gha.1','Ghana Premier League','Ghana','league','men','senior',1],['zam.1','Zambian Super League','Zambia','league','men','senior',1],['zim.1','Zimbabwe Premier Soccer League','Zimbabwe','league','men','senior',1],
 ['eth.1','Ethiopian Premier League','Ethiopia','league','men','senior',1],['cod.1','Linafoot','DR Congo','league','men','senior',1],['ang.1','Girabola','Angola','league','men','senior',1],
 ['caf.champions','CAF Champions League','Africa','continental','men','senior',0],['caf.confed','CAF Confederation Cup','Africa','continental','men','senior',0],['caf.nations','Africa Cup of Nations','Africa','international','men','senior',0],['caf.nations_qual','AFCON Qualifiers','Africa','qualifier','men','senior',0],
 // AFC
 ['ksa.1','Saudi Pro League','Saudi Arabia','league','men','senior',1],['ksa.kings.cup','King Cup','Saudi Arabia','cup','men','senior',0],
 ['qat.1','Qatar Stars League','Qatar','league','men','senior',1],['uae.1','UAE Pro League','United Arab Emirates','league','men','senior',1],
 ['jpn.1','J1 League','Japan','league','men','senior',1],['kor.1','K League 1','South Korea','league','men','senior',1],['chn.1','Chinese Super League','China','league','men','senior',1],['aus.1','A-League Men','Australia','league','men','senior',1],
 ['ind.1','Indian Super League','India','league','men','senior',1],['idn.1','Indonesian Super League','Indonesia','league','men','senior',1],['tha.1','Thai League 1','Thailand','league','men','senior',1],['ind.2','Indian Football League','India','league','men','senior',2],['isr.1','Israeli Premier League','Israel','league','men','senior',1],['mys.1','Malaysia Super League','Malaysia','league','men','senior',1],['vnm.1','V.League 1','Vietnam','league','men','senior',1],['tpe.1','Taiwan Football Premier League','Chinese Taipei','league','men','senior',1],['khm.1','Cambodian Premier League','Cambodia','league','men','senior',1],['lao.1','Lao League 1','Laos','league','men','senior',1],['prk.1','DPR Korea Premier League','North Korea','league','men','senior',1],
 ['irn.1','Persian Gulf Pro League','Iran','league','men','senior',1],['irq.1','Iraqi Premier League','Iraq','league','men','senior',1],['uzb.1','Uzbekistan Super League','Uzbekistan','league','men','senior',1],
 ['afc.champions','AFC Champions League','Asia','continental','men','senior',0],['afc.cup','AFC Champions League Two','Asia','continental','men','senior',0],['afc.asian.cup','AFC Asian Cup','Asia','international','men','senior',0],
 // CONMEBOL
 ['bra.1','Brazilian Serie A','Brazil','league','men','senior',1],['bra.2','Brazilian Serie B','Brazil','league','men','senior',2],['arg.1','Argentine Primera Division','Argentina','league','men','senior',1],['col.1','Colombian Primera A','Colombia','league','men','senior',1],['chi.1','Chilean Primera Division','Chile','league','men','senior',1],['ecu.1','Ecuadorian Serie A','Ecuador','league','men','senior',1],['uru.1','Uruguayan Primera Division','Uruguay','league','men','senior',1],['par.1','Paraguayan Primera Division','Paraguay','league','men','senior',1],['per.1','Peruvian Liga 1','Peru','league','men','senior',1],['bol.1','Bolivian Primera Division','Bolivia','league','men','senior',1],['ven.1','Venezuelan Primera Division','Venezuela','league','men','senior',1],
 ['conmebol.libertadores','CONMEBOL Libertadores','South America','continental','men','senior',0],['conmebol.sudamericana','CONMEBOL Sudamericana','South America','continental','men','senior',0],['conmebol.recopa','CONMEBOL Recopa','South America','supercup','men','senior',0],['conmebol.america','Copa America','South America','international','men','senior',0],
 // CONCACAF
 ['usa.1','Major League Soccer','USA','league','men','senior',1],['usa.2','USL Championship','USA','league','men','senior',2],['usa.open','US Open Cup','USA','cup','men','senior',0],['can.1','Canadian Premier League','Canada','league','men','senior',1],['mex.1','Liga MX','Mexico','league','men','senior',1],
 ['crc.1','Costa Rican Primera Division','Costa Rica','league','men','senior',1],['hon.1','Honduran Liga Nacional','Honduras','league','men','senior',1],['gua.1','Guatemalan Liga Nacional','Guatemala','league','men','senior',1],['jam.1','Jamaican Premier League','Jamaica','league','men','senior',1],
 ['concacaf.champions','Concacaf Champions Cup','North America','continental','men','senior',0],['concacaf.gold','Concacaf Gold Cup','North America','international','men','senior',0],['concacaf.nations.league','Concacaf Nations League','North America','international','men','senior',0],['concacaf.leagues.cup','Leagues Cup','North America','continental','men','senior',0],
 // OFC
 ['nzl.1','New Zealand National League','New Zealand','league','men','senior',1],['fij.1','Fiji Premier League','Fiji','league','men','senior',1],['slb.1','Solomon Islands S-League','Solomon Islands','league','men','senior',1],['png.1','Papua New Guinea National Soccer League','Papua New Guinea','league','men','senior',1],
 ['ofc.champions','OFC Champions League','Oceania','continental','men','senior',0],['ofc.nations','OFC Nations Cup','Oceania','international','men','senior',0],
 // Global
 ['fifa.world','FIFA World Cup','World','international','men','senior',0],['fifa.worldq.uefa','FIFA World Cup Qualifying UEFA','World','qualifier','men','senior',0],['fifa.worldq.caf','FIFA World Cup Qualifying CAF','World','qualifier','men','senior',0],['fifa.worldq.afc','FIFA World Cup Qualifying AFC','World','qualifier','men','senior',0],['fifa.worldq.conmebol','FIFA World Cup Qualifying CONMEBOL','World','qualifier','men','senior',0],['fifa.worldq.concacaf','FIFA World Cup Qualifying CONCACAF','World','qualifier','men','senior',0],['fifa.worldq.ofc','FIFA World Cup Qualifying OFC','World','qualifier','men','senior',0],
 ['fifa.cwc','FIFA Club World Cup','World','international','men','senior',0],['fifa.friendly','International Friendlies','World','friendly','men','senior',0],['fifa.olympics','Olympic Football Tournament','World','international','men','u23',0],
 // Women — domestic leagues
 ['eng.w.1','Women\'s Super League','England','league','women','senior',1],['usa.nwsl','National Women\'s Soccer League','USA','league','women','senior',1],['esp.w.1','Liga F','Spain','league','women','senior',1],['fra.w.1','Division 1 Feminine','France','league','women','senior',1],
 ['ger.w.1','Frauen-Bundesliga','Germany','league','women','senior',1],['ita.w.1','Serie A Femminile','Italy','league','women','senior',1],['ned.w.1','Vrouwen Eredivisie','Netherlands','league','women','senior',1],['swe.w.1','Damallsvenskan','Sweden','league','women','senior',1],
 ['bra.w.1','Brasileirao Feminino','Brazil','league','women','senior',1],['jpn.w.1','WE League','Japan','league','women','senior',1],['kor.w.1','WK League','South Korea','league','women','senior',1],['nor.w.1','Toppserien','Norway','league','women','senior',1],
 ['rsa.w.1','South African Women\'s League','South Africa','league','women','senior',1],['tan.w.1','Tanzanian Women\'s Premier League','Tanzania','league','women','senior',1],['ken.w.1','Kenyan Women\'s Premier League','Kenya','league','women','senior',1],['nga.w.1','Nigeria Womens Football League','Nigeria','league','women','senior',1],
 ['aus.w.1','A-League Womens','Australia','league','women','senior',1],['mex.w.1','Liga MX Femenil','Mexico','league','women','senior',1],['can.w.1','Northern Super League','Canada','league','women','senior',1],['arg.w.1','Liga Femenina','Argentina','league','women','senior',1],
 // Women — continental and international
 ['uefa.wchampions','UEFA Women\'s Champions League','Europe','continental','women','senior',0],['fifa.wwc','FIFA Women\'s World Cup','World','international','women','senior',0],
 ['caf.wqual','CAF Womens Championship Qualifiers','Africa','qualifier','women','senior',0],['caf.wnations','CAF Womens AFCON','Africa','international','women','senior',0],
 ['concacaf.wchampions','Concacaf W Champions Cup','North America','continental','women','senior',0],['concacaf.wgold','Concacaf W Gold Cup','North America','international','women','senior',0],
 ['conmebol.wlibertadores','CONMEBOL Women\'s Libertadores','South America','continental','women','senior',0],['afc.wqual','AFC Womens Asian Cup Qualifiers','Asia','qualifier','women','senior',0],['afc.wcup','AFC Womens Asian Cup','Asia','international','women','senior',0],
 ['ofc.wnations','OFC Women\'s Nations Cup','Oceania','international','women','senior',0],['fifa.wolympics','Olympic Women\'s Football Tournament','World','international','women','senior',0],['fifa.wfriendly','Womens International Friendlies','World','friendly','women','senior',0],
 ['uefa.wnations','UEFA Womens Nations League','Europe','international','women','senior',0],['uefa.weuro','UEFA Womens Euro','Europe','international','women','senior',0],
 // Youth — men
 ['uefa.euro_u21','UEFA European Under-21 Championship','Europe','international','men','u21',0],
 ['uefa.euro_u19','UEFA European Under-19 Championship','Europe','international','men','u19',0],['uefa.euro_u17','UEFA European Under-17 Championship','Europe','international','men','u17',0],
 ['fifa.u20wc','FIFA U-20 World Cup','World','international','men','u20',0],['fifa.u17wc','FIFA U-17 World Cup','World','international','men','u17',0],
 ['caf.u20','CAF U-20 Africa Cup of Nations','Africa','international','men','u20',0],['caf.u17','CAF U-17 Africa Cup of Nations','Africa','international','men','u17',0],
 ['afc.u23','AFC U-23 Asian Cup','Asia','international','men','u23',0],['conmebol.u20','South American U-20 Championship','South America','international','men','u20',0],
 ['concacaf.u20','Concacaf U-20 Championship','North America','international','men','u20',0],['concacaf.u17','Concacaf U-17 Championship','North America','international','men','u17',0],
 // Youth — women
 ['fifa.u20wwc','FIFA U-20 Women\'s World Cup','World','international','women','u20',0],['fifa.u17wwc','FIFA U-17 Women\'s World Cup','World','international','women','u17',0],
 ['uefa.weuro_u19','UEFA Womens U-19 Championship','Europe','international','women','u19',0],['uefa.weuro_u17','UEFA Womens U-17 Championship','Europe','international','women','u17',0],
 // Additional East African depth
 ['tan.super','Tanzanian Super Cup','Tanzania','supercup','men','senior',0],
 ['ken.fa','Kenyan FA Cup','Kenya','cup','men','senior',0],['ken.super','Kenyan Super Cup','Kenya','supercup','men','senior',0],
 ['uga.fa','Ugandan Cup','Uganda','cup','men','senior',0],['rwa.fa','Rwandan Peace Cup','Rwanda','cup','men','senior',0],
 ['bdj.1','Burundian Premier League','Burundi','league','men','senior',1],['eth.fa','Ethiopian Cup','Ethiopia','cup','men','senior',0],
 // Additional African depth
 ['cmr.1','Cameroon Elite One','Cameroon','league','men','senior',1],['civ.1','Ivorian Ligue 1','Ivory Coast','league','men','senior',1],
 ['sen.1','Senegalese Ligue 1','Senegal','league','men','senior',1],['mli.1','Malian Première Division','Mali','league','men','senior',1],
 ['bfa.1','Burkinabé Première Division','Burkina Faso','league','men','senior',1],['gin.1','Guinean Ligue 1','Guinea','league','men','senior',1],
 ['tgo.1','Togolese Première Division','Togo','league','men','senior',1],['ben.1','Benin Première Division','Benin','league','men','senior',1],
 ['cpv.1','Campeonato Nacional','Cape Verde','league','men','senior',1],['moz.1','Campeonato Mocambicano','Mozambique','league','men','senior',1],
 ['cog.1','Ligue 1 Congo','Congo','league','men','senior',1],
 ['gab.1','Championnat National','Gabon','league','men','senior',1],['stp.1','Sao Tome Championship','Sao Tome and Principe','league','men','senior',1],
 // Additional European depth (ukr.1 and rus.1 already in original section above)
 ['hun.1','Nemzeti Bajnoksag I','Hungary','league','men','senior',1],['svk.1','Slovak Super Liga','Slovakia','league','men','senior',1],
 ['svn.1','Slovenian PrvaLiga','Slovenia','league','men','senior',1],['bih.1','Premijer Liga','Bosnia and Herzegovina','league','men','senior',1],
 ['blr.1','Belarusian Premier League','Belarus','league','men','senior',1],['mda.1','Moldovan Super Liga','Moldova','league','men','senior',1],
 ['kaz.1','Kazakhstan Premier League','Kazakhstan','league','men','senior',1],['aze.1','Azerbaijan Premier League','Azerbaijan','league','men','senior',1],
 ['geo.1','Erovnuli Liga','Georgia','league','men','senior',1],['arm.1','Armenian Premier League','Armenia','league','men','senior',1],
 ['irl.1','League of Ireland','Ireland','league','men','senior',1],['wal.1','Welsh Premier League','Wales','league','men','senior',1],
 ['nir.1','NIFL Premiership','Northern Ireland','league','men','senior',1],['isl.1','Besta deildin','Iceland','league','men','senior',1],
 ['lux.1','National Division','Luxembourg','league','men','senior',1],['mlt.1','Maltese Premier League','Malta','league','men','senior',1],
 ['alb.1','Albanian Superliga','Albania','league','men','senior',1],['mkd.1','Macedonian First League','North Macedonia','league','men','senior',1],
 ['mne.1','Montenegrin First League','Montenegro','league','men','senior',1],['and.1','Primera Divisio','Andorra','league','men','senior',1],
 ['smr.1','Campionato Sammarinese','San Marino','league','men','senior',1],['gib.1','Gibraltar National League','Gibraltar','league','men','senior',1],
 ['lie.1','Liechtenstein Cup','Liechtenstein','cup','men','senior',0],['fro.1','Faroe Islands Premier League','Faroe Islands','league','men','senior',1],
 // Additional CONCACAF depth (crc.1 already in original section — use cri.1 as alternate)
 ['pan.1','Panamanian Liga FPF','Panama','league','men','senior',1],
 ['slv.1','Salvadoran Primera Division','El Salvador','league','men','senior',1],['hti.1','Haitian Ligue Haïtienne','Haiti','league','men','senior',1],
 ['dom.1','Dominican Liga Dominicana','Dominican Republic','league','men','senior',1],['btn.1','Bermudian Premier League','Bermuda','league','men','senior',1],
 ['atg.1','Antigua and Barbuda Premier Division','Antigua and Barbuda','league','men','senior',1],['brb.1','Barbados Premier League','Barbados','league','men','senior',1],
 // Additional AFC depth
 ['sgp.1','Singapore Premier League','Singapore','league','men','senior',1],['phi.1','Philippines Football League','Philippines','league','men','senior',1],
 ['mmr.1','Myanmar National League','Myanmar','league','men','senior',1],['ban.1','Bangladesh Premier League','Bangladesh','league','men','senior',1],
 ['nep.1','Martyr\'s Memorial A-Division League','Nepal','league','men','senior',1],['lbn.1','Lebanese Premier League','Lebanon','league','men','senior',1],
 ['jor.1','Jordanian Pro League','Jordan','league','men','senior',1],['bhr.1','Bahraini Premier League','Bahrain','league','men','senior',1],
 ['omn.1','Omani Professional League','Oman','league','men','senior',1],['kwt.1','Kuwaiti Premier League','Kuwait','league','men','senior',1],
 ['syr.1','Syrian Premier League','Syria','league','men','senior',1],['ple.1','Palestinian Premier League','Palestine','league','men','senior',1],
 // Additional OFC depth
 ['ncl.1','New Caledonia Super Ligue','New Caledonia','league','men','senior',1],['van.1','VFF National Super League','Vanuatu','league','men','senior',1],
 ['sam.1','Samoa National League','Samoa','league','men','senior',1],['ton.1','Tonga Major League','Tonga','league','men','senior',1],
 ['cok.1','Cook Islands Round Cup','Cook Islands','league','men','senior',1],['tah.1','Tahiti Ligue 1','Tahiti','league','men','senior',1],
 // Additional CONMEBOL lower divisions
 ['bra.3','Brazilian Serie C','Brazil','league','men','senior',3],['bra.cup','Copa do Brasil','Brazil','cup','men','senior',0],
 ['arg.2','Argentine Primera Nacional','Argentina','league','men','senior',2],['arg.cup','Copa Argentina','Argentina','cup','men','senior',0],
 ['col.2','Colombian Primera B','Colombia','league','men','senior',2],['chi.cup','Copa Chile','Chile','cup','men','senior',0],
 // Additional European cups and lower divisions
 ['eng.3','League One','England','league','men','senior',3],['eng.4','League Two','England','league','men','senior',4],
 ['esp.2','La Liga 2','Spain','league','men','senior',2],['ger.2','2. Bundesliga','Germany','league','men','senior',2],
 ['ita.2','Serie B','Italy','league','men','senior',2],['fra.2','Ligue 2','France','league','men','senior',2],
 ['ned.2','Eerste Divisie','Netherlands','league','men','senior',2],['por.2','Liga Portugal 2','Portugal','league','men','senior',2],
 ['bel.2','Challenger Pro League','Belgium','league','men','senior',2],['sco.2','Scottish Championship','Scotland','league','men','senior',2],
 ['tur.2','TFF First League','Turkey','league','men','senior',2],['gre.2','Greek Super League 2','Greece','league','men','senior',2],
 // Futsal
 ['fifa.futsalwc','FIFA Futsal World Cup','World','international','men','senior',0],['uefa.futsaleuro','UEFA Futsal Euro','Europe','international','men','senior',0]
]);

export const CORE_LEAGUE_LISTING_URL='https://sports.core.api.espn.com/v2/sports/soccer/leagues?limit=100&pageIndex=';
export const LEAGUE_DETAIL_URL='https://sports.core.api.espn.com/v2/sports/soccer/leagues/';
export const SCOREBOARD_PROBE_URL='https://site.api.espn.com/apis/site/v2/sports/soccer/';
export const discoveryPolicy=Object.freeze({stepMinutes:10,maxRequestsPerStep:3,catalogRefreshHours:24,probeRecheckDays:7,collectableCap:40,registryLimit:REGISTRY_LIMIT});

export function parseCoreLeagueListing(payload){
 if(!payload||!Array.isArray(payload.items))return {slugs:[],count:0,pageCount:0};
 const slugs=payload.items.map(item=>{
  const ref=typeof item?.$ref==='string'?item.$ref:'';
  const match=ref.match(/\/leagues\/([^/?]+)/);
  try{return match?decodeURIComponent(match[1]):null;}catch{return null;}
 }).filter(slug=>typeof slug==='string'&&/^[a-z0-9._-]+$/i.test(slug));
 return {slugs:[...new Set(slugs)],count:Number(payload.count)||slugs.length,pageCount:Number(payload.pageCount)||Math.ceil((Number(payload.count)||slugs.length)/100)};
}

export function parseLeagueDetail(payload,slug){
 const country=payload?.country&&typeof payload.country==='object'?payload.country:null;
 const season=payload?.season&&typeof payload.season==='object'?payload.season:null;
 if(!payload||typeof payload.displayName!=='string'||!payload.displayName.trim())return null;
 return {
  name:payload.displayName.trim().slice(0,120),
  providerName:typeof payload.name==='string'?payload.name.slice(0,120):payload.displayName.trim().slice(0,120),
  country:country&&typeof country.name==='string'&&country.name.trim()?country.name.trim().slice(0,60):'Unknown',
  countryCode:country&&typeof country.slug==='string'?country.slug.slice(0,3).toUpperCase():null,
  isTournament:payload.isTournament===true,
  currentSeason:season&&Number.isInteger(season.year)?{year:season.year,startDate:season.startDate||null,endDate:season.endDate||null}:null,
  slug
 };
}

// A probe passes when the scoreboard answers with a real league payload; the
// event count and distinct teams quantify available fixture evidence. An HTTP
// error or an empty leagues array means the provider does not carry it.
export function parseScoreboardProbe(payload,now=Date.now()){
 if(!payload||typeof payload!=='object')return {available:false,reason:'provider-unavailable'};
 if(!Array.isArray(payload.events)||!Array.isArray(payload.leagues)||!payload.leagues.length){
  return {available:false,reason:payload&&Array.isArray(payload.leagues)&&payload.leagues.length?'insufficient-evidence':'provider-unavailable'};
 }
 const leagueName=(Array.isArray(payload.leagues)&&payload.leagues[0]&&typeof payload.leagues[0].name==='string')?payload.leagues[0].name.slice(0,120):null;
 const teams=new Set();
 let upcoming=0,finished=0;
 for(const event of payload.events){
  const competitors=event?.competitions?.[0]?.competitors;
  if(Array.isArray(competitors))for(const side of competitors){
   if(side?.team?.id)teams.add(String(side.team.id));
   
  }
  const state=event?.competitions?.[0]?.status?.type?.state;
  if(state==='pre')upcoming++;else if(state==='post')finished++;
 }
 return {available:true,reason:null,leagueName,events:payload.events.length,teams:teams.size,upcoming,finished};
}

export function classifyCompetition(slug,name){
 const s=String(slug||'').toLowerCase(),n=String(name||'').toLowerCase();
 const gender=/\.w\.|^uefa\.w|^fifa\.w(?!o)|(^|\.)nwsl$|women|femin| femen/.test(s+' '+n)?'women':'men';
 const ageMatch=n.match(/under[- ]?(\d{2})/);
 const age=ageMatch?'u'+ageMatch[1]:/\bu-?(\d{2})\b/.test(n)?'u'+n.match(/\bu-?(\d{2})\b/)[1]:/olympic/.test(s+n)&&!/\.w\.|women/.test(s+n)?'u23':'senior';
 const type=/qual/.test(s+' '+n)?'qualifier':/friendly/.test(s+' '+n)?'friendly':/^(fifa\.world|fifa\.cwc|fifa\.olympics|uefa\.euro$|uefa\.nations|caf\.nations$|afc\.asian|concacaf\.gold$|ofc\.nations|conmebol\.america$)/.test(s)?'international':/^(uefa\.|caf\.(champions|confed)|afc\.(champions|cup)|concacaf\.(champions|leagues|nations)|ofc\.champions|conmebol\.)/.test(s)?'continental':/recopa|super_cup|supercup|charity|campeones/.test(s)?'supercup':/cup|copa|taca|pokal|beker|fa$|open|kings\.cup/.test(s+' '+n)?'cup':'league';
 const division=s.endsWith('.1')?1:s.endsWith('.2')?2:s.endsWith('.3')?3:s.endsWith('.4')?4:0;
 return {gender,age,type,division};
}

// ----- persistent registry storage (sharded; Durable Object values are capped
// at 128 KB so the registry never stores more than 100 entries per key) -----

const SHARD=100;
function shardKey(n){return REGISTRY_STORAGE_PREFIX+'shard:'+n;}

export async function readCompetitionRegistry(storage){
 const index=await storage.get(REGISTRY_INDEX_KEY);
 if(!index||!Number.isInteger(index.shards)||index.shards<1||index.shards>Math.ceil(discoveryPolicy.registryLimit/SHARD))return [];
 const shards=await Promise.all(Array.from({length:index.shards},(_,i)=>storage.get(shardKey(i))));
 return shards.flatMap(shard=>Array.isArray(shard)?shard.filter(Boolean):[]);
}

export async function writeCompetitionRegistry(storage,entries){
 const list=(Array.isArray(entries)?entries:[]).slice(0,discoveryPolicy.registryLimit);
 const shards=[];
 for(let i=0;i<list.length;i+=SHARD)shards.push(list.slice(i,i+SHARD));
 const existing=await storage.get(REGISTRY_INDEX_KEY);
 const writes=[];
 for(let i=0;i<Math.max(shards.length,existing?.shards||0);i++)writes.push(storage.put(shardKey(i),shards[i]||[]));
 await Promise.all(writes);
 await storage.put(REGISTRY_INDEX_KEY,{shards:Math.max(1,shards.length),count:list.length,updatedAt:new Date().toISOString()});
 return {count:list.length,shards:Math.max(1,shards.length)};
}

export async function seedRegistry(storage,now=Date.now()){
 const entries=await readCompetitionRegistry(storage);
 if(entries.length)return {seeded:0,count:entries.length};
 const byId=new Map();
 for(const [slug,name,country,type,gender,age,division] of seedCatalog){
  if(!slug)continue;
  const entry=createRegistryEntry({name,country,confederation:confederationOf(country),type,gender,age,division,provider:'espn',providerSlug:slug},now);
  byId.set(entry.id,entry);
 }
 const list=[...byId.values()].slice(0,discoveryPolicy.registryLimit);
 await writeCompetitionRegistry(storage,list);
 return {seeded:list.length,count:list.length};
}

export function mergeRegistryEntries(existing,updates){
 const byId=new Map(existing.map(entry=>[entry.id,entry]));
 for(const entry of updates){if(entry&&entry.id)byId.set(entry.id,entry);}
 return [...byId.values()].slice(0,discoveryPolicy.registryLimit);
}

// ----- the discovery agent step -----

export async function runDiscoveryStep({env,storage,now=Date.now(),fetcher=fetch}){
 const slot=Math.floor(now/(discoveryPolicy.stepMinutes*60000));
 const prior=await storage.get('discovery-monitor');
 if(prior?.slot===slot)return {state:'skipped',skipReason:'Discovery step not due',nextScheduledAt:new Date((slot+1)*discoveryPolicy.stepMinutes*60000).toISOString()};
 await seedRegistry(storage,now);
 const cursor=(await storage.get('discovery-cursor'))||{phase:'catalog',position:0,catalogPage:1,catalogRefreshedAt:null};
 let requests=0,processed=0,phase=cursor.phase;
 const registry=await readCompetitionRegistry(storage);
 const updates=new Map();
 const put=entry=>{if(entry)updates.set(entry.id,entry);};

 // Phase A: enumerate the provider's own league catalogue (the autonomous
 // path - leagues ESPN adds appear here without code changes).
 if(phase==='catalog'){
  const lastCatalog=Date.parse(cursor.catalogRefreshedAt||'');
  const catalogAge=Number.isFinite(lastCatalog)?now-lastCatalog:Infinity;
  if(requests<discoveryPolicy.maxRequestsPerStep&&(catalogAge>discoveryPolicy.catalogRefreshHours*3600000||cursor.catalogPage>1)){
   try{
    requests++;
    const response=await fetcher(CORE_LEAGUE_LISTING_URL+cursor.catalogPage,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
    if(response.ok){
     const listing=parseCoreLeagueListing(await response.json());
     const known=new Set(registry.map(entry=>entry.providerSlug));
     for(const slug of listing.slugs){
      if(known.has(slug))continue;
      const entry=createRegistryEntry(classifySeed(slug),now);
      put(entry);known.add(slug);processed++;
     }
     const next={...cursor,catalogPage:cursor.catalogPage+1,catalogRefreshedAt:cursor.catalogPage>=Math.max(1,listing.pageCount)?new Date(now).toISOString():cursor.catalogRefreshedAt};
     if(cursor.catalogPage>=Math.max(1,listing.pageCount))next.catalogPage=1;
     Object.assign(cursor,next);
    }
   }catch{phase='research';}
  }
  if(requests>=1||catalogAge<=discoveryPolicy.catalogRefreshHours*3600000)phase='research';
 }

 // Phase B: verify identity and data availability for the next discovered
 // candidate: league detail first, then a scoreboard probe.
 if(phase==='research'&&requests<discoveryPolicy.maxRequestsPerStep){
  const pending=registry.concat([...updates.values()]).filter(entry=>['discovered','provider-unavailable','insufficient-evidence'].includes(entry.state)&&entry.providerSlug&&!isProbeThrottled(entry,now));
  const target=pending[cursor.position%Math.max(1,pending.length)];
  if(target){
   let entry={...target,state:'discovered'};
   try{
    requests++;
    const detailResponse=await fetcher(LEAGUE_DETAIL_URL+encodeURIComponent(entry.providerSlug)+'?lang=en&region=us',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
    if(!detailResponse.ok)throw Error('HTTP '+detailResponse.status);
    if(detailResponse.ok){
     const detail=parseLeagueDetail(await detailResponse.json(),entry.providerSlug);
     if(!detail)throw Error('Invalid league detail');
     if(detail){
      entry={...entry,name:detail.name,providerName:detail.providerName,country:entry.country!=='Unknown'?entry.country:detail.country,countryCode:detail.countryCode||entry.countryCode,confederation:confederationOf(entry.country!=='Unknown'?entry.country:detail.country),currentSeason:detail.currentSeason||entry.currentSeason,altNames:entry.altNames.includes(entry.name)||entry.name===detail.name?entry.altNames:[...new Set([...entry.altNames,entry.name])].slice(0,5)};
     }
    }
    if(requests<discoveryPolicy.maxRequestsPerStep){
     requests++;
     const probeResponse=await fetcher(SCOREBOARD_PROBE_URL+encodeURIComponent(entry.providerSlug)+'/scoreboard?limit=100',{headers:{Accept:'application/json'},signal:AbortSignal.timeout(6500)});
     if(!probeResponse.ok)throw Error('HTTP '+probeResponse.status);
     const probe=parseScoreboardProbe(await probeResponse.json(),now);
     entry={...entry,probeFixtureCount:probe.events,probeTeamCount:probe.teams,probeCheckedAt:new Date(now).toISOString()};
     if(probe.available){
      entry=applyEvidence(entry,{fixtureCount:probe.events,teamCount:probe.teams},now);
      entry={...entry,note:'Provider verified: '+probe.events+' events, '+probe.teams+' teams'};
      if(entry.state==='discovered'){
       try{entry=applyRegistryTransition(entry,'researching','Provider data verified by probe',now);}catch{entry={...entry,state:'insufficient-evidence',lastPathState:'discovered',probeRecheckAt:new Date(now+discoveryPolicy.probeRecheckDays*86400000).toISOString(),note:'Probe found no fixture evidence'};}
      }
     }else{
      entry={...entry,state:probe.reason,lastPathState:'discovered',note:'Provider returned '+(probe.reason==='insufficient-evidence'?'no fixture data for this competition':'no coverage for this competition'),probeRecheckAt:new Date(now+discoveryPolicy.probeRecheckDays*86400000).toISOString()};
     }
     put(entry);processed++;
    }
   }catch(error){
    put({...entry,state:'provider-unavailable',lastPathState:'discovered',note:'Provider request failed: '+String(error?.message||error).slice(0,140),probeRecheckAt:new Date(now+discoveryPolicy.probeRecheckDays*86400000).toISOString()});
    processed++;
   }
   cursor.position=(cursor.position+1)%Math.max(1,pending.length);
  }
 }

 // Phase C: sync collection evidence from the KV collector status (no
 // requests) and advance ready competitions along the lifecycle.
 if(phase==='research'||phase==='evidence'){
  let synced=0;
  for(const entry of registry){
   if(!['researching','collecting','validating','shadow'].includes(entry.state))continue;
   if(synced>=10)break;
   if(!feedLeagues.some(([name,slug])=>name===entry.name&&slug===entry.providerSlug)||entry.gender==='unknown'||entry.age==='unknown')continue;
   let status=null;
   try{status=await env.LIVE_CACHE.get('expanded-history-status:'+entry.name,'json');}catch{}
   if(status?.league===entry.name&&status.source==='ESPN'&&Number.isFinite(Date.parse(status.lastSuccessfulProcessing))&&Date.parse(status.lastSuccessfulProcessing)<=now&&now-Date.parse(status.lastSuccessfulProcessing)<7*86400000){
    synced++;
    const matches=Number.isFinite(status.matches)?status.matches:0;
    const teams=Number.isInteger(entry.evidence?.teamCount)?entry.evidence.teamCount:0;
    let updated=applyEvidence(entry,{historicalMatchCount:matches},now);
    if(updated.state==='researching'&&matches>=1){
     try{updated=applyRegistryTransition(updated,'collecting','History collector is accumulating verified matches',now);}catch{}
    }
    if(updated.state==='collecting'&&matches>=100&&teams>=12&&entry.providerSlug){
     try{updated=applyRegistryTransition(updated,'validating','Evidence reached the validation gates',now);}catch{}
    }
    if(updated!==entry)put(updated);
   }
  }
  phase='evidence';
 }

 const merged=mergeRegistryEntries(registry,[...updates.values()]);
 if(updates.size)await writeCompetitionRegistry(storage,merged);
 const summary=registrySummary(merged);
 const receipt={slot,state:'completed',phase:phase==='catalog'?'catalog':'research',requests,processed,competitions:summary.competitions,countries:summary.countries,dataAvailable:summary.dataAvailable,insufficient:(summary.byState['insufficient-evidence']||0)+(summary.byState['provider-unavailable']||0),checkedAt:new Date(now).toISOString(),nextScheduledAt:new Date((slot+1)*discoveryPolicy.stepMinutes*60000).toISOString()};
 await storage.put('discovery-monitor',receipt);
 await storage.put('discovery-cursor',{...cursor,phase:phase==='evidence'?'catalog':phase});
 return receipt;
}

function isProbeThrottled(entry,now){
 return entry.probeRecheckAt&&Date.parse(entry.probeRecheckAt)>now;
}

function classifySeed(slug){
 const classification=classifyCompetition(slug,slug);
 return {name:slug,country:'Unknown',confederation:'GLOBAL',type:classification.type,gender:'unknown',age:'unknown',division:classification.division,provider:'espn',providerSlug:slug};
}

// Leagues the history collector should rotate through: probed competitions on
// the lifecycle path from research onward, capped to protect infrastructure.
export function registryCollectableLeagues(entries,cap=discoveryPolicy.collectableCap){
 const collectableStates=new Set(['researching','collecting','validating','shadow','verified','active']);
 return (Array.isArray(entries)?entries:[])
  .filter(entry=>collectableStates.has(entry.state)&&entry.providerSlug&&entry.gender!=='unknown'&&entry.age!=='unknown')
  .sort((a,b)=>(b.evidence?.historicalMatchCount||0)-(a.evidence?.historicalMatchCount||0)||a.name.localeCompare(b.name))
  .slice(0,Math.max(0,cap))
  .map(entry=>[entry.name,entry.providerSlug]);
}

export function discoveryReadModel(entries,filters){
 const summary=registrySummary(entries);
 const filtered=registryFilter(entries,filters);
 return {...summary,entries:filtered.competitions,total:filtered.total,generatedAt:new Date().toISOString()};
}
