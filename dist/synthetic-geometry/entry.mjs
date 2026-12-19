import { selectTransferCandidates, selectVisualReferences, imageIdentity } from './eligibility.mjs';
import { createSidecar, createTransferredImage, stableJson } from './schema.mjs';
import { SyntheticGeometryStore } from './store.mjs';
import { createTaskPool } from './task-pool.mjs';
import { createFeatureCache } from './feature-cache.mjs';
import { createFeatureStore } from './feature-store.mjs';

const RESULT_CACHE_REVISION = 'sift-1024-ransac-1000-3-v1';
const RAM_STORAGE_KEY = 'synthetic-geometry-installed-ram-gb-v1';

const ALGORITHM = Object.freeze({ name: 'verified-product-family-transfer', version: '1.0.0', parameters: { level: 1, pixelAudit: 'decode-and-readback', concurrencyUnit:'image-pair' } });

function audit(worker, request, onProgress = () => {}, signal = null) {
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => finish({ id, ok:false, reason:'worker-timeout' }), 45000);
    const onError = () => finish({ id, ok:false, reason:'worker-error' });
    const onAbort = () => finish({ id, ok:false, reason:'run-cancelled' });
    const finish = result => { clearTimeout(timer); worker.removeEventListener('message',listener); worker.removeEventListener('error',onError); signal?.removeEventListener('abort',onAbort); resolve(result); };
    const listener = event => {
      if (event.data?.id !== id || JSON.stringify(event.data?.trace) !== JSON.stringify(request.trace)) return;
      if (event.data.progress) { onProgress(event.data.progress); return; }
      finish(event.data);
    };
    worker.addEventListener('message', listener);
    worker.addEventListener('error', onError);
    if(signal?.aborted) { onAbort(); return; }
    signal?.addEventListener('abort',onAbort,{once:true});
    try { worker.postMessage({ id, ...request }); } catch(error) { finish({id,ok:false,reason:String(error?.message||error||'worker-post-failed')}); }
  });
}

export async function openFeatureStore(signal, factory=createFeatureStore, timeoutMs=10000) {
  const pending=Promise.resolve().then(()=>factory(crypto.randomUUID()));let timer,onAbort;
  const interrupted=new Promise((_,reject)=>{
    onAbort=()=>reject(Error('run-cancelled'));signal.addEventListener('abort',onAbort,{once:true});
    timer=setTimeout(()=>reject(Error('feature-storage-timeout')),timeoutMs);
    if(signal.aborted)onAbort();
  });
  try {return await Promise.race([pending,interrupted]);}
  catch(error) {void pending.then(store=>store.close()).catch(()=>{});throw error;}
  finally {clearTimeout(timer);signal.removeEventListener('abort',onAbort);}
}

export function disposeGpuWorker(worker, timeoutMs=1000) {
  if(!worker)return Promise.resolve();
  return new Promise(resolve=>{
    let done=false, timer;
    const finish=()=>{if(done)return;done=true;clearTimeout(timer);worker.removeEventListener('message',listener);worker.terminate();resolve();};
    const listener=event=>{if(event.data?.type==='gpu-disposed')finish();};
    try {worker.addEventListener('message',listener);timer=setTimeout(finish,timeoutMs);worker.postMessage({type:'dispose'});}
    catch {finish();}
  });
}

export function estimateLiveMemory({cacheBytes=0,wasmHeapBytes=0,extracting=false,pairCopyBytes=0}) {
  const wasmEstimate=wasmHeapBytes || (extracting ? 256*1048576 : 0);
  return {total:cacheBytes+wasmEstimate+pairCopyBytes,cacheBytes,wasmEstimate,pairCopyBytes,assumedWasm:!wasmHeapBytes&&extracting};
}

// deviceMemory is deliberately coarse and is not free memory or pressure.
export function memoryPairLimit(requested, deviceGiB, {cacheBytes=0,wasmHeapBytes=0,jsHeapBytes=0} = {}) {
  const desired=Math.max(1,Math.min(10,Math.round(Number(requested)||1)));
  if (!Number.isFinite(deviceGiB) || deviceGiB<=0) return {limit:Math.min(desired,2),budgetBytes:null,deviceGiB:null};
  const budgetBytes=deviceGiB*1024*1048576*.25;
  const base=Math.max(cacheBytes,jsHeapBytes)+(wasmHeapBytes || 256*1048576);
  const limit=Math.max(1,Math.min(desired,Math.floor((budgetBytes-base)/(16*1048576))));
  return {limit,budgetBytes,deviceGiB};
}

