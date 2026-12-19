import { SYNTHETIC_GEOMETRY_FORMAT, validateSyntheticSidecar } from './schema.mjs';
// Keep complete source snapshots: duplicate image IDs may have different poses
// and review states, so they cannot be silently merged into a single record.
export function combineGeometryExport({rover,sol,locationKey,focused=null,research=null,createdAt=new Date().toISOString()}) {
  if(focused && (!validateSyntheticSidecar(focused).valid||focused.rover!==rover||Number(focused.sol)!==Number(sol)))throw Error('invalid-focused-export');
  if(research && (research.context?.rover!==rover||Number(research.context?.sol)!==Number(sol)||research.context?.locationKey!==locationKey||!Array.isArray(research.images)||!Array.isArray(research.results)))throw Error('invalid-research-export');
  if(!focused&&!research)throw Error('nothing-to-export');
  const focusedImages=(focused?.images||[]).filter(image=>image.synthetic_geometry?.locationKey===locationKey);
  const images=new Map((research?.images||[]).map(image=>[image.imageid,image]));
  for(const image of focusedImages)images.set(image.imageid,image);
  const approved=!research && focused?.review?.status==='approved';
  const value={format:SYNTHETIC_GEOMETRY_FORMAT,rover,sol:Number(sol),locationKey,createdAt,algorithm:{name:'combined-geometry-export',version:'1.0.0'},review:approved?focused.review:{status:'pending'},images:[...images.values()].sort((a,b)=>a.imageid.localeCompare(b.imageid)),results:research?.results||[],sources:{focused,research}};
  const validation=validateSyntheticSidecar(value);if(!validation.valid)throw Error(validation.reason);return value;
}
