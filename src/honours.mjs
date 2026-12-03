// Curated historical titles. Only explicitly sourced season winners are accepted.
export const honours=Object.freeze([]);
export function verifiedHonours(records=honours){
 return records.filter(r=>typeof r.competition==='string'&&typeof r.season==='string'&&/^\d+$/.test(String(r.teamId))&&typeof r.team==='string'&&typeof r.source==='string'&&/^https:\/\//.test(r.source));
}
export function clubHonours(id){return verifiedHonours().filter(r=>String(r.teamId)===String(id));}
export function competitionChampions(league){return verifiedHonours().filter(r=>r.competition===league);}
