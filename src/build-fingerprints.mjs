import {createHash} from 'node:crypto';
export function fingerprints(read,list){
const sourceHash=createHash('sha256');
for(const file of list().filter(f=>f.endsWith('.mjs')||f.endsWith('.json')).filter(f=>f!=='generated.mjs').sort()){sourceHash.update(JSON.stringify([file,read(file)]));}
const runtimeSourceFingerprint=sourceHash.digest('hex');
const modelHash=createHash('sha256');
const modelFiles=['predictions.mjs','ensemble-champion.mjs','strength-champion.mjs','challenger.mjs','recommendation-engine.mjs','prospective-candidate.mjs','forecast-policy.mjs','multi-league.mjs','historical.mjs','team-identity.mjs','evidence.mjs','probability.mjs','model-comparison.mjs','ledger.mjs','ensemble.mjs','caf-model.mjs','rest-evidence.mjs','evidence-score.mjs','h2h-model.mjs','cup-model.mjs','cross-league-model.mjs','history-revision.mjs'];
const visited=new Set();
function hashModel(file){
 if(visited.has(file))return;
 visited.add(file);
 const source=read(file);
 modelHash.update(JSON.stringify([file,source]));
 for(const match of source.matchAll(/(?:from\s*|import\s*\()\s*['"]\.\/([^'"]+\.mjs)['"]/g)){
  if(match[1]!=='generated.mjs')hashModel(match[1]);
 }
}
for(const file of modelFiles.sort())hashModel(file);
const modelCompatibilityFingerprint=modelHash.digest('hex');
return {runtimeSourceFingerprint,modelCompatibilityFingerprint};
}
