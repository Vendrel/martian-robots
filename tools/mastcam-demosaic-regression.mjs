import assert from 'node:assert/strict';
import { mastcamDemosaicEligibility, demosaicBayer, verifiedMastcamSource } from '../dist/mastcam-demosaic.mjs';
const image={instrument:'MAST_RIGHT',imageid:'3350MR1012490021502893C00_DXXX'};
assert.equal(mastcamDemosaicEligibility(image),'unknown-filter');
assert.equal(mastcamDemosaicEligibility({...image,extended:{filter_name:'MASTCAM_R0_CLEAR'}}),'rgb-filter');
assert.equal(mastcamDemosaicEligibility({...image,extended:{filter_name:'MASTCAM_R4_905NM'}}),'non-rgb-filter');
assert.equal(mastcamDemosaicEligibility({...image,imageid:image.imageid.replace('C00','F00')}),'not-raw');
assert.equal(mastcamDemosaicEligibility({...image,instrument:'NAVCAM_LEFT'}),'not-mastcam');
for(const phase of ['RGGB','BGGR','GRBG','GBRG']){
 const raw=new Uint8Array(36);for(let y=0;y<6;y++)for(let x=0;x<6;x++)raw[y*6+x]={R:200,G:100,B:40}[phase[(y&1)*2+(x&1)]];
 const rgba=demosaicBayer(raw,6,6,phase);for(let i=0;i<36;i++)assert.deepEqual([...rgba.slice(i*4,i*4+4)],[200,100,40,255]);
}
assert.throws(()=>demosaicBayer(new Uint8Array(4),2,2,'INVALID'),/invalid-bayer-input/);
console.log('mastcam demosaic regressions: passed');

const known={...image,https_url:'https://mars.nasa.gov/msl-raw-images/msss/03350/mcam/3350MR1012490021502893C00_DXXX.jpg'};
assert.equal(verifiedMastcamSource(known).phase,'RGGB');assert.equal(verifiedMastcamSource(known).filter,'MASTCAM_R0_CLEAR');assert.equal(verifiedMastcamSource({...known,https_url:'https://example.test/a'}),null);

assert.equal(verifiedMastcamSource({...known,quality:{sourceHashes:{target:'b'.repeat(64)}}}),null);
