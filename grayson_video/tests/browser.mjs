import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const output=resolve(process.env.TEST_OUTPUT || 'test-results');await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1100},acceptDownloads:true});
const page=await context.newPage();const errors=[];
page.on('pageerror',error=>errors.push(error.message));
async function waitReady(timeout=180000){await page.waitForFunction(()=>!document.getElementById('cancel').hidden?false:true,{},{timeout});}
try{
  await page.goto(process.env.TEST_URL||'http://127.0.0.1:4173/grayson0x0/');
  assert.match(await page.title(),/Grayson0x0/);
  await page.screenshot({path:resolve(output,'desktop.png'),fullPage:true});
  await page.getByRole('button',{name:'Попробовать демо'}).click();await waitReady();
  assert.equal(await page.locator('#source-preview').isVisible(),true,await page.locator('#status').textContent());
  console.log('Demo video created in browser.');
  await page.locator('#count').fill('2');
  await page.locator('#speed-min').fill('0.98');await page.locator('#speed-max').fill('0.98');
  await page.locator('#zoom-min').fill('0.98');await page.locator('#zoom-max').fill('0.98');
  await page.locator('#generate').click();await waitReady(240000);
  assert.equal(await page.locator('.result-card').count(),2,await page.locator('#status').textContent());
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.download').first().click()]);
  await download.saveAs(resolve(output,'variant.mp4'));
  const [reportDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#report').click()]);
  await reportDownload.saveAs(resolve(output,'report.json'));
  const report=JSON.parse(await readFile(resolve(output,'report.json'),'utf8'));
  const batch=report.batches[0],items=batch.variants;
  assert.equal(batch.status,'completed');assert.notEqual(items[0].sha256,items[1].sha256);assert.notEqual(items[0].sha256,batch.source.sha256);
  assert.equal(items[0].media.hasAudio,true);assert.ok(items.every(v=>v.metrics.rgbMae>=.5));assert.ok(items[1].nearestPreviousMae>=.5);
  assert.notEqual(items[0].exportMetadata.export_id,items[1].exportMetadata.export_id);
  for(const item of items){assert.equal(item.media.metadata.format.export_id,item.exportMetadata.export_id);assert.equal(item.media.metadata.format.author,'Grayson0x0');}
  assert.ok(Math.abs(items[0].media.duration-batch.source.media.duration/.98)<.15);
  assert.ok(items.every(item=>Math.abs(item.appliedPitchCents)>0&&item.parameters.noiseStrength>0&&item.metrics.changedPixelPercent>0));
  assert.notEqual(items[0].audioMetrics.decodedPcmSha256,batch.source.audioMetrics.decodedPcmSha256);
  const [zipDownload]=await Promise.all([page.waitForEvent('download'),page.locator('#download-all').click()]);
  await zipDownload.saveAs(resolve(output,'variants.zip'));await waitReady();
  console.log('ZIP containing videos and report downloaded.');
  console.log('Two real H.264/AAC variants encoded and measured:',items.map(v=>({mae:v.metrics.rgbMae,dhash:v.metrics.dHashMean,seconds:v.media.duration,sha:v.sha256})));
  await page.screenshot({path:resolve(output,'results.png'),fullPage:true});
  await page.locator('#count').fill('1');await page.locator('#generate').click();await waitReady(240000);
  assert.equal(await page.locator('.result-card').count(),3,await page.locator('#status').textContent());console.log('Repeated batch creates an additional variant.');
  await page.locator('#speed-min').fill('1.2');await page.locator('#speed-max').fill('1.1');await page.locator('#generate').click();
  assert.match(await page.locator('#status').textContent(),/минимум/);console.log('Invalid range rejected.');
  await page.locator('#speed-min').fill('.96');await page.locator('#speed-max').fill('1.04');
  await page.locator('#generate').click();await page.locator('#cancel').click();await waitReady();
  assert.match(await page.locator('#status').textContent(),/остановлена/);console.log('Cancellation returns to usable state.');
  if(process.env.SILENT_FIXTURE){
    await page.locator('#file').setInputFiles(process.env.SILENT_FIXTURE);
    await page.locator('#format').selectOption('reels');await page.locator('#generate').click();await waitReady(240000);
    assert.equal(await page.locator('.result-card').count(),4,await page.locator('#status').textContent());
    const [silentReport]=await Promise.all([page.waitForEvent('download'),page.locator('#report').click()]);await silentReport.saveAs(resolve(output,'report-final.json'));
    const report2=JSON.parse(await readFile(resolve(output,'report-final.json'),'utf8'));const last=report2.batches.at(-1).variants[0];
    assert.equal(last.media.hasAudio,false);assert.equal(last.media.width,720);assert.equal(last.media.height,1280);console.log('Silent input and portrait export passed.');
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),'Mobile horizontal overflow');
  await page.screenshot({path:resolve(output,'mobile.png'),fullPage:true});
  assert.deepEqual(errors,[]);await writeFile(resolve(output,'browser-checks.json'),JSON.stringify({passed:true,consoleErrors:errors,checkedAt:new Date().toISOString()},null,2));
  console.log('Browser checks passed, including repository subpath and mobile layout.');
}catch(error){console.error('UI status:',await page.locator('#status').textContent().catch(()=>''));await page.screenshot({path:resolve(output,'failure.png'),fullPage:true}).catch(()=>{});throw error;}
finally{await browser.close();}
