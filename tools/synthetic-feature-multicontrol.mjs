import {extractImage,matchFeatures} from '../dist/synthetic-geometry/landmark-matcher.mjs';
import {matchFeaturesGpuOrCpu} from '../dist/synthetic-geometry/webgpu-spike.mjs';
import {ransacHomography} from '../dist/synthetic-geometry/matching.mjs';
const status=document.querySelector('#status'),button=document.querySelector('#run');
button.onclick=async()=>{
 const files=Array.from(document.querySelector('#images').files);if(files.length<2){status.textContent='Select at least two files.';return;}
 button.disabled=true;const original=globalThis.fetch,features=[];status.textContent='Extracting…';
 try {
  globalThis.fetch=(url,options)=>{const match=/^https:\/\/local\.test\/(\d+)$/.exec(String(url));return match?Promise.resolve(new Response(files[+match[1]])):original(url,options);};
  for(let i=0;i<files.length;i++)features.push(await extractImage(`https://local.test/${i}`));
  const pairs=[];for(let i=0;i<files.length;i++){pairs.push([i,i]);if(i+1<files.length)pairs.push([i,i+1]);}
  const checks=[];
  for(const [i,j] of pairs){const a=features[i],b=features[j],cpuMs=[],gpuMs=[];let cpu,gpu;
   for(let n=0;n<3;n++){
    let t=performance.now();cpu=matchFeatures(a,b);cpuMs.push(performance.now()-t);
    t=performance.now();gpu=await matchFeaturesGpuOrCpu(a,b);gpuMs.push(performance.now()-t);
    if(gpu.backend!=='webgpu-experimental'||JSON.stringify(cpu)!==JSON.stringify(gpu.matches))throw Error(`GPU pair mismatch or fallback: ${i}/${j} ${gpu.reason||''}`);
    const options={iterations:1000,ransacThreshold:3};
    if(JSON.stringify(ransacHomography(cpu,options))!==JSON.stringify(ransacHomography(gpu.matches,options)))throw Error(`Geometry mismatch: ${i}/${j}`);
   }
   checks.push({files:[files[i].name,files[j].name],sha256:[a.bytesSha256,b.bytesSha256],features:[a.points.length,b.points.length],matches:cpu.length,inliers:ransacHomography(cpu,{iterations:1000,ransacThreshold:3}).inliers.length,cpuMs,gpuMs});
   status.textContent=JSON.stringify({completed:checks.length,total:pairs.length,checks},null,2);
  }
  status.textContent=JSON.stringify({ok:true,checks},null,2);
 }catch(error){status.textContent=JSON.stringify({ok:false,error:String(error?.stack||error)},null,2);}
 finally{globalThis.fetch=original;button.disabled=false;}
};
