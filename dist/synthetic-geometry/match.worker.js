import { featureMeasurement, ransacHomography } from './matching.mjs';
import { solveVisualPose } from './iterative-pose.mjs';

async function auditImage(url) {
  if (!url || !/^https:\/\//.test(url)) throw Error('image-url-unavailable');
  const response = await fetch(url, { cache: 'force-cache' });
  if (!response.ok) throw Error(`image-http-${response.status}`);
  const bitmap = await createImageBitmap(await response.blob());
  try {
    const size = 512, canvas = new OffscreenCanvas(size, size), context = canvas.getContext('2d', { willReadFrequently: true });
    const scale=Math.min(size/bitmap.width,size/bitmap.height), drawnWidth=bitmap.width*scale, drawnHeight=bitmap.height*scale, offsetX=(size-drawnWidth)/2, offsetY=(size-drawnHeight)/2;
    context.drawImage(bitmap, offsetX, offsetY, drawnWidth, drawnHeight);
    const rgba = context.getImageData(0, 0, size, size).data, grayscale = new Uint8Array(size * size);
    for (let index = 0; index < grayscale.length; index += 1) grayscale[index] = Math.round(rgba[index * 4] * .2126 + rgba[index * 4 + 1] * .7152 + rgba[index * 4 + 2] * .0722);
    return { width: bitmap.width, height: bitmap.height, transform:{scale,offsetX,offsetY}, pixel: [...rgba.slice(0, 4)], grayscale };
  } finally { bitmap.close(); }
}

self.onmessage = async event => {
  const { id, targetUrl, referenceUrl, referenceCamera, landmark, localize, extractUrl, extractCrop, featurePair, trace } = event.data || {};
  const reply = value => self.postMessage({ ...value, trace });
  try {
    if (extractUrl) {
      const { extractImage } = await import('./landmark-matcher.mjs');
      reply({ id, ok:true, features:await extractImage(extractUrl,{crop:extractCrop||null}) });
      return;
    }
    if (localize) {
      const {extractImage,measureFeatures}=await import('./landmark-matcher.mjs');
      const started=performance.now();reply({id,progress:0.05});
      const target=featurePair?.target||await extractImage(targetUrl);reply({id,progress:0.3});
      const reference=featurePair?.reference||await extractImage(referenceUrl);reply({id,progress:0.55});
      const result=measureFeatures(target,reference,started,null,{includeRawMatches:true});
      reply({id,progress:0.8});
      const {fitFocusedPose}=await import('./focused-localization.mjs');
      const pose=fitFocusedPose(result.rawMatches,target,reference,referenceCamera);
      delete result.rawMatches;
      reply({id,ok:true,...result,pose,sourceHashes:{target:target.bytesSha256,reference:reference.bytesSha256}});
      return;
    }
    if (featurePair) {
      const { measureFeatures } = await import('./landmark-matcher.mjs');
      reply({ id, ok:true, ...measureFeatures(featurePair.target, featurePair.reference) });
      return;
    }
    if (landmark) {
      const { matchFocusedPair } = await import('./landmark-matcher.mjs');
      const result = await matchFocusedPair(targetUrl,referenceUrl);
      reply({id,ok:true,...result});
      return;
    }
    const [target, reference] = await Promise.all([auditImage(targetUrl), auditImage(referenceUrl)]);
    const bounds = image => ({left:image.transform.offsetX,top:image.transform.offsetY,right:image.transform.offsetX+image.width*image.transform.scale,bottom:image.transform.offsetY+image.height*image.transform.scale});
    const measurement = featureMeasurement(target.grayscale, reference.grayscale, 512, 512, {sourceBounds:bounds(target),targetBounds:bounds(reference),includeRawMatches:true});
    const heldout = match => { const x=(match.source.x-target.transform.offsetX)/target.transform.scale/target.width, y=(match.source.y-target.transform.offsetY)/target.transform.scale/target.height; return (Math.min(3,Math.floor(x*4))+2*Math.min(3,Math.floor(y*4)))%4===0; };
    const trainingConsensus = ransacHomography(measurement.rawMatches.filter(match=>!heldout(match)));
    const validationMatches = measurement.rawMatches.filter(heldout);
    let lastProgressAt = -Infinity;
    const pose = referenceCamera && trainingConsensus.inliers.length >= 8 ? solveVisualPose({ matches:trainingConsensus.inliers, validationMatches, referenceCamera, referenceWidth:reference.width, referenceHeight:reference.height, targetWidth:target.width, targetHeight:target.height, referenceTransform:reference.transform, targetTransform:target.transform, onProgress:estimate=>{const now=performance.now();if(now-lastProgressAt>=150){lastProgressAt=now;reply({ id, progress:estimate, targetWidth:target.width, targetHeight:target.height });}} }) : null;
    if (pose) reply({ id, progress:pose, targetWidth:target.width, targetHeight:target.height });
    reply({ id, ok: true, target: { ...target, grayscale: undefined }, reference: { ...reference, grayscale: undefined }, measurement: {...measurement,inliers:undefined,rawMatches:undefined}, pose });
  } catch (error) {
    reply({ id, ok: false, reason: String(error?.message || error || 'pixel-audit-failed') });
  }
};
