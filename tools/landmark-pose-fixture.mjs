#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { cameraRayForPixel } from '../dist/three-d/camera-projection.js';
import { rotateRay } from '../dist/synthetic-geometry/pose.mjs';
import { solveVisualPose } from '../dist/synthetic-geometry/iterative-pose.mjs';

const [fixturePath, manifestPath] = process.argv.slice(2);
if (!fixturePath || !manifestPath) throw Error('usage: node tools/landmark-pose-fixture.mjs fixture.json manifest.json.gz');
const fixture = JSON.parse(await readFile(fixturePath,'utf8'));
const bytes = await readFile(manifestPath);
const manifest = JSON.parse((manifestPath.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString());
const record = id => manifest.images.find(image => image.imageid === id && image.model?.attitude);
const target = record(fixture.target.id), reference = record(fixture.reference.id);
if (!target || !reference) throw Error('camera-record-unavailable');
const refCamera = {...reference.model,orientation:{q:reference.model.attitude}};
const identity = {scale:1,offsetX:0,offsetY:0};
const pose = solveVisualPose({matches:fixture.trainingInliers, referenceCamera:refCamera, referenceWidth:fixture.reference.width,referenceHeight:fixture.reference.height,targetWidth:fixture.target.width,targetHeight:fixture.target.height,referenceTransform:identity,targetTransform:identity});
const unit = v => {const n = Math.hypot(...v); return n ? v.map(x=>x/n) : null;};
const angle = (a,b) => Math.acos(Math.max(-1,Math.min(1,unit(a).reduce((sum,x,i)=>sum+x*unit(b)[i],0))))*180/Math.PI;
let axisErrorDegrees=null, heldoutAngularRmsDegrees=null, heldoutAngularMedianDegrees=null;
const knownErrors = fixture.heldout.map(match => {
  const a = cameraRayForPixel(target.model,match.source.x,match.source.y), b = cameraRayForPixel(refCamera,match.target.x,match.target.y);
  return a && b ? angle(rotateRay(target.model.attitude,a),rotateRay(reference.model.attitude,b)) : null;
}).filter(Number.isFinite).sort((a,b)=>a-b);
const knownGeometryHeldoutRmsDegrees = knownErrors.length ? Math.sqrt(knownErrors.reduce((sum,e)=>sum+e*e,0)/knownErrors.length) : null;
const knownGeometryHeldoutMedianDegrees = knownErrors.length ? knownErrors[Math.floor(knownErrors.length/2)] : null;
// Camera centers are comparable only under the same site, drive, and attitude.
// Same identifiers alone do not prove a stationary camera center.
let commonFrameTriangulation = null;
const qa = unit(target.model.attitude), qb = unit(reference.model.attitude);
if (target.site === reference.site && target.drive === reference.drive && Math.abs(qa.reduce((s,v,i)=>s+v*qb[i],0)) > 1-1e-10) {
  const dot = (a,b) => a.reduce((s,v,i)=>s+v*b[i],0), sub = (a,b)=>a.map((v,i)=>v-b[i]);
  const c1=target.model.C,c2=reference.model.C,w=sub(c1,c2),samples=[];
  for (const match of fixture.heldout) {
    const u=cameraRayForPixel(target.model,match.source.x,match.source.y),v=cameraRayForPixel(refCamera,match.target.x,match.target.y);
    if (!u || !v) continue;
    const uv=dot(u,v), den=1-uv*uv;
    if (den<1e-10) continue;
    const du=dot(u,w),dv=dot(v,w),t=(uv*dv-du)/den,s=(dv-uv*du)/den;
    const gap=Math.hypot(...sub(c1.map((x,i)=>x+t*u[i]),c2.map((x,i)=>x+s*v[i])));
    if (Number.isFinite(t) && Number.isFinite(s) && Number.isFinite(gap)) samples.push({t,s,gap});
  }
  const median = values => values.length ? values.sort((a,b)=>a-b)[Math.floor(values.length/2)] : null;
  commonFrameTriangulation={baselineMeters:Math.hypot(...w),samples:samples.length,positiveDepthCount:samples.filter(x=>x.t>0&&x.s>0).length,medianTargetDepthMeters:median(samples.map(x=>x.t)),medianRayGapMeters:median(samples.map(x=>x.gap))};
}
if(pose){
  const realAxis=cameraRayForPixel(target.model,fixture.target.width/2,fixture.target.height/2);
  axisErrorDegrees=angle(rotateRay(target.model.attitude,realAxis),pose.model.A);
  const errors=fixture.heldout.map(match=>{const a=cameraRayForPixel(pose.model,match.source.x,match.source.y),b=cameraRayForPixel(refCamera,match.target.x,match.target.y);return a&&b?angle(a,rotateRay(reference.model.attitude,b)):null}).filter(Number.isFinite).sort((a,b)=>a-b);
  if(errors.length){heldoutAngularRmsDegrees=Math.sqrt(errors.reduce((sum,e)=>sum+e*e,0)/errors.length);heldoutAngularMedianDegrees=errors[Math.floor(errors.length/2)];}
}
const result={targetId:fixture.target.id,referenceId:fixture.reference.id,targetSha256:fixture.target.sha256,referenceSha256:fixture.reference.sha256,method:fixture.method,matches:fixture.matches,trainingCount:fixture.trainingCount,trainingInliers:fixture.trainingInliers.length,heldoutCount:fixture.heldout.length,axisErrorDegrees,heldoutAngularRmsDegrees,heldoutAngularMedianDegrees,knownGeometryHeldoutRmsDegrees,knownGeometryHeldoutMedianDegrees,commonFrameTriangulation,trainingRmsDegrees:pose?.trainingRmsDegrees ?? null,solverValidationRmsDegrees:pose?.validationRmsDegrees ?? null};
console.log(JSON.stringify(result,null,2));
if (!pose || fixture.heldout.length < 4 || axisErrorDegrees > 1 || heldoutAngularRmsDegrees > 1) process.exitCode=1;
