import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const page=await browser.newPage();
try {
  await page.goto(process.env.TEST_URL||'http://127.0.0.1:4173/grayson0x0/');
  const result=await page.evaluate(async()=>{
    const {Processor}=await import('./processor.js');
    const processor=new Processor();
    try {
      await processor.load();
      const demo=await processor.demo();
      await processor.ffmpeg.writeFile('seed.mp4',new Uint8Array(await demo.arrayBuffer()));
      const oldTags=';FFMETADATA1\ntitle=OLD_SOURCE_TITLE\nauthor=OLD_SOURCE_AUTHOR\nartist=OLD_SOURCE_ARTIST\nlocation=+55.7500+037.6200/\nmake=OLD_CAMERA_MAKE\nmodel=OLD_CAMERA_MODEL\ncustom_private_tag=OLD_PRIVATE_TAG\ncreation_time=2001-01-01T00:00:00Z\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1000\ntitle=OLD_CHAPTER\n';
      await processor.ffmpeg.writeFile('old.ffmeta',new TextEncoder().encode(oldTags));
      await processor.exec(['-i','seed.mp4','-i','old.ffmeta','-map','0:v:0','-map','0:a:0','-c','copy','-map_metadata','1','-map_chapters','1',
        '-metadata:s:v:0','handler_name=OLD_VIDEO_HANDLER','-metadata:s:a:0','handler_name=OLD_AUDIO_HANDLER',
        '-metadata:s:v:0','creation_time=2001-01-01T00:00:00Z','-metadata:s:a:0','creation_time=2001-01-01T00:00:00Z',
        '-metadata:s:v:0','language=fra','-metadata:s:a:0','language=fra','-movflags','+use_metadata_tags','-y','old.mp4']);
      const oldMedia=await processor.probe('old.mp4');
      const oldBytes=await processor.ffmpeg.readFile('old.mp4');
      const {info}=await processor.input(new File([oldBytes],'old.mp4',{type:'video/mp4'}));
      const neutral={speed:1,zoom:1,brightness:0,contrast:1,saturation:1,hue:0,gainDb:0,mirror:false};
      const first=await processor.encode(info,[270,480],neutral,{audio:false});
      await processor.ffmpeg.ffprobe(['-v','error','-show_chapters','-of','json','output.mp4','-o','chapters.json']);
      const chapters=JSON.parse(await processor.ffmpeg.readFile('chapters.json','utf8')).chapters;
      const second=await processor.encode(info,[270,480],neutral,{audio:false});
      return {oldMetadata:oldMedia.metadata,chapters,
        first:{hash:first.hash,requested:first.exportMetadata,saved:first.media.metadata},
        second:{hash:second.hash,requested:second.exportMetadata,saved:second.media.metadata}};
    } finally {processor.dispose();}
  });
  assert.match(JSON.stringify(result.oldMetadata),/OLD_SOURCE_AUTHOR/);
  assert.match(JSON.stringify(result.oldMetadata),/OLD_VIDEO_HANDLER/);
  assert.match(JSON.stringify(result.oldMetadata),/OLD_AUDIO_HANDLER/);
  assert.match(JSON.stringify(result.oldMetadata),/55.7500/);
  assert.deepEqual(result.chapters,[]);
  for(const item of [result.first,result.second]) {
    assert.doesNotMatch(JSON.stringify(item.saved),/OLD_|2001-01-01|55.7500|037.6200/);
    assert.equal(item.saved.format.export_id,item.requested.export_id);
    assert.equal(item.saved.format.title,item.requested.title);
    assert.equal(item.saved.format.author,'Grayson0x0');
    assert.equal(item.saved.format.software,'Grayson0x0 1.2.0');
    assert.equal(item.saved.video.language,'und');assert.equal(item.saved.audio.language,'und');
    assert.ok(Date.now()-Date.parse(item.saved.format.creation_time)<60000);
  }
  assert.notEqual(result.first.requested.export_id,result.second.requested.export_id);
  assert.notEqual(result.first.hash,result.second.hash);
  const output=resolve(process.env.TEST_OUTPUT||'test-results');await mkdir(output,{recursive:true});
  await writeFile(resolve(output,'metadata-checks.json'),JSON.stringify(result,null,2));
  console.log('Metadata checks passed: old global/track tags, GPS and chapters removed; fresh IDs, titles and export dates read back from both MP4s; different SHA-256 with identical transform settings.');
} finally {await browser.close();}
