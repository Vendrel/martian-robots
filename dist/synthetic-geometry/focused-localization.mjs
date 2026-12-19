import {ransacHomography,projectHomography} from './matching.mjs';
import {solveVisualPose} from './iterative-pose.mjs';
import {projectCameraPoint} from '../three-d/camera-projection.js';
import {rotateRay} from './pose.mjs';
import {mapProjectivePixel} from './projective-preview.mjs';

// Directions are panorama-frame unit vectors, never inferred camera positions.
const unit = value => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) return null;
  const length = Math.hypot(...value);
  return length > 1e-12 ? value.map(component => component / length) : null;
};
export function angularDistance(a, b) {
  const x = unit(a), y = unit(b);
  return x && y ? Math.acos(Math.max(-1, Math.min(1, x.reduce((sum, component, index) => sum + component * y[index], 0)))) : Infinity;
}
export function cameraPixelForWorldRay(camera, worldRay) {
  const ray=unit(worldRay),q=camera?.orientation?.q,center=camera?.C;
  if(!ray||!Array.isArray(q)||q.length!==4||!q.every(Number.isFinite)||!Array.isArray(center)||center.length!==3||!center.every(Number.isFinite))return null;
  const length=Math.hypot(...q);if(!(length>1e-12))return null;
  const local=rotateRay([q[0]/length,-q[1]/length,-q[2]/length,-q[3]/length],ray);
  const pixel=projectCameraPoint(camera,center.map((value,index)=>value+local[index]));
  return pixel&&pixel.every(Number.isFinite)?{x:pixel[0],y:pixel[1]}:null;
}
export function sortReferencesByDirection(references, direction, axisOf) {
  return references.map((reference, index) => ({reference, index, angle:angularDistance(direction, axisOf(reference))}))
    .sort((a,b) => a.angle - b.angle || a.index - b.index).map(entry => entry.reference);
}
export function initialAngularWidth(candidate, references, widthOf) {
  const camera = String(candidate?.instrument || candidate?.camera?.instrument || '').toUpperCase();
  const widths = references.filter(reference => String(reference?.instrument || reference?.camera?.instrument || '').toUpperCase() === camera)
    .map(widthOf).filter(value => Number.isFinite(value) && value > 0 && value < Math.PI).sort((a,b) => a-b);
  return widths.length ? widths[Math.floor(widths.length/2)] : (/^MAST_RIGHT$/.test(camera) ? 5 : 15) * Math.PI / 180;
}

// Only proposes a search window. The subsequent SIFT fit and independent
// validation still decide whether the result may be offered for review.
export function referenceCropFromCoarse(coarse) {
  if(!coarse || coarse.inlierCount<7 || !(coarse.coverage>=.1))return null;
  const {targetWidth:w,targetHeight:h,referenceWidth:rw,referenceHeight:rh}=coarse;
  if(![w,h,rw,rh].every(value=>Number.isInteger(value)&&value>0))return null;
  const points=[[0,0],[w,0],[0,h],[w,h],[w/2,h/2]].map(([x,y])=>mapProjectivePixel(coarse,x,y));
  if(points.some(point=>!point))return null;
  const xs=points.map(point=>point.x),ys=points.map(point=>point.y),minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys),width=maxX-minX,height=maxY-minY;
  if(width<8||height<8||width>rw*.65||height>rh*.65)return null;
  const cx=(minX+maxX)/2,cy=(minY+maxY)/2,halfW=Math.max(64,width),halfH=Math.max(64,height);
  if(cx<0||cy<0||cx>=rw||cy>=rh)return null;
  const x=Math.max(0,Math.floor((cx-halfW)/8)*8),y=Math.max(0,Math.floor((cy-halfH)/8)*8),right=Math.min(rw,Math.ceil((cx+halfW)/8)*8),bottom=Math.min(rh,Math.ceil((cy+halfH)/8)*8);
  return right-x>=64&&bottom-y>=64&&(right-x)*(bottom-y)<rw*rh*.8?{x,y,width:right-x,height:bottom-y}:null;
}

export function fitFocusedPose(matches, target, reference, referenceCamera) {
  if (!Array.isArray(matches) || !referenceCamera || ![target?.width,target?.height,target?.scaleX,target?.scaleY,reference?.width,reference?.height,reference?.scaleX,reference?.scaleY].every(value=>Number.isFinite(value)&&value>0)) return null;
  const toGrid=(point,frame)=>({x:point.x/frame.scaleX*512/Math.max(frame.width,frame.height),y:point.y/frame.scaleY*512/Math.max(frame.width,frame.height)});
  const grid=matches.map(match=>({...match,source:toGrid(match.source,target),target:toGrid(match.target,reference)}));
  const fold=match=>{const x=match.source.x/(512*target.width/Math.max(target.width,target.height)),y=match.source.y/(512*target.height/Math.max(target.width,target.height));return (Math.min(3,Math.floor(x*4))+2*Math.min(3,Math.floor(y*4)))%4;};
  // Choose the largest spatial block group without inspecting fit residuals;
  // the old fixed group could contain too few valid points despite overlap.
  const counts=[0,1,2,3].map(index=>grid.filter(match=>fold(match)===index).length);
  const validationFold=[0,1,2,3].filter(index=>grid.length-counts[index]>=8).sort((a,b)=>counts[b]-counts[a]||a-b)[0];
  if(validationFold===undefined||counts[validationFold]<4)return null;
  const heldout=match=>fold(match)===validationFold;
  const training=ransacHomography(grid.filter(match=>!heldout(match)),{iterations:1000,ransacThreshold:3});
  if(training.inliers.length<8||!training.homography)return null;
  // Classify held-out correspondences with the training-only homography; they
  // never participate in fitting either the homography or camera pose.
  const heldoutMatches=grid.filter(heldout);
  const validation=heldoutMatches.filter(match=>{const p=projectHomography(training.homography,match.source);return p&&Math.hypot(p.x-match.target.x,p.y-match.target.y)<=3;});
  const transform=frame=>({scale:512/Math.max(frame.width,frame.height),offsetX:0,offsetY:0});
  const pose=solveVisualPose({matches:training.inliers,validationMatches:validation,referenceCamera,referenceWidth:reference.width,referenceHeight:reference.height,targetWidth:target.width,targetHeight:target.height,referenceTransform:transform(reference),targetTransform:transform(target)});
  return pose?{...pose,validationSelection:'training-homography-inliers',validationFold,heldoutCandidateCount:heldoutMatches.length}:null;
}
