// A cross-origin <img> can be drawn even when browser CORS forbids reading its
// bytes. Only this network-level failure may use the unverified web fallback.
export async function syntheticImageSource({url,expectedHash,allowUnverified=false,fetcher=fetch,digest=bytes=>crypto.subtle.digest('SHA-256',bytes)}) {
 let response;try{response=await fetcher(url,{cache:'force-cache'})}catch(error){if(allowUnverified&&error instanceof TypeError)return {url,verified:false};throw error}
 if(!response.ok)throw Error('image-fetch-failed');
 const blob=await response.blob(),hash=Array.from(new Uint8Array(await digest(await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
 if(hash!==expectedHash)throw Error('image-source-changed');
 return {blob,verified:true};
}
