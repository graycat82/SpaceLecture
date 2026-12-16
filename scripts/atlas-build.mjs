// Offline asset pipeline. Cache JPL inputs outside public/ and pin their digests.
import {chromium} from 'playwright'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import maps from '../src/atlases.json' with {type:'json'}

const hash=b=>createHash('sha256').update(b).digest('hex')
const path='docs/atlas-checksums.json'
const manifest=await readFile(path,'utf8').then(JSON.parse).catch(e=>{
  if(e.code!=='ENOENT')throw e
})
const cache='reports/phase12/raw/'
await mkdir(cache,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
const report={chrome:browser.version(),files:{}}
try{
  const page=await browser.newPage()
  for(const [id,map] of Object.entries(maps)){
    if(!map.file)continue
    const output='public/maps/'+map.file
    const jpl=map.file.startsWith('jpl_')
    const transform=jpl||map.crop||map.mask
    const name=map.key+'.jpg'
    const input=jpl?cache+name:transform?'assets/originals/'+name:output
    const raw=await readFile(input).catch(async e=>{
      if(!jpl||e.code!=='ENOENT')throw e
      const response=await fetch('https://space.jpl.nasa.gov/tmaps/pix/'+name)
      if(!response.ok)throw Error(name+' '+response.status)
      const bytes=Buffer.from(await response.arrayBuffer())
      if(manifest)assert.equal(hash(bytes),manifest.files[id].source)
      await writeFile(input,bytes)
      return bytes
    })
    if(manifest)assert.equal(hash(raw),manifest.files[id].source,id)
    const {width,height,missing,encoded}=await page.evaluate(async({base64,map,transform})=>{
      const image=new Image()
      image.src='data:image/'+(map.key==='4k_moon'?'webp':'jpeg')+';base64,'+base64
      await image.decode()
      const [x,y,width,height]=map.crop??[0,0,image.width,image.height]
      const canvas=document.createElement('canvas')
      canvas.width=width
      canvas.height=height
      const ctx=canvas.getContext('2d')
      const shift=map.shift??0
      ctx.drawImage(image,x+shift,y,width-shift,height,0,0,width-shift,height)
      if(shift)ctx.drawImage(image,x,y,shift,height,width-shift,0,shift,height)
      let missing=0
      if(map.mask){
        // Only mask the contiguous blank northern margin. Preserve dark
        // interior terrain and tolerate isolated JPEG ringing at the border.
        const pixels=ctx.getImageData(0,0,width,height)
        const a=pixels.data
        if(map.key==='PIA19658'){
          // The Cassini mosaic uses uniform grey, not black, for the gap
          // around the sub-Saturn meridian. Restrict detection to that area.
          for(let y=80;y<230;y++)for(let x=660;x<1115;x++){
            const i=4*(y*width+x)
            if([0,8,-8,width*8,-width*8].every(k=>Math.abs(a[i+k]-150)<=2)){
              a[i+3]=0
              missing++
            }
          }
        }else for(let col=0;col<width;col++){
          for(let row=0;row<height-1;row++){
            const i=4*(row*width+col)
            if(a[i]>25&&a[i+4*width]>25)break
            a[i+3]=0
            missing++
          }
        }
        ctx.putImageData(pixels,0,0)
      }
      return {width,height,missing,encoded:transform?canvas.toDataURL('image/webp',.96).split(',')[1]:null}
    },{base64:raw.toString('base64'),map,transform:!!transform})
    assert.equal(width,2*height,id)
    const bytes=encoded?Buffer.from(encoded,'base64'):raw
    if(manifest&&!process.argv.includes('--update'))assert.equal(hash(bytes),manifest.files[id].output,id)
    if(encoded)await writeFile(output,bytes)
    report.files[id]={source:hash(raw),output:hash(bytes),width,height,missing}
    console.log(id,width,height,(100*missing/(width*height)).toFixed(2))
  }
  if(!manifest||process.argv.includes('--update'))await writeFile(path,JSON.stringify(report,null,2)+'\n')
}finally{await browser.close()}
