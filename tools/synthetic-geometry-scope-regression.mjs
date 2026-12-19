import assert from 'node:assert/strict';
import { initializeSyntheticGeometryMode } from '../dist/synthetic-geometry/entry.mjs';
import { SyntheticGeometryStore } from '../dist/synthetic-geometry/store.mjs';

// Exercise the real panel controller with deterministic local workers and
// storage: collection must finish before the complete pair queue is built.
SyntheticGeometryStore.prototype.save=async function(value){saved.push(structuredClone(value));};
SyntheticGeometryStore.prototype.get=async function(){return null;};
class Element {
  constructor(){this.listeners={};this.hidden=false;this.disabled=false;this.checked=false;this.value='';this.textContent='';this.history=[];this.dataset={};}
  set textContent(value){this._text=value;this.history?.push(value);}
  get textContent(){return this._text;}
  addEventListener(type,fn){this.listeners[type]=fn;}
  click(){this.listeners.click?.();}
  setAttribute(){}
}
const toggle=new Element(),panel=new Element(),elements={};
for(const name of ['status','source-status','start','pause','resume','cancel','export','layer','preview','parallelism','parallel-status','memory-estimate','ram-gb','ram-status','gpu'])elements[name]=new Element();
elements.preview.checked=true;elements.parallelism.value='10';panel.querySelector=selector=>elements[selector.match(/data-synthetic-geometry-([\w-]+)/)?.[1]];
globalThis.document={querySelector:s=>s==='#syntheticGeometryToggle'?toggle:s==='#syntheticGeometryPanel'?panel:null};
const requests=[],saved=[],previews=[]; let gpuWorkers=0, gpuFail=false, gpuStall=false, gpuStallAfter=null, gpuRequestCount=0, gpuTerminations=0, gpuDeferred=null;
class MockWorker {
  constructor(url){this.listeners={};this.isGpu=String(url).includes('gpu-match.worker');if(this.isGpu)gpuWorkers++;}
  addEventListener(type,fn){this.listeners[type]=fn;}
  removeEventListener(type){delete this.listeners[type];}
  postMessage(request){if(request.type==='dispose'){queueMicrotask(()=>this.listeners.message?.({data:{type:'gpu-disposed'}}));return;} requests.push(request); if(this.isGpu && gpuStall){gpuDeferred=()=>this.listeners.message?.({data:{id:request.id,trace:request.trace,ok:true,target:{width:1024,height:1024},reference:{width:1024,height:1024},measurement:{sourceFeatureCount:20,targetFeatureCount:30,matchCount:15,inlierCount:12,coverage:.2,matchingBackend:'webgpu-experimental'},preview:{kind:'projective',unverified:true}}});return;} if(this.isGpu && gpuStallAfter!==null && ++gpuRequestCount>gpuStallAfter)return; if(this.isGpu && gpuFail){queueMicrotask(()=>this.listeners.message?.({data:{id:request.id,trace:request.trace,ok:false,reason:'simulated-gpu-failure'}}));return;} if(request.featurePair) queueMicrotask(()=>this.listeners.message?.({data:{id:request.id,trace:{runId:'stale'},ok:false,reason:'stale-result'}})); if(request.extractUrl) { queueMicrotask(()=>this.listeners.message?.({data:{id:request.id,trace:request.trace,ok:true,features:{url:request.extractUrl,wasmHeapBytes:67108864,bytesSha256:'a'.repeat(64),width:1024,height:1024,workWidth:1024,workHeight:1024,scaleX:1,scaleY:1,descriptorType:'float32',descriptorLength:128,version:'opencv-sift-4.10.0-gray-smooth-1024-v1',points:Array.from({length:2048},(_,i)=>({x:i,y:0})),descriptors:new Float32Array(2048*128)}}})); return; } queueMicrotask(()=>this.listeners.message?.({data:{id:request.id,trace:request.trace,ok:true,target:{width:1024,height:1024,pixel:[1,2,3,255]},reference:{width:1024,height:1024},measurement:{sourceFeatureCount:20,targetFeatureCount:30,matchCount:15,inlierCount:12,coverage:.2,...(this.isGpu?{matchingBackend:'webgpu-experimental'}:{})},preview:request.featurePair?{kind:'projective',unverified:true}:null}}));}
  terminate(){if(this.isGpu)gpuTerminations++;}
}
globalThis.Worker=MockWorker;
const storedRam=new Map([['synthetic-geometry-installed-ram-gb-v1','8']]);
globalThis.localStorage={getItem:k=>storedRam.get(k)??null,setItem:(k,v)=>storedRam.set(k,String(v)),removeItem:k=>storedRam.delete(k)};
const model={type:'CAHV',C:[0,0,0],A:[0,0,1],H:[1,0,0],V:[0,1,0],orientation:{q:[1,0,0,0]}};
const references=['ref-a','ref-b'].map(imageid=>({imageid,https_url:`https://example.test/${imageid}`,model}));
const candidates=['candidate-a','candidate-b'].map(imageid=>({imageid,https_url:`https://example.test/${imageid}`,instrument:'MAST_LEFT',sol:10}));
const productId='NLA_12345EDR_F00_DXXX';
candidates.push({imageid:productId,https_url:'https://example.test/transfer-target',rover:'curiosity',sol:10,instrument:'MAST_LEFT',width:1024,height:1024,subframe_rect:'(0,0,1024,1024)',mastcamHighResolution:{productId,kind:'full-color-jpeg',requiresDemosaic:false}});
references.push({imageid:'NLA_12345EDR_I00_DXXX',https_url:'https://example.test/transfer-reference',rover:'curiosity',sol:10,instrument:'MAST_LEFT',width:1024,height:1024,subframe_rect:'(0,0,1024,1024)',mastcamHighResolution:{productId,kind:'full-color-jpeg',requiresDemosaic:false},model});
let collected=false, collectionError=false, releaseCollection;
const gate=new Promise(resolve=>{releaseCollection=resolve;});
const getSceneContext=()=>({rover:'curiosity',sol:10,locationKey:'site:1',loadEpoch:1,sourceContextKey:'scope-test',references,visualReferences:references,excludedImages:collected?candidates:[]});
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext,isSceneCurrent:()=>true,prepareCandidates:async()=>{await gate;if(collectionError)throw Error('network-failed');collected=true;},onPreview:value=>previews.push(value)});
assert.equal(elements['ram-gb'].value,'8','saved RAM value is restored');
elements['ram-gb'].value='4';elements['ram-gb'].listeners.input();
assert.equal(storedRam.get('synthetic-geometry-installed-ram-gb-v1'),'4');
elements['ram-gb'].value='0';elements['ram-gb'].listeners.input();
assert.equal(storedRam.get('synthetic-geometry-installed-ram-gb-v1'),'4','invalid entry does not overwrite the saved setting');
assert.match(elements['ram-status'].textContent,/0.5–1024/);
elements['ram-gb'].value='';elements['ram-gb'].listeners.input();
assert.equal(storedRam.has('synthetic-geometry-installed-ram-gb-v1'),false);
assert.match(elements['memory-estimate'].textContent,/928 MiB/);
elements.parallelism.value='1'; elements.parallelism.listeners.input();
assert.match(elements['memory-estimate'].textContent,/784 MiB/);
elements.parallelism.value='10'; elements.parallelism.listeners.input();
elements['ram-gb'].value='0.5';elements['ram-gb'].listeners.input();
elements.start.click();await new Promise(resolve=>setImmediate(resolve));
assert.equal(requests.length,0,'no matching starts before collection completes');
releaseCollection();
for(let i=0;i<100 && panel.dataset.syntheticGeometryState!=='finished';i++)await new Promise(resolve=>setImmediate(resolve));
assert.equal(panel.dataset.syntheticGeometryState,'finished');
const visualRequests=requests.filter(r=>r.featurePair);
assert.deepEqual(visualRequests.map(r=>`${r.featurePair.target.url}|${r.featurePair.reference.url}`).sort(),candidates.flatMap(c=>references.map(r=>`${c.https_url}|${r.https_url}`)).sort(),'every candidate is compared with every eligible reference, including transfer-eligible candidates');
assert.equal(saved.at(-1).results.length,3);
assert.ok(saved.at(-1).results.filter(r=>r.status==='quarantined').every(r=>r.measurements.length===3));
assert.equal(saved.at(-1).images.length,1,'only separately verified product-family transfer can become an accepted sidecar');
assert.ok(previews.length>=1);
assert.ok(elements['parallel-status'].history.some(x=>x.includes('current tracked-memory estimate') && x.includes('WASM 64.0 last reported')),'live telemetry uses reported extractor heap');
assert.ok(elements['parallel-status'].history.some(x=>x.includes('not total process RAM')));
assert.ok(elements['parallel-status'].history.some(x=>x.includes('▶')&&x.includes('\n🎚')&&x.includes('\n🧠')),'telemetry is separated into labelled lines');
assert.ok(elements['parallel-status'].history.some(x=>/cache [1-9]/.test(x)),'cache bytes appear in live memory telemetry');
assert.ok(elements['parallel-status'].history.some(x=>/pair copies [1-9]/.test(x)),'active copies appear in live memory telemetry');
assert.ok(elements['parallel-status'].history.some(x=>x.includes('limit 1/10 (entered RAM 0.5 GB')),'small saved RAM limits actual concurrent jobs');
collectionError=true;
elements.start.click();await new Promise(resolve=>setImmediate(resolve));
assert.match(elements.status.textContent,/Could not collect excluded companions: network-failed/);
assert.equal(elements.start.disabled,false,'collection failure permits retry');
assert.equal(requests.length,16,'collection failure must not launch a partial queue');
assert.equal(requests.filter(r=>r.extractUrl).length,6,'each image is extracted once');
console.log('synthetic geometry scope regressions: passed');
const { stableRunKey, estimateLiveMemory, memoryPairLimit } = await import('../dist/synthetic-geometry/entry.mjs');
assert.deepEqual(estimateLiveMemory({cacheBytes:20,wasmHeapBytes:30,pairCopyBytes:40}),{total:90,cacheBytes:20,wasmEstimate:30,pairCopyBytes:40,assumedWasm:false});
assert.equal(estimateLiveMemory({extracting:true}).total,256*1048576);
assert.equal(estimateLiveMemory({}).total,0);
const MiB=1048576;
assert.equal(memoryPairLimit(10,undefined).limit,2,'unknown device memory uses conservative limit');
assert.equal(memoryPairLimit(1,undefined).limit,1);
assert.equal(memoryPairLimit(10,2,{cacheBytes:128*MiB,wasmHeapBytes:256*MiB}).limit,8);
assert.equal(memoryPairLimit(10,2,{cacheBytes:128*MiB,wasmHeapBytes:256*MiB,jsHeapBytes:400*MiB}).limit,1);
assert.equal(memoryPairLimit(10,4,{cacheBytes:512*MiB,wasmHeapBytes:256*MiB}).limit,10);
assert.equal(memoryPairLimit(4,4,{cacheBytes:512*MiB,wasmHeapBytes:256*MiB}).limit,4);
const base=getSceneContext();
assert.equal(stableRunKey(base),stableRunKey({...base,loadEpoch:99,sourceContextKey:'new epoch'}));
assert.notEqual(stableRunKey(base),stableRunKey({...base,locationKey:'site:2'}));
assert.notEqual(stableRunKey(base),stableRunKey({...base,visualReferences:[{...references[0],https_url:'https://example.test/changed'}]}));

