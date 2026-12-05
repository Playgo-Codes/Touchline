// Cup competition identity bridge (UEFA/OpenFootball -> domestic pool keys).
//
// Purpose: the cross-competition backtest (training/backtest-cups.mjs) walks
// forward over domestic league results plus UEFA cup results published by
// OpenFootball. UEFA publishes club names in official legal form ("FC
// Internazionale Milano", "Eintracht Frankfurt") while the domestic pool
// (football-data.co.uk) uses its own short names ("Inter", "Ein Frankfurt"),
// and many UEFA clubs play outside the 11-league domestic pool entirely
// ("FK Bodø/Glimt", "Legia Warszawa").
//
// Resolution order (deterministic, never fabricates):
//   1. curated bridge alias into the domestic pool (only clubs verified to
//      play in a pool league; football-data spelling verified per club)
//   2. exact normalized pool key
//   3. unique word-boundary prefix/suffix match
//   4. unique legal-form-token-stripped match
//   5. canonical UEFA key: the club's own stable normalized key (ratings
//      accumulate from UEFA results alone for clubs outside the pool)
//
// Integrity: the bridge never merges two distinct clubs; every curated alias
// was checked against the football-data.co.uk team lists; clubs whose
// identity cannot be confirmed keep their own normalized key rather than
// being force-mapped. Used for backtests; production forecasts resolve
// identities through provider team IDs (team-identity.mjs).

import {teamKey} from './multi-league.mjs';

// UEFA official names -> football-data pool keys for pool-league clubs.
// Targets verified against football-data.co.uk season CSV team lists.
export const CUP_POOL_BRIDGE=Object.freeze(Object.fromEntries([
 // Premier League
 ['manchester united fc','manchester united'],['manchester city fc','manchester city'],
 ['tottenham hotspur fc','tottenham hotspur'],['newcastle united fc','newcastle united'],
 ['west ham united fc','west ham'],['wolverhampton wanderers fc','wolves'],
 // La Liga
 ['club atletico de madrid','atletico madrid'],['athletic club','athletic bilbao'],
 ['real sociedad de futbol','sociedad'],['deportivo alaves sdf','alaves'],
 // Bundesliga
 ['eintracht frankfurt','ein frankfurt'],['eintracht frankfurt ag','ein frankfurt'],
 ['1 fc heidenheim 1846','heidenheim'],['1 fc union berlin','union berlin'],
 ['sv werder bremen','werder bremen'],['sc freiburg ag','freiburg'],
 ['borussia vfl monchengladbach','m gladbach'],['borussia monchengladbach','m gladbach'],
 // Serie A
 ['fc internazionale milano','inter milan'],['lazio roma','lazio'],
 ['acf fiorentina','fiorentina'],
 // Ligue 1
 ['paris saint germain fc','paris sg'],['paris saint germain','paris sg'],
 ['olympique lyonnais','lyon'],['olympique de marseille','marseille'],['olympique marseille','marseille'],
 ['stade rennais fc','rennes'],['stade brestois 29','brest'],['stade brestois','brest'],
 ['stade de reims','reims'],['stade reims','reims'],['clermont foot 63','clermont'],['clermont foot','clermont'],
 // Belgian Pro League
 ['royale union saint gilloise','st gilloise'],['union saint gilloise','st gilloise'],
 ['royale union st gilloise','st gilloise'],['royal antwerp fc','antwerp'],
 ['rsc anderlecht','anderlecht'],['kaa gent','gent'],['kvc westerlo','westerlo'],
 // Scottish Premiership
 ['heart of midlothian','hearts'],
 // Turkish Super Lig (football-data spells the club "Buyuksehyr")
 ['istanbul basaksehir','buyuksehyr'],['basaksehir fk','buyuksehyr'],
 // Primeira Liga
 ['sporting braga','braga'],['sporting clube de braga','braga'],['vitoria guimaraes','guimaraes'],
 ['vitoria de guimaraes','guimaraes'],['sc braga','braga']
].map(([name,target])=>[teamKey(name),target]).filter(([key])=>key)));

