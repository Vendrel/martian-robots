import assert from 'node:assert/strict';
import { createFeatureCache } from '../dist/synthetic-geometry/feature-cache.mjs';
let calls=0, release, lastStats, hash='a'.repeat(64);
class WorkerStub {
  constructor(){this.listeners={};}
  addEventListener(type,fn){this.listeners[type]=fn;}
  removeEventListener(type){delete this.listeners[type];}
  postMessage({id,extractUrl,extractCrop}){calls++;const width=extractCrop?.width||1,height=extractCrop?.height||1;release=()=>this.listeners.message?.({data:{id,ok:true,features:{bytesSha256:hash,width,height,workWidth:1,workHeight:1,scaleX:1/width,scaleY:1/height,descriptorType:'float32',descriptorLength:128,version:'opencv-sift-4.10.0-gray-smooth-1024-v1',points:[{x:0,y:0}],descriptors:new Float32Array(128),url:extractUrl,...(extractCrop?{crop:extractCrop,sourceWidth:1000,sourceHeight:1000}:{})}}});}
  terminate(){}
}
const cache=createFeatureCache({createWorker:()=>new WorkerStub(),maxBytes:576,onChange:s=>lastStats=s});
const first=cache.get('a'), duplicate=cache.get('a');
await new Promise(r=>setImmediate(r)); assert.equal(calls,1); release();
assert.equal(await first,await duplicate); 
const b=cache.get('b'); await new Promise(r=>setImmediate(r)); release(); await b;
const again=cache.get('a'); await new Promise(r=>setImmediate(r)); assert.equal(calls,3); release(); await again;
assert.equal(lastStats.recomputations,1); assert.ok(lastStats.bytes<=576);
const other=cache.get('b'); await new Promise(r=>setImmediate(r)); release(); await other;
hash='b'.repeat(64);
const changed=cache.get('a'); await new Promise(r=>setImmediate(r)); release();
await assert.rejects(changed,/image-bytes-changed-during-run/);
const unfinished=cache.get('c'); await new Promise(r=>setImmediate(r)); cache.close();
await assert.rejects(unfinished,/feature-cache-closed/);
console.log('synthetic feature cache regressions: passed');
let stored=new Map(), diskStats, extractCount=0;
hash='c'.repeat(64);
const secondary={async get(k){return stored.get(k)},async put(k,v){stored.set(k,structuredClone(v));},async close(){stored.clear();}};
const diskCache=createFeatureCache({createWorker:()=>{extractCount++;return new WorkerStub()},secondary,maxBytes:0,onChange:s=>diskStats=s});
const d1=diskCache.get('disk'); await new Promise(r=>setImmediate(r)); release(); await d1;
assert.equal((await diskCache.get('disk')).bytesSha256,hash); assert.equal(diskStats.diskHits,1); assert.equal(diskStats.extractions,1);
stored.set('opencv-sift-4.10.0-gray-smooth-1024-v1:disk',{bad:true});
const d2=diskCache.get('disk');await new Promise(r=>setImmediate(r));release();await d2;
assert.equal(diskStats.storageError,'invalid-feature-record'); assert.equal(diskStats.recomputations,1);
await diskCache.close();assert.equal(stored.size,0);
let failStats;
const badStore={async get(){throw Error('quota-read')},async put(){throw Error('quota-write')},async close(){}};
const fallback=createFeatureCache({createWorker:()=>new WorkerStub(),secondary:badStore,onChange:s=>failStats=s});
const f=fallback.get('fallback');await new Promise(r=>setImmediate(r));release();await f;
assert.match(failStats.storageError,/quota/);await fallback.close();
console.log('synthetic feature storage fallback regressions: passed');
const cropStorage=new Map(),cropStats=[];
const cropCache=createFeatureCache({createWorker:()=>new WorkerStub(),maxBytes:0,secondary:{get:async k=>cropStorage.get(k),put:async(k,v)=>cropStorage.set(k,structuredClone(v)),close:async()=>{}},onChange:value=>cropStats.push(value)});
const region={x:8,y:16,width:20,height:30};const full=cropCache.get('same');await new Promise(r=>setImmediate(r));release();await full;
const partial=cropCache.get('same',{crop:region});await new Promise(r=>setImmediate(r));release();assert.deepEqual((await partial).crop,region);
assert.deepEqual((await cropCache.get('same',{crop:region})).crop,region);assert.equal(cropStorage.size,2);assert.equal(cropStats.at(-1).diskHits,1);
hash='d'.repeat(64);const changedCrop=cropCache.get('same',{crop:{x:1,y:1,width:20,height:30}});await new Promise(r=>setImmediate(r));release();await assert.rejects(changedCrop,/image-bytes-changed-during-run/);
await assert.rejects(cropCache.get('same',{crop:{x:-1,y:0,width:1,height:1}}),/invalid-feature-crop/);await cropCache.close();
console.log('synthetic feature crop cache regressions: passed');
// A stalled IndexedDB operation must not hold Cancel or location change open.
const neverStore={get:()=>new Promise(()=>{}),put:async()=>{},close:async()=>{}};
const stalledCache=createFeatureCache({createWorker:()=>{throw Error('must not start');},secondary:neverStore});
const stalled=stalledCache.get('stalled');await new Promise(r=>setImmediate(r));await stalledCache.close();
await assert.rejects(stalled,/feature-cache-closed/);
