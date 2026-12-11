import { PRESETS, FRACTIONS, makeParameters, validateSettings, outputSize, compareFrames, rgbMae,frameSampleHash } from './metrics.js';
import { Processor } from './processor.js';
import {createZip} from './zip.js';
import {APP_VERSION} from './metadata.js';

const $=id=>document.getElementById(id);
const state={file:null,preset:'normal',busy:false,cancelled:false,processor:null,sourceURL:null,results:[],history:[],report:null};
const sizeText=n=>`${(n/1024/1024).toFixed(1)} МБ`;
function status(text,type='',percent=undefined){$('status').textContent=text;$('status').className=`status ${type}`;if(percent!==undefined){$('progress').hidden=false;if(percent===null)$('progress').removeAttribute('value');else $('progress').value=percent;}}
function busy(value){state.busy=value;document.body.classList.toggle('busy',value);$('options').disabled=value;$('file').disabled=value;$('demo').disabled=value;$('replace').disabled=value;$('generate').disabled=value||!state.file;$('cancel').hidden=!value;$('download-all').disabled=value||!state.results.length;if(!value)$('progress').hidden=true;}
function settings(){return {preset:state.preset,count:Number($('count').value),format:$('format').value,resolution:Number($('resolution').value),
  speed:[Number($('speed-min').value),Number($('speed-max').value)],zoom:[Number($('zoom-min').value),Number($('zoom-max').value)],
  color:$('color').checked,audio:$('audio').checked,mirror:$('mirror').checked,minMae:Number($('min-mae').value),
  pixelProcessing:$('pixel-processing').checked,pixelStrength:Number($('pixel-strength').value),microGeometry:$('micro-geometry').checked,
  pitch:$('pitch').checked,pitchAmount:Number($('pitch-amount').value),timbre:$('timbre').checked,crf:Number($('quality').value)};}
