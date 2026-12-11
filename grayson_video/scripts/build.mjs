import { readdir, copyFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
async function copyTree(source,destination) {
  await mkdir(destination,{recursive:true});
  for(const entry of await readdir(source,{withFileTypes:true})) {
    const from=join(source,entry.name),to=join(destination,entry.name);
    if(entry.isDirectory())await copyTree(from,to);
    else if(entry.isFile())await copyFile(from,to);
  }
}
await mkdir('dist/vendor', { recursive: true });
await copyTree('src', 'dist');
await copyTree('node_modules/@ffmpeg/ffmpeg/dist/esm', 'dist/vendor/ffmpeg');
await copyTree('node_modules/@ffmpeg/core/dist/esm', 'dist/vendor/core');
await writeFile('dist/.nojekyll', '');
console.log('Built dist/ — all runtime assets are local, including FFmpeg WASM.');
