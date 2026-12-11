import test from 'node:test';
import assert from 'node:assert/strict';
import {compareFrames,dhash,hamming,outputSize,validateSettings,videoFilter,makeParameters} from '../src/metrics.js';
const config={preset:'normal',format:'original',resolution:720,count:3,speed:[.96,1.04],zoom:[.97,1.06],color:true,audio:true,mirror:false,minMae:.5};
test('pixel difference is measured; flat frames can have identical structural hashes',()=>{
  const dark=new Uint8Array(96*96*3),light=new Uint8Array(96*96*3).fill(10);
  assert.equal(compareFrames([dark],[light]).rgbMae,10);assert.equal(compareFrames([dark],[light]).dHashMean,0);
});
test('dHash distinguishes opposite gradients',()=>{
  const a=new Uint8Array(96*96*3),b=new Uint8Array(a.length);
  for(let y=0;y<96;y++)for(let x=0;x<96;x++)for(let c=0;c<3;c++){a[(y*96+x)*3+c]=x*2;b[(y*96+x)*3+c]=255-x*2;}
  assert.equal(hamming(dhash(a),dhash(b)),64);
});
test('range and count validation rejects reversed, infinite and fractional input',()=>{
  assert.throws(()=>validateSettings({...config,speed:[1.1,.9]}));assert.throws(()=>validateSettings({...config,zoom:[NaN,1]}));assert.throws(()=>validateSettings({...config,count:1.2}));validateSettings(config);
});
test('portrait and landscape outputs preserve ratio and stay even',()=>{
  assert.deepEqual(outputSize({width:1920,height:1080},config),[1280,720]);assert.deepEqual(outputSize({width:1080,height:1920},config),[720,1280]);assert.deepEqual(outputSize({width:270,height:480},config),[270,480]);
});
test('zoom out pads, zoom in crops and speed uses inverse timestamps',()=>{
  const p=makeParameters(config,()=>.5);p.zoom=.98;p.speed=.98;assert.match(videoFilter([720,1280],p),/pad=720:1280/);assert.match(videoFilter([720,1280],p),/setpts=\(PTS-STARTPTS\)\/0.98/);p.zoom=1.04;assert.match(videoFilter([720,1280],p),/crop=720:1280/);
});
