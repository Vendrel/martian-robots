function validFeatureSet(value) {
  return !(!/^[0-9a-f]{64}$/.test(value?.bytesSha256 || '') || value.version !== 'opencv-sift-4.10.0-gray-smooth-1024-v1' ||
            !Number.isInteger(value.width) || value.width < 1 || !Number.isInteger(value.height) || value.height < 1 ||
            (value.crop && (!Number.isInteger(value.sourceWidth) || !Number.isInteger(value.sourceHeight) || value.sourceWidth < value.crop.x + value.crop.width || value.sourceHeight < value.crop.y + value.crop.height || value.width !== value.crop.width || value.height !== value.crop.height)) ||
            !Number.isInteger(value.workWidth) || value.workWidth < 1 || !Number.isInteger(value.workHeight) || value.workHeight < 1 ||
            value.scaleX !== value.workWidth / value.width || value.scaleY !== value.workHeight / value.height ||
            value.descriptorType !== 'float32' || value.descriptorLength !== 128 || !Array.isArray(value.points) ||
            !(value.descriptors instanceof Float32Array) || value.descriptors.length !== value.points.length * 128 || !value.descriptors.every(Number.isFinite) ||
            !value.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)));
}

// A run owns this cache and its worker. Cache buffers are cloned, never transferred.
export function createFeatureCache({ createWorker, maxBytes = 512 * 1024 * 1024, secondary = null, onChange = () => {} }) {
  const entries = new Map(), pending = new Map();
  let bytes = 0, hits = 0, diskHits = 0, extractions = 0, recomputations = 0, closed = false, worker, storageError = '', wasmHeapBytes = 0, extracting = false;
  const seen = new Set(), hashes = new Map();
  let serial = Promise.resolve(), abortActive = null, rejectOnClose;
  const closedSignal=new Promise((_,reject)=>{rejectOnClose=reject;});closedSignal.catch(()=>{});
  const notify = () => onChange({ bytes, hits, diskHits, extractions, recomputations, storageError, wasmHeapBytes, extracting, entries:entries.size });
  const extract = (url,crop) => new Promise((resolve, reject) => {
    if (closed) return reject(Error('feature-cache-closed'));
    try { worker ||= createWorker(); } catch (error) { reject(error); return; }
    const id = crypto.randomUUID();
    extracting=true; notify();
    const done = (error, value) => {
      abortActive=null; clearTimeout(timer); worker?.removeEventListener('message', message); worker?.removeEventListener('error', failed); extracting=false;
      if(error) { worker?.terminate(); worker=null; wasmHeapBytes=0; notify(); reject(error); }
      else { if(Number.isSafeInteger(value?.wasmHeapBytes) && value.wasmHeapBytes>=0) wasmHeapBytes=value.wasmHeapBytes; notify(); resolve(value); }
    };
    const message = event => { if(event.data?.id === id) event.data.ok ? done(null,event.data.features) : done(Error(event.data.reason)); };
    const failed = () => done(Error('feature-worker-error'));
    const timer = setTimeout(() => done(Error('feature-worker-timeout')),45000);
    abortActive = () => done(Error('feature-cache-closed'));
    worker.addEventListener('message',message); worker.addEventListener('error',failed);
    worker.postMessage({id,extractUrl:url,...(crop?{extractCrop:crop}:{})});
  });
  return {
    get(url,{crop=null}={}) {
      if (closed) return Promise.reject(Error('feature-cache-closed'));
      if(crop&&(!['x','y','width','height'].every(key=>Number.isInteger(crop[key]))||crop.x<0||crop.y<0||crop.width<1||crop.height<1))return Promise.reject(Error('invalid-feature-crop'));
      const region=crop?{x:crop.x,y:crop.y,width:crop.width,height:crop.height}:null;
      const entryKey=region?`${url}\u0000crop:${JSON.stringify(region)}`:url,storageKey=`opencv-sift-4.10.0-gray-smooth-1024-v1:${entryKey}`;
      if (entries.has(entryKey)) { const value=entries.get(entryKey); entries.delete(entryKey); entries.set(entryKey,value); hits++; notify(); return Promise.resolve(value); }
      if (pending.has(entryKey)) { hits++; notify(); return pending.get(entryKey); }
      const task = serial.then(async () => {
        if (closed) throw Error('feature-cache-closed');
        let value = null;
        if (secondary) {
          try { value = await secondary.get(storageKey); if (value) diskHits++; }
          catch (error) { storageError = String(error?.message || error); }
        }
        let diskValue = Boolean(value);
        if (!value) {
          if (seen.has(entryKey)) recomputations++; seen.add(entryKey); extractions++; notify();
          value = await extract(url,region);
          value.cacheExpiresAt=Date.now()+24*60*60*1000;
        }

        if (closed) throw Error('feature-cache-closed');
        if (!validFeatureSet(value) || JSON.stringify(value.crop||null)!==JSON.stringify(region) || !Number.isFinite(value.cacheExpiresAt) || value.cacheExpiresAt<=Date.now()) {
          if (!diskValue) throw Error('invalid-feature-set');
          storageError='invalid-feature-record'; diskValue=false;
          recomputations++; extractions++; notify();
          value=await extract(url,region);
          value.cacheExpiresAt=Date.now()+24*60*60*1000;
          if (!validFeatureSet(value) || JSON.stringify(value.crop||null)!==JSON.stringify(region)) throw Error('invalid-feature-set');
        }
        const previousHash = hashes.get(url);
        if (previousHash && previousHash !== value.bytesSha256) throw Error('image-bytes-changed-during-run');
        hashes.set(url, value.bytesSha256);
        const size = value.descriptors.byteLength + value.points.length * 64;
        if (secondary && (!storageError || storageError==='invalid-feature-record') && !diskValue) { try { await secondary.put(storageKey,value,size); } catch (error) { storageError=String(error?.message || error); } }
        if (closed) throw Error('feature-cache-closed');
        while (entries.size && bytes + size > maxBytes) { const key=entries.keys().next().value, old=entries.get(key); bytes-=old.descriptors.byteLength+old.points.length*64; entries.delete(key); }
        if (size <= maxBytes) { entries.set(entryKey,value); bytes+=size; }
        notify(); return value;
      });
      serial = task.catch(()=>{}); const result=Promise.race([task,closedSignal]); pending.set(entryKey,result); result.finally(()=>pending.delete(entryKey)).catch(()=>{}); return result;
    },
    close() { if(closed)return Promise.resolve(); closed=true; rejectOnClose(Error('feature-cache-closed')); abortActive?.(); worker?.terminate(); worker=null; entries.clear(); bytes=0; wasmHeapBytes=0; extracting=false; notify(); return secondary?.close().catch(error=>{storageError=`cleanup: ${error?.message || error}`; notify();}); },
  };
}
