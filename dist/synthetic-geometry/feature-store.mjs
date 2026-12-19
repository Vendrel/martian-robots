// Research features only: never store source pixels or accepted sidecars here.
const DATABASE='martian-robots-research-features/v2';
const TTL=24*60*60*1000, MAX_BYTES=512*1048576;
// Previous versions used one temporary database per run. Delete only expired
// databases whose Web Lock proves that no other tab still owns them.
async function cleanupExpiredLegacy(now) {
  if(!navigator.locks?.request || !indexedDB.databases)return;
  for(const entry of await indexedDB.databases()) {
    const name=entry.name||'', match=/^martian-robots-feature-cache-v1:(\d+):[0-9a-f-]{36}$/.exec(name);
    if(!match || Number(match[1])+TTL>now())continue;
    await navigator.locks.request(name,{ifAvailable:true},async lock=>{
      if(!lock)return;
      await new Promise((resolve,reject)=>{const request=indexedDB.deleteDatabase(name);request.onsuccess=()=>resolve();request.onerror=()=>reject(request.error);request.onblocked=()=>reject(Error('legacy-feature-cleanup-blocked'));});
    }).catch(()=>{});
  }
}

export async function createFeatureStore(_runId, {databaseName=DATABASE, now=()=>Date.now(), limitBytes}={}) {
  const estimate=await navigator.storage?.estimate?.();
  const quota=Number(estimate?.quota)||0, usage=Number(estimate?.usage)||0;
  // Existing records already count against usage, so include their allowance
  // when determining the maximum; transaction-level eviction enforces it.
  const limit=limitBytes ?? Math.min(MAX_BYTES,Math.floor(quota*.1),Math.max(0,quota-usage)+MAX_BYTES);
  if(limit<1048576 && limitBytes===undefined)throw Error('feature-storage-quota-unavailable');
  await cleanupExpiredLegacy(now).catch(()=>{});
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,1);
    request.onupgradeneeded=()=>{request.result.createObjectStore('features');request.result.createObjectStore('index',{keyPath:'key'});};
    request.onerror=()=>reject(request.error||Error('feature-storage-open-failed'));
    request.onsuccess=()=>resolve(request.result);
  });
  db.onversionchange=()=>db.close();let closed=false;
  return {
    async get(key) {
      return new Promise((resolve,reject)=>{
        if(closed)return reject(Error('feature-storage-closed'));
        const tx=db.transaction(['features','index'],'readwrite'), index=tx.objectStore('index'),features=tx.objectStore('features');let result=null;
        const request=index.get(key);
        request.onsuccess=()=>{const meta=request.result;if(!meta)return;if(!Number.isFinite(meta.expiresAt)||!Number.isSafeInteger(meta.size)||meta.size<0||meta.expiresAt<=now()){index.delete(key);features.delete(key);return;}meta.accessedAt=now();index.put(meta);const read=features.get(key);read.onsuccess=()=>{result=read.result||null;};};
        tx.oncomplete=()=>resolve(result);tx.onerror=tx.onabort=()=>reject(tx.error||Error('feature-storage-read-failed'));
      });
    },
    async put(key,value,size) {
      if(!Number.isSafeInteger(size)||size<0||size>limit)throw Error('feature-storage-limit');
      return new Promise((resolve,reject)=>{
        if(closed)return reject(Error('feature-storage-closed'));
        const tx=db.transaction(['features','index'],'readwrite'),index=tx.objectStore('index'),features=tx.objectStore('features'),rows=[];let total=0;
        const cursor=index.openCursor();cursor.onsuccess=()=>{
          const item=cursor.result;
          if(item){const row=item.value;if(row.key!==key){if(!Number.isFinite(row.expiresAt)||!Number.isFinite(row.accessedAt)||!Number.isSafeInteger(row.size)||row.size<0||row.expiresAt<=now()){index.delete(row.key);features.delete(row.key);}else{rows.push(row);total+=row.size;}}item.continue();return;}
          rows.sort((a,b)=>a.accessedAt-b.accessedAt);
          while(total+size>limit&&rows.length){const oldest=rows.shift();total-=oldest.size;index.delete(oldest.key);features.delete(oldest.key);}
          features.put(value,key);index.put({key,size,accessedAt:now(),expiresAt:now()+TTL});
        };
        tx.oncomplete=()=>resolve();tx.onerror=tx.onabort=()=>reject(tx.error||Error('feature-storage-write-failed'));
      });
    },
    async close(){if(!closed){closed=true;db.close();}},
    get limit(){return limit;},
  };
}
