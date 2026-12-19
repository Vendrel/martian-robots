import { cameraRayForPixel } from '../three-d/camera-projection.js';
import { fitRayRotation, rotateRay } from './pose.mjs';

const unit = v => { const n = Math.hypot(...v); return n > 0 && Number.isFinite(n) ? v.map(x => x / n) : null; };
const angle = (a,b) => Math.acos(Math.max(-1,Math.min(1,a.reduce((s,v,i)=>s+v*b[i],0)))) * 180 / Math.PI;

export function cameraFromEstimate(estimate, width, height) {
  const axis=rotateRay(estimate.quaternion,[0,0,1]), right=rotateRay(estimate.quaternion,[1,0,0]), down=rotateRay(estimate.quaternion,[0,1,0]), focal=estimate.focal*width/512;
  return {type:'CAHV',C:[0,0,0],A:axis,H:axis.map((v,i)=>v*width/2+right[i]*focal),V:axis.map((v,i)=>v*height/2+down[i]*focal),orientation:{q:[1,0,0,0],order:'wxyz'}};
}

// Matches use the worker's 512×512 sampling grid. The reference camera uses
// delivered pixels; its quaternion maps rover-frame rays to panorama frame.
export function solveVisualPose({ matches, validationMatches, referenceCamera, referenceWidth, referenceHeight, targetWidth, targetHeight, referenceTransform, targetTransform, onProgress = () => {} }) {
  if (!Array.isArray(matches) || matches.length < 8 || !referenceCamera?.orientation?.q || ![referenceWidth,referenceHeight,targetWidth,targetHeight].every(v => Number.isFinite(v) && v > 0)) return null;
  const orientation = unit(referenceCamera.orientation.q);
  if (!orientation || orientation.length !== 4) return null;
  const toObservation = match => {
    const rx=referenceTransform ? (match.target.x-referenceTransform.offsetX)/referenceTransform.scale : match.target.x*referenceWidth/512;
    const ry=referenceTransform ? (match.target.y-referenceTransform.offsetY)/referenceTransform.scale : match.target.y*referenceHeight/512;
    const tx=targetTransform ? (match.source.x-targetTransform.offsetX)/targetTransform.scale : match.source.x*targetWidth/512;
    const ty=targetTransform ? (match.source.y-targetTransform.offsetY)/targetTransform.scale : match.source.y*targetHeight/512;
    if(rx<0||ry<0||rx>=referenceWidth||ry>=referenceHeight||tx<0||ty<0||tx>=targetWidth||ty>=targetHeight)return null;
    const ray = cameraRayForPixel(referenceCamera, rx, ry);
    return ray ? { x: tx*512/targetWidth, y: ty*512/targetHeight, world: unit(rotateRay(orientation, ray)) } : null;
  };
  const observations = matches.map(toObservation).filter(Boolean);
  if (observations.length < 8) return null;
  // Keep whole spatial blocks out of focal and rotation fitting. An index-based
  // split can put almost identical neighboring points in both sets and report
  // an overly optimistic validation residual.
  const isHeldout = p => (Math.min(3,Math.floor(p.x/128)) + 2*Math.min(3,Math.floor(p.y/128))) % 4 === 0;
  const independentInput = Array.isArray(validationMatches);
  const training = independentInput ? observations : observations.filter(p=>!isHeldout(p));
  const heldout = independentInput ? validationMatches.map(toObservation).filter(Boolean) : observations.filter(isHeldout);
  if (training.length < 4 || heldout.length < 4) return null;
  const evaluate = focal => {
    const localRay = p => unit([(p.x-256)/focal, (p.y-256)*targetHeight/(targetWidth*focal), 1]);
    const fit = fitRayRotation(training.map(p => ({source:localRay(p),target:p.world})));
    if (!fit) return null;
    const errors = heldout.map(p=>angle(rotateRay(fit.quaternion,localRay(p)),p.world));
    return { focal, quaternion:fit.quaternion, trainingRmsDegrees:fit.rmsDegrees, trainingCount:training.length, validationRmsDegrees:Math.sqrt(errors.reduce((s,e)=>s+e*e,0)/errors.length), validationCount:errors.length, validationSplit:independentInput?'caller-provided':'target-spatial-blocks-4x4', modelLimitations:['unknown-camera-center','unknown-target-distortion','assumed-centered-principal-point',...(!independentInput?['upstream-correspondence-selection-may-use-validation']:[])] };
  };
  let low = Math.log(100), high = Math.log(8000), best = null;
  for (let round=0; round<5; round++) {
    const step = (high-low)/12;
    for (let i=0;i<=12;i++) {
      const estimate = evaluate(Math.exp(low+i*step));
      if (estimate && (!best || estimate.trainingRmsDegrees < best.trainingRmsDegrees)) { best=estimate; onProgress({...best,round,model:cameraFromEstimate(best,targetWidth,targetHeight)}); }
    }
    if (!best) return null;
    const center=Math.log(best.focal); low=Math.max(Math.log(100),center-step); high=Math.min(Math.log(8000),center+step);
  }
  return {...best, model:cameraFromEstimate(best,targetWidth,targetHeight)};
}
