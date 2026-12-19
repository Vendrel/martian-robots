import assert from 'node:assert/strict';
import {syntheticImageSource} from '../dist/synthetic-geometry/image-source.mjs';
const url='https://example.test/a.jpg',hash='ab'.repeat(32),bytes=new Uint8Array(32).fill(0xab),digest=async()=>bytes.buffer;
let source=await syntheticImageSource({url,expectedHash:hash,fetcher:async()=>new Response('pixels'),digest});assert.equal(source.verified,true);assert.ok(source.blob instanceof Blob);
source=await syntheticImageSource({url,expectedHash:hash,allowUnverified:true,fetcher:async()=>{throw new TypeError('CORS')}});assert.deepEqual(source,{url,verified:false});
await assert.rejects(syntheticImageSource({url,expectedHash:hash,allowUnverified:false,fetcher:async()=>{throw new TypeError('CORS')}}),TypeError);
await assert.rejects(syntheticImageSource({url,expectedHash:'cd'.repeat(32),allowUnverified:true,fetcher:async()=>new Response('pixels'),digest}),/image-source-changed/);
await assert.rejects(syntheticImageSource({url,expectedHash:hash,allowUnverified:true,fetcher:async()=>new Response('',{status:404})}),/image-fetch-failed/);
console.log('synthetic image source verification regressions: passed');
