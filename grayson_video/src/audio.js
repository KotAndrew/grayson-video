import {sha256} from './metrics.js';

export function tempoFactors(rate){
  if(!Number.isFinite(rate)||rate<=0)throw Error('Некорректный темп звука.');
  const factors=[];
  while(rate>2){factors.push(2);rate/=2;}
  while(rate<.5){factors.push(.5);rate/=.5;}
  factors.push(rate);return factors;
}

export function pitchRate(cents=0){return Math.round(48000*2**(cents/1200));}

export function audioFilter(info,p,settings){
  const rate=pitchRate(p.pitchCents||0),ratio=rate/48000;
  const parts=[`asetpts=PTS-${info.videoStart||0}/TB`,'aresample=48000:async=1:first_pts=0'];
  if(rate!==48000)parts.push(`asetrate=${rate}`,'aresample=48000');
  // asetrate changes both pitch and length. Compensate its length change with atempo.
  parts.push(...tempoFactors(p.speed/ratio).map(f=>`atempo=${f.toFixed(12)}`));
  if(p.eqLowDb)parts.push(`equalizer=f=250:t=q:w=0.8:g=${p.eqLowDb}`);
  if(p.eqHighDb)parts.push(`equalizer=f=3500:t=q:w=0.8:g=${p.eqHighDb}`);
  if(settings.audio)parts.push(`volume=${p.gainDb}dB`);
  // Keep the limiter independent of random volume settings.
  if(settings.audio||p.pitchCents||p.eqLowDb||p.eqHighDb)parts.push('alimiter=limit=0.891251:level=false:latency=true');
  parts.push('apad');return parts.join(',');
}

export async function analyzePcm(bytes,sampleRate=8000){
  if(!bytes.length)return null;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let squares=0,peak=0,clipped=0;
  for(let i=0;i<bytes.length;i+=4){const sample=view.getFloat32(i,true);squares+=sample*sample;peak=Math.max(peak,Math.abs(sample));if(Math.abs(sample)>=.999)clipped++;}
  const samples=bytes.length/4;
  return {rmsDbfs:20*Math.log10(Math.max(1e-12,Math.sqrt(squares/samples))),
    samplePeakDbfs:20*Math.log10(Math.max(1e-12,peak)),clippedSamplePercent:100*clipped/samples,
    decodedPcmSha256:await sha256(bytes),sampleRate,channels:1,analyzedSeconds:samples/sampleRate};
}