// A saved run is keyed by the stable scene, then re-bound to the live epoch.
const previous=structuredClone(saved.findLast(x=>x.phase==='finished' && x.queue?.length));
previous.phase='running';
SyntheticGeometryStore.prototype.get=async function(id){return id===previous.id?structuredClone(previous):null;};
panel.hidden=true;
const newContext=()=>({...getSceneContext(),loadEpoch:42,sourceContextKey:'scope-test-new-epoch'});
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:newContext,isSceneCurrent:c=>c.loadEpoch===42,prepareCandidates:async()=>{},onPreview:()=>{}});
toggle.click();
for(let i=0;i<20 && panel.dataset.syntheticGeometryState!=='paused';i++)await new Promise(r=>setImmediate(r));
assert.equal(panel.dataset.syntheticGeometryState,'paused','interrupted run is restored after an epoch change');
elements.gpu.checked=true;elements.gpu.listeners.change();await new Promise(r=>setImmediate(r));assert.equal(saved.at(-1).useGpu,true,'paused run can switch to GPU');
elements.gpu.checked=false;elements.gpu.listeners.change();await new Promise(r=>setImmediate(r));
elements.resume.click();
for(let i=0;i<20 && panel.dataset.syntheticGeometryState!=='finished';i++)await new Promise(r=>setImmediate(r));
assert.equal(panel.dataset.syntheticGeometryState,'finished');
assert.equal(saved.at(-1).context.loadEpoch,42);

