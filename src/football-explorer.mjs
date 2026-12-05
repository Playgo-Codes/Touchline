// Global Football Explorer: a navigation/discovery layer over the existing
// competition registry (competition-history.mjs expandedHistory). It does NOT
// duplicate the registry — it adds a geographic + structural taxonomy
// (continent → confederation → country → competition) and the §1 filters so the
// UI can drill down and filter. If GLM Account 1 ships a dedicated registry API,
// the data source here can be swapped without changing the explorer contract.
//
// Pure + side-effect free. No fabrication: every competition maps to its real
// confederation/country/type. Filters the platform does not yet cover (women's,
// academy, semi-pro, grassroots) return empty with an explicit 'not yet covered'
// reason rather than invented entries.

// Confederation → continent (real geography).
const CONFED_CONTINENT=Object.freeze({
 UEFA:'Europe', AFC:'Asia', CAF:'Africa', CONCACAF:'North America', CONMEBOL:'South America', OFC:'Oceania', FIFA:'World',
});
export const CONFEDERATIONS=Object.freeze(Object.keys(CONFED_CONTINENT));

// Competition taxonomy tuples:
// [name, confederation, country, type, tier, gender, ageGroup, level]
// type: league | cup | club-international | international
// tier: top | lower | continental
// gender: men | women
// ageGroup: senior | u23 | u21 | u20 | u19 | u18 | u17 | academy | reserve
// level: professional | semi-professional | amateur | grassroots
// Country 'Continental' marks cross-border international competitions.
const TAX=Object.freeze([
 // ── Europe / UEFA — domestic top-tier leagues ──
 ['Premier League','UEFA','England','league','top','men','senior','professional'],
 ['La Liga','UEFA','Spain','league','top','men','senior','professional'],
 ['Bundesliga','UEFA','Germany','league','top','men','senior','professional'],
 ['Serie A','UEFA','Italy','league','top','men','senior','professional'],
 ['Ligue 1','UEFA','France','league','top','men','senior','professional'],
 ['Eredivisie','UEFA','Netherlands','league','top','men','senior','professional'],
 ['Primeira Liga','UEFA','Portugal','league','top','men','senior','professional'],
 ['Scottish Premiership','UEFA','Scotland','league','top','men','senior','professional'],
 ['Belgian Pro League','UEFA','Belgium','league','top','men','senior','professional'],
 ['Turkish Super Lig','UEFA','Turkey','league','top','men','senior','professional'],
 ['Greek Super League','UEFA','Greece','league','top','men','senior','professional'],
 ['Swiss Super League','UEFA','Switzerland','league','top','men','senior','professional'],
 ['Austrian Bundesliga','UEFA','Austria','league','top','men','senior','professional'],
 ['Polish Ekstraklasa','UEFA','Poland','league','top','men','senior','professional'],
 ['Danish Superliga','UEFA','Denmark','league','top','men','senior','professional'],
 ['Norwegian Eliteserien','UEFA','Norway','league','top','men','senior','professional'],
 ['Swedish Allsvenskan','UEFA','Sweden','league','top','men','senior','professional'],
 ['Czech First League','UEFA','Czechia','league','top','men','senior','professional'],
 ['Croatian HNL','UEFA','Croatia','league','top','men','senior','professional'],
 ['Ukrainian Premier League','UEFA','Ukraine','league','top','men','senior','professional'],
 ['Russian Premier League','UEFA','Russia','league','top','men','senior','professional'],
 // ── Europe / UEFA — lower division ──
 ['EFL Championship','UEFA','England','league','lower','men','senior','professional'],
 // ── Europe / UEFA — domestic cups ──
 ['FA Cup','UEFA','England','cup','top','men','senior','professional'],
 ['EFL Cup','UEFA','England','cup','top','men','senior','professional'],
 ['Copa del Rey','UEFA','Spain','cup','top','men','senior','professional'],
 ['Coppa Italia','UEFA','Italy','cup','top','men','senior','professional'],
 ['DFB Pokal','UEFA','Germany','cup','top','men','senior','professional'],
 ['Coupe de France','UEFA','France','cup','top','men','senior','professional'],
 ['KNVB Beker','UEFA','Netherlands','cup','top','men','senior','professional'],
 ['Taca de Portugal','UEFA','Portugal','cup','top','men','senior','professional'],
 ['Turkiye Kupasi','UEFA','Turkey','cup','top','men','senior','professional'],
 ['Scottish Cup','UEFA','Scotland','cup','top','men','senior','professional'],
 ['Belgian Cup','UEFA','Belgium','cup','top','men','senior','professional'],
 // ── Europe / UEFA — club international ──
 ['UEFA Champions League','UEFA','Continental','club-international','continental','men','senior','professional'],
 ['UEFA Europa League','UEFA','Continental','club-international','continental','men','senior','professional'],
 ['UEFA Conference League','UEFA','Continental','club-international','continental','men','senior','professional'],
 // ── Europe / UEFA — national-team international ──
 ['UEFA Nations League','UEFA','Continental','international','continental','men','senior','professional'],
 ['UEFA European Championship','UEFA','Continental','international','continental','men','senior','professional'],
 // ── Asia / AFC ──
 ['Saudi Pro League','AFC','Saudi Arabia','league','top','men','senior','professional'],
 ['Kings Cup','AFC','Saudi Arabia','cup','top','men','senior','professional'],
 ['J1 League','AFC','Japan','league','top','men','senior','professional'],
 ['K League 1','AFC','South Korea','league','top','men','senior','professional'],
 ['A-League','AFC','Australia','league','top','men','senior','professional'],
 ['AFC Asian Cup','AFC','Continental','international','continental','men','senior','professional'],
 // ── Africa / CAF ──
 ['Egyptian Premier League','CAF','Egypt','league','top','men','senior','professional'],
 ['South African PSL','CAF','South Africa','league','top','men','senior','professional'],
 ['CAF Champions League','CAF','Continental','club-international','continental','men','senior','professional'],
 ['CAF Confederation Cup','CAF','Continental','club-international','continental','men','senior','professional'],
 ['Africa Cup of Nations','CAF','Continental','international','continental','men','senior','professional'],
 // ── North America / CONCACAF ──
 ['MLS','CONCACAF','United States','league','top','men','senior','professional'],
 ['Liga MX','CONCACAF','Mexico','league','top','men','senior','professional'],
 // ── South America / CONMEBOL ──
 ['Argentine Liga Profesional','CONMEBOL','Argentina','league','top','men','senior','professional'],
 ['Brasileirao','CONMEBOL','Brazil','league','top','men','senior','professional'],
 ['Copa Libertadores','CONMEBOL','Continental','club-international','continental','men','senior','professional'],
 ['Copa Sudamericana','CONMEBOL','Continental','club-international','continental','men','senior','professional'],
 // ── World / FIFA ──
 ['FIFA World Cup','FIFA','Continental','international','continental','men','senior','professional'],
 ['FIFA U-17 World Cup','FIFA','Continental','international','continental','men','u17','professional'],
 ['FIFA U-20 World Cup','FIFA','Continental','international','continental','men','u20','professional'],
]);

