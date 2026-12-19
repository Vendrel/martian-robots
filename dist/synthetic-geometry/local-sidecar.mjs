import {validateSyntheticSidecar} from './schema.mjs';
// Prefer explicitly placed JSON over an older compressed copy. A present but
// invalid JSON file is not silently replaced by stale data.
export async function loadLocalSyntheticSidecar({url,rover,sol,fetcher=fetch,decompress=async response=>new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).text()}){
 const plain=url.replace(/\.gz$/,'');
 for(const source of [plain,url]){
  const response=await fetcher(source,{cache:'no-cache'});if(response.status===404)continue;if(!response.ok)throw Error(`sidecar-http-${response.status}`);
  const text=source===plain?await response.text():await decompress(response),sidecar=JSON.parse(text),validation=validateSyntheticSidecar(sidecar,{requireReviewed:true});
  if(!validation.valid||sidecar.rover!==rover||Number(sidecar.sol)!==Number(sol)||sidecar.images.some(image=>image.decision?.reviewRequired!==false))throw Error(validation.reason||'invalid-reviewed-sidecar');
  return sidecar.images;
 }
 return null;
}
