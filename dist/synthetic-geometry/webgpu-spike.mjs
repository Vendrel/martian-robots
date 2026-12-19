// Experimental only: callers must compare against CPU and measure end-to-end.
// This module is not selected by the production matcher.
const shader = `
struct Params { na:u32, nb:u32, reverse:u32, _padding:u32 };
@group(0) @binding(0) var<storage,read> a:array<u32>;
@group(0) @binding(1) var<storage,read> b:array<u32>;
@group(0) @binding(2) var<storage,read_write> output:array<u32>;
@group(0) @binding(3) var<uniform> p:Params;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>) {
 let i=id.x; let rows=select(p.na,p.nb,p.reverse==1u); let cols=select(p.nb,p.na,p.reverse==1u);
 if(i>=rows){return;} var first=0xffffffffu; var second=0xffffffffu; var index=0xffffffffu;
 for(var j=0u;j<cols;j++) { var d=0u;
  for(var k=0u;k<128u;k++){var av:u32; var bv:u32; if(p.reverse==1u){av=a[j*128u+k];bv=b[i*128u+k];}else{av=a[i*128u+k];bv=b[j*128u+k];} let delta=i32(av)-i32(bv);d+=u32(delta*delta);}
  if(d<first){second=first;first=d;index=j;}else if(d<second){second=d;}
 }
 output[i*3u]=first;output[i*3u+1u]=second;output[i*3u+2u]=index;
}`;
let instance;
async function withTimeout(promise, ms) {
  let timer;
  try { return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('webgpu-timeout')),ms);})]); }
  finally { clearTimeout(timer); }
}
async function deviceAndPipeline() {
  if (!navigator.gpu) throw Error('webgpu-unavailable');
  if (!instance) {
    const pending=(async()=>{
      const adapter=await navigator.gpu.requestAdapter(); if(!adapter)throw Error('webgpu-adapter-unavailable');
      const device=await adapter.requestDevice();
      device.lost.then(()=>{if(instance===pending)instance=null;});
      try {
        const module=device.createShaderModule({code:shader});
        const pipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});
        return {device,pipeline};
      } catch(error) {device.destroy();throw error;}
    })();
    instance=pending;
    void pending.catch(()=>{if(instance===pending)instance=null;});
  }
  return instance;
}
// Disposal invalidates the device even if adapter initialization is still pending.
export function disposeGpu() {
  const pending=instance;instance=null;
  if(pending)void pending.then(({device})=>device.destroy()).catch(()=>{});
}
export function integerDescriptors(features) {
  const values=features?.descriptors;
  return values instanceof Float32Array && values.length===features.points.length*128 && values.every(v=>Number.isInteger(v)&&v>=0&&v<=255);
}
export async function gpuTopTwo(a,b) {
  if(!integerDescriptors(a)||!integerDescriptors(b))throw Error('webgpu-noninteger-descriptors');
  const na=a.points.length,nb=b.points.length;
  if(na<2||nb<2)throw Error('webgpu-insufficient-descriptors');
  let device,pipeline;
  try { ({device,pipeline}=await withTimeout(deviceAndPipeline(),15000)); }
  catch(error) { disposeGpu(); throw error; }
  const buffers=[];
  const create=(size,usage)=>{if(size>device.limits.maxStorageBufferBindingSize)throw Error('webgpu-buffer-limit');const buffer=device.createBuffer({size,usage});buffers.push(buffer);return buffer;};
  device.pushErrorScope('out-of-memory');
  device.pushErrorScope('validation');
  let scopeCount=2;
  try {
    const ba=create(a.descriptors.length*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),bb=create(b.descriptors.length*4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(ba,0,Uint32Array.from(a.descriptors));device.queue.writeBuffer(bb,0,Uint32Array.from(b.descriptors));
    const encoder=device.createCommandEncoder(), reads=[];
    for(const reverse of [0,1]){
      const count=reverse?nb:na, size=count*12;
      if(Math.ceil(count/64)>device.limits.maxComputeWorkgroupsPerDimension)throw Error('webgpu-workgroup-limit');
      const out=create(size,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),read=create(size,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST),params=create(16,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
      device.queue.writeBuffer(params,0,new Uint32Array([na,nb,reverse,0]));
      const bind=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:ba}},{binding:1,resource:{buffer:bb}},{binding:2,resource:{buffer:out}},{binding:3,resource:{buffer:params}}]});
      const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.dispatchWorkgroups(Math.ceil(count/64));pass.end();encoder.copyBufferToBuffer(out,0,read,0,size);reads.push(read);
    }
    device.queue.submit([encoder.finish()]);
    await withTimeout(Promise.race([Promise.all(reads.map(b=>b.mapAsync(GPUMapMode.READ))),device.lost.then(()=>{throw Error('webgpu-device-lost');})]),15000);
    const output=reads.map(b=>new Uint32Array(b.getMappedRange().slice(0)));
    const validation=await withTimeout(device.popErrorScope(),1000); scopeCount--;
    const memoryError=await withTimeout(device.popErrorScope(),1000); scopeCount--;
    if(validation || memoryError)throw Error(`webgpu-error: ${(validation || memoryError).message}`);
    return output;
  } catch(error) { while(scopeCount-->0) await withTimeout(device.popErrorScope(),1000).catch(()=>{}); disposeGpu(); throw error; }
  finally { buffers.forEach(buffer=>buffer.destroy()); }
}

// Explicit experiment only; any failure recomputes the entire pair on the CPU.
export async function matchFeaturesGpuOrCpu(a,b, isCancelled = () => false) {
  const { matchFeatures } = await import('./landmark-matcher.mjs');
  try {
    const [forward,reverse]=await gpuTopTwo(a,b), matches=[];
    for(let i=0;i<a.points.length;i++) {
      const j=forward[3*i+2];
      if(j<b.points.length && reverse[3*j+2]===i && forward[3*i]<.5625*forward[3*i+1] && reverse[3*j]<.5625*reverse[3*j+1])
        matches.push({source:a.points[i],target:b.points[j],distance:forward[3*i]});
    }
    matches.sort((x,y)=>x.distance-y.distance);
    const usedA=new Set(),usedB=new Set();
    return {backend:'webgpu-experimental',matches:matches.filter(m=>{
      const ak=`${Math.round(m.source.x*10)},${Math.round(m.source.y*10)}`,bk=`${Math.round(m.target.x*10)},${Math.round(m.target.y*10)}`;
      if(usedA.has(ak)||usedB.has(bk))return false;usedA.add(ak);usedB.add(bk);return true;
    })};
  } catch(error) { if(isCancelled())throw Error('gpu-run-cancelled'); return {backend:'cpu-fallback',reason:String(error?.message||error),matches:matchFeatures(a,b)}; }
}
