import {recommendPick} from './recommendation-engine.mjs';
import {validShadow} from './model-comparison.mjs';
const valid=p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(p.reduce((a,b)=>a+b,0)-1)<1e-6;
export const CANDIDATE_MAX_AGE_MS=730*86400000;
export async function freezeCandidate(storage,league,fitted,now=Date.now(),modelCompatibilityFingerprint=null){
 if(!/^[a-f0-9]{64}$/.test(modelCompatibilityFingerprint??'')||typeof league!=='string'||!league||!Number.isFinite(now)||fitted?.state!=='retrospective-review'||!Number.isFinite(fitted.championWeight)||fitted.championWeight<.5||fitted.championWeight>=1||!(fitted.candidate?.logLoss<fitted.baseline?.logLoss)||!(fitted.candidate?.brier<fitted.baseline?.brier))return null;
 const key='prospective-candidate:'+league,existing=await storage.get(key);
 if(existing){const expiry=Date.parse(existing.expiresAt??new Date(Date.parse(existing.frozenAt)+CANDIDATE_MAX_AGE_MS).toISOString());if(now<expiry&&existing.modelCompatibilityFingerprint===modelCompatibilityFingerprint)return existing;await storage.put('prospective-archive:'+existing.id,{...existing,retiredAt:new Date(now).toISOString(),state:now>=expiry?'expired':'build-changed'});}
 const candidate={id:JSON.stringify([league,now,fitted.championWeight]),league,frozenAt:new Date(now).toISOString(),expiresAt:new Date(now+CANDIDATE_MAX_AGE_MS).toISOString(),schemaVersion:2,modelCompatibilityFingerprint,championWeight:fitted.championWeight,championModel:'ensemble-v2',challengerModel:'venue-form-challenger-v1',automaticPromotion:false};
 await storage.put(key,candidate);return candidate;
}
export function prospectiveShadow(candidate,forecast,now=Date.now()){
 const frozen=Date.parse(candidate?.frozenAt),recorded=Date.parse(forecast?.recordedAt),kickoff=Date.parse(forecast?.kickoff),w=candidate?.championWeight;
 const expiry=candidate?.expiresAt?Date.parse(candidate.expiresAt):frozen+CANDIDATE_MAX_AGE_MS;
 if(!/^[a-f0-9]{64}$/.test(candidate?.modelCompatibilityFingerprint??'')||candidate.modelCompatibilityFingerprint!==forecast?.modelCompatibilityFingerprint||!Number.isFinite(expiry)||now>=expiry||!candidate?.id||candidate.league!==forecast?.league||candidate.championModel!==forecast?.model||candidate.challengerModel!==forecast?.challenger?.model||!Number.isFinite(w)||w<.5||w>=1||!Number.isFinite(frozen)||!Number.isFinite(recorded)||!Number.isFinite(kickoff)||!Number.isFinite(now)||frozen>recorded||recorded>now||now>=kickoff||!valid(forecast.probs)||!validShadow(forecast.challenger))return null;
 const probs=forecast.probs.map((p,i)=>w*p+(1-w)*forecast.challenger.probs[i]);
 const inputs=forecast.recommendationInputs;
 const recommendation=inputs?.policy==='recommendation-v2'&&inputs.home===forecast.home&&inputs.away===forecast.away&&inputs.league===forecast.league?recommendPick({...inputs,probs}):null;
 return {modelCompatibilityFingerprint:candidate.modelCompatibilityFingerprint,candidateId:candidate.id,recordedAt:new Date(now).toISOString(),probs,recommendation,mode:'prospective-shadow',automaticPromotion:false};
}
