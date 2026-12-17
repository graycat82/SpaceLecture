import { preview } from 'vite'
import { chromium,firefox } from 'playwright'
import { mkdir,readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase8'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
const browsers=[]
const errors=[]
async function device(channel){
  const browser=channel==='firefox'?await firefox.launch():await chromium.launch({channel})
  browsers.push(browser)
  console.log(channel,browser.version())
  return browser
}
async function tab(browser,link){
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  page.on('console',e=>{if(e.type()==='error'){console.log(e.text());errors.push(e.text())}})
  await page.goto(link)
  await page.waitForSelector('canvas[data-mode]')
  if(link===base)await page.click('#welcome [value=skip]')
  return page
}
const menu='[data-panel=library]'
async function share(page){
  if(await page.isHidden('#library'))await page.click(menu)
  await page.click('#share')
  return page.inputValue('#link')
}
const parse=link=>JSON.parse(decodeURIComponent(link.split('#scene=')[1]))
async function lesson(page,id){
  if(await page.isHidden('#library'))await page.click(menu)
  await page.selectOption('#lesson',id)
  await page.click('#open-lesson')
  await page.waitForSelector('#library',{state:'hidden',timeout:8000})
  await page.waitForTimeout(350)
  assert.equal(await page.getAttribute('#play','aria-label'),'재생')
}
async function shot(page,name){
  await page.keyboard.press('Escape')
  await page.keyboard.press('h')
  await page.waitForSelector('main',{state:'hidden'})
  await page.waitForTimeout(160)
  await page.screenshot({path:dir+'/'+name+'.png'})
  await page.keyboard.press('h')
}
try{
  const chrome=await device('chrome')
  const page=await tab(chrome,base)
  await page.click(menu)
  await page.screenshot({path:dir+'/menu.png'})
  const ids=await page.locator('#lesson option').evaluateAll(items=>items.map(i=>i.value))
  assert.equal(ids.length,12)
  const links={}
  for(const id of ids){
    await lesson(page,id)
    // Keep guides for the seasons, including the equator and spin axis.
    await page.screenshot({path:dir+'/'+id+'.png'})
    const link=links[id]=await share(page)
    const s=parse(link)
    console.log(id,s.pose.anchor,new Date(s.ms).toISOString(),s.clock.rate)
    assert.equal(s.ms,Date.parse((await page.inputValue('#instant'))+'Z'))
  }
  await page.fill('#label','토성 관찰')
  await page.click('#save')
  await page.reload()
  await page.waitForSelector('canvas[data-mode]')
  await page.click(menu)
  await page.getByText('토성 관찰',{exact:true}).click()
  await page.waitForSelector('#library',{state:'hidden'})
  assert.equal(await share(page),links.saturn)
  await page.click('#bookmarks button:last-child')
  assert.equal(await page.locator('#bookmarks button').count(),0)
  console.log('bookmark PASS')

  await lesson(page,'solar')
  const original=await share(page)
  for(const high of [false,true]){
    await page.locator('#large').setChecked(high)
    await page.locator('#annotate').setChecked(high)
    const before=await page.locator('canvas').getAttribute('width')
    const event=page.waitForEvent('download',{timeout:8000})
    await page.click('#png')
    const file=await event
    const path=dir+(high?'/info.png':'/plain.png')
    await file.saveAs(path)
    const bytes=await readFile(path)
    assert.equal(bytes.readUInt32BE(16),high?3840:1280)
    assert.equal(bytes.readUInt32BE(20),high?2160:720)
    for(const credit of ['Solar System Scope','CC BY 4.0','NASA','Olaf Frohn','Redistribution','Alan MacRobert'])
      assert.ok(bytes.includes(credit),credit)
    assert.equal(await page.locator('canvas').getAttribute('width'),before)
    assert.equal(await page.isVisible('#library'),true)
    assert.equal(await share(page),original)
    console.log(path,bytes.length)
  }
  // Round-trip through the public UI. Compare pose with floating-point tolerance.
  for(const channel of ['chrome','msedge','firefox']){
    const browser=channel==='chrome'?chrome:await device(channel)
    for(const id of ['solar','saturn']){
      const fresh=await tab(browser,links[id])
      assert.equal(await fresh.getAttribute('#play','aria-label'),'재생')
      const result=parse(await share(fresh)),expected=parse(links[id])
      for(const k of ['offset','rotation']){
        result.pose[k].forEach((x,i)=>assert.ok(Math.abs(x-expected.pose[k][i])<1e-8))
        result.pose[k]=expected.pose[k]
      }
      assert.deepEqual(result,expected)
      await shot(fresh,channel+'-'+id)
      await fresh.close()
      console.log(channel,id,'PASS')
    }
  }
  for(const patch of [{v:0},{ms:-1e16},{pose:{anchor:'invalid'}},{pose:{site:{lat:20}}}]){
    const s=parse(original)
    if(patch.pose)Object.assign(s.pose,patch.pose)
    else Object.assign(s,patch)
    await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},s)
    await page.waitForFunction(()=>document.querySelector('#hint').textContent.includes('잘못'))
    assert.equal(await share(page),original)
  }
  const bad=await tab(chrome,base+'?utc=invalid&angle=Infinity#scene=%XX')
  assert.equal(await bad.getAttribute('canvas','data-target'),'Earth')
  await bad.close()
  const low=await chrome.newPage()
  await low.addInitScript(()=>{
    const gl=WebGL2RenderingContext.prototype,read=gl.getParameter
    gl.getParameter=function(id){return id===this.MAX_TEXTURE_SIZE?4096:read.call(this,id)}
  })
  const limited=parse(original)
  limited.display.galaxy=limited.display.ultra=true
  await low.goto(base+'#scene='+encodeURIComponent(JSON.stringify(limited)))
  await low.waitForSelector('canvas[data-galaxy="4k"]')
  assert.equal(await low.isChecked('#toggle-ultra'),false)
  await low.close()
  console.log('invalid links and 4K fallback PASS')
  // A shared reverse-rate scene must remain paused on load, even without storage.
  const reverse=parse(original)
  reverse.clock.rate=-37.5
  reverse.display.grid=true
  const privatePage=await chrome.newPage({viewport:{width:1280,height:720}})
  await privatePage.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}}))
  await privatePage.goto(base+'#scene='+encodeURIComponent(JSON.stringify(reverse)))
  await privatePage.waitForSelector('canvas[data-mode=surface]')
  assert.equal(await privatePage.getAttribute('#play','aria-label'),'재생')
  assert.equal(await privatePage.getAttribute('#reverse','aria-pressed'),'true')
  await privatePage.click('#play')
  const running=parse(await share(privatePage))
  assert.match(await privatePage.textContent('#bookmarks'),/저장소/)
  const event=privatePage.waitForEvent('download')
  await privatePage.click('#png')
  await event
  const after=parse(await share(privatePage))
  assert.ok(after.ms<running.ms)
  assert.deepEqual(after.clock,reverse.clock)
  assert.deepEqual(after.display,reverse.display)
  assert.equal(after.pose.yaw,running.pose.yaw)
  assert.equal(after.pose.pitch,running.pose.pitch)
  assert.deepEqual(after.pose.site,running.pose.site)
  assert.equal(await privatePage.getAttribute('#play','aria-label'),'일시정지')
  assert.equal(await privatePage.isVisible('#library'),true)
  await privatePage.close()
  console.log('reverse playback and blocked storage PASS')
  await page.click('#tour')
  await page.waitForFunction(()=>document.querySelector('canvas').dataset.target==='Moon',{},{timeout:18000})
  await page.click('#stop-tour')
  assert.ok(await page.isHidden('#stop-tour'))
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{
  for(const b of browsers)await b.close()
  await server.close()
}
