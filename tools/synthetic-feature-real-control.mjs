import { extractImage,matchFeatures,measureFeatures } from '../dist/synthetic-geometry/landmark-matcher.mjs';
import { matchFeaturesGpuOrCpu } from '../dist/synthetic-geometry/webgpu-spike.mjs';
import { ransacHomography } from '../dist/synthetic-geometry/matching.mjs';
const status=document.querySelector('#status'),button=document.querySelector('#run');
button.onclick=async()=>{
  const target=document.querySelector('#target').files[0],reference=document.querySelector('#reference').files[0];
  if(!target||!reference){status.textContent='Select both files.';return;}
  button.disabled=true;status.textContent='Running…';
  const originalFetch=globalThis.fetch;
  try {
    globalThis.fetch=(url,options)=>String(url)==='https://local.test/target'?Promise.resolve(new Response(target)):String(url)==='https://local.test/reference'?Promise.resolve(new Response(reference)):originalFetch(url,options);
    const begin=performance.now(),a=await extractImage('https://local.test/target'),b=await extractImage('https://local.test/reference'),extractMs=performance.now()-begin;
    const cpuMs=[],gpuMs=[];let cpuMatches,gpu;
    for(let i=0;i<3;i++){
      let started=performance.now();cpuMatches=matchFeatures(a,b);cpuMs.push(performance.now()-started);
      started=performance.now();gpu=await matchFeaturesGpuOrCpu(a,b);gpuMs.push(performance.now()-started);
      if(JSON.stringify(cpuMatches)!==JSON.stringify(gpu.matches))throw Error('ordered matches differ');
      if(JSON.stringify(ransacHomography(cpuMatches))!==JSON.stringify(ransacHomography(gpu.matches)))throw Error('geometry differs');
    }
    status.textContent=JSON.stringify({hashes:[a.bytesSha256,b.bytesSha256],features:[a.points.length,b.points.length],extractMs,cpuMs,gpuMs,gpuBackend:gpu.backend,gpuFallback:gpu.reason||null,measurement:measureFeatures(a,b).measurement},null,2);
  } catch(error){status.textContent=String(error?.stack||error);}
  finally {globalThis.fetch=originalFetch;button.disabled=false;}
};
