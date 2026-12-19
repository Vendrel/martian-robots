import createSift from './vendor/landmark-sift.mjs';
import { ransacHomography, projectHomography } from './matching.mjs';

const SIDE = 1024;
async function readFrame(url, crop = null) {
  if (!/^https:\/\//.test(url || '')) throw Error('image-url-unavailable');
  const response = await fetch(url, {cache:'force-cache'});
  if (!response.ok) throw Error(`image-http-${response.status}`);
  const blob = await response.blob();
  const bytesSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), b => b.toString(16).padStart(2, '0')).join('');
  const bitmap = await createImageBitmap(blob);
  try {
    const region=crop||{x:0,y:0,width:bitmap.width,height:bitmap.height};
    if(!['x','y','width','height'].every(key=>Number.isInteger(region[key]))||region.x<0||region.y<0||region.width<1||region.height<1||region.x+region.width>bitmap.width||region.y+region.height>bitmap.height)throw Error('invalid-feature-crop');
    const scale=SIDE/Math.max(region.width,region.height), width=Math.round(region.width*scale),height=Math.round(region.height*scale);
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true});
    if (!ctx) throw Error('canvas-unavailable');
    ctx.drawImage(bitmap,region.x,region.y,region.width,region.height,0,0,width,height);
    const rgba=ctx.getImageData(0,0,width,height).data, gray=new Uint8Array(width*height);
    for(let i=0;i<gray.length;i++)gray[i]=Math.round(rgba[4*i]*.2126+rgba[4*i+1]*.7152+rgba[4*i+2]*.0722);
    const smooth=gray.slice();
    for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){const i=y*width+x;smooth[i]=Math.round((gray[i]*4+2*(gray[i-1]+gray[i+1]+gray[i-width]+gray[i+width])+gray[i-width-1]+gray[i-width+1]+gray[i+width-1]+gray[i+width+1])/16)}
    return {width:region.width,height:region.height,workWidth:width,workHeight:height,scaleX:width/region.width,scaleY:height/region.height,bytesSha256,pixels:smooth,...(crop?{sourceWidth:bitmap.width,sourceHeight:bitmap.height,crop:{...region}}:{})};
  } finally { bitmap.close(); }
}
function features(cv,frame){
  const ptr=cv._malloc(frame.pixels.length); if(!ptr)throw Error('wasm-memory-unavailable');
  try {
    cv.HEAPU8.set(frame.pixels,ptr);
    const n=cv._landmark_sift(ptr,frame.workWidth,frame.workHeight,4000);if(n<0)throw Error(`sift-failed-${n}`);
    const start=cv._landmark_positions()/4,desc=cv._landmark_descriptors()/4,points=[];
    for(let i=0;i<n;i++)points.push({x:cv.HEAPF32[start+i*5],y:cv.HEAPF32[start+i*5+1]});
    return {points,descriptors:cv.HEAPF32.slice(desc,desc+n*128)};
  } finally {cv._landmark_clear();cv._free(ptr);}
}
export function matchFeatures(a,b){
  const na=a.points.length,nb=b.points.length;if(na<2||nb<2)return [];
  const bestA=new Float64Array(na).fill(Infinity),secondA=new Float64Array(na).fill(Infinity),idxA=new Int32Array(na).fill(-1);
  const bestB=new Float64Array(nb).fill(Infinity),secondB=new Float64Array(nb).fill(Infinity),idxB=new Int32Array(nb).fill(-1);
  for(let i=0;i<na;i++)for(let j=0;j<nb;j++){
    let distance=0;
    for(let k=0;k<128;k++){
      const d=a.descriptors[i*128+k]-b.descriptors[j*128+k];distance+=d*d;
      // All terms are nonnegative; strict comparisons cannot change either
      // top two once both current second-best distances are reached.
      if ((k & 15) === 15 && distance >= secondA[i] && distance >= secondB[j]) break;
    }
    if(distance<bestA[i]){secondA[i]=bestA[i];bestA[i]=distance;idxA[i]=j}else if(distance<secondA[i])secondA[i]=distance;
    if(distance<bestB[j]){secondB[j]=bestB[j];bestB[j]=distance;idxB[j]=i}else if(distance<secondB[j])secondB[j]=distance;
  }
  const matches=[];for(let i=0;i<na;i++){const j=idxA[i];if(j>=0&&idxB[j]===i&&bestA[i]<.5625*secondA[i]&&bestB[j]<.5625*secondB[j])matches.push({source:a.points[i],target:b.points[j],distance:bestA[i]});}
  matches.sort((x,y)=>x.distance-y.distance);const usedA=new Set,usedB=new Set;
  return matches.filter(m=>{const akey=`${Math.round(m.source.x*10)},${Math.round(m.source.y*10)}`,bkey=`${Math.round(m.target.x*10)},${Math.round(m.target.y*10)}`;if(usedA.has(akey)||usedB.has(bkey))return false;usedA.add(akey);usedB.add(bkey);return true});
}
let siftPromise;
export async function extractImage(url, {crop=null} = {}) {
  const [cv, frame] = await Promise.all([siftPromise ||= createSift(), readFrame(url,crop)]);
  const extracted = features(cv, frame);
  const { pixels, ...dimensions } = frame;
  return { ...dimensions, ...extracted, wasmHeapBytes:cv.HEAPU8.byteLength, descriptorType:'float32', descriptorLength:128, version:'opencv-sift-4.10.0-gray-smooth-1024-v1' };
}
export function measureFeatures(target, reference, started = performance.now(), precomputedMatches = null, {includeRawMatches=false} = {}) {
  const a=target,b=reference,matches=precomputedMatches ?? matchFeatures(a,b),consensus=ransacHomography(matches,{iterations:1000,ransacThreshold:3});
  const inliers=consensus.inliers,xs=inliers.map(m=>m.source.x),ys=inliers.map(m=>m.source.y),coverage=inliers.length?(Math.max(...xs)-Math.min(...xs))*(Math.max(...ys)-Math.min(...ys))/(target.workWidth*target.workHeight):0;
  const errors=inliers.map(m=>{const p=projectHomography(consensus.homography,m.source);return p?Math.hypot(p.x-m.target.x,p.y-m.target.y):Infinity}).filter(Number.isFinite).sort((a,b)=>a-b);
  const measurement={sourceFeatureCount:a.points.length,targetFeatureCount:b.points.length,matchCount:matches.length,inlierCount:inliers.length,coverage,medianReprojectionWorkPx:errors.length?errors[Math.floor(errors.length/2)]:null,backend:'opencv-sift-4.10.0',timeMs:Math.round(performance.now()-started)};
  const preview=consensus.homography&&inliers.length>=12?{kind:'projective',homography:consensus.homography,targetScaleX:target.scaleX,targetScaleY:target.scaleY,referenceScaleX:reference.scaleX,referenceScaleY:reference.scaleY,targetWidth:target.width,targetHeight:target.height,referenceWidth:reference.width,referenceHeight:reference.height,unverified:true}:null;
  const coarse=includeRawMatches&&consensus.homography&&inliers.length>=6?{homography:consensus.homography,targetScaleX:target.scaleX,targetScaleY:target.scaleY,referenceScaleX:reference.scaleX,referenceScaleY:reference.scaleY,targetWidth:target.width,targetHeight:target.height,referenceWidth:reference.width,referenceHeight:reference.height,inlierCount:inliers.length,coverage}:null;
  return {measurement,preview,target:{width:target.width,height:target.height},reference:{width:reference.width,height:reference.height},...(includeRawMatches?{rawMatches:matches,coarse}:{})};
}

export async function matchFocusedPair(targetUrl, referenceUrl) {
  const started=performance.now();
  // The WASM instance is shared; extraction must not overlap inside one worker.
  const target=await extractImage(targetUrl), reference=await extractImage(referenceUrl);
  return measureFeatures(target,reference,started);
}
