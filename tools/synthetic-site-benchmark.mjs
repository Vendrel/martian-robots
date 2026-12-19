#!/usr/bin/env node
// Isolated Chrome for Testing, loaded with dist as an unpacked MV3 extension.
// Usage: node tools/synthetic-site-benchmark.mjs <CDP port> <profile-path-fragment> <1..10> <output-json> [max-minutes] [metadata-fixture-directory] [gpu|cpu] [gpu-pacing-ms]
import {execFileSync} from 'node:child_process';
import {writeFile,readFile,realpath} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {updateResourceGuard} from './synthetic-site-safety.mjs';
const [port,profile,parallel,output,maxMinutes='60',fixtureDirectory,backend='cpu',pacing='0']=process.argv.slice(2);
const pacingMs=Number(pacing);if(!Number.isFinite(pacingMs)||pacingMs<0||pacingMs>5000)throw Error('invalid GPU pacing');
if(!['cpu','gpu'].includes(backend))throw Error('backend must be cpu or gpu');
if(!port||!profile||!output||!Number.isInteger(+parallel)||+parallel<1||+parallel>10)throw Error('port, profile fragment, 1..10 and output required');
const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const extension=targets.find(t=>t.type==='service_worker'&&t.url.endsWith('/extension-background.js'));
const page=targets.find(t=>t.type==='page');if(!page)throw Error('test page unavailable');
const path=await realpath(new URL('../dist/',import.meta.url));
const extensionId=[...createHash('sha256').update(path).digest('hex').slice(0,32)].map(x=>String.fromCharCode(97+parseInt(x,16))).join('');
const base=extension ? extension.url.replace('/extension-background.js','') : `chrome-extension://${extensionId}`,socket=new WebSocket(page.webSocketDebuggerUrl),pending=new Map();let seq=0;
socket.onmessage=async e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);return;}
 if(m.method==='Fetch.requestPaused') {
  const url=new URL(m.params.request.url), match=/^(\d+):sol:gte$/.exec(url.searchParams.get('condition_2')||''), page=url.searchParams.get('page')||'0';
  try {if(!match || url.searchParams.get('condition_3')!==`${match[1]}:sol:lte` || !/^\d+$/.test(page))throw Error('unexpected NASA request');
   const body=await readFile(`${fixtureDirectory}/${match[1]}-${page}.json`);
   await call('Fetch.fulfillRequest',{requestId:m.params.requestId,responseCode:200,responseHeaders:[{name:'Content-Type',value:'application/json'},{name:'Access-Control-Allow-Origin',value:'*'}],body:body.toString('base64')});
  } catch(error) {console.error('fixture missing:',error.message);await call('Fetch.failRequest',{requestId:m.params.requestId,errorReason:'Failed'});}
 }
};
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error(`CDP timeout: ${method}`));},15000);pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true})).result?.value;
function memory(){
 const text=execFileSync('ps',['-axo','pid=,ppid=,%cpu=,rss=,command='],{encoding:'utf8'}),rows=text.split('\n').map(line=>line.match(/^\s*(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(x=>({pid:+x[1],ppid:+x[2],cpu:+x[3],rss:+x[4],command:x[5]}));
 const root=rows.find(x=>x.command.includes(`--user-data-dir=${profile}`)&&!x.command.includes('--type='));if(!root)return null;
 const ids=new Set([root.pid]);let changed=true;while(changed){changed=false;for(const x of rows)if(ids.has(x.ppid)&&!ids.has(x.pid)){ids.add(x.pid);changed=true;}}
 return {root:root.pid,processes:ids.size,rssSumKiB:rows.filter(x=>ids.has(x.pid)).reduce((sum,x)=>sum+x.rss,0),cpuPercentSum:rows.filter(x=>ids.has(x.pid)).reduce((sum,x)=>sum+x.cpu,0)};
}
// Aggregate GPU counters are system-wide: they include unrelated applications.
function gpuStats(){
 try {
  const text=execFileSync('ioreg',['-r','-c','AGXAccelerator','-d','1'],{encoding:'utf8',timeout:3000});
  const values=/"PerformanceStatistics"\s*=\s*\{([^\n]*)\}/.exec(text)?.[1];
  const utilization=Number(/"Device Utilization %"=(\d+)/.exec(values||'')?.[1]);
  const memory=Number(/"In use system memory"=(\d+)/.exec(values||'')?.[1]);
  return Number.isFinite(utilization)&&Number.isFinite(memory)?{systemUtilizationPercent:utilization,systemInUseBytes:memory}:null;
 } catch {return null;}
}
const readSnapshot=()=>evaluate(`(async()=>{let run=null;try{const db=await new Promise((ok,no)=>{const r=indexedDB.open('martian-robots-synthetic-geometry/v1',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});const all=await new Promise((ok,no)=>{const r=db.transaction('runs').objectStore('runs').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});db.close();run=all.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]||null}catch{}const measurements=(run?.results||[]).flatMap(x=>x.measurements||[]).concat(run?.pendingMeasurements||[]);return {cursor:run?.cursor,queue:run?.queue?.length,pairs:measurements.length,errors:measurements.filter(x=>x.error).length,preview:measurements.some(x=>x.pose?.kind==='projective'),references:run?.context?.visualReferences?.length,images:globalThis.__benchImages||{}};})()`);
const started=Date.now(),samples=[];let firstPreviewMs=null,peak=null,baseline=null,gpuBaseline=null,gpuPeak=null,outcome='running',snapshots=[],guard={cpuHigh:0,gpuHigh:0,gpuMissing:0},runSnapshot=null,ticks=0;
const save=()=>writeFile(output,JSON.stringify({started:new Date(started).toISOString(),parallel:+parallel,backend,pacingMs,outcome,elapsedMs:Date.now()-started,firstPreviewMs,peak,baseline,gpuBaseline,gpuPeak,fixtureDirectory:fixtureDirectory||null,inputImages:runSnapshot?.images||{},snapshots,samples},null,2));
try {

 if(fixtureDirectory)await call('Fetch.enable',{patterns:[{urlPattern:'*mars.nasa.gov/api/v1/raw_image_items/*',requestStage:'Request'}]});
 await call('Page.navigate',{url:`${base}/index.html#rover=curiosity&sol=3350`});
 for(let i=0;i<120;i++){await new Promise(r=>setTimeout(r,500));if(await evaluate("Boolean(document.querySelector('#syntheticGeometryToggle')&&!document.querySelector('#syntheticGeometryToggle').hidden&&document.querySelector('[data-synthetic-geometry-memory-estimate]')?.textContent)"))break;}
 await new Promise(r=>setTimeout(r,8000));
 baseline=memory();gpuBaseline=gpuStats();
 if(!gpuBaseline)throw Error('system-gpu-monitor-unavailable');
 await evaluate(`(()=>{const Base=globalThis.Worker;globalThis.__benchImages={};globalThis.Worker=class extends Base{constructor(url,opts){super(url,opts);this.isBenchGpu=String(url).includes('gpu-match.worker');this.benchStopped=false;}postMessage(message,...args){if(message?.featurePair&&message.trace?.pairId){try{const ids=JSON.parse(message.trace.pairId);for(const [url,f] of [[ids[0],message.featurePair.target],[ids[1],message.featurePair.reference]]){const old=__benchImages[url];const next={sha256:f.bytesSha256,width:f.width,height:f.height};if(old&&JSON.stringify(old)!==JSON.stringify(next))next.changed=true;__benchImages[url]=next;}}catch{}}if(this.isBenchGpu&&message?.featurePair&&${pacingMs}>0){setTimeout(()=>{if(!this.benchStopped)try{super.postMessage(message,...args)}catch{}},${pacingMs});return;}return super.postMessage(message,...args);}terminate(){this.benchStopped=true;return super.terminate();}}})()`);
 if(!await evaluate('Boolean(globalThis.__benchImages)'))throw Error('benchmark-instrumentation-unavailable');
 await evaluate(`(()=>{const input=document.querySelector('[data-synthetic-geometry-parallelism]');input.value=${+parallel};input.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-synthetic-geometry-gpu]').checked=${backend==='gpu'};document.querySelector('#syntheticGeometryToggle').click();document.querySelector('[data-synthetic-geometry-start]').click()})()`);
 const deadline=Date.now()+Number(maxMinutes)*60000;
 while(Date.now()<deadline){
  await new Promise(r=>setTimeout(r,2000));
  const dom=await evaluate(`(()=>{const p=document.querySelector('#syntheticGeometryPanel');return {phase:p?.dataset.syntheticGeometryState,status:document.querySelector('[data-synthetic-geometry-status]')?.textContent,parallel:document.querySelector('[data-synthetic-geometry-parallel-status]')?.textContent};})()`);
  const mem=memory(),gpu=gpuStats(),elapsed=Date.now()-started;if(mem&&(!peak||mem.rssSumKiB>peak.rssSumKiB))peak={...mem,elapsedMs:elapsed};
  if(gpu&&(!gpuPeak||gpu.systemInUseBytes>gpuPeak.systemInUseBytes))gpuPeak={...gpu,elapsedMs:elapsed};
  if(ticks%30===0 || ['finished','cancelled'].includes(dom?.phase)) {
   runSnapshot=await readSnapshot();
   snapshots.push({elapsedMs:elapsed,...runSnapshot,images:undefined});
  }
  if(runSnapshot)Object.assign(dom,runSnapshot,{images:undefined});
  if(dom?.preview&&firstPreviewMs===null)firstPreviewMs=elapsed;
  const sample={elapsedMs:elapsed,...dom,memory:mem,gpu};ticks++;
  guard=updateResourceGuard(guard,{cpuPercentSum:mem?.cpuPercentSum,rssSumKiB:mem?.rssSumKiB,gpuPercent:gpu?.systemUtilizationPercent,gpuRequired:true});
  if(ticks%30===0||guard.reason)samples.push(sample);
  if(ticks%30===0)await save();
  if(ticks%5===0)console.log(JSON.stringify({...sample,baseline}));
  if(guard.reason || (backend==='gpu'&&dom?.parallel?.includes('cpu-fallback')&&!/webgpu-(?:noninteger-descriptors|insufficient-descriptors)/.test(dom.parallel)) || (runSnapshot?.errors||0)>=10 || Object.values(runSnapshot?.images||{}).some(item=>item.changed)) {outcome=guard.reason || 'source-or-gpu-failure-stop';await evaluate("document.querySelector('[data-synthetic-geometry-cancel]')?.click()");break;}
  if(['finished','cancelled'].includes(dom?.phase)||dom?.status?.startsWith('Could not')){outcome=dom?.status?.startsWith('Could not')?'collection-error':dom.phase;break;}
 }
 if(outcome==='running'){outcome='time-limit';runSnapshot=await readSnapshot();snapshots.push({elapsedMs:Date.now()-started,...runSnapshot,images:undefined});await evaluate("document.querySelector('[data-synthetic-geometry-cancel]')?.click()");}
} catch(error){outcome=`error: ${error.message}`;} finally {await save();socket.close();}
console.log(JSON.stringify({outcome,elapsedMs:Date.now()-started,firstPreviewMs,peak,output}));