// Materialized taxonomy objects.
export const COMPETITION_TAXONOMY=Object.freeze(
 TAX.map(([name,conf,country,type,tier,gender,ageGroup,level])=>({
  name,confederation:conf,continent:CONFED_CONTINENT[conf],country,type,tier,gender,ageGroup,level,
 }))
);

// Filter values exposed to the UI (mission §1).
export const FILTER_VALUES=Object.freeze({
 level:['professional','semi-professional','amateur','grassroots'],
 tier:['top','lower','continental'],
 type:['league','cup','club-international','international'],
 gender:['men','women'],
 ageGroup:['senior','u23','u21','u20','u19','u18','u17','academy','reserve'],
});

// Normalize a filter option string into the taxonomy field name.
const FIELD_BY_FILTER={level:'level',tier:'tier',type:'type',gender:'gender',ageGroup:'ageGroup',confederation:'confederation',continent:'continent',country:'country'};

// Apply the §1 filters to the taxonomy. Unknown filter values return an empty
// list (the platform does not fabricate competitions for unsupported filters).
export function filterCompetitions(filters={}){
 const f=filters||{};
 let list=COMPETITION_TAXONOMY;
 for(const key of Object.keys(FIELD_BY_FILTER)){
  const v=f[key];
  if(v!=null&&v!=='')list=list.filter(c=>c[FIELD_BY_FILTER[key]]===v);
 }
 return list;
}

