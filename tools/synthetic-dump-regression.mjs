import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';import {execFileSync} from 'node:child_process';import {gunzipSync,gzipSync} from 'node:zlib';
const root=await mkdtemp(join(tmpdir(),'mars-dump-regression-'));
try{
 const input=join(root,'input'),dist=join(root,'dist'),dir=join(dist,'curiosity-metadata','5001-6000');await mkdir(input,{recursive:true});await mkdir(dir,{recursive:true});
 const source=await readFile(new URL('../dist/mars-data-dump',import.meta.url),'utf8');await writeFile(join(dist,'mars-data-dump'),source.replace("readonly SOURCE_DIR='/Volumes/Zike/Ideiglenes'",`readonly SOURCE_DIR='${input}'`));
 const image={imageid:'test',rover:'curiosity',sol:5041,instrument:'MAST_LEFT',https_url:'https://example.test/a.jpg',width:10,height:10,camera_model_type:'CAHV',geometry_attitude:[1,0,0,0],status:'accepted',synthetic:true,references:[{imageId:'ref',role:'visual-reference'}],synthetic_geometry:{modelType:'CAHV',components:{C:[0,0,0],A:[1,0,0],H:[1,2,3],V:[1,3,2]},locationKey:'site'},decision:{reason:'reviewed',reviewRequired:false}};
 const sidecar={format:'mars-rover-360-synthetic-geometry/v1',rover:'curiosity',sol:5041,createdAt:'now',algorithm:{name:'test',version:'1'},review:{status:'approved',reviewedAt:'now'},images:[image]};const name='mars-rover-360-curiosity-sol-5041-synthetic-geometry-v1.json';await writeFile(join(dir,name),JSON.stringify(sidecar));await writeFile(join(dir,'mars-rover-360-curiosity-sol-5041-research-manifest.json.gz'),gzipSync(JSON.stringify({format:'mars-rover-360-export/v1',rover:'curiosity',sol:5041,images:[]})));
 execFileSync('bash',[join(dist,'mars-data-dump'),'--once'],{stdio:'pipe'});assert.deepEqual(JSON.parse(gunzipSync(await readFile(join(dir,name+'.gz')))),sidecar);const index=JSON.parse(await readFile(join(dist,'curiosity-metadata/latest.json')));assert.deepEqual(index.syntheticSols,[5041]);assert.deepEqual(index.sols,[5041]);console.log('synthetic dump import and index regressions: passed');
}finally{await rm(root,{recursive:true,force:true})}