function setFile(file){
  if(state.busy||!file)return;
  if(!file.size){status('Файл пуст. Выберите другое видео.','error');return;}
  if(file.size>150*1024*1024){status('Максимальный размер файла — 150 МБ. Сначала уменьшите видео.','error');return;}
  if(!/\.(mp4|mov|webm|mkv|m4v|avi|mts|m2ts)$/i.test(file.name)&&!file.type.startsWith('video/')){status('Выберите видеофайл, например MP4 или MOV.','error');return;}
  state.file=file;
  if(state.sourceURL)URL.revokeObjectURL(state.sourceURL);
  state.sourceURL=URL.createObjectURL(file);$('source-video').src=state.sourceURL;
  $('dropzone').hidden=true;$('source-preview').hidden=false;$('source-meta').hidden=false;
  $('file-name').textContent=file.name;$('file-details').textContent=sizeText(file.size);$('source-hash').textContent='Будет рассчитан при обработке';
  $('generate').disabled=false;status('Видео готово. Выберите настройки и создайте варианты.');
}
$('source-video').addEventListener('loadedmetadata',()=>{if(state.file)$('file-details').textContent=`${sizeText(state.file.size)} · ${$('source-video').videoWidth}×${$('source-video').videoHeight} · ${$('source-video').duration.toFixed(1)} с`;});
$('source-video').addEventListener('error',()=>{if(state.file)status('Браузер не показывает предпросмотр этого формата. Можно попробовать обработать файл.');});
$('file').addEventListener('change',e=>{setFile(e.target.files[0]);e.target.value='';});
$('replace').addEventListener('click',()=>$('file').click());
$('dropzone').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('file').click();}});
for(const name of ['dragenter','dragover'])$('dropzone').addEventListener(name,e=>{e.preventDefault();$('dropzone').classList.add('dragover');});
for(const name of ['dragleave','drop'])$('dropzone').addEventListener(name,e=>{e.preventDefault();$('dropzone').classList.remove('dragover');if(name==='drop')setFile(e.dataTransfer.files[0]);});
document.querySelectorAll('[data-preset]').forEach(button=>button.addEventListener('click',()=>{
  state.preset=button.dataset.preset;document.querySelectorAll('[data-preset]').forEach(b=>{b.classList.toggle('active',b===button);b.setAttribute('aria-pressed',String(b===button));});
  const p=PRESETS[state.preset];$('speed-min').value=p.speed[0];$('speed-max').value=p.speed[1];$('zoom-min').value=p.zoom[0];$('zoom-max').value=p.zoom[1];
}));
function newProcessor(){state.processor=new Processor((text,percent)=>status(text,'',percent));return state.processor;}
$('cancel').addEventListener('click',()=>{state.cancelled=true;state.processor?.stop();status('Останавливаю обработку…');$('cancel').disabled=true;});
$('demo').addEventListener('click',async()=>{
  if(state.busy)return;state.cancelled=false;busy(true);$('cancel').disabled=false;
  const processor=newProcessor();
  try {await processor.load();status('Создаю короткий тестовый ролик…','',null);const file=await processor.demo();processor.check();busy(false);setFile(file);}
  catch(error){status(state.cancelled?'Создание демо остановлено.':`Не удалось создать демо: ${error.message}`,'error');}
  finally{processor.dispose();busy(false);}
});
function element(tag,className,text){const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;}
function comparisonCanvas(before,after){
  const canvas=element('canvas');canvas.width=480;canvas.height=232;canvas.setAttribute('aria-label','Пять контрольных кадров: исходник сверху, результат снизу');
  const context=canvas.getContext('2d');context.fillStyle='#101317';context.fillRect(0,0,480,232);context.fillStyle='#c2cfb0';context.font='11px sans-serif';
  context.fillText('Исходник · кадры 10%, 30%, 50%, 70%, 90%',5,13);context.fillText('Результат · время согласовано со скоростью',5,129);
  for(const [row,frames] of [before,after].entries())for(const [col,frame] of frames.entries()){
    const image=context.createImageData(96,96);for(let i=0;i<96*96;i++){image.data.set(frame.subarray(i*3,i*3+3),i*4);image.data[i*4+3]=255;}context.putImageData(image,col*96,20+row*116);
  }
  return canvas;
}
function showResult(item,url,baseline,frames){
  const container=$('results');if(!container.classList.contains('has-items')){container.replaceChildren();container.classList.add('has-items');}
  const card=element('article','result-card'), video=element('video');video.src=url;video.controls=true;video.playsInline=true;video.preload='metadata';
  const body=element('div','result-body');body.append(element('h3','',`Вариант ${String(state.results.length).padStart(2,'0')}`));
  const tags=element('div','result-tags');tags.append(element('span','',`${item.parameters.speed.toFixed(4)}× скорость`),element('span','',`${item.parameters.zoom.toFixed(4)}× кадр`));
  if(item.appliedPitchCents!==null)tags.append(element('span','',`${item.appliedPitchCents>=0?'+':''}${item.appliedPitchCents.toFixed(1)} центов`));
  if(item.parameters.noiseStrength)tags.append(element('span','','Пиксели переработаны'));body.append(tags);
  const metrics=element('div','metric-grid');for(const [label,value] of [['MAE · 0–255',item.metrics.rgbMae.toFixed(2)],['dHash · 0–64',item.metrics.dHashMean.toFixed(1)],['Изменено пикселей*',`${item.metrics.changedPixelPercent.toFixed(1)}%`],['Пик звука · dBFS',item.audioMetrics?item.audioMetrics.samplePeakDbfs.toFixed(1):'Нет звука']]){const group=element('div');group.append(element('span','',label),element('strong','',value));metrics.append(group);}body.append(metrics);
  body.append(element('p','metric-caption','*По пяти кадрам 96×96; изменение ≥ 2 уровней RGB. Это не процент уникальности.'));
  const comparison=element('details','frame-comparison');comparison.append(element('summary','','Сравнить контрольные кадры'),comparisonCanvas(baseline,frames));body.append(comparison);
  body.append(element('p','result-hash',`SHA-256: ${item.sha256}`));
  body.append(element('p','result-hash',`Новый ID: ${item.exportMetadata.export_id}`));
  body.append(element('p','result-hash',`Дата экспорта: ${new Date(item.exportMetadata.creation_time).toLocaleString('ru-RU')}`));
  const detail=element('details'), summary=element('summary','','Параметры, метрики и метаданные');detail.append(summary,element('pre','',JSON.stringify({exportMetadata:item.exportMetadata,parameters:item.parameters,appliedPitchCents:item.appliedPitchCents,media:item.media,metrics:item.metrics,audioMetrics:item.audioMetrics,nearestPreviousMae:item.nearestPreviousMae},null,2)));body.append(detail);
  const link=element('a','download',`↓ Скачать MP4 · ${sizeText(item.bytes)}`);link.href=url;link.download=item.file;body.append(link);card.append(video,body);container.append(card);$('result-count').textContent=String(state.results.length);
}
function reportDownload(){
  if(!state.report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(state.report,null,2)],{type:'application/json'}));
  const link=element('a');link.href=url;link.download=`grayson0x0-report-${state.report.id}.json`;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
