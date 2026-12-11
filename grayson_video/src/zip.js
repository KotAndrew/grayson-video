// ZIP STORE (no recompression): MP4 is already compressed. No external runtime dependency.
const table=Uint32Array.from({length:256},(_,value)=>{let c=value;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes){let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function header(size){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
export async function createZip(entries,onProgress=()=>{},check=()=>{}){
  const local=[],central=[];let offset=0,centralSize=0;
  const now=new Date(),date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate(),time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);
  for(let index=0;index<entries.length;index++){
    check();const {name,blob}=entries[index];
    if(name.includes('/')||name.includes('\\')||name==='..')throw Error('Некорректное имя файла архива.');
    const filename=new TextEncoder().encode(name);let crc=0xffffffff;
    for(let at=0;at<blob.size;at+=4*1024*1024){check();const block=new Uint8Array(await blob.slice(at,at+4*1024*1024).arrayBuffer());for(const byte of block)crc=table[(crc^byte)&255]^(crc>>>8);await new Promise(r=>setTimeout(r,0));}
    crc=(crc^0xffffffff)>>>0;const lh=header(30),ch=header(46),l=lh.view,c=ch.view;
    l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(10,time,true);l.setUint16(12,date,true);l.setUint32(14,crc,true);l.setUint32(18,blob.size,true);l.setUint32(22,blob.size,true);l.setUint16(26,filename.length,true);
    c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(12,time,true);c.setUint16(14,date,true);c.setUint32(16,crc,true);c.setUint32(20,blob.size,true);c.setUint32(24,blob.size,true);c.setUint16(28,filename.length,true);c.setUint32(42,offset,true);
    local.push(lh.bytes,filename,blob);central.push(ch.bytes,filename);offset+=30+filename.length+blob.size;centralSize+=46+filename.length;
    if(offset+centralSize>0xffffffff)throw Error('Архив превышает поддерживаемый размер 4 ГБ.');
    onProgress(index+1,entries.length);
  }
  check();const end=header(22),e=end.view;e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return new Blob([...local,...central,end.bytes],{type:'application/zip'});
}
