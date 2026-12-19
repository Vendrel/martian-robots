import assert from 'node:assert/strict';
import {updateResourceGuard} from './synthetic-site-safety.mjs';
const initial=()=>({cpuHigh:0,gpuHigh:0,gpuMissing:0});let state=initial();
for(let i=0;i<4;i++){state=updateResourceGuard(state,{cpuPercentSum:80,rssSumKiB:1024,gpuPercent:70});assert.equal(state.reason,null);}
state=updateResourceGuard(state,{cpuPercentSum:80,rssSumKiB:1024,gpuPercent:70});assert.equal(state.reason,'system-gpu-limit');
state=updateResourceGuard(state,{cpuPercentSum:80,rssSumKiB:1024,gpuPercent:20});assert.equal(state.gpuHigh,0);
state=initial();for(let i=0;i<5;i++)state=updateResourceGuard(state,{cpuPercentSum:251,rssSumKiB:1024,gpuPercent:20});assert.equal(state.reason,'cpu-limit');
state=initial();for(let i=0;i<3;i++)state=updateResourceGuard(state,{cpuPercentSum:0,rssSumKiB:1024,gpuPercent:null});assert.equal(state.reason,'gpu-monitor-unavailable');
assert.equal(updateResourceGuard(initial(),{cpuPercentSum:0,rssSumKiB:3*1024*1024+1,gpuPercent:20}).reason,'rss-limit');
state=initial();for(let i=0;i<3;i++)state=updateResourceGuard(state,{gpuPercent:20});assert.equal(state.reason,'process-monitor-unavailable');
console.log('synthetic site safety regressions: passed');