// Canonical merges for clubs OUTSIDE the domestic pool. OpenFootball uses
// different legal-form variants of the same club across seasons; each entry
// maps every observed variant onto one canonical key so the strength book
// accumulates that club's UEFA-only evidence consistently.
export const UEFA_CANONICAL_ALIASES=Object.freeze(Object.fromEntries([
 ['gnk dinamo zagreb','dinamo zagreb'],
 ['fc red bull salzburg','rb salzburg'],
 ['fk shakhtar donetsk','shakhtar donetsk'],
 ['sk slavia praha','slavia praha'],
 ['sk slovan bratislava','slovan bratislava'],
 ['sk sturm graz','sturm graz'],
 ['pfc ludogorets razgrad','ludogorets razgrad'],
 ['fk crvena zvezda','crvena zvezda'],
 ['qarabag fk','qarabag'],['qarabag agdam fk','qarabag'],['fk qarabag','qarabag'],
 ['pae olympiakos sfp','olympiakos'],['olympiakos piraeus','olympiakos'],
 ['paok saloniki','paok'],
 ['ferencvarosi tc','ferencvaros'],
 ['bsc young boys','young boys'],
 ['fc basel 1893','basel'],
 ['fc zurich','zurich'],
 ['fc lugano','lugano'],
 ['servette fc','servette'],
 ['fc st gallen','st gallen'],
 ['molde fk','molde'],
 ['malmo ff','malmo'],
 ['fc midtjylland','midtjylland'],
 ['fc nordsjaelland','nordsjaelland'],
 ['silkeborg if','silkeborg'],
 ,
 ['legia warszawa','legia'],
 ,
 ,
 ,
 ['fk bod glimt','bodo glimt'],
 ['if elfsborg','elfsborg'],
 ['bk hacken','hacken'],
 ,
 ['aek larnaca fc','aek larnaca'],
 ['apoel nikosia','apoel nicosia'],
 ['omonia nikosia','omonia nicosia'],
 ['paphos fc','paphos'],
 ['aris limassol fc','aris limassol'],
 ,
 ['fk zalgiris','zalgiris'],
 ,
 ['fk mlada boleslav','mlada boleslav'],
 ['1 fc slovacko','slovacko'],
 ['fk cukaricki','cukaricki'],
 ['fk astana','astana'],
 ['fk kairat','kairat'],
 ['fk rfs','rfs'],
 ['tsc backa topola','backa topola'],
 ['kf ballkani','ballkani'],
 ['fc sheriff','sheriff tiraspol'],
 ['cs petrocub','petrocub'],
 ,
 ['maccabi tel aviv fc','maccabi tel aviv'],
 ['fc noah','noah'],
 ['pyunik fc','pyunik'],
 ,
 ['sk dnipro 1','dnipro 1'],
 ,
 ['fc vaduz','vaduz'],
 ['ki klaksvik','klaksvik'],
 ,
 ,
 ['larne fc','larne'],
 ,
 ['rapid wien','rapid vienna'],
 ,
 ['austria wien','austria vienna'],
 ,
 ['lask linz','lask'],
 ['fc luzern','luzern'],
 ['fc sion','sion'],
 ['grasshopper club zurich','grasshoppers'],
 ['fc winterthur','winterthur'],
 ['partizan','partizan belgrade'],
 ['fk partizan','partizan belgrade'],
 ,
 ,
 ['fc copenhagen','fc kobenhavn'],['fc k benhavn','fc kobenhavn'],['f c kobenhavn','fc kobenhavn'],
 ['olympique de marseille','marseille'],
 ['panathinaikos fc','panathinaikos'],
 ['aek athen','aek athens'],
 ['dinamo kiev','dynamo kyiv'],
 ['celtic fc','celtic'],
 ['rangers fc','rangers'],
 ['olympiacos fc','olympiakos'],
 ,
 ,
 ['ac sparta praha','sparta praha'],
 ,
 ['afc ajax','ajax'],
 ,
 ['fc bayern munchen','bayern munchen'],
 
].map(([name,target])=>[teamKey(name),target]).filter(([key])=>key)));

// Legal-form tokens safe to strip when matching into the domestic pool.
export const CLUB_TOKENS=Object.freeze(new Set(['fc','cf','ac','as','sc','afc','sk','fk','bk','jk','ss','ssc','acf','bc','aca','vfb','vfl','bv','bsc','tsv','sv','kv','kaa','kvc','ogc','losc','rc','cd','rcd','ud','sd','us','cp','clube','club','calcio','04','1','1899','1926','1907','1913']));

function stripTokens(name){
 const tokens=name.split(' ').filter(t=>!CLUB_TOKENS.has(t));
 const stripped=tokens.join(' ').trim();
 return stripped||name;
}

/**
 * Resolve a cup-competing club onto the pooled key space.
 * @param {string} name club name as published by the cup source
 * @param {Iterable<string>} poolKeys normalized domestic-pool team keys
 * @param {object} [options] identityAudit: collect mapping provenance
 * @returns {{key:string,method:string}|null} null only for an unusable name
 */
export function resolveCupIdentity(name,poolKeys,options={}){
 const key=teamKey(name);
 if(!key)return null;
 const keySet=poolKeys instanceof Set?poolKeys:new Set(poolKeys);
 // 1. Curated bridge into the domestic pool.
 const bridged=CUP_POOL_BRIDGE[key];
 if(bridged&&keySet.has(bridged))return {key:bridged,method:'curated-bridge'};
 // 2. Exact normalized pool key.
 if(keySet.has(key))return {key,method:'exact'};
 // 3. Unique word-boundary prefix/suffix match.
 const boundary=[...keySet].filter(pk=>pk===key||pk.startsWith(key+' ')||key.startsWith(pk+' ')||pk.endsWith(' '+key)||key.endsWith(' '+pk));
 if(boundary.length===1)return {key:boundary[0],method:'word-boundary'};
 // 4. Unique legal-form-token-stripped match.
 const stripped=stripTokens(key);
 if(stripped!==key){
  const strippedMatches=[...keySet].filter(pk=>pk===stripped||stripTokens(pk)===stripped);
  if(strippedMatches.length===1)return {key:strippedMatches[0],method:'token-stripped'};
 }
 // 5. Canonical UEFA key: the club itself (UEFA-only ratings).
 const canonical=UEFA_CANONICAL_ALIASES[key]??key;
 return {key:canonical,method:key===canonical?'self':'canonical-alias'};
}

/** Convenience: resolved key only. */
export function cupIdentityKey(name,poolKeys){
 const resolved=resolveCupIdentity(name,poolKeys);
 return resolved?resolved.key:null;
}
