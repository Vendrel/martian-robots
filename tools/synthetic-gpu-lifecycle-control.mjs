const status=document.querySelector('#status'),worker=new Worker('../dist/synthetic-geometry/gpu-match.worker.js',{type:'module'});
const make=n=>({points:Array.from({length:n},(_,i)=>({x:i%16,y:Math.floor(i/16)})),descriptors:Float32Array.from({length:n*128},(_,i)=>(i*31+(i>>7))%256),width:512,height:512,workWidth:512,workHeight:512,scaleX:1,scaleY:1});
const pair={target:make(256),reference:make(256)},events=[];let disposed=false;
const waitFor=(predicate,timeout=5000)=>new Promise((resolve,reject)=>{const start=performance.now(),poll=()=>{const found=events.find(predicate);if(found)return resolve(found);if(performance.now()-start>timeout)return reject(Error('worker-timeout'));setTimeout(poll,10);};poll();});
worker.onmessage=e=>{events.push(e.data);if(e.data?.type==='gpu-disposed')disposed=true;else if(disposed)events.push({type:'unexpected-after-disposal'});};
worker.onerror=e=>{events.push({type:'error',message:e.message});};
try {
 worker.postMessage({id:'first',trace:{runId:'test',epoch:1,pairId:'first'},featurePair:pair});
 const first=await waitFor(x=>x.id==='first');if(!first.ok)throw Error(first.reason||'first-job-failed');
 worker.postMessage({id:'second',trace:{runId:'test',epoch:1,pairId:'second'},featurePair:pair});worker.postMessage({type:'dispose'});
 await waitFor(x=>x.type==='gpu-disposed');await new Promise(r=>setTimeout(r,250));
 if(events.some(x=>x.type==='unexpected-after-disposal'))throw Error('result-after-disposal');
 worker.terminate();status.textContent=JSON.stringify({ok:true,backend:first.measurement.matchingBackend,events:events.map(x=>x.type||x.id)});
} catch(error){worker.terminate();status.textContent=JSON.stringify({ok:false,error:String(error?.message||error),events:events.map(x=>x.type||x.id)});}
