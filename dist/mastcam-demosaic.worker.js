import { demosaicBayer } from './mastcam-demosaic.mjs';
self.onmessage=async({data})=>{
  let bitmap;
  try {
    const response=await fetch(data.url,{cache:'force-cache',credentials:'omit'});
    if(!response.ok)throw Error('fetch');
    const blob=await response.blob(),bytes=await blob.arrayBuffer();
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    if(data.expectedHash && hash!==data.expectedHash)throw Error('source-changed');
    bitmap=await createImageBitmap(blob);
    const {width,height}=bitmap;
    if(width<2||height<2||width*height>4000000)throw Error('unsupported-dimensions');
    if(data.width && (data.width!==width||data.height!==height))throw Error('source-dimensions-changed');
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(bitmap,0,0);bitmap.close();bitmap=null;
    const pixels=ctx.getImageData(0,0,width,height),raw=new Uint8Array(width*height);
    let nonGrey=0;
    for(let i=0;i<raw.length;i++){const j=i*4;raw[i]=pixels.data[j];if(pixels.data[j]!==pixels.data[j+1]||pixels.data[j]!==pixels.data[j+2])nonGrey++}
    if(nonGrey>raw.length*.001)throw Error('already-color');
    pixels.data.set(demosaicBayer(raw,width,height,data.phase));ctx.putImageData(pixels,0,0);
    const output=await canvas.convertToBlob({type:'image/png'});
    self.postMessage({id:data.id,ok:true,blob:output,hash});
  }catch(error){self.postMessage({id:data.id,ok:false,reason:String(error?.message||error)})}finally{bitmap?.close()}
};
