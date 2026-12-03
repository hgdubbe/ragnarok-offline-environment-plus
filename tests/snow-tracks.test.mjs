import test from 'node:test';
import assert from 'node:assert/strict';
import {depositState, stepDeposits} from '../client/weather/surfaces.js';
import * as surface from '../client/weather/surfaces.js';

test('flurries cap at a dusting; storm builds and melts over time',()=>{
 const light=depositState(), heavy=depositState();
 stepDeposits(light,{snow:.23},120); assert.ok(light.snow>.1 && light.snow<.28);
 stepDeposits(heavy,{snow:.97},1); assert.ok(heavy.snow>0 && heavy.snow<.08);
 stepDeposits(heavy,{snow:.97},100); assert.ok(heavy.snow>.85);
 stepDeposits(heavy,{sun:1},1); assert.ok(heavy.snow>.8);
 for(let i=0;i<8;i++)stepDeposits(heavy,{sun:1},120);assert.equal(heavy.snow,0);
});
test('steady moderate snowfall accumulates past its intensity and lighter snow does not erase the pack',()=>{
 const s=depositState(); stepDeposits(s,{snow:.45},10); const early=s.snow;
 for(let t=0;t<6;t++)stepDeposits(s,{snow:.45},60);
 assert.ok(early>0 && early<.4 && s.snow>.94,`early=${early} settled=${s.snow}`);
 const settled=s.snow;stepDeposits(s,{snow:.23},60);assert.ok(s.snow>=settled);
});
test('stride is alternating and world anchored; no idle, teleport, or stale prints',()=>{
 assert.equal(typeof surface.createSnowTracks,'function');
 const tracks=surface.createSnowTracks();
 tracks.step(5,8,1,1,0); tracks.step(7,8,1,1,.2);
 const a=tracks.marks.map(m=>({...m})); assert.ok(a.length>=2);
 assert.ok((a[0].z-8)*(a[1].z-8)<0);assert.ok(a[1].x>a[0].x);
 tracks.step(7,8,1,1,2);assert.equal(tracks.marks.length,a.length);
 assert.equal(tracks.marks[0].x,a[0].x);assert.ok(tracks.marks[0].strength<a[0].strength);
 tracks.step(7,8,1,1,120);assert.equal(tracks.marks.length,0);
 tracks.step(90,8,1,0,.01);assert.equal(tracks.marks.length,0);
 tracks.step(91,8,1,0,.1);assert.ok(tracks.marks.length);tracks.clear();assert.equal(tracks.marks.length,0);
 tracks.step(4,4,0,1,.1);tracks.step(5,4,0,1,.1);assert.equal(tracks.marks.length,0);
});
