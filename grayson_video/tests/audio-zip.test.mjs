import test from 'node:test';
import assert from 'node:assert/strict';
import {tempoFactors,pitchRate,analyzePcm} from '../src/audio.js';
import {crc32,createZip} from '../src/zip.js';
import {compareFrames,makeParameters,validateSettings} from '../src/metrics.js';

test('pitch compensation preserves total timing at the supported extremes',()=>{
  for(const speed of [.5,.96,1,1.04,2])for(const cents of [-100,-35,0,35,100]){
    const ratio=pitchRate(cents)/48000,factors=tempoFactors(speed/ratio);
    assert.ok(factors.every(f=>f>=.5&&f<=2));assert.ok(Math.abs(factors.reduce((a,b)=>a*b,ratio)-speed)<1e-10);
  }
});
test('PCM measurements distinguish silence, a signal and clipping',async()=>{
  const data=new Float32Array([0,.5,-.5,1,-1]);const measured=await analyzePcm(new Uint8Array(data.buffer));
  assert.equal(measured.samplePeakDbfs,0);assert.equal(measured.clippedSamplePercent,40);assert.match(measured.decodedPcmSha256,/^[a-f0-9]{64}$/);
  assert.equal((await analyzePcm(new Uint8Array(32))).rmsDbfs,-240);
});
test('changed-pixel count is explicit and independent of a byte hash',()=>{
  const a=new Uint8Array(96*96*3),b=new Uint8Array(a);b[0]=2;b[4]=1;
  const m=compareFrames([a],[b]);assert.equal(m.changedPixelPercent,100/(96*96));assert.ok(Number.isFinite(m.psnrDb));
  assert.equal(compareFrames([a],[a]).psnrDb,null);
});
test('pixel and pitch parameters are nonzero when enabled; invalid limits rejected',()=>{
  const s={preset:'normal',format:'original',resolution:720,count:1,speed:[1,1],zoom:[1,1],minMae:.5,pixelProcessing:true,pixelStrength:1,pitch:true,pitchAmount:35};
  const p=makeParameters(s,()=>.5);assert.ok(Math.abs(p.pitchCents)>=15);assert.ok(p.noiseStrength>0&&p.noiseSeed>0);
  assert.throws(()=>validateSettings({...s,pitchAmount:101}));assert.throws(()=>validateSettings({...s,pixelStrength:9}));
});
test('ZIP uses the standard CRC-32 check value and preserves UTF-8 filenames',async()=>{
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
  const zip=await createZip([{name:'ролик.txt',blob:new Blob(['123456789'])}]);const bytes=new Uint8Array(await zip.arrayBuffer()),view=new DataView(bytes.buffer);
  assert.equal(view.getUint32(0,true),0x04034b50);assert.equal(view.getUint32(14,true),0xcbf43926);
  assert.equal(new TextDecoder().decode(bytes.slice(30,30+view.getUint16(26,true))),'ролик.txt');
  await assert.rejects(createZip([{name:'../bad',blob:new Blob()}]));
});