$('report').addEventListener('click',reportDownload);
$('download-all').addEventListener('click',async()=>{
  if(state.busy||!state.results.length)return;state.cancelled=false;busy(true);$('cancel').disabled=false;
  try{
    const entries=state.results.map(r=>({name:r.item.file,blob:r.blob}));entries.push({name:'report.json',blob:new Blob([JSON.stringify(state.report,null,2)],{type:'application/json'})});
    const archive=await createZip(entries,(done,total)=>status(`Собираю архив: ${done}/${total}`,'',done/total*100),()=>{if(state.cancelled)throw Error('Создание архива остановлено. Видео остались на странице.');});
    const url=URL.createObjectURL(archive),link=element('a');link.href=url;link.download=`grayson0x0-${state.report.id}.zip`;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);status('Архив с видео и отчётом готов.','success');
  }catch(error){status(error.message,state.cancelled?'':'error');}finally{busy(false);}
});
$('settings').addEventListener('submit',async e=>{
  e.preventDefault();if(!state.file||state.busy)return;
  let config;try{config=settings();validateSettings(config);}catch(error){status(error.message,'error');return;}
  state.cancelled=false;busy(true);$('cancel').disabled=false;
  const processor=newProcessor(),batchId=crypto.randomUUID().slice(0,8),source=state.file;
  let batchReport;
  try{
    await processor.load();status('Читаю видео и считаю SHA-256…','',null);
    const {hash,info}=await processor.input(source);$('source-hash').textContent=hash;
    const size=outputSize(info,config);
    status('Сравниваю пять кадров исходника…','',null);
    const baseline=await processor.frames('input',info,info.duration,1,size,info.videoStart),sourceAudio=await processor.audioMetrics('input',info),baselineHash=await frameSampleHash(baseline);
    if(!state.report){state.report={schemaVersion:3,appVersion:APP_VERSION,id:batchId,createdAt:new Date().toISOString(),measurement:'Five RGB frames resized to 96x96, source normalized to output canvas, aligned by speed. Changed pixel: any channel differs by >=2 levels. dHash 64-bit. PCM SHA256, RMS and sample peak: first 10 seconds, mono 8kHz. Pitch cents are applied settings, not measured musical pitch. Export metadata verified in finished MP4. Not an Instagram score.',batches:[]};}
    batchReport={id:batchId,status:'processing',source:{name:source.name,sha256:hash,media:info,audioRmsDbfs:sourceAudio?.rmsDbfs??null,audioMetrics:sourceAudio,decodedFrameSampleSha256:baselineHash},settings:config,sampleFractions:FRACTIONS,variants:[]};state.report.batches.push(batchReport);$('report').disabled=false;
    for(let index=1;index<=config.count;index++){
      let accepted=false;
      for(let attempt=1;attempt<=4;attempt++){
        processor.check();const params=makeParameters(config);
        status(`Вариант ${index}/${config.count} · попытка ${attempt} · подготовка…`,'',0);
        const output=await processor.encode(info,size,params,config);
        status(`Вариант ${index}/${config.count} · проверяю метрики…`,'',null);
        const frames=await processor.frames('output.mp4',output.media,info.duration,params.speed),metrics=compareFrames(baseline,frames);
        const previous=state.history.filter(h=>h.source===hash&&h.width===size[0]&&h.height===size[1]&&h.format===config.format);
        const nearest=previous.length?Math.min(...previous.map(h=>rgbMae(h.frames,frames))):null;
        const duplicate=output.hash===hash||state.results.some(r=>r.item.sha256===output.hash)||previous.some(h=>JSON.stringify(h.params)===JSON.stringify(params));
        if(duplicate||metrics.rgbMae<config.minMae||(nearest!==null&&nearest<config.minMae)){await processor.remove('output.mp4');continue;}
        const audioMetrics=await processor.audioMetrics('output.mp4',output.media);processor.check();
        metrics.decodedFrameSampleSha256=await frameSampleHash(frames);
        if(state.results.reduce((n,r)=>n+r.item.bytes,0)+output.bytes.byteLength>300*1024*1024)throw Error('Готовые файлы заняли 300 МБ памяти. Скачайте их и обновите страницу для следующей партии.');
        const item={file:`grayson0x0-${batchId}-${String(index).padStart(2,'0')}.mp4`,sha256:output.hash,bytes:output.bytes.byteLength,exportMetadata:output.exportMetadata,parameters:params,appliedPitchCents:output.appliedPitchCents,media:output.media,metrics,audioRmsDbfs:audioMetrics?.rmsDbfs??null,audioMetrics,nearestPreviousMae:nearest,attempt};
        const blob=new Blob([output.bytes],{type:'video/mp4'}),url=URL.createObjectURL(blob);
        state.results.push({item,url,blob});state.history.push({source:hash,width:size[0],height:size[1],format:config.format,frames,params});batchReport.variants.push(item);showResult(item,url,baseline,frames);
        await processor.remove('output.mp4');accepted=true;break;
      }
      if(!accepted)throw Error(`Вариант ${index} слишком близок по выбранным кадрам после 4 попыток. Увеличьте силу изменений или снизьте порог MAE. Готовые варианты можно скачать.`);
    }
    batchReport.status='completed';status(`Готово: ${config.count} ${config.count===1?'вариант':'варианта(ов)'}. Видео и отчёт доступны ниже.`,'success');
  }catch(error){const message=state.cancelled?'Обработка остановлена. Готовые варианты можно скачать.':error.message||'Не удалось обработать видео. Попробуйте меньший файл или разрешение.';if(batchReport){batchReport.status=state.cancelled?'cancelled':'failed';batchReport.message=message;}status(message,state.cancelled?'':'error');}
  finally{processor.dispose();state.processor=null;busy(false);}
});
window.addEventListener('beforeunload',event=>{if(state.busy){event.preventDefault();event.returnValue='';}});
if(!globalThis.crypto?.subtle||!globalThis.WebAssembly){$('generate').disabled=true;$('demo').disabled=true;status('Для работы нужен современный браузер и адрес HTTPS или localhost.','error');}
