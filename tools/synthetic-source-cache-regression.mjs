import assert from 'node:assert/strict';
import { createResearchSourceCache, validResearchSol } from '../dist/synthetic-geometry/source-cache.mjs';
assert.equal(validResearchSol(3350,[{sol:3350,mission:'msl'}]),true);
assert.equal(validResearchSol(3350,[{sol:3351,mission:'msl'}]),false);
assert.equal(validResearchSol(3350,[]),false);
// An IndexedDB open that never resolves must not stall or duplicate the API fetch.
globalThis.indexedDB={open:()=>({})};
let calls=0;
const cache=createResearchSourceCache({timeoutMs:10});
const fetchSol=async sol=>{calls++;return [{sol,mission:'msl'}];};
const [a,b]=await Promise.all([cache.load(3350,fetchSol),cache.load(3350,fetchSol)]);
assert.equal(calls,1);assert.equal(a.source,'network');assert.equal(b.source,'network');assert.equal(a.cacheError,'source-cache-timeout');
await assert.rejects(cache.load(3350,async()=>[{sol:3351,mission:'msl'}]),/source-metadata-invalid/);
console.log('synthetic source cache regressions: passed');
