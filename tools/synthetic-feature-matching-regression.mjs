import assert from 'node:assert/strict';
import { matchFeatures } from '../dist/synthetic-geometry/landmark-matcher.mjs';
function reference(a,b) {
  const forward=a.points.map((_,i)=>b.points.map((_,j)=>[distance(a,i,b,j),j]).sort((x,y)=>x[0]-y[0]||x[1]-y[1]));
  const reverse=b.points.map((_,j)=>a.points.map((_,i)=>[distance(a,i,b,j),i]).sort((x,y)=>x[0]-y[0]||x[1]-y[1]));
  const result=[];
  for(let i=0;i<a.points.length;i++){const row=forward[i];if(row.length<2)continue;const [d,j]=row[0],back=reverse[j];if(back.length>=2&&back[0][1]===i&&d<.5625*row[1][0]&&d<.5625*back[1][0])result.push({source:a.points[i],target:b.points[j],distance:d});}
  result.sort((x,y)=>x.distance-y.distance);const aa=new Set(),bb=new Set();
  return result.filter(m=>{const x=`${Math.round(m.source.x*10)},${Math.round(m.source.y*10)}`,y=`${Math.round(m.target.x*10)},${Math.round(m.target.y*10)}`;if(aa.has(x)||bb.has(y))return false;aa.add(x);bb.add(y);return true;});
}
function distance(a,i,b,j){let d=0;for(let k=0;k<128;k++){const x=a.descriptors[i*128+k]-b.descriptors[j*128+k];d+=x*x;}return d;}
let seed=123456;const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
function features(n,mode){return {points:Array.from({length:n},(_,i)=>({x:i%3,y:i})),descriptors:Float32Array.from({length:n*128},()=>mode==='zero'?0:random()%8)};}
for(const mode of ['zero','random'])for(let n=0;n<12;n++)for(let m=0;m<12;m++){const a=features(n,mode),b=features(m,mode);assert.deepEqual(matchFeatures(a,b),reference(a,b));}
const a=features(5,'random');assert.deepEqual(matchFeatures(a,a),reference(a,a));
console.log('synthetic feature matching regressions: passed');
const { matchFeaturesGpuOrCpu } = await import('../dist/synthetic-geometry/webgpu-spike.mjs');
const fallbackA=features(4,'random'), fallbackB=features(5,'random');
fallbackA.descriptors[0]=0.5;
const fallback=await matchFeaturesGpuOrCpu(fallbackA,fallbackB);
assert.equal(fallback.backend,'cpu-fallback');
assert.deepEqual(fallback.matches,matchFeatures(fallbackA,fallbackB));
const integerA=features(4,'random'),integerB=features(5,'random');
const missingGpu=await matchFeaturesGpuOrCpu(integerA,integerB);
assert.equal(missingGpu.backend,'cpu-fallback');
assert.deepEqual(missingGpu.matches,matchFeatures(integerA,integerB));
const boundaryA={points:[{x:0,y:0},{x:1,y:0}],descriptors:new Float32Array(256)};
const boundaryB={points:[{x:0,y:0},{x:1,y:0}],descriptors:new Float32Array(256)};
boundaryA.descriptors[128]=100;boundaryB.descriptors[0]=3;boundaryB.descriptors[128]=4;
assert.deepEqual(matchFeatures(boundaryA,boundaryB),reference(boundaryA,boundaryB));
assert.ok(!matchFeatures(boundaryA,boundaryB).some(m=>m.source===boundaryA.points[0]),'ratio equality is rejected');

await assert.rejects(matchFeaturesGpuOrCpu(integerA,integerB,()=>true),/gpu-run-cancelled/);
