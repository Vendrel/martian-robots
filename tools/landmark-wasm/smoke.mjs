#!/usr/bin/env node
// Isolated build verification. Does not install a runtime backend.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [modulePath, wasmPath] = process.argv.slice(2);
if (!modulePath || !wasmPath) throw Error('usage: node tools/landmark-wasm/smoke.mjs landmark-sift.mjs landmark-sift.wasm');
const factory=(await import(pathToFileURL(resolve(modulePath)).href)).default;
const cv=await factory({wasmBinary:await readFile(wasmPath)});
const width=128,height=128,pixels=Uint8Array.from({length:width*height},(_,i)=>{const x=i%width,y=Math.floor(i/width);return (x*13+y*29+x*y%71)%256;});
const p=cv._malloc(pixels.length);assert.ok(p);
function detect(data){cv.HEAPU8.set(data,p);const n=cv._landmark_sift(p,width,height,1000);assert.ok(n>=0);const pos=cv._landmark_positions()/4,desc=cv._landmark_descriptors()/4;const result={count:n,positions:cv.HEAPF32.slice(pos,pos+n*5),descriptors:cv.HEAPF32.slice(desc,desc+n*128)};cv._landmark_clear();return result;}
try {const a=detect(pixels), b=detect(pixels);assert.ok(a.count>0);assert.equal(a.count,b.count);assert.deepEqual(a.positions,b.positions);assert.deepEqual(a.descriptors,b.descriptors);const heapAfterWarmup=cv.HEAPU8.buffer.byteLength;for(let i=0;i<20;i++)assert.equal(detect(pixels).count,a.count);assert.equal(cv.HEAPU8.buffer.byteLength,heapAfterWarmup,'repeated small detections should reuse WASM memory');cv.HEAPU8.set(pixels,p);assert.ok(cv._landmark_sift(p,width,height,20)<=20,'feature limit must hold even for equal scores');cv._landmark_clear();assert.equal(detect(new Uint8Array(pixels.length)).count,0);assert.equal(cv._landmark_sift(p,1,1,1000),-1);assert.equal(cv._landmark_sift(p,2048,2048,1000),-1);assert.equal(cv._landmark_sift(p,width,height,4001),-1);console.log(JSON.stringify({status:'passed',keypoints:a.count,descriptorLength:a.descriptors.length,heapBytes:cv.HEAPU8.buffer.byteLength}));} finally {cv._landmark_clear();cv._free(p);}