// Build the continent → confederation → country → competition tree, scoped to
// the filtered set. Each leaf competition carries its taxonomy metadata.
export function explorerTree(filters={}){
 const list=filterCompetitions(filters);
 const tree={};
 for(const c of list){
  tree[c.continent]=tree[c.continent]||{};
  tree[c.continent][c.confederation]=tree[c.continent][c.confederation]||{};
  tree[c.continent][c.confederation][c.country]=tree[c.continent][c.confederation][c.country]||[];
  tree[c.continent][c.confederation][c.country].push({name:c.name,type:c.type,tier:c.tier,gender:c.gender,ageGroup:c.ageGroup,level:c.level});
 }
 return tree;
}

// Coverage summary for the coverage dashboard (mission §2). Separates discovered
// competitions (in the taxonomy) from operational/verified coverage, and lists
// the populations NOT yet covered with explicit reasons.
export function coverageSummary(){
 const list=COMPETITION_TAXONOMY;
 const countries=new Set(list.map(c=>c.country).filter(c=>c!=='Continental'));
 const byConfederation={},byType={},byGender={},byAgeGroup={};
 for(const c of list){
  byConfederation[c.confederation]=(byConfederation[c.confederation]||0)+1;
  byType[c.type]=(byType[c.type]||0)+1;
  byGender[c.gender]=(byGender[c.gender]||0)+1;
  byAgeGroup[c.ageGroup]=(byAgeGroup[c.ageGroup]||0)+1;
 }
 // Populations the platform does NOT yet cover (honest, not invented).
 const notCovered=[
  {population:"Women's senior competitions",reason:'No women\'s competitions registered in the taxonomy yet; women\'s filter returns empty.'},
  {population:'Academy and reserve competitions',reason:'No academy/reserve competitions registered yet.'},
  {population:'Semi-professional, amateur and grassroots competitions',reason:'Taxonomy covers professional competitions only.'},
  {population:'U23, U21, U19, U18 national-team competitions',reason:'Only U17 and U20 FIFA World Cups are registered.'},
  {population:'OFC (Oceania) competitions',reason:'No OFC competition registered in the taxonomy yet.'},
 ];
 return {
  competitionsRegistered:list.length,
  countriesCovered:[...countries].sort(),
  countriesCoveredCount:countries.size,
  byConfederation,byType,byGender,byAgeGroup,
  discovered:list.length,        // in taxonomy
  operational:'separate',        // operational/verified coverage comes from live feeds + prediction outputs (GLM Account 2)
  notCovered,
  note:'Discovered competitions (taxonomy) are separated from operational/verified coverage, which comes from live fixture feeds and prediction outputs.',
 };
}

// Normalized search across competitions and countries (mission §7). Returns
// {results, total} ranked by exact > prefix > substring match.
export function searchExplorer(query=''){
 const q=String(query||'').toLowerCase().trim();
 if(!q)return {results:[],total:0};
 const out=[];
 for(const c of COMPETITION_TAXONOMY){
  for(const target of [c.name,c.country,c.confederation,c.continent]){
   if(target==='Continental')continue;
   const t=String(target).toLowerCase();
   let score=0;
   if(t===q)score=3;else if(t.startsWith(q))score=2;else if(t.includes(q))score=1;
   if(score){out.push({name:c.name,country:c.country,confederation:c.confederation,continent:c.continent,type:c.type,tier:c.tier,gender:c.gender,ageGroup:c.ageGroup,level:c.level,_score:score,_matched:target});break;}
  }
 }
 out.sort((a,b)=>b._score-a._score||a.name.localeCompare(b.name));
 const results=out.map(({_score,...r})=>({type:'competition',...r}));
 return {results,total:results.length};
}
