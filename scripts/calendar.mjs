import {preview} from 'vite'
import {chromium,webkit} from 'playwright'
import {mkdir,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const apple=process.env.BROWSER==='webkit'
const dir='reports/phase27/'+(apple?'webkit':'chrome')+'-'+Date.now()
await mkdir(dir,{recursive:true})
const server=await preview({build:{outDir:process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
const browser=apple?await webkit.launch():await chromium.launch({channel:'chrome'})
console.log(browser.version(),dir)
const errors=[]
async function verify(touch){
  const p=await browser.newPage(touch?{isMobile:true,hasTouch:true,viewport:{width:390,height:844},deviceScaleFactor:2}:
    {viewport:{width:1280,height:720}})
  p.setDefaultTimeout(25000)
  p.on('pageerror',e=>errors.push(e.message))
  const click=s=>touch?p.tap(s):p.click(s)
  const panel=async id=>{
    if(await p.isVisible('#'+id))return
    if(touch&&await p.isVisible('section:not([hidden]) .close'))await click('section:not([hidden]) .close')
    await click('[data-panel='+id+']')
    await p.waitForSelector('#'+id)
  }
  const expand=async id=>{if(!await p.locator('#'+id).evaluate(d=>d.open))await click('#'+id+' > summary')}
  const shot=name=>p.screenshot({path:dir+'/'+(touch?'phone':'pc')+'-'+name+'.png',scale:'css'})
  const state=async()=>{
    await panel('library')
    await click('#share')
    return JSON.parse(decodeURIComponent((await p.inputValue('#link')).split('#scene=')[1]))
  }
  const load=async s=>{
    await p.goto(base+'#scene='+encodeURIComponent(JSON.stringify(s)))
    await p.waitForSelector('canvas[data-mode=surface]:not([aria-busy])')
    await p.waitForFunction(ms=>document.querySelector('#hint').textContent.includes(ms),new Date(s.ms+(s.clock.zone==='UTC'?0:32400000)).toISOString().slice(0,19).replace('T',' '))
  }
  const done=async()=>{
    await p.waitForSelector('#search-status',{state:'hidden'})
    await p.locator('#events').scrollIntoViewIfNeeded()
    return p.innerText('#events')
  }
  try{
    await p.goto(base)
    await click('#welcome [value=skip]')
    await panel('library')
    await p.selectOption('#lesson','solar')
    await click('#open-lesson')
    await p.waitForSelector('canvas[data-mode=surface]')
    const s=await state()
    s.ms=Date.UTC(2024,3,8)
    await load(s)
    const before=await state()
    await panel('timeline')
    await expand('tools')
    await shot('fixed')
    await expand('calendar')
    await p.fill('#date-a','2024-06-21')
    await p.fill('#date-b','2024-12-21')
    await click('#compare-run')
    const bearings=await done()
    console.log(bearings)
    assert.match(bearings,/06-21[\s\S]*일출.*°[\s\S]*12-21[\s\S]*일몰.*°/)
    if(touch){
      for(const width of [320,390]){
        await p.setViewportSize({width,height:width===320?568:844})
        await p.locator('#date-a').scrollIntoViewIfNeeded()
        const date=await p.locator('#date-a').boundingBox()
        const close=await p.locator('#timeline .close').boundingBox()
        assert.ok(date.x+date.width<=close.x,'native picker clear of close')
        await shot('picker-'+width)
      }
      await p.locator('#events').scrollIntoViewIfNeeded()
    }
    await shot('dates')
    assert.deepEqual(await state(),before)
    if(!touch){
      await panel('timeline')
      await p.fill('#date-a','1900-01-01')
      await p.fill('#date-b','2100-12-31')
      await click('#compare-run')
      assert.match(await done(),/ΔT[\s\S]*1900-01-01[\s\S]*2100-12-31/)
      assert.deepEqual(await state(),before)
    }
    await panel('info')
    await expand('compare')
    await p.selectOption('#subject','Jupiter')
    await p.waitForFunction(()=>document.querySelector('#ratios').textContent.includes('142,984'))
    await p.locator('#ratios').scrollIntoViewIfNeeded()
    await shot('size')
    const size=await p.innerText('#ratios')
    assert.deepEqual(await state(),before)
    await load({...s,learning:true})
    await panel('info')
    await expand('compare')
    assert.equal(await p.innerText('#ratios'),size)
    await expand('facts')
    await p.getByText(/공전 · Astronomy/).scrollIntoViewIfNeeded()
    await shot('facts')
    await panel('timeline')
    await expand('tools')
    await expand('calendar')
    await p.selectOption('#phenomenon','solar')
    await p.selectOption('#calendar-days','1')
    if(!touch){
      await p.route('**/orbits/*.bin',r=>r.fulfill({status:503,body:'fail'}))
      await click('#calendar-run')
      assert.match(await done(),/실패/)
      await p.unroute('**/orbits/*.bin')
      await click('#events button')
    }else await click('#calendar-run')
    assert.match(await done(),/최대 개기/)
    await shot('solar')
    const peak=p.locator('#events button').nth(1)
    const ms=Number(await peak.getAttribute('data-ms'))
    if(touch)await peak.tap()
    else await peak.click()
    assert.equal((await state()).ms,ms)
    if(!touch){
      await panel('timeline')
      await p.selectOption('#calendar-days','30')
      await click('#calendar-run')
      await p.waitForFunction(()=>document.querySelector('#search-status').textContent.includes('%'))
      await click('#abort-search')
      assert.equal(await p.innerText('#events'),'')
      const boundary=Date.UTC(2050,0,1)
      for(const zone of ['UTC','KST'])for(const t of [boundary-1000,boundary]){
        await load({...s,ms:t,clock:{...s.clock,zone}})
        assert.equal((await p.innerText('#hint')).includes('ΔT'),t===boundary)
        await panel('timeline')
        await p.waitForFunction(flag=>document.querySelector('#uncertainty').hidden!==flag,t===boundary)
        if(await p.isHidden('#conditions'))await click('details:has(> #conditions) > summary')
        await p.waitForFunction(zone=>document.querySelector('#conditions').textContent.includes(zone),zone)
        console.log(await p.innerText('#conditions'))
        assert.equal((await p.innerText('#conditions')).includes('ΔT'),t===boundary)
        assert.match(await p.innerText('#conditions'),/고정 항성/)
      }
      const future=await state()
      await p.fill('#label','2050 관측')
      await click('#save')
      await p.getByText('2050 관측',{exact:true}).click()
      await p.waitForSelector('#library',{state:'hidden'})
      await p.waitForFunction(()=>document.querySelector('#hint').textContent.includes('ΔT'))
      assert.deepEqual(await state(),future)
      const event=p.waitForEvent('download')
      await click('#png')
      const file=dir+'/scene.png'
      await (await event).saveAs(file)
      const data=await readFile(file,'utf8')
      for(const term of ['2050-01-01 09:00','KST','ΔT','본영','고정 항성','JPL','31.720°','ITRS','1900~2100 UTC','2050-01-01T00:00:00.000Z'])assert.ok(data.includes(term),term)
    }
    console.log(touch?'touch':'desktop','PASS',size)
  }finally{await shot('last');await p.close()}
}
try{
  if(!apple)await verify(false)
  await verify(true)
  assert.deepEqual(errors,[])
}finally{await browser.close();await server.close()}
