import {normalizeTeamIdentity,canonicalTeamId} from './team-identity.mjs';
// Registry entries must be independently corroborated before being supplied.
// No inferred aliases, country stripping fallback, or fuzzy matching.
export function createOpenFootballIdentityResolver(league,registry){
 if(!Array.isArray(registry))throw Error('Invalid identity registry');
 const index=new Map();
 for(const entry of registry){
  const match=typeof entry?.sourceName==='string'&&entry.sourceName.match(/^(.+) \(([A-Z]{3})\)$/);
  if(!match||entry.verified!==true||entry.country!==match[2]||typeof entry.providerTeamId!=='string'||!/^\d+$/.test(entry.providerTeamId)||typeof entry.providerName!=='string'||!entry.providerName.trim()||typeof entry.evidenceUrl!=='string'||typeof entry.evidenceRecordId!=='string'||!/^\d+$/.test(entry.evidenceRecordId))continue;
  let url;try{url=new URL(entry.evidenceUrl)}catch{continue}
  if(url.protocol!=='https:'||url.username||url.password)continue;
  const id=canonicalTeamId(league,'espn',entry.providerName,entry.providerTeamId);
  if(!id)continue;
  const key=normalizeTeamIdentity(match[1])+':'+match[2];
  const candidates=index.get(key)||new Map();
  candidates.set(entry.providerTeamId+':'+id,{sourceName:entry.sourceName,providerName:entry.providerName,providerTeamId:entry.providerTeamId,evidenceUrl:url.href,evidenceRecordId:entry.evidenceRecordId});index.set(key,candidates);
 }
 return name=>{
  const match=typeof name==='string'&&name.match(/^(.+) \(([A-Z]{3})\)$/);
  if(!match)return null;
  const candidates=index.get(normalizeTeamIdentity(match[1])+':'+match[2]);
  return candidates?.size===1?[...candidates.values()][0]:null;
 };
}
export function createOpenFootballResolver(league,registry){
 const resolve=createOpenFootballIdentityResolver(league,registry);
 return name=>resolve(name)?.providerName||null;
}
