import { preview } from 'vite'
import { chromium } from 'playwright'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const mobile=!!process.env.MOBILE
const dir=process.env.RUN_DIR??(mobile?'reports/phase19':'reports/phase18')
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:3}:{viewport:{width:960,height:640}})
  const errors=[],samples=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=1990-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-resources]')
  const click=selector=>mobile?page.tap(selector):page.click(selector)
  if(mobile)await click('#read-time')
  await page.selectOption('#rate','custom')
  await page.fill('#custom','432000')
  await page.locator('#custom').blur()
  if(mobile)await click('#timeline .close')
  const duration=mobile?1800000:7200000
  const fps=()=>page.evaluate(()=>new Promise(resolve=>{
    let start,frames=0
    requestAnimationFrame(function sample(t){
      start??=t
      if(t-start>=10000)return resolve(1000*frames/(t-start))
      frames++
      requestAnimationFrame(sample)
    })
  }))
  if(mobile)console.log('before',await fps())
  const start=Date.now()
  async function sample(label){
    const data=await page.evaluate(()=>({
      time:document.querySelector('#instant').value,
      playing:document.querySelector('#play').getAttribute('aria-label')==='일시정지',
      quality:document.querySelector('#quality').value,
      orbits:JSON.parse(document.querySelector('canvas').dataset.orbits),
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
      await click('[data-panel=search]')
      await click('#results [data-body='+id+']')
      await page.waitForSelector('canvas[data-mode=tracking][data-target='+id+']')
      await sample(id)
    }
    if(mobile)await page.touchscreen.tap(195,422)
    else{
      await click('[data-panel=info]')
      await click('#site button')
    }
    await click('#land')
    await page.waitForSelector('canvas[data-mode=surface]')
    await sample('land')
    // Cancel before the first worker reply, even on fast hosts.
    await click('#read-time')
    await page.evaluate(()=>{
      document.querySelector('#tools').open=true
      document.querySelector('#calendar').open=true
      document.querySelector('#calendar-days').value='30'
      document.querySelector('#calendar-run').click()
      const status=document.querySelector('#search-status')
      if(status.hidden)throw Error('search did not start')
      document.querySelector('#abort-search').click()
      if(!status.hidden)throw Error('cancel failed')
    })
    if(mobile)await click('#timeline .close')
    else await page.keyboard.press('Escape')
    if(await page.getAttribute('#play','aria-label')!=='일시정지')await click('#play')
    await click('#return')
    await page.waitForSelector('canvas:is([data-mode=space],[data-mode=tracking])')
    await click('[data-panel=settings]')
    const mode=['low','high','auto','normal'][i%4]
    await page.selectOption('#quality',mode)
    if(mobile)await click('#settings .close')
    else await page.keyboard.press('Escape')
    await page.waitForFunction(mode=>{
      const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return (mode==='auto'||a.cap===(mode==='low'?2048:4096))&&a.cap===a.earthWidth&&a.cap===a.cloudWidth
    },mode)
    await sample(mode)
    if(process.env.PROBE&&i===1)break
    console.log('round trip',i+1,samples.at(-1))
  }
  while(!process.env.PROBE&&Date.now()-start<duration){
    await page.waitForTimeout(30000)
    await sample('cruise')
    console.log(samples.at(-1))
  }
  if(mobile){
    console.log('after',await fps())
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('navigation')[0].type),'navigate')
  }
  const tail=samples.slice(-10)
  if(!process.env.PROBE){
    assert.ok(tail.every(s=>s.gpu[0]<=tail[0].gpu[0]+2&&s.gpu[1]<=tail[0].gpu[1]+1))
    assert.ok(Date.parse(tail.at(-1).time+'Z')-Date.parse(samples[0].time+'Z')>=(mobile?22:90)*365.25*86400000)
  }
  console.log(process.env.PROBE?'PROBE':'PASS')
}catch(error){
  for(const context of browser?.contexts()??[])for(const page of context.pages())
    await page.screenshot({path:dir+'/failure.png'}).catch(()=>{})
  throw error
}finally{
  await browser?.close()
  await server.close()
}
