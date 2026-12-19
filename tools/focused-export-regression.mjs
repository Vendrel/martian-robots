import assert from 'node:assert/strict';
import {focusedExportSols,makeFocusedExport} from '../dist/synthetic-geometry/focused-export.mjs';
import {validateSyntheticSidecar} from '../dist/synthetic-geometry/schema.mjs';
const components={C:[0,0,0],A:[1,0,0],H:[1,2,3],V:[1,3,2]};
function image(id,sol,location='x'){return {imageid:id,rover:'curiosity',sol,instrument:'MAST_LEFT',https_url:`https://example.test/${id}`,width:10,height:10,camera_model_type:'CAHV',geometry_attitude:[1,0,0,0],status:'accepted',synthetic:true,references:[{imageId:'ref',role:'visual-reference'}],synthetic_geometry:{modelType:'CAHV',components,locationKey:location},decision:{reason:'manual',reviewRequired:false}}}
function sidecar(sol,images){return {format:'mars-rover-360-synthetic-geometry/v1',rover:'curiosity',sol,algorithm:{name:'manual',version:'1'},createdAt:'now',review:{status:'approved',reviewedAt:'now'},images,results:[]}}
const sidecars=[sidecar(10,[image('a',10,'x'),image('b',10,'y')]),sidecar(11,[image('c',11,'x')]),sidecar(12,[image('d',12,'x')])];
assert.deepEqual(focusedExportSols({sols:[9,10,11,11]},10),[9,10,11]);
assert.deepEqual(focusedExportSols({sols:[10]},10),[10]);
const single=makeFocusedExport({rover:'curiosity',sols:[10],sidecars,imageId:'a'});assert.equal(single.images.length,1);assert.equal(single.images[0].imageid,'a');assert.ok(validateSyntheticSidecar(single,{requireReviewed:true}).valid);
const oneSol=makeFocusedExport({rover:'curiosity',sols:[10],sidecars});assert.deepEqual(oneSol.images.map(x=>x.imageid),['a','b']);
const multiple=makeFocusedExport({rover:'curiosity',sols:[10,11],sidecars});assert.deepEqual(multiple.sols,[10,11]);assert.deepEqual(multiple.sidecars.flatMap(x=>x.images.map(i=>i.imageid)),['a','b','c']);assert.ok(multiple.sidecars.every(x=>validateSyntheticSidecar(x).valid));
const runs=[{context:{rover:'curiosity',sol:10},queue:[],pendingMeasurements:[],images:[{...image('q',10),decision:{reason:'automatic',reviewRequired:true}}],results:[{imageId:'q',status:'accepted'}]}];
const mixed=makeFocusedExport({rover:'curiosity',sols:[10],sidecars,runs});assert.equal(mixed.review.status,'approved');assert.equal(mixed.sources,undefined);assert.equal(mixed.images.length,2);assert.equal(JSON.stringify(mixed).includes('queue'),false);
assert.throws(()=>makeFocusedExport({rover:'curiosity',sols:[10],sidecars,imageId:'missing'}),/nothing-to-export/);
console.log('focused scoped export regressions: passed');
