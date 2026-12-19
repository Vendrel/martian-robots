// System GPU counters include activity from other applications as well.
export function updateResourceGuard(previous,{cpuPercentSum,rssSumKiB,gpuPercent,gpuRequired=true}) {
  const cpuHigh=Number.isFinite(cpuPercentSum)&&cpuPercentSum>250 ? previous.cpuHigh+1 : 0;
  const gpuHigh=Number.isFinite(gpuPercent)&&gpuPercent>65 ? previous.gpuHigh+1 : 0;
  const gpuMissing=gpuRequired&&!Number.isFinite(gpuPercent) ? previous.gpuMissing+1 : 0;
  const memoryMissing=!Number.isFinite(rssSumKiB)||!Number.isFinite(cpuPercentSum) ? (previous.memoryMissing||0)+1 : 0;
  const reason=Number.isFinite(rssSumKiB)&&rssSumKiB>3*1024*1024 ? 'rss-limit' : cpuHigh>=5 ? 'cpu-limit' : gpuHigh>=5 ? 'system-gpu-limit' : gpuMissing>=3 ? 'gpu-monitor-unavailable' : memoryMissing>=3 ? 'process-monitor-unavailable' : null;
  return {cpuHigh,gpuHigh,gpuMissing,memoryMissing,reason};
}
