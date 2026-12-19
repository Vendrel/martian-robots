import { SYNTHETIC_GEOMETRY_FORMAT, validateSyntheticSidecar } from './schema.mjs';
export function focusedExportSols(location, requestedSol) {return [...new Set([Number(requestedSol),...(location?.sols||[]).map(Number)].filter(n=>Number.isInteger(n)&&n>0))].sort((a,b)=>a-b)}
// Only reviewed geometry and its provenance; never export source pixels or run snapshots.
export function makeFocusedExport({rover,sols,sidecars,runs=[],imageId=null,createdAt=new Date().toISOString()}) {
 const result=[];
 for(const sol of [...new Set(sols.map(Number))].sort((a,b)=>a-b)){
  const focused=sidecars.filter(x=>x.rover===rover&&Number(x.sol)===sol);
  for(const entry of focused)if(!validateSyntheticSidecar(entry,{requireReviewed:true}).valid)throw Error('invalid-focused-export');
  const images=new Map();
  for(const run of runs.filter(x=>x.context?.rover===rover&&Number(x.context?.sol)===sol))for(const image of run.images||[])if(image.decision?.reviewRequired===false&&(!imageId||image.imageid===imageId))images.set(image.imageid,image);
  for(const sidecar of focused)for(const image of sidecar.images)if(image.decision?.reviewRequired===false&&(!imageId||image.imageid===imageId))images.set(image.imageid,image);
  if(!images.size)continue;
  const records=[...images.values()].map(image=>{const out={};for(const key of ['imageid','rover','sol','instrument','https_url','width','height','camera_model_type','camera_model_component_list','geometry_attitude','status','synthetic','sourceInstrument','references','synthetic_geometry','decision'])if(image[key]!==undefined)out[key]=image[key];if(image.extended?.filter_name)out.extended={filter_name:image.extended.filter_name};if(image.quality)out.quality=Object.fromEntries(['inlierCount','matchCount','coverage','validationRmsDegrees','validationCount','validationSelection','validationFold','referenceCrop','regionSelection','modelLimitations','manualAnchor','sourceHashes'].filter(k=>image.quality[k]!==undefined).map(k=>[k,image.quality[k]]));return out}).sort((a,b)=>a.imageid.localeCompare(b.imageid));
  if(/data:image\//i.test(JSON.stringify(records)))throw Error('embedded-image-not-allowed');
  const sidecar={format:SYNTHETIC_GEOMETRY_FORMAT,rover,sol,createdAt,algorithm:{name:'human-reviewed-synthetic-geometry',version:'1.0.0'},review:{status:'approved',reviewedAt:createdAt},images:records,results:[]};
  if(!validateSyntheticSidecar(sidecar,{requireReviewed:true}).valid)throw Error('invalid-sidecar');result.push(sidecar);
 }
 if(!result.length)throw Error('nothing-to-export');return result.length===1?result[0]:{format:'mars-rover-360-synthetic-geometry-collection/v1',rover,sols:result.map(x=>x.sol),createdAt,sidecars:result};
}