// GPU is explicit opt-in, shared across pairs; an error falls back to CPU.
candidates[0].https_url+='?gpu=1';elements.gpu.checked=true;const savedBeforeGpu=saved.length;elements.start.click();
for(let i=0;i<500 && !(saved.length>savedBeforeGpu && saved.at(-1).phase==='finished');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'finished');assert.equal(gpuWorkers,1,'one shared GPU worker serves the run');
assert.equal(saved.at(-1).useGpu,true);
assert.ok(saved.at(-1).results.filter(x=>x.measurement).every(x=>x.measurement.matchingBackend==='webgpu-experimental'));
gpuFail=true;candidates[0].https_url+='&fallback=1';const beforeFailureWorkers=gpuWorkers,savedBeforeFallback=saved.length;elements.start.click();
for(let i=0;i<500 && !(saved.length>savedBeforeFallback && saved.at(-1).phase==='finished');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'finished');
assert.ok(saved.at(-1).results.filter(x=>x.measurement).every(x=>x.measurement.matchingBackend==='cpu-fallback' && x.measurement.fallbackReason==='simulated-gpu-failure'));
assert.equal(gpuWorkers-beforeFailureWorkers,1,'failed GPU device is not retried for every pair');

// Cancellation must resolve an in-flight GPU request without waiting for its timeout.
gpuFail=false;gpuStall=true;candidates[0].https_url+='&stall=1';const beforeGpuWorkers=gpuWorkers;
elements.start.click();await new Promise(r=>setImmediate(r));
for(let i=0;i<500 && gpuWorkers===beforeGpuWorkers;i++)await new Promise(r=>setTimeout(r,2));
assert.ok(gpuWorkers>beforeGpuWorkers,'GPU request started');elements.pause.click();
assert.equal(elements.gpu.disabled,true,'cannot switch backend while a GPU pair is active');
elements.cancel.click();
for(let i=0;i<100 && elements.start.disabled;i++)await new Promise(r=>setImmediate(r));
assert.equal(panel.dataset.syntheticGeometryState,'cancelled');
assert.equal(elements.start.disabled,false,'cancellation settles the GPU queue without timeout');

