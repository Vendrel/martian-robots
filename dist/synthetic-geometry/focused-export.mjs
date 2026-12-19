import { SYNTHETIC_GEOMETRY_FORMAT, validateSyntheticSidecar } from './schema.mjs';

// A location may span several sols, while the v1 sidecar is deliberately
// single-sol. Keep each sol independently valid inside a collection.
export function focusedExportSols(location, requestedSol) {
  return [...new Set([Number(requestedSol),...(location?.sols||[]).map(Number)].filter(n=>Number.isInteger(n)&&n>0))].sort((a,b)=>a-b);
}
export function makeFocusedExport({rover,sols,sidecars,runs=[],imageId=null,createdAt=new Date().toISOString()}) {
  const selected=new Set(sols.map(Number)), result=[];
  for(const sol of [...selected].sort((a,b)=>a-b)) {
    const focused=sidecars.filter(x=>x.rover===rover&&Number(x.sol)===sol);
    for(const entry of focused)if(!validateSyntheticSidecar(entry).valid)throw Error('invalid-focused-export');
    const relevantRuns=runs.filter(run=>run.context?.rover===rover&&Number(run.context?.sol)===sol&&Array.isArray(run.images)&&Array.isArray(run.results));
    const filteredFocused=focused.map(entry=>({...entry,images:entry.images.filter(image=>!imageId||image.imageid===imageId)})).filter(entry=>entry.images.length);
    const filteredRuns=relevantRuns.map(run=>imageId?{...run,images:run.images.filter(image=>image.imageid===imageId),results:run.results.filter(item=>item.imageId===imageId),queue:(run.queue||[]).filter(item=>item.candidate?.imageid===imageId),pendingMeasurements:run.queue?.[run.cursor]?.candidate?.imageid===imageId?(run.pendingMeasurements||[]):[]}:run).filter(run=>!imageId||run.images.length||run.results.length||run.queue.length||run.pendingMeasurements.length);
    const images=new Map();for(const run of filteredRuns)for(const image of run.images)if(Number(image.sol)===sol)images.set(image.imageid,image);
    for(const sidecar of filteredFocused)for(const image of sidecar.images)images.set(image.imageid,image);
    if(!images.size&&!filteredRuns.length)continue;
    const hasUnreviewed=filteredRuns.some(run=>run.images.some(image=>image.decision?.reviewRequired!==false));
    const review=!hasUnreviewed&&filteredFocused.length&&filteredFocused.every(x=>x.review?.status==='approved')?{status:'approved',reviewedAt:filteredFocused.map(x=>x.review?.reviewedAt).filter(Boolean).sort().at(-1)||createdAt}:{status:'pending'};
    const sidecar={format:SYNTHETIC_GEOMETRY_FORMAT,rover,sol,createdAt,algorithm:{name:'scoped-geometry-export',version:'1.0.0'},review,images:[...images.values()].sort((a,b)=>a.imageid.localeCompare(b.imageid)),results:filteredRuns.flatMap(run=>run.results),sources:{focused:filteredFocused,research:filteredRuns}};
    const validation=validateSyntheticSidecar(sidecar);if(!validation.valid)throw Error(validation.reason);result.push(sidecar);
  }
  if(!result.length)throw Error('nothing-to-export');
  return result.length===1?result[0]:{format:'mars-rover-360-synthetic-geometry-collection/v1',rover,sols:result.map(x=>x.sol),createdAt,sidecars:result};
}
