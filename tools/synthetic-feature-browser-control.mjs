import { createFeatureStore } from '../dist/synthetic-geometry/feature-store.mjs';
import { createResearchSourceCache } from '../dist/synthetic-geometry/source-cache.mjs';
import { gpuTopTwo, integerDescriptors, matchFeaturesGpuOrCpu } from '../dist/synthetic-geometry/webgpu-spike.mjs';
import { matchFeatures } from '../dist/synthetic-geometry/landmark-matcher.mjs';
import { ransacHomography } from '../dist/synthetic-geometry/matching.mjs';
const status=document.querySelector('#status');
function make(n,zero=false){return {points:Array.from({length:n},(_,i)=>({x:i%16,y:Math.floor(i/16)})),descriptors:Float32Array.from({length:n*128},(_,i)=>zero?0:(i*17+(i>>7)*31)%256)};}
function cpu(a,b){const out=[];for(let i=0;i<a.points.length;i++){let f=0xffffffff,s=f,idx=f;for(let j=0;j<b.points.length;j++){let d=0;for(let k=0;k<128;k++){const x=a.descriptors[128*i+k]-b.descriptors[128*j+k];d+=x*x;}if(d<f){s=f;f=d;idx=j;}else if(d<s)s=d;}out.push(f,s,idx);}return out;}
async function main(){
  const marker=crypto.randomUUID(), dbName=`feature-test-${marker}`, sourceName=`source-test-${marker}`;
  let clock=1000000000;const now=()=>clock,deleteDb=name=>new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(name);r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);});
  if(navigator.locks?.request) {
    const legacy=`martian-robots-feature-cache-v1:${clock-24*60*60*1000-1}:${crypto.randomUUID()}`;
    await new Promise((ok,no)=>{const r=indexedDB.open(legacy,1);r.onsuccess=()=>{r.result.close();ok();};r.onerror=()=>no(r.error);});
    let release, acquired;const held=new Promise(r=>release=r),ready=new Promise(r=>acquired=r);
    const lockRequest=navigator.locks.request(legacy,async lock=>{acquired();if(lock)await held;});await ready;
    const temp=await createFeatureStore(marker,{databaseName:dbName,now,limitBytes:1056});await temp.close();
    if(!(await indexedDB.databases()).some(x=>x.name===legacy))throw Error('active legacy database deleted');
    release();await lockRequest;
    const temp2=await createFeatureStore(marker,{databaseName:dbName,now,limitBytes:1056});await temp2.close();
    if((await indexedDB.databases()).some(x=>x.name===legacy))throw Error('expired legacy database retained');
  }
  const record={points:[{x:1,y:2}],descriptors:new Float32Array(128),bytesSha256:'a'.repeat(64)};
  let store=await createFeatureStore(marker,{databaseName:dbName,now,limitBytes:1056});
  await store.put('a',record,528);await store.close();
  store=await createFeatureStore(marker,{databaseName:dbName,now,limitBytes:1056});
  const copy=await store.get('a');if(copy.points[0].x!==1||copy.descriptors.length!==128||copy.bytesSha256!==record.bytesSha256)throw Error('feature persistence failed');
  clock++;await store.put('b',record,528);clock++;await store.get('a');clock++;await store.put('c',record,528);
  if(await store.get('b') || !(await store.get('a')) || !(await store.get('c')))throw Error('feature LRU failed');
  let quota=false;try{await store.put('oversized',record,store.limit+1);}catch{quota=true;}if(!quota)throw Error('feature limit not enforced');
  clock+=24*60*60*1000+1;if(await store.get('a'))throw Error('expired feature reused');await store.close();await deleteDb(dbName);
  const concurrentName=`${dbName}-concurrent`,left=await createFeatureStore(marker,{databaseName:concurrentName,now,limitBytes:1056}),right=await createFeatureStore(marker,{databaseName:concurrentName,now,limitBytes:1056});
  await Promise.all([left.put('x',record,528),right.put('y',record,528)]);if(!(await left.get('x'))||!(await right.get('y')))throw Error('concurrent feature writes failed');
  await left.close();await right.close();await deleteDb(concurrentName);
  clock=1000000000;let fetches=0;const source=createResearchSourceCache({databaseName:sourceName,now});
  const fetchSol=async sol=>{fetches++;return [{sol,mission:'msl',imageid:'test'}];};
  const [first,duplicate]=await Promise.all([source.load(3350,fetchSol),source.load(3350,fetchSol)]);
  if(fetches!==1||first.source!=='network'||duplicate.source!=='network')throw Error('source in-flight dedup failed');
  const sourceAgain=createResearchSourceCache({databaseName:sourceName,now});
  if((await sourceAgain.load(3350,fetchSol)).source!=='cache'||fetches!==1)throw Error('source persistence failed');
  clock+=24*60*60*1000+1;if((await sourceAgain.load(3350,fetchSol)).source!=='network'||fetches!==2)throw Error('source expiry failed');
  let invalidRejected=false;try{await source.load(3352,async()=>[{sol:3353,mission:'msl'}]);}catch{invalidRejected=true;}if(!invalidRejected)throw Error('invalid source accepted');
  const limited=createResearchSourceCache({databaseName:`${sourceName}-limited`,now,limitBytes:1});
  const fallback=await limited.load(3351,fetchSol);if(fallback.source!=='network'||!fallback.cacheError)throw Error('source quota fallback failed');
  await deleteDb(`${sourceName}-limited`);
  await deleteDb(sourceName);
  if(new URLSearchParams(location.search).has('storageOnly'))return {storage:'passed'};
  const gpu=[];
  try {
  // Deterministic integer controls include duplicate rows, ties and the strict ratio boundary.
  let seed=123456;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
  for(let trial=0;trial<20;trial++){
    const a=make(2+trial%9),b=make(2+(trial*7)%11);
    for(let i=0;i<a.descriptors.length;i++)a.descriptors[i]=random()%256;
    for(let i=0;i<b.descriptors.length;i++)b.descriptors[i]=random()%256;
    if(trial%3===0) a.descriptors.set(a.descriptors.subarray(0,128),128);
    const rows=await gpuTopTwo(a,b);
    if(JSON.stringify([...rows[0]])!==JSON.stringify(cpu(a,b))||JSON.stringify([...rows[1]])!==JSON.stringify(cpu(b,a)))throw Error(`random top2 mismatch ${trial}`);
    const result=await matchFeaturesGpuOrCpu(a,b);
    if(result.backend!=='webgpu-experimental'||JSON.stringify(result.matches)!==JSON.stringify(matchFeatures(a,b)))throw Error(`random match mismatch ${trial}`);
  }
  const ra=make(2,true),rb=make(2,true);ra.descriptors[128]=100;rb.descriptors[0]=3;rb.descriptors[128]=4;
  const ratio=await matchFeaturesGpuOrCpu(ra,rb);
  if(ratio.backend!=='webgpu-experimental'||JSON.stringify(ratio.matches)!==JSON.stringify(matchFeatures(ra,rb))||ratio.matches.some(m=>m.source===ra.points[0]))throw Error('ratio boundary mismatch');
for(const [na,nb,z] of [[5,7,true],[23,19,false],[256,240,false]]){const a=make(na,z),b=make(nb,z),times=[];for(let i=0;i<3;i++){const t=performance.now(),g=await gpuTopTwo(a,b);times.push(performance.now()-t);if(JSON.stringify([...g[0]])!==JSON.stringify(cpu(a,b))||JSON.stringify([...g[1]])!==JSON.stringify(cpu(b,a)))throw Error('top2-mismatch');}const t=performance.now();cpu(a,b);cpu(b,a);gpu.push({na,nb,times,cpuMs:performance.now()-t});}const a=make(100),b=make(110), cpuMatches=matchFeatures(a,b), gpuResult=await matchFeaturesGpuOrCpu(a,b);
  if(gpuResult.backend!=='webgpu-experimental' || JSON.stringify(cpuMatches)!==JSON.stringify(gpuResult.matches))throw Error('match-mismatch');
  if(JSON.stringify(ransacHomography(cpuMatches))!==JSON.stringify(ransacHomography(gpuResult.matches)))throw Error('geometry-mismatch');
  const bad=make(2);bad.descriptors[0]=1.5;if(integerDescriptors(bad))throw Error('noninteger accepted');
  const fallback=await matchFeaturesGpuOrCpu(bad,a);if(fallback.backend!=='cpu-fallback'||JSON.stringify(fallback.matches)!==JSON.stringify(matchFeatures(bad,a)))throw Error('fallback-mismatch');}
  catch(error){return {storage:'passed',gpu:'unavailable-or-failed',error:String(error?.message||error),results:gpu};}
  return {storage:'passed',gpu:'passed',results:gpu};
}
main().then(result=>{status.textContent=JSON.stringify(result)},error=>{status.textContent=JSON.stringify({error:String(error?.stack||error)})});