export function stableRunKey(context) {
  const references = (context.visualReferences || []).map(image => JSON.stringify([imageIdentity(image),image.https_url || image.url,image.model])).sort();
  return JSON.stringify([context.rover,Number(context.sol),context.locationKey,references]);
}

function cloneImage(image) {
  return {
    imageid: image.imageid, rover: image.rover, sol: image.sol, instrument: image.instrument,
    https_url: image.https_url || image.url, width: image.width, height: image.height,
    subframe_rect: image.subframe_rect, extended: image.extended ? { ...image.extended } : undefined,
    mastcamHighResolution: image.mastcamHighResolution ? { ...image.mastcamHighResolution } : undefined,
    model: image.model ? { ...image.model, C: image.model.C ? [...image.model.C] : null, A: image.model.A ? [...image.model.A] : null, H: image.model.H ? [...image.model.H] : null, V: image.model.V ? [...image.model.V] : null, orientation: image.model.orientation?.q ? { ...image.model.orientation, q: [...image.model.orientation.q] } : null } : null,
  };
}

export function initializeSyntheticGeometryMode({ isExtensionContext, getSceneContext, isSceneCurrent, prepareCandidates, onSyntheticLayerChange, onPreview, saveBlob, exportCombined, hasFocused }) {
  const toggle = document.querySelector('#syntheticGeometryToggle');
  const panel = document.querySelector('#syntheticGeometryPanel');
  if (!toggle || !panel) return;
  if (!isExtensionContext) return;
  toggle.hidden = false;
  const status = panel.querySelector('[data-synthetic-geometry-status]');
  const sourceStatus = panel.querySelector('[data-synthetic-geometry-source-status]');
  const start = panel.querySelector('[data-synthetic-geometry-start]');
  const pause = panel.querySelector('[data-synthetic-geometry-pause]');
  const resume = panel.querySelector('[data-synthetic-geometry-resume]');
  const cancel = panel.querySelector('[data-synthetic-geometry-cancel]');
  const exportButton = panel.querySelector('[data-synthetic-geometry-export]');
  const layer = panel.querySelector('[data-synthetic-geometry-layer]');
  const preview = panel.querySelector('[data-synthetic-geometry-preview]');
  const gpuOption = panel.querySelector('[data-synthetic-geometry-gpu]');
  const parallelism = panel.querySelector('[data-synthetic-geometry-parallelism]');
  const parallelStatus = panel.querySelector('[data-synthetic-geometry-parallel-status]');
  const memoryEstimate = panel.querySelector('[data-synthetic-geometry-memory-estimate]');
  const ramInput = panel.querySelector('[data-synthetic-geometry-ram-gb]');
  const ramStatus = panel.querySelector('[data-synthetic-geometry-ram-status]');
  const store = new SyntheticGeometryStore();
  let state = null, processing = false, pool = null, featureCache = null, gpuPool = null, gpuWorker = null, runAbort = null, cacheStatus = '', pairProgress = '', poolInfo = null, liveCache = {}, pairCopyBytes = 0, persistence = Promise.resolve(), cacheCleanup = Promise.resolve(), gpuCleanup = Promise.resolve(), updateEffectiveLimit = () => {}, switchGpuMode = () => {};
  let ramOverrideGB=null;
  try { const saved=localStorage.getItem(RAM_STORAGE_KEY),value=Number(saved); if(saved!==null&&Number.isFinite(value)&&value>=.5&&value<=1024){ramOverrideGB=value;ramInput.value=String(value);} } catch { /* Storage is optional. */ }
  const updateRamInput=()=>{
    const text=ramInput.value.trim(), value=Number(text);
    if(ramInput.validity?.badInput || (text!=='' && (!Number.isFinite(value) || value<.5 || value>1024))) {
      ramInput.setAttribute('aria-invalid','true');ramStatus.textContent='Enter 0.5–1024 GB, or clear the field to use the browser estimate.';return;
    }
    ramInput.setAttribute('aria-invalid','false');ramOverrideGB=text===''?null:value;
    let persisted=true;
    try { if(ramOverrideGB===null)localStorage.removeItem(RAM_STORAGE_KEY);else localStorage.setItem(RAM_STORAGE_KEY,String(ramOverrideGB)); } catch {persisted=false;}
    ramStatus.textContent=ramOverrideGB===null ? 'Using the browser memory estimate when available.' : `Using ${ramOverrideGB} GB of installed RAM${persisted?' (saved in this browser)':' (could not save in this browser)'}.`;
    updateEffectiveLimit();
  };
  ramInput.addEventListener('input',updateRamInput);
  ramStatus.textContent=ramOverrideGB===null ? 'Enter installed RAM for a more specific limit, or leave empty to use the browser estimate.' : `Using ${ramOverrideGB} GB of installed RAM (saved in this browser).`;
  const releaseGpuWorker=()=>{
    const worker=gpuWorker;gpuWorker=null;
    if(worker)gpuCleanup=gpuCleanup.catch(()=>{}).then(()=>disposeGpuWorker(worker));
    return gpuCleanup;
  };
  const normalizeParallelism = () => { const parsed=Number(parallelism.value),value=Math.max(1,Math.min(10,parallelism.value!==''&&Number.isFinite(parsed)?Math.round(parsed):10)); parallelism.value=String(value); return value; };

  const updateMemoryEstimate = () => {
    const value = Number(parallelism.value);
    if (parallelism.value === '' || !Number.isInteger(value) || value < 1 || value > 10) {
      memoryEstimate.textContent = 'Enter a whole number from 1 to 10 for a memory estimate.';
      return;
    }
    // Planning estimate: one measured 256 MiB WASM heap, a full 512 MiB
    // feature cache, plus 16 MiB per pair for descriptor copies and overhead.
    const estimate = 256 + 512 + value * 16;
    memoryEstimate.textContent = `Estimated research memory: about ${estimate} MiB at ${value} parallel pair(s), including a full 512 MiB cache. Approximation only; browser, images and other overhead can make actual use higher. After reducing the limit, active pairs finish first.`;
  };
  const setStatus = message => { status.textContent = message; panel.dataset.syntheticGeometryState = state?.phase || 'idle'; };
  const updateControls = () => {
    const phase = state?.phase || 'idle';
    start.disabled = processing || ['running', 'pausing', 'paused'].includes(phase); pause.hidden = phase !== 'running'; resume.hidden = phase !== 'paused';
    cancel.hidden = !['running', 'pausing', 'paused'].includes(phase); exportButton.disabled = !state?.context && !hasFocused?.();
    gpuOption.disabled=phase==='running' || phase==='pausing' || (phase==='paused' && processing && poolInfo?.active!==0);
  };
  const persist = async () => {
    if (!state) return;
    const snapshot = structuredClone({ ...state, contextKey: state.context.sourceContextKey, updatedAt: new Date().toISOString() });
    try { persistence = persistence.catch(()=>{}).then(()=>store.save(snapshot)); await persistence; }
    catch (error) { setStatus(`Run state could not be saved: ${error.message || error}`); }
  };
  const finish = async () => {
    if (!state) return;
    state.phase = 'finished';
    const accepted = state.images.length, unavailable = state.results.filter(item => item.status === 'unavailable').length, quarantined = state.results.filter(item => item.status === 'quarantined').length, rejected = state.results.filter(item => item.status === 'rejected').length, skipped = state.results.filter(item => item.status === 'skipped').length;
    const reasons = state.results.filter(item => item.status !== 'accepted').reduce((counts, item) => { counts[item.reason] = (counts[item.reason] || 0) + 1; return counts; }, {});
    const detail = Object.entries(reasons).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0])).slice(0, 3).map(([reason, count]) => `${reason}: ${count}`).join('; ');
    const bestMeasurement = state.results.filter(item => item.status === 'quarantined' && item.measurement).sort((left, right) => right.measurement.inlierCount - left.measurement.inlierCount || right.measurement.coverage - left.measurement.coverage)[0]?.measurement;
    const benchmark = bestMeasurement ? ` Best feature measurement: ${bestMeasurement.inlierCount}/${bestMeasurement.matchCount} inliers, ${(bestMeasurement.coverage * 100).toFixed(1)}% coverage.` : '';
    setStatus(`Finished: ${accepted} accepted, ${unavailable} unavailable, ${quarantined} quarantined, ${rejected} rejected, ${skipped} not processed.${detail ? ` ${detail}.` : ''}${benchmark} Preview is unverified.`);
    await persist(); updateControls();
  };
  const process = async () => {
    if (!state || state.phase !== 'running' || processing) return;
    processing = true; runAbort = new AbortController();
    gpuPool=state.useGpu ? createTaskPool({limit:1}) : null;
    updateControls();
    let appliedLimit=null, gpuFailure=null, backendStatus=state.useGpu ? 'GPU experimental (waiting)' : 'CPU';
    const browserDeviceGiB=Number(globalThis.navigator?.deviceMemory);
    const requestedParallelism=()=>{const value=Number(parallelism.value);return parallelism.value!=='' && Number.isInteger(value) && value>=1 && value<=10 ? value : (poolInfo?.limit || 10);};
    const getPolicy=()=>memoryPairLimit(requestedParallelism(),ramOverrideGB===null?browserDeviceGiB:ramOverrideGB*1e9/1073741824,{cacheBytes:liveCache.bytes || 0,wasmHeapBytes:liveCache.wasmHeapBytes || 0,jsHeapBytes:Number(performance.memory?.usedJSHeapSize)||0});
    const renderParallel = () => {
      if(!poolInfo)return;
      const memory=estimateLiveMemory({cacheBytes:liveCache.bytes || 0,wasmHeapBytes:liveCache.wasmHeapBytes || 0,extracting:liveCache.extracting,pairCopyBytes}), mib=n=>(n/1048576).toFixed(1);
      const policy=getPolicy(), requested=requestedParallelism(), reportedHeap=Number(performance.memory?.usedJSHeapSize);
      const heapText=Number.isFinite(reportedHeap) && reportedHeap>0 ? ` · browser-reported JS heap ${mib(reportedHeap)} MiB (partial)` : '';
      const limitText=policy.deviceGiB ? `limit ${poolInfo.limit}/${requested} (${ramOverrideGB===null?`browser RAM ~${policy.deviceGiB} GiB`:`entered RAM ${ramOverrideGB} GB`}; working budget ${(policy.budgetBytes/1048576).toFixed(0)} MiB)` : `limit ${poolInfo.limit}/${requested} (device RAM unavailable; conservative limit 2)`;
      const progressLine=pairProgress ? `\n🖼 ${pairProgress.replace(/^ · /,'')}` : '';
      const cacheLine=cacheStatus ? `\n⚙ ${cacheStatus.replace(/^ · /,'')}` : '';
      parallelStatus.textContent = `▶ ${poolInfo.active} active · ${poolInfo.pending} waiting${poolInfo.paused ? ' · paused' : ''}\n🎚 ${limitText}${progressLine}${cacheLine}\n🧠 current tracked-memory estimate ${mib(memory.total)} MiB\n   cache ${mib(memory.cacheBytes)} · WASM ${mib(memory.wasmEstimate)}${memory.assumedWasm?' assumed':' last reported'} · pair copies ${mib(memory.pairCopyBytes)}${heapText}\nℹ not total process RAM; GPU buffers, browser, decoded images, other applications and free RAM are unknown`;
    };
    appliedLimit=getPolicy().limit;
    pool = createTaskPool({ limit:appliedLimit, onChange:info=>{ poolInfo=info; renderParallel(); if(state?.phase==='paused'){if(info.active===0)void releaseGpuWorker();updateControls();} } });
    updateEffectiveLimit=()=>{ if(!pool)return; const limit=getPolicy().limit; if(limit!==appliedLimit){appliedLimit=limit;pool.setLimit(limit);} renderParallel(); };
    switchGpuMode=enabled=>{
      if(enabled) {gpuFailure=null;gpuPool ||= createTaskPool({limit:1});}
      else {gpuPool?.cancel();gpuPool=null;void releaseGpuWorker();}
      backendStatus=enabled?'GPU experimental (waiting)':'CPU';
      cacheStatus=cacheStatus.replace(/^ · .*? · 1 extractor/,` · ${backendStatus} · 1 extractor`);renderParallel();
    };
    const memoryTimer=setInterval(updateEffectiveLimit,5000);
    const sceneTimer=setInterval(()=>{if(state && !isSceneCurrent(state.context))stopRun('Stopped: the panorama location changed.');},500);
    let secondary = null, storeError = '';
    if (!featureCache) { try { secondary = await openFeatureStore(runAbort.signal); } catch (error) { storeError = String(error?.message || error); } }
    if (state.phase === 'cancelled' || !isSceneCurrent(state.context)) { await secondary?.close(); processing=false; clearInterval(memoryTimer); clearInterval(sceneTimer); pool?.cancel(); pool=null; gpuPool?.cancel(); gpuPool=null; runAbort=null; updateEffectiveLimit=()=>{}; switchGpuMode=()=>{}; updateControls(); return; }
    featureCache ||= createFeatureCache({ secondary, createWorker:()=>new Worker(new URL('./match.worker.js?2026121402', import.meta.url), {type:'module'}), onChange:info=>{ liveCache=info; cacheStatus=` · ${backendStatus} · 1 extractor · ${info.extractions} extractions · ${info.hits} RAM/shared hits · ${info.diskHits} disk hits · ${info.recomputations} recomputations · ${(info.bytes/1048576).toFixed(1)} MiB${info.storageError || storeError ? ` · storage fallback: ${info.storageError || storeError}` : ''}`; updateEffectiveLimit(); } });
    let unsavedMeasurements=0, lastMeasurementSave=performance.now();
    const checkpointMeasurement = async () => {
      unsavedMeasurements++;
      if(state.phase==='running' && unsavedMeasurements<20 && performance.now()-lastMeasurementSave<5000)return;
      unsavedMeasurements=0;lastMeasurementSave=performance.now();await persist();
    };
    const runAudit = async (request, progress) => {
      let worker, copyBytes=0;
      try {
        const trace={runId:state.runToken,epoch:state.context.loadEpoch,pairId:JSON.stringify([request.targetUrl,request.referenceUrl,Boolean(request.landmark)])};
        if (request.landmark) {
          const [target, reference] = await Promise.all([featureCache.get(request.targetUrl), featureCache.get(request.referenceUrl)]);
          if (state.phase === 'cancelled' || !isSceneCurrent(state.context)) return {ok:false,reason:'run-cancelled'};
          state.reuseUntil=Math.min(state.reuseUntil || 0,target.cacheExpiresAt || 0,reference.cacheExpiresAt || 0);
          copyBytes = [target,reference].reduce((sum,value)=>sum+value.descriptors.byteLength+value.points.length*64,0);
          pairCopyBytes+=copyBytes; renderParallel();
          request = { featurePair:{target,reference} };
        }
        request.trace=trace;
        if(request.featurePair && state.useGpu) {
          const gpuResult=await gpuPool.enqueue(async()=>{
            if(runAbort.signal.aborted || !isSceneCurrent(state.context))return {ok:false,reason:'run-cancelled'};
            await gpuCleanup;
            if(runAbort.signal.aborted || !isSceneCurrent(state.context))return {ok:false,reason:'run-cancelled'};
            if(!gpuFailure) {
              try {
                gpuWorker ||= new Worker(new URL('./gpu-match.worker.js',import.meta.url),{type:'module'});
                const result=await audit(gpuWorker,request,()=>{},runAbort.signal);
                if(result.ok) {
                  const reason=result.measurement?.fallbackReason;
                  if(reason && !['webgpu-noninteger-descriptors','webgpu-insufficient-descriptors'].includes(reason)) {gpuFailure=reason;await releaseGpuWorker();}
                  return result;
                }
                if(runAbort.signal.aborted || !isSceneCurrent(state.context))return result;
                gpuFailure=result.reason || 'gpu-worker-error';await releaseGpuWorker();
              } catch(error) {gpuFailure=String(error?.message||error);await releaseGpuWorker();}
            }
            // A failed device is not retried for every queued pair; keep CPU
            // fallback serial until the user explicitly re-enables GPU.
            let fallbackWorker;
            try {
              fallbackWorker=new Worker(new URL('./match.worker.js?2026121402',import.meta.url),{type:'module'});
              const result=await audit(fallbackWorker,request,()=>{},runAbort.signal);
              if(result.ok) {result.measurement.matchingBackend='cpu-fallback';result.measurement.fallbackReason=gpuFailure;}
              return result;
            } finally {fallbackWorker?.terminate();}
          });
          if(gpuResult.ok || runAbort.signal.aborted || !isSceneCurrent(state.context))return gpuResult;
          request.fallbackReason=gpuResult.reason || 'gpu-queue-cancelled';
        }
        worker = new Worker(new URL('./match.worker.js?2026121402', import.meta.url), { type:'module' });
        const result=await audit(worker,request,progress,runAbort.signal);
        if(result.ok && request.fallbackReason) { result.measurement.matchingBackend='cpu-fallback'; result.measurement.fallbackReason=request.fallbackReason; }
        return result; }
      catch(error) { return { ok:false, reason:String(error?.message || error || 'worker-error') }; }
      finally { worker?.terminate(); pairCopyBytes-=copyBytes; renderParallel(); }
    };
    try {
      while (state.cursor < state.queue.length && state.phase === 'running') {
        if (!isSceneCurrent(state.context)) { stopRun('Stopped: the panorama location changed before the result could be applied.'); break; }
        const item = state.queue[state.cursor];
        const visualReferences = selectVisualReferences(item.candidate, state.context.visualReferences || []);
        if (item.status !== 'eligible' && !visualReferences.length) {
          state.results.push({ imageId: imageIdentity(item.candidate), status:'unavailable', reason:'no-location-reference' });
          state.cursor++;
          await persist(); continue;
        }
        setStatus(`Checking ${state.cursor+1}/${state.queue.length}: ${imageIdentity(item.candidate)}`);
        let orderedMeasurements=[], bestMeasurement=null;
        if (visualReferences.length) {
          const measurements = state.pendingMeasurements ||= [];
          const completed = new Set(measurements.map(value=>value.referenceId));
          pairProgress=` · references ${measurements.length}/${visualReferences.length}`; renderParallel();
          await Promise.all(visualReferences.filter(reference=>!completed.has(imageIdentity(reference))).map(reference=>pool.enqueue(async()=>{
            if (!isSceneCurrent(state.context)) { stopRun('Stopped: the panorama location changed.'); return; }
            const result = await runAudit({ targetUrl: item.candidate.https_url, referenceUrl: reference.https_url, referenceCamera:reference.model, landmark:true }, estimate => {
              if (state?.phase !== 'running' || !isSceneCurrent(state.context)) return;
              setStatus(`Experimental fit ${state.cursor+1}/${state.queue.length}: ${imageIdentity(item.candidate)} → ${imageIdentity(reference)} · residual ${estimate.validationRmsDegrees.toFixed(2)}° (unverified)`);
              if (preview.checked) onPreview?.({ candidate:item.candidate, referenceId:imageIdentity(reference), context:state.context, estimate });
            });
            if (state.phase === 'cancelled' || !isSceneCurrent(state.context)) return;
            if (result.ok && result.preview && preview.checked && state.phase === 'running' && isSceneCurrent(state.context)) {
              onPreview?.({candidate:item.candidate,reference,referenceId:imageIdentity(reference),context:state.context,estimate:result.preview});
            }
            if(result.ok && result.measurement?.matchingBackend) { const m=result.measurement; backendStatus=m.matchingBackend+(m.fallbackReason?` (${m.fallbackReason})`:''); cacheStatus=cacheStatus.replace(/^ · .*? · 1 extractor/,` · ${backendStatus} · 1 extractor`); renderParallel(); }
            measurements.push(result.ok ? { referenceId:imageIdentity(reference), ...result.measurement, pose:result.pose || result.preview } : { referenceId:imageIdentity(reference), error:result.reason });
            pairProgress=` · references ${measurements.length}/${visualReferences.length}`; renderParallel();
            await checkpointMeasurement();
          })));
          if (!isSceneCurrent(state.context)) { stopRun('Stopped: the panorama location changed.'); break; }
          if (state.phase === 'cancelled') break;
          orderedMeasurements = [...measurements].sort((a,b)=>a.referenceId.localeCompare(b.referenceId));
          const readable = orderedMeasurements.filter(value => !value.error);
          const best = readable.sort((a, b) => b.inlierCount - a.inlierCount || b.coverage - a.coverage)[0];
          bestMeasurement=best || null;
          const hasPose = Boolean(best?.pose);
          state.pendingMeasurements=[]; state.featureMeasurements++;
          if (item.status !== 'eligible') {
            state.results.push({ imageId: imageIdentity(item.candidate), status: !best ? 'unavailable' : hasPose ? 'quarantined' : 'rejected', reason: !best ? 'reference-pixels-unavailable' : hasPose ? 'uncalibrated-visual-overlap' : 'insufficient-feature-matches', measurement: best, measurements:orderedMeasurements });
            state.cursor++; await persist(); continue;
          }
        }
        const result = await pool.enqueue(()=>runAudit({ targetUrl: item.candidate.https_url, referenceUrl: item.reference.https_url }));
        if (!isSceneCurrent(state.context)) { stopRun('Stopped: the panorama location changed.'); break; }
        if (state.phase === 'cancelled') break;
        if (!result.ok) {
          state.results.push({ imageId: imageIdentity(item.candidate), status: 'unavailable', reason: result.reason, measurement:bestMeasurement, measurements:orderedMeasurements });
        } else if (item.status === 'eligible' && (result.target.width !== item.candidate.width || result.target.height !== item.candidate.height || result.reference.width !== item.reference.width || result.reference.height !== item.reference.height)) {
          state.results.push({ imageId: imageIdentity(item.candidate), status: 'unavailable', reason: 'decoded-dimensions-mismatch', measurement:bestMeasurement, measurements:orderedMeasurements });
        } else {
          const synthetic = createTransferredImage({ candidate: item.candidate, reference: item.reference, locationKey: state.context.locationKey, pixelScale: item.pixelScale, quality: { pixelAudit: result.target.pixel } });
          if (synthetic) { state.images.push(synthetic); state.results.push({ imageId: imageIdentity(item.candidate), status: 'accepted', reason: synthetic.decision.reason, measurement:bestMeasurement, measurements:orderedMeasurements }); }
          else state.results.push({ imageId: imageIdentity(item.candidate), status: 'rejected', reason: 'schema-precondition-failed', measurement:bestMeasurement, measurements:orderedMeasurements });
        }
        state.cursor++;
        await persist();
      }
    } finally { clearInterval(memoryTimer); clearInterval(sceneTimer); pool?.cancel(); pool = null; gpuPool?.cancel(); gpuPool=null; await releaseGpuWorker(); runAbort=null; updateEffectiveLimit=()=>{}; switchGpuMode=()=>{}; processing = false; }
    if (state?.phase !== 'paused') { cacheCleanup = Promise.resolve(featureCache?.close()); featureCache=null; }
    await cacheCleanup;
    if (state?.phase === 'running') await finish(); else { await persist(); updateControls(); }
  };
  const begin = async () => {
    let context = getSceneContext(), preparation=null;
    const initialContext = context;
    if (context.rover === 'curiosity' && typeof prepareCandidates === 'function') {
      start.disabled = true;
      setStatus('Looking for excluded high-resolution companions at this location…');
      try { preparation=await prepareCandidates(context); }
      catch (error) { setStatus(`Could not collect excluded companions: ${error.message || error}`); updateControls(); return; }
      if (!isSceneCurrent(initialContext)) { setStatus('Stopped: the panorama location changed during collection.'); updateControls(); return; }
      context = getSceneContext();
    }
    if(preparation) sourceStatus.textContent=`💾 Sol metadata: ${preparation.cached} cached · ${preparation.network} fetched${preparation.errors?.length ? ' · cache unavailable; using fetched data' : ''}. Snapshots expire within 24 hours.`;
    const normalizeSnapshot = image => ({ ...cloneImage(image), rover: context.rover, sol: Number(image.sol) });
    const queue = selectTransferCandidates({ rover: context.rover, locationKey: context.locationKey, candidates: context.excludedImages.map(normalizeSnapshot), references: context.references.map(normalizeSnapshot) });
    const id=`active:v2:${stableRunKey(context)}`;
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stableJson(queue)));
    const queueHash=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
    if(!isSceneCurrent(context)){setStatus('Stopped: the panorama location changed before the run began.');updateControls();return;}
    await persistence.catch(()=>{});
    const previous=state?.id===id && ['cancelled','finished'].includes(state.phase) ? state : await store.get(id).catch(()=>null);
    if(!isSceneCurrent(context)){setStatus('Stopped: the panorama location changed before the run began.');updateControls();return;}
    const reusable=previous && ['cancelled','finished'].includes(previous.phase) && previous.cacheRevision===RESULT_CACHE_REVISION && previous.reuseUntil>Date.now() && previous.queueHash===queueHash && Number.isInteger(previous.cursor) && previous.cursor>=0 && previous.cursor<=queue.length && Array.isArray(previous.results) && Array.isArray(previous.images) && Array.isArray(previous.pendingMeasurements);
    const reuseUntil=Math.min(Date.now()+24*60*60*1000,preparation?.validUntil || Infinity,reusable?previous.reuseUntil:Infinity);
    state = reusable ? {...previous,runToken:crypto.randomUUID(),useGpu:gpuOption.checked,phase:'running',context,queue,queueHash,reuseUntil,pendingMeasurements:previous.pendingMeasurements.filter(item=>!item.error)} : {id,runToken:crypto.randomUUID(),useGpu:gpuOption.checked,phase:'running',context,queue,queueHash,reuseUntil,cacheRevision:RESULT_CACHE_REVISION,cursor:0,images:[],results:[],featureMeasurements:0,pendingMeasurements:[]};
    if(reusable) sourceStatus.textContent += ` · Reusing ${state.results.length} completed candidates and ${state.pendingMeasurements.length} completed pairs.`;
    if (!queue.length) {
      state.phase = 'finished';
      setStatus('No excluded candidates are available at this location.');
      await persist(); updateControls(); return;
    }
    setStatus(`Found ${queue.length} candidates and ${context.visualReferences.length} location reference(s).`); updateControls(); void process();
  };

  const restore = async () => {
    if (state) return;
    const context = getSceneContext(), key=stableRunKey(context);
    const saved = await store.get(`active:v2:${key}`).catch(() => null) || await store.get(`active:${context.sourceContextKey}`).catch(() => null);
    if (state || !isSceneCurrent(context) || !saved?.context || stableRunKey(saved.context) !== key || !Array.isArray(saved.queue) || !Array.isArray(saved.results) || !Array.isArray(saved.images)) return;
    gpuOption.checked=Boolean(saved.useGpu);
    let phase=saved.phase==='running'?'paused':saved.phase;
    if(phase==='paused' && (saved.cacheRevision!==RESULT_CACHE_REVISION || !Number.isFinite(saved.reuseUntil) || saved.reuseUntil<=Date.now()))phase='expired';
    state = { ...saved, runToken:crypto.randomUUID(), context:{...saved.context,loadEpoch:context.loadEpoch,sourceContextKey:context.sourceContextKey}, phase };
    setStatus(phase==='paused' ? 'A previous run was restored in paused state. Review the current location, then resume.' : phase==='expired' ? 'The saved snapshot has expired. Start a fresh run; the old results remain available for export.' : `Restored ${phase} run.`);
    updateControls();
  };
  toggle.addEventListener('click', () => { const open = panel.hidden; panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); if (open) { setStatus(state ? status.textContent : 'Research mode is idle. Processing never starts automatically.'); updateControls(); void restore(); } else onPreview?.(null); });
  start.addEventListener('click', () => void begin());
  pause.addEventListener('click', () => { if (!state || state.phase !== 'running') return; state.phase = 'paused'; pool?.pause(); setStatus('Paused. Active image pairs finish; queued pairs will resume.'); void persist(); updateControls(); });
  gpuOption.addEventListener('change',()=>{
    if(state?.phase!=='paused')return;
    if(processing && poolInfo?.active!==0){gpuOption.checked=Boolean(state.useGpu);return;}
    state.useGpu=gpuOption.checked;switchGpuMode(state.useGpu);void persist();
  });
  resume.addEventListener('click', () => { if (!state || state.phase !== 'paused') return; if(state.cacheRevision!==RESULT_CACHE_REVISION || !Number.isFinite(state.reuseUntil) || state.reuseUntil<=Date.now()){stopRun('The saved snapshot has expired. Start a fresh run; the old results remain available for export.');return;} state.phase = 'running'; setStatus('Resuming the deterministic queue.'); pool?.resume(); updateControls(); if(!processing) void process(); });
  function stopRun(message) {
    if(!state || state.phase==='cancelled')return;
    state.phase='cancelled';runAbort?.abort();gpuPool?.cancel();void releaseGpuWorker();pool?.cancel();
    cacheCleanup=Promise.resolve(featureCache?.close());featureCache=null;onPreview?.(null);setStatus(message);void persist();updateControls();
  }
  cancel.addEventListener('click', () => stopRun('Cancelled. No result was applied to the panorama.'));
  globalThis.addEventListener?.('pagehide',()=>{if(state && ['running','paused','pausing'].includes(state.phase))stopRun('Stopped: the research page was closed.');});
  parallelism.addEventListener('input', () => { updateMemoryEstimate(); const value=Number(parallelism.value); if (parallelism.value!=='' && Number.isInteger(value) && value>=1 && value<=10) updateEffectiveLimit(); });
  parallelism.addEventListener('change', () => { normalizeParallelism(); updateMemoryEstimate(); updateEffectiveLimit(); });
  exportButton.addEventListener('click', () => { void exportCombined(); });
  layer.addEventListener('change', () => onSyntheticLayerChange?.(layer.checked));
  preview.addEventListener('change', () => {
    if (!preview.checked) { onPreview?.(null); return; }
    const result=[...(state?.results || [])].reverse().find(item=>item.measurement?.pose?.kind==='projective');
    const candidate=state?.queue?.find(item=>imageIdentity(item.candidate)===result?.imageId)?.candidate;
    const reference=state?.context?.visualReferences?.find(item=>imageIdentity(item)===result?.measurement?.referenceId);
    if(candidate && reference && isSceneCurrent(state.context))onPreview?.({candidate,reference,referenceId:imageIdentity(reference),context:state.context,estimate:result.measurement.pose});
  });
  updateMemoryEstimate(); updateControls();
  return {
    async exportSnapshot(){
      const context=getSceneContext();
      const current=state && stableRunKey(state.context)===stableRunKey(context) ? state : (await store.get(`active:v2:${stableRunKey(context)}`) || await store.get(`active:${context.sourceContextKey}`));
      if(!current)return null;
      if(current.context?.locationKey!==context.locationKey || current.context?.rover!==context.rover || Number(current.context?.sol)!==context.sol)throw Error('research-context-mismatch');
      return {...structuredClone(current),algorithm:ALGORITHM};
    },
    async exportSnapshots(){
      const snapshots=await store.getAll();
      if(state){const index=snapshots.findIndex(item=>item.id===state.id);const active={...structuredClone(state),algorithm:ALGORITHM};if(index>=0)snapshots[index]=active;else snapshots.push(active)}
      return snapshots;
    },
    refreshControls:updateControls,
  };
}
