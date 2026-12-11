import { FFmpeg } from './vendor/ffmpeg/index.js';
import { FRACTIONS, baseFilter, videoFilter, sha256 } from './metrics.js';
import { createExportMetadata, metadataArguments, verifyExportMetadata } from './metadata.js';
import {audioFilter,analyzePcm,pitchRate} from './audio.js';

export class Processor {
  constructor(onStage=()=>{}) {this.onStage=onStage;this.ffmpeg=null;this.logs=[];this.stopped=false;this.progressLength=0;}
  async load() {
    this.stopped=false;
    const ff=new FFmpeg(); this.ffmpeg=ff;
    ff.on('log',({message})=>{this.logs.push(message);if(this.logs.length>100)this.logs.shift();});
    ff.on('progress',({time})=>{if(this.progressLength)this.onStage('Кодирование видео…',Math.min(96,Math.max(0,time/1e6/this.progressLength*100)));});
    this.onStage('Загружаю видеодвижок · около 31 МБ',null);
    let timer;
    try { await Promise.race([ff.load({coreURL:new URL('./vendor/core/ffmpeg-core.js',import.meta.url).href,wasmURL:new URL('./vendor/core/ffmpeg-core.wasm',import.meta.url).href}),new Promise((_,reject)=>{timer=setTimeout(()=>{ff.terminate();reject(Error('Не удалось загрузить видеодвижок за 90 секунд. Обновите страницу и проверьте соединение.'));},90000);})]); }
    finally {clearTimeout(timer);}
    this.check();
  }
  check(){if(this.stopped)throw Error('Обработка остановлена. Готовые варианты сохранены на странице.');}
  stop(){this.stopped=true;this.ffmpeg?.terminate();}
  dispose(){this.ffmpeg?.terminate();this.ffmpeg=null;}
  async remove(path){try{await this.ffmpeg.deleteFile(path);}catch{/* Removed or terminated worker. */}}
  async exec(args, timeout=120000) {
    this.check();this.logs=[];
    const result=await this.ffmpeg.exec(['-hide_banner','-loglevel','error',...args],timeout);
    this.check();
    if(result!==0) throw Error(`Ошибка обработки (${result}). ${this.logs.slice(-5).join(' ').slice(-700)}`);
  }
  async probe(path, validateInput=false) {
    const out='metadata.json';this.logs=[];await this.remove(out);
    const code=await this.ffmpeg.ffprobe(['-v','error','-show_error','-show_streams','-show_format','-of','json',path,'-o',out],30000);
    this.check();
    // core 0.12.10 can leave ret=-1 on successful ffprobe. Accept only fresh,
    // complete JSON with video metadata; never accept an old probe file.
    let raw;
    try {raw=JSON.parse(await this.ffmpeg.readFile(out,'utf8'));}
    catch {throw Error('Не удалось прочитать видео. Попробуйте MP4 с H.264.');}
    finally {await this.remove(out);}
    if((code!==0&&code!==-1)||raw.error||!raw.streams)throw Error('Не удалось прочитать видео. Попробуйте MP4 с H.264.');
    const v=raw.streams?.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic), a=raw.streams?.find(s=>s.codec_type==='audio');
    if(!v)throw Error('В файле нет видеодорожки.');
    const rotation=Number(v.side_data_list?.find(s=>s.rotation!==undefined)?.rotation||v.tags?.rotate||0);
    const [sn,sd]=(v.sample_aspect_ratio||'1:1').split(':').map(Number);
    let width=Math.round(v.width*(sn>0&&sd>0?sn/sd:1)),height=v.height;
    if(Math.abs(Math.round(rotation))%180===90)[width,height]=[height,width];
    const [fn,fd]=(v.avg_frame_rate||'0/1').split('/').map(Number);
    const fps=fd?fn/fd:0;
    const duration=Number(v.duration||raw.format?.duration);
    if(!Number.isFinite(duration)||duration<.3)throw Error('Нужен ролик длительностью не меньше 0,3 секунды.');
    if(validateInput&&duration>180)throw Error('Браузерная версия рассчитана на ролики до 3 минут. Сначала сократите видео.');
    if(validateInput&&width*height>3840*2160)throw Error('Исходник слишком большой. Экспортируйте его с разрешением до 4K.');
    if(['smpte2084','arib-std-b67'].includes(v.color_transfer)||v.color_primaries==='bt2020')throw Error('Это HDR-видео. Сначала экспортируйте его в SDR / Rec.709, чтобы сохранить правильные цвета.');
    return {width,height,duration,fps,hasAudio:!!a,codec:v.codec_name,videoIndex:v.index,audioIndex:a?.index,
      videoStart:Math.max(0,Number(v.start_time||0)-Number(raw.format?.start_time||0)),rotation,audioDuration:a?Number(a.duration||raw.format?.duration):null,
      metadata:{format:raw.format?.tags||{},video:v.tags||{},audio:a?.tags||null}};
  }
  async input(file) {
    const bytes=new Uint8Array(await file.arrayBuffer());this.check();
    const hash=await sha256(bytes);this.check();
    // A fixed internal name avoids using untrusted filenames in filters/paths.
    await this.ffmpeg.writeFile('input',bytes);
    // Do not copy source personal metadata into the downloadable report.
    const {metadata,...info}=await this.probe('input',true);
    return {hash,info};
  }
  async frames(path, info, duration, speed=1, normalize=null, offset=0) {
    const collected=[];
    for(let index=0;index<FRACTIONS.length;index++) {
      const time=offset+duration*FRACTIONS[index]/speed;
      const filters=[...(normalize?[baseFilter(normalize)]:[]),'scale=96:96:flags=area','format=rgb24'].join(',');
      await this.exec(['-ss',String(time),'-i',path,'-map',`0:${info.videoIndex}`,'-frames:v','1','-an','-vf',filters,'-f','rawvideo','-y','sample.rgb']);
      const frame=await this.ffmpeg.readFile('sample.rgb');await this.remove('sample.rgb');
      if(frame.length!==96*96*3)throw Error('Не удалось получить контрольный кадр. Возможно, указана неверная длительность видео.');
      collected.push(frame);
    }
    return collected;
  }
  async audioMetrics(path,info) {
    if(!info.hasAudio)return null;
    await this.exec(['-i',path,'-map',`0:${info.audioIndex}`,'-vn','-t','10','-ac','1','-ar','8000','-f','f32le','-y','audio.f32']);
    const bytes=await this.ffmpeg.readFile('audio.f32');await this.remove('audio.f32');
    return analyzePcm(bytes);
  }
  async rms(path,info){return (await this.audioMetrics(path,info))?.rmsDbfs??null;}
  async encode(info,size,p,settings) {
    const metadata=createExportMetadata();
    this.progressLength=info.duration/p.speed;
    const af=audioFilter(info,p,settings);
    const args=['-i','input','-map',`0:${info.videoIndex}`,...(info.hasAudio?['-map',`0:${info.audioIndex}`]:[]),
      ...metadataArguments(metadata,info.hasAudio),'-vf',videoFilter(size,p),'-c:v','libx264','-preset','veryfast','-crf',String(settings.crf??20),'-pix_fmt','yuv420p','-threads','1',
      ...(info.hasAudio?['-af',af,'-c:a','aac','-b:a','160k','-ar','48000','-ac','2','-shortest']:['-an']),
      '-metadata:s:v:0','rotate=0','-t',String(info.duration/p.speed),'-sn','-dn','-movflags','+faststart+use_metadata_tags','-y','output.mp4'];
    try {await this.exec(args,1200000);} finally {this.progressLength=0;}
    const media=await this.probe('output.mp4');
    verifyExportMetadata(metadata,media.metadata,info.hasAudio);
    const bytes=await this.ffmpeg.readFile('output.mp4');
    const hash=await sha256(bytes);this.check();
    return {bytes,hash,media,exportMetadata:metadata,appliedPitchCents:info.hasAudio?1200*Math.log2(pitchRate(p.pitchCents||0)/48000):null};
  }
  async demo() {
    await this.exec(['-f','lavfi','-i','testsrc2=size=270x480:rate=30','-f','lavfi','-i','sine=frequency=440:sample_rate=48000',
      '-t','2','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest','-y','demo.mp4']);
    const bytes=await this.ffmpeg.readFile('demo.mp4');await this.remove('demo.mp4');
    return new File([bytes],'Демо — движение и звук.mp4',{type:'video/mp4'});
  }
}
