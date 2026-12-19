#!/usr/bin/env node

import { readdir } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repositoryRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const distDirectory = join(repositoryRoot, 'dist');
const regressionTests = [
  'tools/panorama-selection-regression.mjs',
  'tools/location-aware-projection-regression.mjs',
  'tools/metadata-panel-regression.mjs',
  'tools/state-transfer-regression.mjs',
  'tools/synthetic-geometry-regression.mjs',
  'tools/synthetic-geometry-task-pool-regression.mjs',
  'tools/synthetic-geometry-scope-regression.mjs',
  'tools/synthetic-feature-cache-regression.mjs',
  'tools/synthetic-source-cache-regression.mjs',
  'tools/synthetic-feature-matching-regression.mjs',
  'tools/synthetic-gpu-failure-regression.mjs',
  'tools/synthetic-site-safety-regression.mjs',
  'tools/focused-localization-regression.mjs',
  'tools/mastcam-demosaic-regression.mjs',
  'tools/synthetic-combined-export-regression.mjs',
  'tools/focused-export-regression.mjs',
  'tools/detail-zoom-regression.mjs',
  'tools/synthetic-local-sidecar-regression.mjs',
  'tools/synthetic-dump-regression.mjs',
  'tools/synthetic-image-source-regression.mjs',
];

async function runtimeFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'vendor') files.push(...await runtimeFiles(path));
    } else if (entry.isFile() && ['.js', '.mjs'].includes(extname(entry.name))) files.push(path);
  }
  return files;
}

function run(label, argumentsList) {
  const result = spawnSync(process.execPath, argumentsList, { cwd: repositoryRoot, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${label} failed with exit code ${result.status}`);
}

for (const file of await runtimeFiles(distDirectory)) {
  run(`syntax check: ${relative(repositoryRoot, file)}`, ['--check', file]);
}
for (const test of regressionTests) run(`regression test: ${test}`, [test]);
run('bundled SIFT WASM smoke', ['tools/landmark-wasm/smoke.mjs', 'dist/synthetic-geometry/vendor/landmark-sift.mjs', 'dist/synthetic-geometry/vendor/landmark-sift.wasm']);

console.log('runtime verification: passed');
