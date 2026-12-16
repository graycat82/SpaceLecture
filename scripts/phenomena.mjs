import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const dir='reports/phase7'
try{
  await mkdir(dir,{recursive:true})
  const page=await browser.newPage({viewport:{width:1120,height:760}})
  const errors=[]
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){console.error(m.text());errors.push(m.text())}})
  const panel=()=>page.click('[data-panel=settings]')
  const hide=async()=>{
    await page.keyboard.press('h')
    await page.waitForSelector('main',{state:'hidden'})
    await page.waitForTimeout(250)
  }
  const open=async(id,angle)=>{
    await page.goto(server.resolvedUrls.local[0]+'?utc=2025-01-01T00:00:00.000&fixed&body='+id+'&angle='+angle)
    await page.waitForSelector('canvas[data-mode=space]')
    await page.waitForTimeout(550)
  }
  for(const [id,angle] of [['Sun',0],['Earth',2.7],['Io',1.7],['Enceladus',0]]){
    await open(id,angle)
    await hide()
    const baseline=await page.screenshot()
    await page.keyboard.press('h')
    await panel()
    await page.check('#toggle-effects')
    assert.ok(await page.isVisible('#effect-note'))
    await hide()
    const picture=await page.screenshot({path:dir+'/'+id+'.png'})
    await page.waitForTimeout(400)
    assert.ok(!baseline.equals(picture),id+' effect missing')
    assert.ok(!picture.equals(await page.screenshot()),id+' effect static')
    await page.keyboard.press('h')
    await panel()
    await page.uncheck('#toggle-effects')
    await hide()
    assert.ok(baseline.equals(await page.screenshot()),id+' did not restore the normal view')
    console.log(id,'PASS')
  }
  await open('Earth',.15)
  await panel()
  await page.check('#toggle-vivid')
  await page.waitForSelector('#sky-note:has-text("감상 모드")')
  await page.screenshot({path:dir+'/settings.png'})
  await page.route('**/milkyway-8k.webp',route=>route.abort())
  await page.check('#toggle-ultra')
  await page.waitForSelector('canvas[data-galaxy="4k"]')
  assert.match(await page.textContent('#sky-note'),/4K 대체/)
  assert.deepEqual(errors.filter(e=>!e.includes('ERR_FAILED')),[])
  console.log('4K fallback PASS')
}finally{
  await browser.close()
  await server.close()
}
