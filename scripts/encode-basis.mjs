// Offline only. Keep native tools and all experimental payloads out of dist.
import {createRequire} from 'node:module'
import {execFileSync} from 'node:child_process'
import {mkdir,copyFile} from 'node:fs/promises'
const root='reports/phase18/'
const sharp=createRequire(new URL('../'+root+'encode.js',import.meta.url))('sharp')
const bin=root+'node_modules/@gpu-tex-enc/basis/bin/win32-x64/basisu.exe'
const dir=root+'codec/'
await mkdir(dir,{recursive:true})
const publish=process.argv.includes('--publish')
for(const file of publish?['milkyway-4k']:['4k_earth_daymap','4k_moon','milkyway-4k','jpl_jup1vss2']){
  const src='public/maps/'+file+'.webp'
  await copyFile(src,dir+file+'.webp')
  await sharp(src).flip(publish).removeAlpha().png().toFile(dir+file+'.png')
  execFileSync(bin,['-ktx2','-q','200','-mipmap','-max_threads','4','-file',dir+file+'.png','-output_file',(publish?'public/maps/':dir)+file+'.ktx2'],{stdio:'inherit',windowsHide:true})
}
