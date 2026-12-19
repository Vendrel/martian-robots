#!/usr/bin/env node
// Compare two already letterboxed 512×512 gray8 files; input provenance must be supplied separately.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { featureMeasurement } from '../dist/synthetic-geometry/matching.mjs';

const [sourcePath, referencePath] = process.argv.slice(2);
if (!sourcePath || !referencePath) throw Error('usage: node tools/landmark-baseline-control.mjs target-512.gray reference-512.gray');
const [source, reference] = await Promise.all([readFile(sourcePath), readFile(referencePath)]);
if (source.length !== 512 * 512 || reference.length !== 512 * 512) throw Error('expected two 512x512 gray8 files');
const start = performance.now();
const measurement = featureMeasurement(source, reference, 512, 512, {
  sourceBounds: { left: 0, top: 160, right: 512, bottom: 352 },
  targetBounds: { left: 0, top: 0, right: 512, bottom: 512 },
});
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
console.log(JSON.stringify({ version: 1, method: 'harris-patch-baseline', inputProvenance: 'caller-supplied-unverified', pixels: { sourceSha256: hash(source), referenceSha256: hash(reference), width: 512, height: 512 }, sourceBounds: [0, 160, 512, 352], referenceBounds: [0, 0, 512, 512], measurement: { ...measurement, inliers: undefined }, elapsedMs: Math.round(performance.now() - start) }, null, 2));
