import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { selectTransferCandidates, selectVisualReferences } from '../dist/synthetic-geometry/eligibility.mjs';
import { createSidecar, createTransferredImage, stableJson, validateSyntheticSidecar } from '../dist/synthetic-geometry/schema.mjs';
import { featureMeasurement } from '../dist/synthetic-geometry/matching.mjs';
import { fitRayRotation, rotateRay } from '../dist/synthetic-geometry/pose.mjs';
import { solveVisualPose } from '../dist/synthetic-geometry/iterative-pose.mjs';
import { mapProjectivePixel } from '../dist/synthetic-geometry/projective-preview.mjs';

const model = { type: 'CAHV', C: [1, 2, 3], A: [0, 0, 1], H: [1000, 0, 512], V: [0, 1000, 512], orientation: { q: [1, 0, 0, 0] } };
const candidate = { imageid: 'NLA_12345EDR_F00_DXXX', rover: 'curiosity', sol: 1234, instrument: 'MAST_LEFT', https_url: 'https://mars.nasa.gov/target.jpg', width: 1024, height: 1024, subframe_rect: '(0,0,1024,1024)', mastcamHighResolution: { productId: 'NLA_12345EDR_F00_DXXX', kind: 'full-color-jpeg', requiresDemosaic: false } };
const reference = { imageid: 'NLA_12345EDR_I00_DXXX', rover: 'curiosity', sol: 1234, instrument: 'MAST_LEFT', https_url: 'https://mars.nasa.gov/reference.jpg', width: 1024, height: 1024, subframe_rect: '(0,0,1024,1024)', mastcamHighResolution: { productId: candidate.imageid, kind: 'full-color-jpeg', requiresDemosaic: false }, model };

const [eligible] = selectTransferCandidates({ rover: 'curiosity', locationKey: 'sol:1234', candidates: [candidate], references: [reference] });
assert.equal(eligible.status, 'eligible');
assert.equal(selectTransferCandidates({ rover: 'curiosity', candidates: [candidate], references: [{ ...reference, instrument: 'MAST_RIGHT' }] })[0].reason, 'no-compatible-reference');
assert.equal(selectVisualReferences(candidate, [{ ...reference, instrument: 'NAV_LEFT_B' }]).length, 1);
assert.equal(selectVisualReferences(candidate, [{ ...reference, model: null }]).length, 0);
assert.equal(selectVisualReferences(candidate, Array.from({length: 15}, (_,i) => ({...reference,imageid:`ref-${i}`}))).length,15, 'all available visual references are selected');
assert.equal(selectTransferCandidates({ rover: 'curiosity', candidates: [candidate], references: [{ ...reference, model: null }] })[0].reason, 'reference-geometry-missing');
assert.equal(selectTransferCandidates({ rover: 'curiosity', candidates: [candidate], references: [{ ...reference, model: { ...model, type: 'CAHVOR' } }] })[0].reason, 'unsupported-reference-distortion');
assert.equal(selectTransferCandidates({ rover: 'perseverance', candidates: [candidate], references: [reference] })[0].reason, 'unsupported-rover');
const scaled = { ...candidate, width: 2048, height: 2048 };
const [scaledEligible] = selectTransferCandidates({ rover: 'curiosity', candidates: [scaled], references: [reference] });
assert.deepEqual(scaledEligible.pixelScale, { x: 2, y: 2 });
assert.equal(selectTransferCandidates({ rover: 'curiosity', candidates: [{ ...candidate, width: 800 }], references: [reference] })[0].reason, 'dimensions-or-aspect-mismatch');

const image = createTransferredImage({ candidate, reference, locationKey: 'sol:1234' });
assert.equal(image.synthetic, true);
assert.deepEqual(createTransferredImage({ candidate: scaled, reference, locationKey: 'sol:1234', pixelScale: scaledEligible.pixelScale }).synthetic_geometry.components.H, [2000, 0, 1024]);
const sidecar = createSidecar({ rover: 'curiosity', sol: 1234, locationKey: 'sol:1234', createdAt: '2026-12-13T00:00:00.000Z', algorithm: { name: 'test', version: '1' }, images: [image], results: [] });
assert.equal(validateSyntheticSidecar(sidecar).valid, true);
assert.equal(validateSyntheticSidecar(sidecar, { requireReviewed: true }).reason, 'review-not-approved');
assert.equal(validateSyntheticSidecar({ ...sidecar, review: { status: 'approved', reviewedAt: '2026-12-13T01:00:00.000Z' } }, { requireReviewed: true }).valid, true);
assert.equal(stableJson(sidecar), stableJson(sidecar));
assert.equal(validateSyntheticSidecar({ ...sidecar, images: [{ ...image, references: [] }] }).valid, false);

