import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,readFile,writeFile} from 'node:fs/promises'

const dir='reports/phase28/pressure'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:960,height:640},deviceScaleFactor:1.5})
const url=server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000'
try{
  // A stale orbit grid has the correct size. Reject it before any frame is published.
  await page.route('**/orbits/*.bin',async r=>r.fulfill({body:await readFile('public/orbits/0.bin')}))
  await page.goto(url)
  await page.waitForSelector('#recovery')
  assert.equal(await page.locator('canvas[data-resources]').count(),0)
  await page.screenshot({path:dir+'/stale.png'})
  await page.unroute('**/orbits/*.bin')
  await page.addInitScript(()=>localStorage.setItem('spacelecture.quality','high'))
  await page.goto(url)
  await page.waitForSelector('canvas[data-resources]')
  await page.click('[data-panel=library]')
  await page.selectOption('#lesson','solar')
  await page.click('#open-lesson')
  await page.waitForSelector('canvas[data-mode=surface]')
  await page.click('[data-panel=settings]')
  const state=()=>page.evaluate(()=>{
    const c=document.querySelector('canvas')
    const {ms,pose}=JSON.parse(c.dataset.appearance)
    return {ms,site:pose.site,ratio:Number(c.dataset.resources.split(',').at(-1)),
      saved:localStorage.getItem('spacelecture.quality'),shown:document.querySelector('#quality').value}
  })
  const before=await state()
  await page.context().setOffline(true)
  await page.waitForFunction(()=>document.querySelector('canvas').width===576)
  await page.screenshot({path:dir+'/limited.png'})
  await page.context().setOffline(false)
  const rows=[]
  for(const ratio of [.6,.75,1,1.25,1.5]){
    await page.waitForFunction(r=>Number(document.querySelector('canvas').dataset.resources.split(',').at(-1))===r,ratio,{timeout:90000})
    const row=await state()
    console.log(row)
    rows.push(row)
    assert.equal(row.saved,'high')
    assert.equal(row.ms,before.ms)
    assert.deepEqual(row.site,before.site)
    await writeFile(dir+'/recovery.json',JSON.stringify(rows,null,2))
  }
  assert.equal(rows.at(-1).shown,'high')
  await page.screenshot({path:dir+'/restored.png'})
  // Low RAM restricts map size permanently, but an unsaved touch preference
  // must return to adaptive rendering when the frame budget allows it.
  const touch=await browser.newPage({hasTouch:true,isMobile:true,deviceScaleFactor:3,viewport:{width:390,height:844}})
  await touch.addInitScript(()=>{
    Object.defineProperty(navigator,'deviceMemory',{value:4})
    Object.defineProperty(navigator,'connection',{value:{saveData:false,effectiveType:'4g'}})
  })
  await touch.goto(url)
  await touch.waitForSelector('canvas[data-resources]')
  assert.equal(await touch.inputValue('#quality'),'low')
  await touch.waitForFunction(()=>document.querySelector('#quality').value==='auto',null,{timeout:90000})
  const restored=await touch.evaluate(()=>{
    const c=document.querySelector('canvas')
    return {cap:JSON.parse(c.dataset.appearance).cap,ratio:Number(c.dataset.resources.split(',').at(-1)),
      saved:localStorage.getItem('spacelecture.quality')}
  })
  console.log('4GB',restored)
  assert.equal(restored.cap,2048)
  assert.ok(restored.ratio>.6)
  assert.equal(restored.saved,null)
  await touch.close()
  console.log('PASS')
}catch(error){
  await page.screenshot({path:dir+'/failure.png'})
  throw error
}finally{await browser.close();await server.close()}
