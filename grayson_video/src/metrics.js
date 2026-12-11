export const PRESETS = {
  gentle: { speed:[.98,1.02], zoom:[.985,1.025], color:.012, hue:1.2, gain:.4 },
  normal: { speed:[.96,1.04], zoom:[.97,1.06], color:.025, hue:3, gain:.8 },
  strong: { speed:[.90,1.10], zoom:[.94,1.14], color:.045, hue:5, gain:1.2 },
};
export const FRACTIONS = [.1,.3,.5,.7,.9];
export function randomUnit() { return crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296; }
export function makeParameters(settings, random = randomUnit) {
  const profile = PRESETS[settings.preset];
  const between = (a,b) => Number((a+(b-a)*random()).toFixed(6));
  const c = settings.color ? profile.color : 0;
  const level = settings.pixelProcessing ? (settings.pixelStrength ?? 1) : 0;
  const pitchLimit = settings.pitch ? (settings.pitchAmount ?? 35) : 0;
  const signed = (low,high) => between(low,high)*(random()<.5?-1:1);
  return {speed:between(...settings.speed), zoom:between(...settings.zoom), brightness:between(-c,c),
    contrast:between(1-c*2,1+c*2), saturation:between(1-c*3,1+c*3), hue:settings.color?between(-profile.hue,profile.hue):0,
    gainDb:settings.audio?between(-profile.gain,profile.gain):0, mirror:settings.mirror && random()<.5,
    gamma:level?between(1-.012*level,1+.012*level):1,
    sharpen:level?between(.06,.16*level):0,
    noiseStrength:level?Math.round(between(1+level,2+2*level)):0,
    noiseSeed:level?Math.floor(random()*2147483646)+1:0,
    rotationDegrees:settings.microGeometry?signed(.08,.35):0,
    panX:settings.microGeometry?between(-.5,.5):0,panY:settings.microGeometry?between(-.5,.5):0,
    pitchCents:pitchLimit?signed(Math.max(1,pitchLimit*.45),pitchLimit):0,
    eqLowDb:settings.timbre?between(-.8,.8):0,eqHighDb:settings.timbre?between(-.8,.8):0};
}
export function validateSettings(s) {
  if (!PRESETS[s.preset] || !['original','reels','square'].includes(s.format) || ![720,1080].includes(s.resolution)) throw Error('Неизвестный профиль экспорта.');
  if (!Number.isInteger(s.count) || s.count<1 || s.count>10) throw Error('Выберите от 1 до 10 вариантов.');
  for (const [label, pair, lo, hi] of [['Скорость',s.speed,.5,2],['Масштаб',s.zoom,.8,1.3]]) {
    if (!pair || pair.length!==2 || !pair.every(Number.isFinite) || !(lo<=pair[0] && pair[0]<=pair[1] && pair[1]<=hi)) throw Error(`${label}: минимум должен быть не больше максимума, диапазон ${lo}–${hi}.`);
  }
  if (!Number.isFinite(s.minMae) || s.minMae<0 || s.minMae>20) throw Error('Порог MAE должен быть от 0 до 20.');
  if(s.pixelProcessing&&![1,2,3].includes(s.pixelStrength??1))throw Error('Неизвестная сила пиксельной обработки.');
  if(s.pitch&&(!Number.isFinite(s.pitchAmount??35)||(s.pitchAmount??35)<5||(s.pitchAmount??35)>100))throw Error('Сдвиг тона должен быть от 5 до 100 центов.');
  if(![18,20,23].includes(s.crf??20))throw Error('Неизвестное качество экспорта.');
}
export function outputSize(info, settings) {
  const base = settings.resolution;
  if (settings.format==='reels') return [base, Math.round(base*16/9/2)*2];
  if (settings.format==='square') return [base,base];
  const factor = Math.min(1, base*16/9/Math.max(info.width,info.height), base/Math.min(info.width,info.height));
  return [Math.max(2,Math.round(info.width*factor/2)*2),Math.max(2,Math.round(info.height*factor/2)*2)];
}
export function baseFilter([w,h]) {
  return `scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1`;
}
export function videoFilter(size, p) {
  const [w,h]=size, zw=Math.max(2,Math.round(w*p.zoom/2)*2), zh=Math.max(2,Math.round(h*p.zoom/2)*2);
  const x=(1+(p.panX||0))/2,y=(1+(p.panY||0))/2;
  const geometry = zw>=w && zh>=h ? `crop=${w}:${h}:(iw-ow)*${x}:(ih-oh)*${y}` : `pad=${w}:${h}:(ow-iw)*${x}:(oh-ih)*${y}:color=black`;
  const rotation=[];
  if(p.rotationDegrees){
    const theta=p.rotationDegrees*Math.PI/180;
    // Cover rotated corners with a calculated overscan, even on portrait video.
    const cover=Math.max(Math.cos(theta)+h/w*Math.abs(Math.sin(theta)),Math.cos(theta)+w/h*Math.abs(Math.sin(theta)))*1.003;
    rotation.push(`rotate=${theta}:ow=iw:oh=ih:fillcolor=black`,`scale=${Math.ceil(w*cover/2)*2}:${Math.ceil(h*cover/2)*2}:flags=lanczos`,`crop=${w}:${h}:(iw-ow)/2:(ih-oh)/2`);
  }
  return [baseFilter(size),`scale=${zw}:${zh}:flags=lanczos`,geometry,...rotation,...(p.mirror?['hflip']:[]),
    `eq=brightness=${p.brightness}:contrast=${p.contrast}:saturation=${p.saturation}:gamma=${p.gamma??1}`,`hue=h=${p.hue}`,
    ...(p.sharpen?[`unsharp=5:5:${p.sharpen}:5:5:0`]:[]),
    // FFmpeg 5.1 initializes per-plane seeds from all_seed; c0_seed alone is ignored.
    ...(p.noiseStrength?[`noise=c0s=${p.noiseStrength}:c0f=t+u:all_seed=${p.noiseSeed}:c1s=0:c2s=0`]:[]),
    `setpts=(PTS-STARTPTS)/${p.speed}`,'fps=30','setsar=1','format=yuv420p'].join(',');
}
export function rgbMae(a,b) {
  if (!a.length || a.length!==b.length) throw Error('Разное число кадров.');
  let total=0, count=0;
  for (let frame=0;frame<a.length;frame++) {
    if (a[frame].length!==b[frame].length) throw Error('Разные размеры кадров.');
    for (let i=0;i<a[frame].length;i++) {total+=Math.abs(a[frame][i]-b[frame][i]);count++;}
  }
  return total/count;
}
export function dhash(rgb, width=96, height=96) {
  const gray=[];
  for(let y=0;y<8;y++) for(let x=0;x<9;x++) {
    let sum=0,count=0;
    for(let sy=Math.floor(y*height/8);sy<Math.floor((y+1)*height/8);sy++) for(let sx=Math.floor(x*width/9);sx<Math.floor((x+1)*width/9);sx++) {
      const i=(sy*width+sx)*3; sum+=rgb[i]*.299+rgb[i+1]*.587+rgb[i+2]*.114; count++;
    }
    gray.push(sum/count);
  }
  let bits=0n;
  for(let y=0;y<8;y++) for(let x=0;x<8;x++) if(gray[y*9+x]>gray[y*9+x+1]) bits|=1n<<BigInt(y*8+x);
  return bits;
}
export function hamming(a,b) { let n=a^b,count=0;while(n){n&=n-1n;count++;}return count; }
export function compareFrames(a,b) {
  const distances=a.map((f,i)=>hamming(dhash(f),dhash(b[i])));
  let changed=0,pixels=0,squared=0;
  for(let f=0;f<a.length;f++)for(let i=0;i<a[f].length;i+=3){
    let maxDelta=0;for(let c=0;c<3;c++){const d=a[f][i+c]-b[f][i+c];squared+=d*d;maxDelta=Math.max(maxDelta,Math.abs(d));}
    if(maxDelta>=2)changed++;pixels++;
  }
  const mse=squared/(pixels*3);
  return {rgbMae:rgbMae(a,b),dHashMean:distances.reduce((x,y)=>x+y,0)/distances.length,dHashEach:distances,
    changedPixelPercent:100*changed/pixels,changedPixelThreshold:2,psnrDb:mse>0?10*Math.log10(255*255/mse):null};
}
export async function frameSampleHash(frames){
  const all=new Uint8Array(frames.reduce((sum,f)=>sum+f.length,0));let offset=0;
  for(const frame of frames){all.set(frame,offset);offset+=frame.length;}return sha256(all);
}
export async function sha256(bytes) {
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
