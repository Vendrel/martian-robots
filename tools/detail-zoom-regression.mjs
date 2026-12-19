import assert from 'node:assert/strict';
import {createDetailZoom,insideDetailCone} from '../dist/detail-zoom.mjs';
const z=createDetailZoom();assert.equal(z.update(0,false),1);assert.equal(z.update(100,true),1);assert.equal(z.update(1600,true),3);assert.equal(z.update(3100,true),5);assert.equal(z.update(3200,false),5);assert.equal(z.update(8199,false),5);assert.equal(z.update(13200,false),3);assert.equal(z.update(18200,false),1);
const r=createDetailZoom();r.update(0,true);const a=r.update(1500,true);assert.equal(a,3);assert.equal(r.update(1501,false)>3,true);const b=r.update(6501,false);assert.ok(b>=3&&b<=5);const c=r.update(7501,false);assert.ok(c<b);const d=r.update(7501,true);assert.equal(d,c);assert.ok(r.update(10501,true)>d);
const axis=angle=>[Math.cos(angle),Math.sin(angle),0];assert.ok(insideDetailCone(axis(.24),[1,0,0],1));assert.ok(!insideDetailCone(axis(.26),[1,0,0],1));assert.ok(!insideDetailCone(null,[1,0,0],1));console.log('detail zoom regressions: passed');