const width = 96, height = 96, sourcePixels = new Uint8Array(width * height), targetPixels = new Uint8Array(width * height);
for (let y = 10; y < 80; y += 14) for (let x = 10; x < 80; x += 14) {
  for (let dy = 0; dy < 7; dy += 1) for (let dx = 0; dx < 7; dx += 1) {
    sourcePixels[(y + dy) * width + x + dx] = (x * 17 + y * 11 + dx * 23 + dy * 31) % 256;
    targetPixels[(y + dy + 3) * width + x + dx + 4] = sourcePixels[(y + dy) * width + x + dx];
  }
}
const measurement = featureMeasurement(sourcePixels, targetPixels, width, height, { harrisThreshold: 1000, maxFeatures: 120, ransacThreshold: 3 });
assert.ok(measurement.inlierCount >= 4, 'translated fixtures retain a geometric consensus');
assert.ok(measurement.homography, 'translated fixtures produce a homography');
const rotation = [Math.cos(.1), 0, Math.sin(.1), 0];
const rays = [[0,0,1],[.3,0,1],[0,.3,1],[-.2,-.2,1],[.2,-.3,1]].map(v => { const n = Math.hypot(...v); return v.map(x => x/n); });
const fit = fitRayRotation(rays.map(source => ({ source, target: rotateRay(rotation, source) })));
assert.ok(fit && fit.rmsDegrees < .1, `known ray rotation must be recovered, got ${fit?.rmsDegrees}`);
assert.equal(fitRayRotation(Array.from({ length: 4 }, () => ({ source: [0,0,1], target: [0,0,1] }))), null);
const testCamera = { type:'CAHV',C:[0,0,0],A:[0,0,1],H:[600,0,256],V:[0,600,256],orientation:{q:[1,0,0,0]} };
const controls = [];
for (let y=80;y<=420;y+=85) for(let x=80;x<=420;x+=85) {
  const u=(x-256)/700,v=(y-256)/700,ray=rotateRay(rotation,[u,v,1]);
  controls.push({source:{x,y},target:{x:600*ray[0]/ray[2]+256,y:600*ray[1]/ray[2]+256}});
}
const estimate = solveVisualPose({matches:controls,referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512});
const projectiveFixture={homography:[1,0,20,0,1,10,0,0,1],targetScaleX:.5,targetScaleY:.5,referenceScaleX:1,referenceScaleY:1,targetWidth:512,targetHeight:512,referenceWidth:512,referenceHeight:512};
assert.deepEqual(mapProjectivePixel(projectiveFixture,100,200),{x:70,y:110});
assert.equal(mapProjectivePixel({...projectiveFixture,homography:[1,0,0,0,1,0,1,0,-10]},20,200),null);
assert.ok(estimate && estimate.validationRmsDegrees < .05 && Math.abs(estimate.focal-700)<5, `synthetic control failed: ${JSON.stringify(estimate)}`);
const reversedEstimate = solveVisualPose({matches:[...controls].reverse(),referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512});
assert.equal(estimate.validationSplit, 'target-spatial-blocks-4x4');
assert.ok(reversedEstimate && Math.abs(estimate.focal-reversedEstimate.focal)<1e-8 && reversedEstimate.validationCount===estimate.validationCount, 'spatial validation does not depend on match ordering');
assert.equal(solveVisualPose({matches:Array.from({length: 8},(_,i)=>({source:{x:10+i,y:10+i},target:{x:10+i,y:10+i}})),referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512}),null, 'unobservable holdout must not report a validation score');
const splitControl = m => (Math.floor(m.source.x/128)+2*Math.floor(m.source.y/128))%4===0;
const fitControl = controls.filter(m=>!splitControl(m)), withheldControl = controls.filter(splitControl);
const independentPose = solveVisualPose({matches:fitControl,validationMatches:withheldControl,referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512});
const noisyPose = solveVisualPose({matches:fitControl,validationMatches:withheldControl.map(m=>({...m,target:{...m.target,x:m.target.x+20}})),referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512});
assert.ok(independentPose && noisyPose && independentPose.validationSplit==='caller-provided' && Math.abs(independentPose.focal-noisyPose.focal)<1e-8 && noisyPose.validationRmsDegrees>independentPose.validationRmsDegrees+1, 'held-out points change validation but not fitted parameters');
assert.equal(solveVisualPose({matches:controls.slice(0,4),referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512}),null);
const letterboxControls=controls.map(m=>({source:{x:m.source.x/2+128,y:m.source.y/2+128},target:m.target}));
const letterboxEstimate=solveVisualPose({matches:letterboxControls,referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512,targetTransform:{scale:0.5,offsetX:128,offsetY:128},referenceTransform:{scale:1,offsetX:0,offsetY:0}});
assert.ok(letterboxEstimate && Math.abs(letterboxEstimate.focal-700)<5 && letterboxEstimate.validationRmsDegrees<.05, 'letterbox transform retains the expected pose');

// A planar surface viewed from a translated camera can be approximated by a
// shifted rotation, despite unchanged real camera attitude.
// A small image-fit residual is therefore not independent direction accuracy.
const translatedPlane = [];
for (let y=80;y<=420;y+=85) for (let x=80;x<=420;x+=85) {
  const sceneX=(x-256)*3/600+.1, sceneY=(y-256)*3/600;
  translatedPlane.push({source:{x,y},target:{x:600*sceneX/3+256,y:600*sceneY/3+256}});
}
const biasedPose=solveVisualPose({matches:translatedPlane,referenceCamera:testCamera,referenceWidth:512,referenceHeight:512,targetWidth:512,targetHeight:512});
assert.ok(biasedPose && biasedPose.validationRmsDegrees<.15 && Math.acos(biasedPose.model.A[2])*180/Math.PI>1, 'a translated planar scene can fit well while producing an incorrect camera direction');

const html = await readFile(new URL('../dist/index.html', import.meta.url), 'utf8');
const toggle = html.indexOf('id="syntheticGeometryToggle"');
const mouseToggle = html.indexOf('class="presentation-mouse-toggle"');
assert.ok(toggle >= 0 && toggle < mouseToggle, 'the research toggle precedes the presentation-mouse toggle');
assert.match(html, /id="syntheticGeometryPanel"[^>]*hidden/);
assert.match(html, /data-synthetic-geometry-layer/);
assert.match(html, /data-synthetic-geometry-start/);
assert.match(html, /<input\b(?=[^>]*\bmin="1")(?=[^>]*\bmax="10")(?=[^>]*\bvalue="10")(?=[^>]*\bdata-synthetic-geometry-parallelism)[^>]*>/);
console.log('synthetic geometry regression: passed');
