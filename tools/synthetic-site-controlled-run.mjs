#!/usr/bin/env node
// Runs one throttled GPU location benchmark in an isolated profile, then closes it.
// Usage: node tools/synthetic-site-controlled-run.mjs <chrome-executable> <fixture-dir> <result-json> [minutes] [pacing-ms] [gpu|cpu]
import {spawn,execFileSync} from 'node:child_process';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const [chrome,fixture,output,maxMinutes='240',pacingMs='250',backend='gpu']=process.argv.slice(2);
if(!chrome||!fixture||!output)throw Error('chrome executable, fixture directory and result path required');
if(!Number.isFinite(Number(pacingMs))||Number(pacingMs)<250)throw Error('GPU pacing must be at least 250 ms');
if(!['gpu','cpu'].includes(backend))throw Error('backend must be gpu or cpu');
// Fail before launching Chrome if process monitoring is unavailable in this environment.
try {execFileSync('ps',['-axo','pid=,command='],{encoding:'utf8',stdio:['ignore','pipe','pipe']});}
catch {throw Error('Process monitoring unavailable; refusing to launch Chrome without cleanup verification');}
const port=18931,profile=await mkdtemp(join(tmpdir(),'mars-controlled-site-'));
const chromeArgs=['--headless=new','--enable-unsafe-webgpu',`--remote-debugging-port=${port}`,`--user-data-dir=${profile}`,`--disable-extensions-except=${resolve('dist')}`,`--load-extension=${resolve('dist')}`,'about:blank'];
const browser=spawn(chrome,chromeArgs,{stdio:['ignore','ignore','pipe']});let browserError='';browser.stderr.on('data',chunk=>{browserError=(browserError+chunk.toString()).slice(-4000);});
let benchmark,cleaned=false;
const profilePids=()=>execFileSync('ps',['-axo','pid=,command='],{encoding:'utf8'}).split('\n').map(line=>line.match(/^\s*(\d+)\s+(.*)$/)).filter(m=>m&&m[2].includes(`--user-data-dir=${profile}`)&&m[2].includes('Google Chrome for Testing')).map(m=>Number(m[1]));
const cleanup=async()=>{
 if(cleaned)return true;cleaned=true;
 if(benchmark && benchmark.exitCode===null)benchmark.kill('SIGTERM');
 if(browser.exitCode===null&&browser.signalCode===null)browser.kill('SIGTERM');
 // Only processes explicitly belonging to this newly created profile are targeted.
 try {
  for(let i=0;i<20;i++){
   const pids=profilePids();if(!pids.length)return true;
   if(i===0||i===10)for(const pid of pids)try{process.kill(pid,i===0?'SIGTERM':'SIGKILL');}catch{}
   await new Promise(r=>setTimeout(r,500));
  }
  return profilePids().length===0;
 }catch{return false;}
};
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{void cleanup().finally(()=>process.exit(128+(signal==='SIGINT'?2:15)));});
try {
 let ready=false;for(let i=0;i<60;i++){if(browser.exitCode!==null||browser.signalCode!==null)throw Error(`Chrome exited: ${browser.exitCode??browser.signalCode}${browserError?`\n${browserError}`:''}`);try{const r=await fetch(`http://127.0.0.1:${port}/json/list`);if(r.ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,500));}
 if(!ready)throw Error('Chrome debugging endpoint unavailable');
 console.log(JSON.stringify({profile,port,pairs:1,backend,gpuPacingMs:backend==='gpu'?Number(pacingMs):0,rssLimitMiB:3072,cpuLimitPercent:250,systemGpuLimitPercent:65}));
 benchmark=spawn(process.execPath,['tools/synthetic-site-benchmark.mjs',String(port),profile,'1',output,maxMinutes,fixture,backend,backend==='gpu'?pacingMs:'0'],{stdio:'inherit'});
 const code=await new Promise((resolve,reject)=>{benchmark.on('error',reject);benchmark.on('exit',code=>resolve(code));});
 if(code!==0)process.exitCode=code||1;
 else {const result=JSON.parse(await readFile(output,'utf8'));if(result.outcome!=='finished')process.exitCode=1;}
} finally {const stopped=await cleanup();console.log(JSON.stringify({profile,cleanup:stopped?'verified':'incomplete'}));if(!stopped)process.exitCode=1;}
