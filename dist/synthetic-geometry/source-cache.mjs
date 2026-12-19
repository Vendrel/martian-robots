// A short-lived research snapshot; canonical NASA manifests remain separate.
const DATABASE='martian-robots-research-sources/v1', TTL=24*60*60*1000, MAX_BYTES=64*1048576;
export function validResearchSol(sol,items){
  return Number.isInteger(sol)&&sol>0&&Array.isArray(items)&&items.length>0&&items.every(item=>item&&Number(item.sol)===sol&&String(item.mission||'').toLowerCase()==='msl');
}
export function createResearchSourceCache({databaseName=DATABASE,now=()=>Date.now(),limitBytes=MAX_BYTES,timeoutMs=5000}={}) {
  const pending=new Map();
  async function bounded(promise){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('source-cache-timeout')),timeoutMs);})]);}finally{clearTimeout(timer);}}
  async function open(){return new Promise((resolve,reject)=>{const request=indexedDB.open(databaseName,1);request.onupgradeneeded=()=>request.result.createObjectStore('sols',{keyPath:'sol'});request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||Error('source-cache-open-failed'));});}
  async function read(sol){const db=await open();return new Promise((resolve,reject)=>{const tx=db.transaction('sols','readonly'),request=tx.objectStore('sols').get(sol);let result=null;request.onsuccess=()=>{const row=request.result;if(row&&row.expiresAt>now()&&validResearchSol(sol,row.items))result={items:row.items,expiresAt:row.expiresAt};};tx.oncomplete=()=>{db.close();resolve(result);};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('source-cache-read-failed'));};});}
  async function write(sol,items){
    if(!validResearchSol(sol,items))return;
    const bytes=new TextEncoder().encode(JSON.stringify(items)).byteLength;if(bytes>limitBytes)throw Error('source-cache-limit');
    const db=await open();return new Promise((resolve,reject)=>{
      const tx=db.transaction('sols','readwrite'),store=tx.objectStore('sols'),rows=[];let total=0;const cursor=store.openCursor();
      cursor.onsuccess=()=>{const item=cursor.result;if(item){const row=item.value;if(row.sol!==sol){if(!Number.isFinite(row.expiresAt)||!Number.isFinite(row.createdAt)||!Number.isSafeInteger(row.bytes)||row.bytes<0||row.expiresAt<=now())store.delete(row.sol);else{rows.push({sol:row.sol,bytes:row.bytes,createdAt:row.createdAt});total+=row.bytes;}}item.continue();return;}rows.sort((a,b)=>a.createdAt-b.createdAt);while(total+bytes>limitBytes&&rows.length){const oldest=rows.shift();total-=oldest.bytes;store.delete(oldest.sol);}store.put({sol,items,bytes,createdAt:now(),expiresAt:now()+TTL});};
      tx.oncomplete=()=>{db.close();resolve();};tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||Error('source-cache-write-failed'));};
    });
  }
  return {
    load(sol,fetchSol){
      if(pending.has(sol))return pending.get(sol);
      const task=(async()=>{let cacheError=null,cached=null;try{cached=await bounded(read(sol));}catch(error){cacheError=String(error?.message||error);}
        if(cached)return {...cached,source:'cache',cacheError};
        const items=await fetchSol(sol),expiresAt=now()+TTL;
        if(!Array.isArray(items) || items.some(item=>!item || Number(item.sol)!==sol || String(item.mission||'').toLowerCase()!=='msl'))throw Error('source-metadata-invalid');
        if(validResearchSol(sol,items))try{await bounded(write(sol,items));}catch(error){cacheError=String(error?.message||error);}
        return {items,expiresAt,source:'network',cacheError};})();
      pending.set(sol,task);task.finally(()=>pending.delete(sol)).catch(()=>{});return task;
    },
  };
}
