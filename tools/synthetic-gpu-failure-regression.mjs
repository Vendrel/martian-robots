import assert from 'node:assert/strict';
import { matchFeaturesGpuOrCpu,disposeGpu } from '../dist/synthetic-geometry/webgpu-spike.mjs';
import { matchFeatures } from '../dist/synthetic-geometry/landmark-matcher.mjs';
const originalNavigator=Object.getOwnPropertyDescriptor(globalThis,'navigator');
const previousBufferUsage=globalThis.GPUBufferUsage, previousMapMode=globalThis.GPUMapMode;
globalThis.GPUBufferUsage={STORAGE:1,COPY_DST:2,COPY_SRC:4,MAP_READ:8,UNIFORM:16};globalThis.GPUMapMode={READ:1};
const features=()=>({points:[{x:0,y:0},{x:1,y:1}],descriptors:new Float32Array(256)});
const a=features(),b=features();let destroyedBuffers=0,deviceDestroyed=0;
function makeDevice({failPipeline=false}={}) {
 const pass={setPipeline(){},setBindGroup(){},dispatchWorkgroups(){},end(){}};
 return {lost:Promise.resolve({reason:'test-lost'}),limits:{maxStorageBufferBindingSize:1048576,maxComputeWorkgroupsPerDimension:65535},queue:{writeBuffer(){},submit(){}},
  createShaderModule(){return {};},async createComputePipelineAsync(){if(failPipeline)throw Error('pipeline-failed');return {getBindGroupLayout(){return {};}};},
  pushErrorScope(){},async popErrorScope(){return null;},createBuffer(){return {mapAsync:()=>new Promise(()=>{}),destroy(){destroyedBuffers++;}};},
  createBindGroup(){return {};},createCommandEncoder(){return {beginComputePass(){return pass;},copyBufferToBuffer(){},finish(){return {};}};},destroy(){deviceDestroyed++;}};
}
try {
 let device=makeDevice();Object.defineProperty(globalThis,'navigator',{configurable:true,value:{gpu:{requestAdapter:async()=>({requestDevice:async()=>device})}}});
 const lost=await matchFeaturesGpuOrCpu(a,b);assert.equal(lost.backend,'cpu-fallback');assert.equal(lost.reason,'webgpu-device-lost');assert.deepEqual(lost.matches,matchFeatures(a,b));assert.ok(destroyedBuffers>0,'buffers are destroyed on device loss');
 device=makeDevice({failPipeline:true});const failed=await matchFeaturesGpuOrCpu(a,b);assert.equal(failed.backend,'cpu-fallback');assert.match(failed.reason,/pipeline-failed/);assert.equal(deviceDestroyed,1,'failed initialization destroys its device');
 await assert.rejects(matchFeaturesGpuOrCpu(a,b,()=>true),/gpu-run-cancelled/);
 console.log('synthetic GPU failure regressions: passed');
} finally {disposeGpu();if(originalNavigator)Object.defineProperty(globalThis,'navigator',originalNavigator);else delete globalThis.navigator;if(previousBufferUsage===undefined)delete globalThis.GPUBufferUsage;else globalThis.GPUBufferUsage=previousBufferUsage;if(previousMapMode===undefined)delete globalThis.GPUMapMode;else globalThis.GPUMapMode=previousMapMode;}
