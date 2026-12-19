#!/usr/bin/env node
// Input: a 256×256 gray8 frame decoded from a known rover image.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { mutualPatchMatches, ransacHomography } from '../dist/synthetic-geometry/matching.mjs';
import { cameraRayForPixel } from '../dist/three-d/camera-projection.js';
import { fitRayRotation, rotateRay } from '../dist/synthetic-geometry/pose.mjs';
import { solveVisualPose } from '../dist/synthetic-geometry/iterative-pose.mjs';

const [pixelsFile, manifestFile, imageId, referencePixelsFile = pixelsFile, referenceId = imageId] = process.argv.slice(2);
if (!pixelsFile || !manifestFile || !imageId) throw Error('usage: node tools/synthetic-geometry-real-control.mjs gray8-file manifest-json image-id');
const pixels = new Uint8Array(await readFile(pixelsFile));
const referencePixels = new Uint8Array(await readFile(referencePixelsFile));
if (pixels.length !== 256 * 256) throw Error('expected 256x256 gray8');
const manifestBytes = await readFile(manifestFile);
const manifest = JSON.parse((manifestFile.endsWith('.gz') ? gunzipSync(manifestBytes) : manifestBytes).toString('utf8'));
const record = manifest.images.find(image => image.imageid === imageId);
const reference = manifest.images.find(image => image.imageid === referenceId);
if (!record || !reference || referencePixels.length !== 256 * 256) throw Error('control-image-not-found');
const cameraOf = image => { const vectors = String(image.camera_model_component_list || '').split(';').map(component => (component.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/ig) || []).map(Number)); return { type: image.camera_model_type, C: vectors[0], A: vectors[1], H: vectors[2], V: vectors[3], O: vectors[4], R: vectors[5], E: vectors[6], lensType: vectors[7]?.[0], lensParameter: vectors[8]?.[0] }; };
const camera = cameraOf(record), referenceCamera = cameraOf(reference);
if (!camera.A || camera.A.length !== 3 || !['CAHV','CAHVOR','CAHVORE'].includes(camera.type)) throw Error('control-camera-unavailable');
const matches = mutualPatchMatches(pixels, referencePixels, 256, 256);
const consensus = ransacHomography(matches.matches);
const dimensions = String(record.extended?.dimension || record.subframe_rect || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number);
const width = dimensions?.length === 4 ? dimensions[2] : dimensions?.[0], height = dimensions?.length === 4 ? dimensions[3] : dimensions?.[1];
if (!(width > 0 && height > 0)) throw Error('control-dimensions-unavailable');
const refDimensions = String(reference.extended?.dimension || reference.subframe_rect || '').match(/-?\d+(?:\.\d+)?/g)?.map(Number);
const refWidth = refDimensions?.length === 4 ? refDimensions[2] : refDimensions?.[0], refHeight = refDimensions?.length === 4 ? refDimensions[3] : refDimensions?.[1];
if (!(refWidth > 0 && refHeight > 0)) throw Error('reference-dimensions-unavailable');
const pairs = consensus.inliers.map(match => ({ source: cameraRayForPixel(camera, match.source.x * width / 256, match.source.y * height / 256), target: cameraRayForPixel(referenceCamera, match.target.x * refWidth / 256, match.target.y * refHeight / 256) })).filter(pair => pair.source && pair.target);
const pose = fitRayRotation(pairs);
const quaternion = value => String(value || '').match(/-?\d*\.?\d+(?:e[+-]?\d+)?/ig)?.map(Number);
const sourceAttitude = quaternion(record.attitude), targetAttitude = quaternion(reference.attitude);
const angularDifference = (a,b) => Math.acos(Math.max(-1, Math.min(1, a.reduce((sum,v,i) => sum + v*b[i], 0)))) * 180 / Math.PI;
let axisErrorDegrees = null;
if (pose && sourceAttitude?.length === 4 && targetAttitude?.length === 4) {
  const axis = camera.A, length = Math.hypot(...axis), normalized = axis.map(v => v/length);
  axisErrorDegrees = angularDifference(rotateRay(sourceAttitude, normalized), rotateRay(targetAttitude, rotateRay(pose.quaternion, normalized)));
}
const iterative = targetAttitude?.length === 4 ? solveVisualPose({ matches: consensus.inliers.map(match=>({source:{x:match.source.x*2,y:match.source.y*2},target:{x:match.target.x*2,y:match.target.y*2}})), referenceCamera:{...referenceCamera,orientation:{q:targetAttitude}}, referenceWidth:refWidth,referenceHeight:refHeight,targetWidth:width,targetHeight:height }) : null;
let iterativeAxisErrorDegrees = null;
if(iterative && sourceAttitude?.length === 4){const sourceCenter=cameraRayForPixel(camera,width/2,height/2);if(sourceCenter)iterativeAxisErrorDegrees=angularDifference(rotateRay(sourceAttitude,sourceCenter),iterative.model.A);}
console.log(JSON.stringify({ imageId, referenceId, control: imageId === referenceId ? 'same-image-identity' : 'different-images', matching: { matches: matches.matches.length, inliers: consensus.inliers.length }, pose, axisErrorDegrees, iterative, iterativeAxisErrorDegrees }, null, 2));
if (!iterative || iterativeAxisErrorDegrees === null || iterativeAxisErrorDegrees > 1 || iterative.validationRmsDegrees > 1) process.exitCode = 1;
