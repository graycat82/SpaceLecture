// Offline encoder. Sources and installation steps are listed in docs/phase7.md.
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { FloatType } from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'

const dir='reports/phase7/'
const sharp=createRequire(new URL('../reports/phase7/encode.js',import.meta.url))('sharp')
const features=name=>JSON.parse(readFileSync(dir+name+'.json','utf8')).features
const stars=features('stars.6').map(({id,geometry,properties:{mag,bv}})=>
  [id,...geometry.coordinates,mag,bv?Number(bv):null])
const labels=features('constellations').map(({id,geometry,properties})=>
  ({id,name:properties.ko,position:geometry.coordinates}))
writeFileSync('public/stars.json',JSON.stringify(stars)+'\n')
writeFileSync('src/constellations.json',JSON.stringify(labels,null,2)+'\n')
copyFileSync(dir+'LICENSE','public/d3-celestial-LICENSE.txt')

// The loader emits bottom-up linear RGBA. Store top-down, sRGB WebP
// for the same flipY and sampler convention as the planetary textures.
for(const size of process.argv.slice(2)){
  const raw=readFileSync(dir+size+'.exr')
  const {data,width,height}=new EXRLoader().setDataType(FloatType).parse(raw.buffer)
  if(width!==parseInt(size)*1024 || height*2!==width)throw Error('Unexpected map dimensions')
  const bytes=Buffer.alloc(width*height*3)
  const lut=Uint8Array.from({length:65536},(_,i)=>{
    const x=i/65535
    return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055))
  })
  for(let y=0;y<height;y++){
    let p=(height-y-1)*width*4
    let j=y*width*3
    for(let x=0;x<width;x++,p+=4)
      for(let c=0;c<3;c++)bytes[j++]=lut[Math.round(Math.min(1,Math.max(0,data[p+c]))*65535)]
  }
  const info=await sharp(bytes,{raw:{width,height,channels:3}}).webp({quality:90})
    .toFile('public/maps/milkyway-'+size+'.webp')
  console.log(size,info.size)
}