// Completed pairs survive Cancel and are not submitted again on Start.
gpuStall=false;gpuStallAfter=1;gpuRequestCount=0;candidates[0].https_url+='&reuse=1';elements.start.click();
for(let i=0;i<500 && gpuRequestCount<2;i++)await new Promise(r=>setTimeout(r,2));
assert.ok(gpuRequestCount>=2,'first pair completed and second is in flight');elements.cancel.click();
for(let i=0;i<500 && (elements.start.disabled || saved.at(-1)?.phase!=='cancelled');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(saved.at(-1).pendingMeasurements.length,1);
const cancelledSnapshot=structuredClone(saved.at(-1));
const beforeResume=requests.filter(r=>r.featurePair).length;gpuStallAfter=null;elements.start.click();
for(let i=0;i<1000 && !(panel.dataset.syntheticGeometryState==='finished'&&!elements.start.disabled);i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'finished');
assert.equal(requests.filter(r=>r.featurePair).length-beforeResume,8,'only the eight unfinished pairs run after restart');
assert.match(elements['source-status'].textContent,/Reusing 0 completed candidates and 1 completed pairs/);

// A fresh controller can also resume the cancelled snapshot after a page reload.
SyntheticGeometryStore.prototype.get=async function(id){return id===cancelledSnapshot.id?structuredClone(cancelledSnapshot):null;};
const reloadContext=()=>({...getSceneContext(),loadEpoch:77,sourceContextKey:'reloaded'});
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:c=>c.loadEpoch===77,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
elements.gpu.checked=true;const beforeReload=requests.filter(r=>r.featurePair).length,savedBeforeReload=saved.length;elements.start.click();
for(let i=0;i<1000 && !(saved.length>savedBeforeReload&&saved.at(-1).phase==='finished');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(saved.at(-1).context.loadEpoch,77);
assert.equal(requests.filter(r=>r.featurePair).length-beforeReload,8,'reload retains the completed pair');
assert.match(elements['source-status'].textContent,/3 cached · 0 fetched/);
// An expired result snapshot must not suppress a new measurement.
const expiredSnapshot={...cancelledSnapshot,reuseUntil:Date.now()-1};
SyntheticGeometryStore.prototype.get=async function(id){return id===expiredSnapshot.id?structuredClone(expiredSnapshot):null;};
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:c=>c.loadEpoch===77,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
elements.gpu.checked=true;const beforeExpired=requests.filter(r=>r.featurePair).length,savedBeforeExpired=saved.length;elements.start.click();
for(let i=0;i<1000 && !(saved.length>savedBeforeExpired&&saved.at(-1).phase==='finished');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(requests.filter(r=>r.featurePair).length-beforeExpired,9,'expired snapshots are measured again');

// A stale scene aborts an in-flight GPU request, including while paused.
let sceneCurrent=true;gpuStall=true;gpuStallAfter=null;candidates[0].https_url+='&scene=1';
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:()=>sceneCurrent,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
elements.gpu.checked=true;const beforeSceneWorkers=gpuWorkers,beforeSceneStops=gpuTerminations;elements.start.click();
for(let i=0;i<500 && gpuWorkers===beforeSceneWorkers;i++)await new Promise(r=>setTimeout(r,2));
assert.ok(gpuWorkers>beforeSceneWorkers);elements.pause.click();sceneCurrent=false;
for(let i=0;i<1000 && (panel.dataset.syntheticGeometryState!=='cancelled'||elements.start.disabled);i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'cancelled');assert.equal(elements.start.disabled,false);
assert.ok(gpuTerminations>beforeSceneStops,'stale-scene GPU worker terminated');

const {disposeGpuWorker}=await import('../dist/synthetic-geometry/entry.mjs');
let forcedTermination=0;const silentWorker={addEventListener(){},removeEventListener(){},postMessage(){},terminate(){forcedTermination++;}};
await disposeGpuWorker(silentWorker,20);assert.equal(forcedTermination,1,'an unresponsive GPU worker is forcibly terminated');

// Pause drains active work, destroys its GPU worker, and resume creates another.
gpuStall=true;gpuStallAfter=null;gpuDeferred=null;candidates[0].https_url+='&pause-gpu=1';
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:()=>true,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
elements.gpu.checked=true;const beforePauseStops=gpuTerminations,beforePauseWorkers=gpuWorkers;elements.start.click();
for(let i=0;i<500&&!gpuDeferred;i++)await new Promise(r=>setTimeout(r,2));
assert.ok(gpuDeferred);elements.pause.click();assert.equal(gpuTerminations,beforePauseStops,'pause does not interrupt the active pair');
for(let i=0;i<500&&(gpuTerminations===beforePauseStops||elements.gpu.disabled);i++){if(gpuDeferred){const finish=gpuDeferred;gpuDeferred=null;finish();}await new Promise(r=>setTimeout(r,2));}
assert.ok(gpuTerminations>beforePauseStops,`GPU worker is disposed after active pair finishes: ${elements['parallel-status'].textContent}`);assert.equal(elements.gpu.disabled,false);
gpuStall=false;const savedBeforeUnpause=saved.length;elements.resume.click();
for(let i=0;i<1000&&!(saved.length>savedBeforeUnpause&&saved.at(-1).phase==='finished');i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'finished');assert.ok(gpuWorkers>=beforePauseWorkers+2,'resume creates a fresh GPU worker');

// Closing or navigating away from the page releases an active GPU job.
let pageHide;globalThis.addEventListener=(name,handler)=>{if(name==='pagehide')pageHide=handler;};
gpuStall=true;gpuDeferred=null;candidates[0].https_url+='&pagehide=1';
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:()=>true,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
elements.gpu.checked=true;const beforePageStops=gpuTerminations;elements.start.click();
for(let i=0;i<500&&!gpuDeferred;i++)await new Promise(r=>setTimeout(r,2));
assert.ok(gpuDeferred);pageHide();
for(let i=0;i<500 && (panel.dataset.syntheticGeometryState!=='cancelled'||elements.start.disabled);i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'cancelled');assert.ok(gpuTerminations>beforePageStops);
delete globalThis.addEventListener;

// Cancellation also unblocks a stalled feature-store open and closes late results.
const {openFeatureStore}=await import('../dist/synthetic-geometry/entry.mjs');
let resolveOpen,closedLate=0;const controller=new AbortController();
const opening=openFeatureStore(controller.signal,()=>new Promise(resolve=>{resolveOpen=resolve;}),1000);
await new Promise(r=>setImmediate(r));controller.abort();await assert.rejects(opening,/run-cancelled/);
resolveOpen({close(){closedLate++;}});await new Promise(r=>setImmediate(r));assert.equal(closedLate,1);
// A restored paused snapshot cannot resume after its data validity expires.
const expiredPaused={...cancelledSnapshot,phase:'paused',reuseUntil:Date.now()-1};
SyntheticGeometryStore.prototype.get=async function(id){return id===expiredPaused.id?structuredClone(expiredPaused):null;};
panel.hidden=true;
initializeSyntheticGeometryMode({isExtensionContext:true,getSceneContext:reloadContext,isSceneCurrent:()=>true,prepareCandidates:async()=>({cached:3,network:0,validUntil:Date.now()+3600000,errors:[]}),onPreview:()=>{}});
toggle.click();for(let i=0;i<100 && panel.dataset.syntheticGeometryState!=='expired';i++)await new Promise(r=>setTimeout(r,2));
assert.equal(panel.dataset.syntheticGeometryState,'expired');assert.equal(elements.resume.hidden,true);assert.match(elements.status.textContent,/expired/);
