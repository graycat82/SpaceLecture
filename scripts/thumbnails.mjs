// Regenerate small catalog previews from the same local, credited texture files.
import {chromium} from 'playwright'
import {mkdir,readdir,writeFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
const dir='public/thumbs'
await mkdir(dir,{recursive:true})
const browser=await chromium.launch({channel:'chrome'})
try{
  const page=await browser.newPage()
  for(const file of await readdir('public/maps')){
    if(!/\.(jpg|webp)$/.test(file)||/milkyway|nightmap|clouds|figures|atmosphere/.test(file))continue
    await page.goto(pathToFileURL('public/maps/'+file).href)
    const url=await page.evaluate(()=>{
      const c=document.createElement('canvas')
      c.width=96
      c.height=48
      const ctx=c.getContext('2d')
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(document.images[0],0,0,96,48)
      return c.toDataURL('image/webp',.8)
    })
    await writeFile(dir+'/'+file+'.webp',Buffer.from(url.split(',')[1],'base64'))
    console.log(file)
  }
}finally{await browser.close()}
