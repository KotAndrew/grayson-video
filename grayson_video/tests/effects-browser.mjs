import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage();
try{
  await page.goto(process.env.TEST_URL||'http://127.0.0.1:4173/grayson0x0/');
  const results=await page.evaluate(async()=>{
    const {Processor}=await import('./processor.js'),{compareFrames,frameSampleHash}=await import('./metrics.js'),{pitchRate}=await import('./audio.js');
    const p=new Processor();await p.load();
    const frequency=bytes=>{
      const samples=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)),crossings=[];
      for(let i=2001;i<Math.min(samples.length-1,12000);i++)if(samples[i-1]<0&&samples[i]>=0)crossings.push(i-1-samples[i-1]/(samples[i]-samples[i-1]));
      return (crossings.length-1)*8000/(crossings.at(-1)-crossings[0]);
    };
    try{
      const demo=await p.demo(),{info}=await p.input(demo);
      const sourceFrames=await p.frames('input',info,info.duration,1,[270,480]);
      const output=[];
      for(const [speed,cents] of [[.98,35],[1.04,-35],[.5,100],[2,-100]]){
        const params={speed,zoom:1,brightness:0,contrast:1,saturation:1,hue:0,gainDb:0,mirror:false,
          gamma:1.02,sharpen:.2,noiseStrength:4,noiseSeed:1234,rotationDegrees:.2,panX:0,panY:0,pitchCents:cents,eqLowDb:.3,eqHighDb:-.2};
        const result=await p.encode(info,[270,480],params,{audio:true,crf:20});
        const frames=await p.frames('output.mp4',result.media,info.duration,speed),audio=await p.audioMetrics('output.mp4',result.media);
        await p.exec(['-i','output.mp4','-map','0:a:0','-ac','1','-ar','8000','-f','f32le','-y','tone.f32']);
        const measuredHz=frequency(await p.ffmpeg.readFile('tone.f32'));
        output.push({speed,cents,expectedHz:440*pitchRate(cents)/48000,measuredHz,media:result.media,
          pixelMetrics:compareFrames(sourceFrames,frames),audio,frameHash:await frameSampleHash(frames)});
      }
      // Separate noise-only test: no speed, geometric, gamma or metadata contribution to the decoded frames.
      const pixelHashes=[];
      for(const seed of [22,98765]){
        const params={speed:1,zoom:1,brightness:0,contrast:1,saturation:1,hue:0,gainDb:0,mirror:false,noiseStrength:8,noiseSeed:seed};
        const result=await p.encode(info,[270,480],params,{audio:false,crf:18});
        pixelHashes.push(await frameSampleHash(await p.frames('output.mp4',result.media,info.duration)));
      }
      return {audioAndVideo:output,noiseOnlyFrameHashes:pixelHashes};
    }finally{p.dispose();}
  });
  for(const result of results.audioAndVideo){
    assert.ok(Math.abs(result.measuredHz-result.expectedHz)<1,`Pitch ${result.cents}: ${result.measuredHz} vs ${result.expectedHz}`);
    assert.ok(Math.abs(result.media.duration-2/result.speed)<.08,'Video duration drift');
    assert.ok(Math.abs(result.media.audioDuration-result.media.duration)<.1,'Audio/video duration drift');
    assert.ok(result.pixelMetrics.changedPixelPercent>1);assert.ok(result.audio.samplePeakDbfs<0);assert.equal(result.audio.clippedSamplePercent,0);
  }
  assert.notEqual(...results.noiseOnlyFrameHashes);
  const folder=resolve(process.env.TEST_OUTPUT||'test-results');await mkdir(folder,{recursive:true});await writeFile(resolve(folder,'effects-checks.json'),JSON.stringify(results,null,2));
  console.log('Effects passed:',results.audioAndVideo.map(r=>({cents:r.cents,speed:r.speed,measuredHz:r.measuredHz,expectedHz:r.expectedHz,changedPixelPercent:r.pixelMetrics.changedPixelPercent})));
  console.log('Different noise seeds produced different decoded-frame hashes. Audio/video duration drift < 0.1s, no clipped samples in test tones.');
}finally{await browser.close();}
