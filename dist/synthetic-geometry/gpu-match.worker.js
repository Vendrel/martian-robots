import { measureFeatures } from './landmark-matcher.mjs';
import { matchFeaturesGpuOrCpu, disposeGpu } from './webgpu-spike.mjs';
// One in-flight pair owns the shared GPU device and error scopes.
let queue=Promise.resolve(), stopped=false;
self.onmessage=event=>{
  const {id,trace,featurePair,type}=event.data || {};
  if(type==='dispose') { stopped=true;disposeGpu();self.postMessage({type:'gpu-disposed'});return; }
  if(stopped)return;
  queue=queue.then(async()=>{
    if(stopped)return;
    const started=performance.now();
    const matching=await matchFeaturesGpuOrCpu(featurePair.target,featurePair.reference,()=>stopped);
    if(stopped)return;
    const result=measureFeatures(featurePair.target,featurePair.reference,started,matching.matches);
    result.measurement.matchingBackend=matching.backend;
    if(matching.reason)result.measurement.fallbackReason=matching.reason;
    self.postMessage({id,trace,ok:true,...result});
  }).catch(error=>{if(!stopped)self.postMessage({id,trace,ok:false,reason:String(error?.message||error||'gpu-worker-error')});});
};
