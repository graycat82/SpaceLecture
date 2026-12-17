import { preview,createServer } from 'vite'
import { chromium,firefox } from 'playwright'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase17'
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
  await page.waitForTimeout(150)
  assert.equal(await page.getAttribute('#play','aria-label'),'재생')
}
async function verify(channel){
  const browser=await device(channel)
  const p=await tab(browser,base)
  p.setDefaultTimeout(12000)
  const show=async id=>{if(await p.isHidden('#'+id))await p.click('[data-panel='+id+']')}
  const expand=async id=>{if(!await p.locator('#'+id).evaluate(d=>d.open))await p.click('#'+id+' summary')}
  const state=async()=>parse(await share(p))
  const shot=name=>p.screenshot({path:dir+'/'+channel+'-'+name+'.png'})
  const load=async scene=>{
    await p.evaluate(s=>{history.replaceState(null,'',location.pathname);location.hash='scene='+encodeURIComponent(JSON.stringify(s))},scene)
    await p.waitForFunction(id=>document.querySelector('canvas[data-mode=surface]:not([aria-busy])')?.dataset.target===id&&document.activeElement.tagName==='CANVAS',scene.pose.anchor)
    await p.waitForTimeout(180)
  }
  await lesson(p,'solar')
  const s=await state()
  s.ms=Date.UTC(2024,3,8)
  await load(s)
  await show('timeline')
  await expand('tools')
  const start=async(kind,days='1')=>{
    await p.selectOption('#phenomenon',kind)
    await p.selectOption('#span',days)
    await p.click('#schedule')
  }
  const done=async()=>{
    await p.waitForSelector('#search-status',{state:'hidden'})
    return p.innerText('#events')
  }
  await start('solar')
  assert.match(await done(),/최대 개기/)
  await p.locator('#events button').last().scrollIntoViewIfNeeded()
  await shot('solar')
  await p.locator('#events button').nth(1).click()
  assert.equal(await p.inputValue('#instant'),'2024-04-08T18:40:02')
  await show('timeline')
  await p.waitForSelector('#readings:has-text("개기")')
  if(channel==='chrome'){
    // Intercept only the worker's separate local grid request.
    let mode='hold',calls=0
    await p.route('**/orbits/*.bin',async route=>{
      calls++
      if(mode==='fail')return route.fulfill({status:503,body:'offline'})
      if(mode==='hold')await new Promise(resolve=>setTimeout(resolve,1200))
      await route.continue().catch(()=>{})
    })
    await start('solar','30')
    await p.waitForTimeout(300)
    await p.click('#abort-search')
    assert.match(await p.innerText('#hint'),/취소/)
    await start('solar','30')
    await p.waitForTimeout(240)
    await p.selectOption('#phenomenon','lunar')
    assert.equal(await p.isHidden('#search-status'),true)
    mode='fail'
    await start('lunar')
    assert.match(await done(),/실패/)
    mode='pass'
    await start('lunar')
    assert.match(await done(),/사건 없음/)
    await p.waitForTimeout(1300)
    assert.equal(await p.locator('#events button').count(),0)
    assert.ok(calls>=3)
    const measure=async()=>{
      await p.evaluate(()=>{
        window.metrics={last:performance.now(),gaps:[],long:[]}
        const m=window.metrics
        const obs=new PerformanceObserver(list=>m.long.push(...list.getEntries().map(x=>x.duration)))
        obs.observe({entryTypes:['longtask']})
        requestAnimationFrame(function count(t){
          if(m!==window.metrics){obs.disconnect();return}
          m.gaps.push(t-m.last)
          m.last=t
          requestAnimationFrame(count)
        })
      })
      await start('Mercury','30')
      await done()
      const result=await p.evaluate(()=>{
        const {gaps,long}=window.metrics
        window.metrics=null
        gaps.sort((a,b)=>a-b)
        return {...JSON.parse(document.querySelector('#events').dataset.timing),frames:gaps.length,
          p95:gaps[Math.ceil(gaps.length*.95)-1],max:gaps.at(-1),long}
      })
      console.log('worker',result)
      assert.ok(result.samples>1000&&result.frames>2)
    }
    await measure()
    const before=await state()
    await show('timeline')
    await start('solar','30')
    await p.keyboard.down('w')
    await p.waitForTimeout(160)
    await p.keyboard.up('w')
    await p.waitForSelector('#search-status',{state:'hidden'})
    const after=await state()
    assert.notDeepEqual(after.pose.site,before.pose.site)
    assert.equal(await p.textContent('#events'),'')
    await show('timeline')
    await start('solar','30')
    await p.click('[data-step="1"][data-unit=day]')
    assert.equal(await p.isHidden('#search-status'),true)
    assert.notEqual((await state()).ms,before.ms)
    await show('timeline')
    await start('solar','30')
    await p.waitForTimeout(100)
    await start('lunar')
    assert.match(await done(),/사건 없음/)
    await p.waitForTimeout(450)
    assert.equal(await p.locator('#events button').count(),0)
    await p.unroute('**/orbits/*.bin')
    console.log('cancel, delay, failure, recovery, WASD, date, latest request PASS')
    s.ms=Date.UTC(2025,0,1)
    s.fov=38
    Object.assign(s.pose,{anchor:'Jupiter',selected:'Jupiter',offset:[100000,0,0],site:{lat:0,lon:0,height:50}})
    s.clock.watch='Io'
    await load(s)
    await show('timeline')
    await p.selectOption('#phenomenon','mutual')
    await p.selectOption('#pair','Ganymede')
    await p.click('#schedule')
    assert.match(await done(),/상호 엄폐/)
    await p.locator('#events button').last().scrollIntoViewIfNeeded()
    await shot('mutual')
    await p.selectOption('#direction','-1')
    await p.selectOption('#span','7')
    await p.click('#schedule')
    await done()
    const times=await p.locator('#events button').evaluateAll(bs=>bs.map(b=>Number(b.dataset.ms)))
    assert.ok(times.length>1&&times.every((t,i)=>!i||t<=times[i-1]))
  }
  if(channel==='chrome'){
    // Isolate synchronous grid reads in a separate local module harness. The
    // production timing above includes worker launch and actual application UI.
    const dev=await createServer({server:{host:'127.0.0.1',port:0},optimizeDeps:{include:['three','astronomy-engine']}})
    try{
      await dev.listen()
      const probe=await browser.newPage()
      await probe.goto(dev.resolvedUrls.local[0]+'credits.html')
      const timings=await probe.evaluate(async()=>{
        const {orbits}=await import(new URL('src/orbits.ts',location.href).href)
        const {snapshot}=await import(new URL('src/ephemeris.ts',location.href).href)
        const start=Date.UTC(2025,0,1)
        await orbits.prepare(start)
        const results=[]
        for(let k=0;k<35;k++){
          const before=performance.now()
          for(let i=0;i<50;i++)snapshot(start+(k*50+i)*60000)
          if(k>=5)results.push((performance.now()-before)/50)
        }
        return results.sort((a,b)=>a-b)
      })
      console.log('snapshot ms incl. all interpolations, 30 batches of 50',timings.reduce((s,t)=>s+t)/30,timings[28],timings[29])
      assert.ok(timings[28]<16.7)
    }finally{await dev.close()}
  }
  await browser.close()
}
try{
  for(const channel of process.argv.length>2?process.argv.slice(2):['chrome','msedge','firefox'])await verify(channel)
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{
  for(const b of browsers)await b.close()
  await server.close()
}
