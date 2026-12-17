import { preview } from 'vite'
import { chromium } from 'playwright'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase18'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:960,height:640}})
  const errors=[],samples=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=1990-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-resources]')
  await page.selectOption('#rate','custom')
  await page.fill('#custom','432000')
  await page.locator('#custom').blur()
  const duration=7200000
  const start=Date.now()
  async function sample(label){
    const data=await page.evaluate(()=>({
      time:document.querySelector('#instant').value,
      playing:document.querySelector('#play').getAttribute('aria-label')==='일시정지',
      heap:performance.memory?.usedJSHeapSize,
      mapBytes:JSON.parse(document.querySelector('canvas').dataset.appearance).mapBytes,
      map:JSON.parse(document.querySelector('canvas').dataset.appearance).earthWidth,
      gpu:document.querySelector('canvas').dataset.resources.split(',').map(Number),
    }))
    samples.push({label,elapsed:Date.now()-start,...data})
    await writeFile(dir+'/endurance.json',JSON.stringify({samples,errors},null,2))
    assert.ok(data.playing)
    assert.deepEqual(errors,[])
  }
  await sample('start')
  const destinations=['Mars','Jupiter','Saturn','Neptune','Venus']
  for(let i=0;i<20;i++){
    for(const id of [destinations[i%destinations.length],'Earth']){
      await page.click('[data-panel=search]')
      await page.click('#results [data-body='+id+']')
      await page.waitForSelector('canvas[data-mode=tracking][data-target='+id+']')
      await sample(id)
    }
    await page.click('[data-panel=info]')
    await page.click('#site button')
    await page.click('#land')
    await page.waitForSelector('canvas[data-mode=surface]')
    await sample('land')
    await page.click('#return')
    await page.waitForSelector('canvas:is([data-mode=space],[data-mode=tracking])')
    await page.click('[data-panel=settings]')
    const mode=['low','high','auto','normal'][i%4]
    await page.selectOption('#quality',mode)
    await page.keyboard.press('Escape')
    await page.waitForFunction(mode=>{
      const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return (mode==='auto'||a.cap===(mode==='low'?2048:4096))&&a.cap===a.earthWidth&&a.cap===a.cloudWidth
    },mode)
    await sample(mode)
    console.log('round trip',i+1,samples.at(-1))
  }
  while(Date.now()-start<duration){
    await page.waitForTimeout(30000)
    await sample('cruise')
    console.log(samples.at(-1))
  }
  const tail=samples.slice(-10)
  assert.ok(tail.every(s=>s.gpu[0]<=tail[0].gpu[0]+2&&s.gpu[1]<=tail[0].gpu[1]+1))
  assert.ok(Date.parse(tail.at(-1).time+'Z')-Date.parse(samples[0].time+'Z')>=90*365.25*86400000)
  console.log('PASS')
}finally{
  await browser?.close()
  await server.close()
}
