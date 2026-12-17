import { preview } from 'vite'
import { chromium,firefox } from 'playwright'
import { mkdir,readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase16'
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
const toggles=['compass','ticks','horizonLine','sunPath','moonPath']
const stamp=t=>new Date(t).toISOString().slice(0,19)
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
  const ids=await p.locator('#lesson option').evaluateAll(items=>items.map(i=>i.value))
  assert.equal(ids.length,12)
  for(const id of ids)await lesson(p,id)
  console.log(channel,'12 presets')
  await lesson(p,'solar')
  const s=await state()
  for(const k of toggles)delete s.display[k]
  delete s.clock.keep
  delete s.clock.rule
  s.ms=Date.UTC(2025,0,1)
  s.fov=38
  s.clock.rate=3600
  Object.assign(s.pose.site,{lat:37.5665*Math.PI/180,lon:126.978*Math.PI/180})
  await load(s)
  await show('timeline')
  await expand('tools')
  for(const k of toggles){
    const box=p.locator('#toggle-'+k)
    assert.equal(await box.isChecked(),false)
    await box.check()
  }
  await expand('rules')
  await p.check('#keep')
  await p.fill('#until','2025-01-01T00:00:02')
  await p.click('#stop-at')
  await p.click('#play')
  await p.waitForFunction(()=>document.querySelector('#instant').value==='2025-01-01T00:00:02')
  assert.equal(await p.getAttribute('#play','aria-label'),'재생')
  await p.fill('#from','2025-01-01T00:01:00')
  await p.click('#loop')
  assert.match(await p.innerText('#hint'),/포함/)
  await p.fill('#from','2025-01-01T00:00:00')
  await p.fill('#until','2025-01-01T00:00:05')
  await p.click('#loop')
  await p.click('#reverse')
  await p.waitForTimeout(250)
  await p.click('#play')
  const saved=await state()
  assert.ok(saved.ms>=s.ms&&saved.ms<=s.ms+5000&&saved.clock.rule.kind==='loop')
  assert.equal(saved.clock.rate,-3600)
  await p.fill('#label','서울')
  await p.click('#save')
  await p.waitForSelector('#bookmarks .saved span')
  assert.match(await p.innerText('#bookmarks'),/UTC.*\nKST.*\n현지 태양시.*\n저장/)
  await shot('bookmark')
  await lesson(p,'mars')
  const mars=await state()
  await p.click('#bookmarks button:text-is("날짜만")')
  await p.waitForTimeout(200)
  const date=await state()
  assert.equal(date.ms,saved.ms)
  assert.equal(date.pose.anchor,'Mars')
  await lesson(p,'mars')
  await show('library')
  await p.click('#bookmarks button:text-is("위치만")')
  await p.waitForSelector('#library',{state:'hidden'})
  const place=await state()
  assert.equal(place.ms,mars.ms)
  assert.equal(place.pose.anchor,'Earth')
  await p.click('#bookmarks button:text-is("서울")')
  await p.waitForSelector('#library',{state:'hidden'})
  const back=await state()
  assert.deepEqual(back.clock,saved.clock)
  assert.deepEqual(back.display,saved.display)
  const download=p.waitForEvent('download')
  await p.click('#png')
  assert.ok((await readFile(await (await download).path())).length>10000)
  console.log(channel,'bookmark, v1, rules, PNG')
  await show('timeline')
  await p.click('#clear-rule')
  const pending=await p.locator('#schedule').evaluate(b=>{b.click();return document.querySelector('#events').textContent})
  assert.match(pending,/검색 중/)
  await p.waitForFunction(()=>document.querySelectorAll('#events button').length===4)
  await p.locator('#events button').last().scrollIntoViewIfNeeded()
  await shot('list')
  const event=async index=>{
    const b=p.locator('#events button').filter({hasText:new RegExp('^'+index) }).first()
    const t=Number(await b.getAttribute('data-ms'))
    const title=await b.innerText()
    assert.ok(title.includes(stamp(t).replace('T',' ')))
    await b.focus()
    await p.keyboard.press('Enter')
    await p.waitForFunction(()=>document.activeElement.tagName==='CANVAS')
    await p.waitForTimeout(200)
    const other=!title.startsWith('일')
    const marker=p.locator('#guide-layer circle[data-object='+(other?'other':'sun')+']')
    for(const [k,n] of [['cx',640],['cy',360]])assert.ok(Math.abs(Number(await marker.getAttribute(k))-n)<1,title)
    const result=await state()
    assert.equal(result.ms,t)
    await show('timeline')
    await p.waitForTimeout(100)
    const [alt,az]=(await p.locator('#readings dd').first().innerText()).split(' / ').map(parseFloat)
    assert.ok(Math.abs(result.pose.yaw*180/Math.PI-az)<.01)
    const bend=result.pose.anchor==='Earth'?34/60*Math.exp(-result.pose.site.height/8-Math.max(0,alt)*Math.PI/180*16):0
    assert.ok(Math.abs(result.pose.pitch*180/Math.PI-alt-bend)<.01)
    console.log(channel,result.pose.anchor,title,alt,az)
  }
  const times=await p.locator('#events button').evaluateAll(bs=>bs.map(b=>Number(b.dataset.ms)))
  assert.deepEqual(times,times.slice().sort((a,b)=>a-b))
  await event('일몰')
  await p.keyboard.press('Escape')
  await shot('rise')
  await p.keyboard.press('h')
  assert.equal(await p.locator('main').isVisible(),false)
  assert.equal(await p.evaluate(()=>document.elementFromPoint(640,360).tagName),'CANVAS')
  await p.keyboard.press('h')
  await p.waitForSelector('#guide-layer circle')
  assert.equal(await p.locator('#guide-layer').evaluate(e=>getComputedStyle(e).pointerEvents),'none')
  await show('info')
  await expand('facts')
  await p.waitForSelector('#facts b')
  const facts=await p.innerText('#facts')
  await p.locator('#facts h3').last().scrollIntoViewIfNeeded()
  await shot('facts')
  await p.click('#study')
  await show('settings')
  await p.check('#fixed')
  await show('info')
  assert.equal(await p.innerText('#facts'),facts)
  if(channel==='chrome'){
    for(const [id,lat,watch,index] of [['Earth',0,'Sun','일출'],['Earth',37.5665,'Moon','월출'],['Earth',37.5665,'Moon','월몰'],
      ['Earth',89,'Sun',-1],['Moon',0,'Earth','일출'],['Mars',0,'Phobos','포보스'],['Jupiter',0,'Europa','유로파'],['Mercury',0,'Sun','일출'],['Earth',0,'Sun',-2]]){
      const scene=structuredClone(saved)
      delete scene.clock.rule
      scene.ms=index===-2?Date.UTC(2100,11,31,23,59,59):s.ms
      scene.clock.watch=watch
      Object.assign(scene.pose,{anchor:id,selected:id,offset:[100000,0,0],site:{lat:lat*Math.PI/180,lon:lat===37.5665?s.pose.site.lon:0,height:id==='Jupiter'?50:.0017}})
      await load(scene)
      await show('timeline')
      await p.click('#schedule')
      await p.waitForFunction(()=>!document.querySelector('#events').innerText.includes('검색 중')&&document.querySelector('#events').innerText.length>0)
      const output=await p.innerText('#events')
      if(index===-1)assert.match(output,/극야/)
      if(index===-2)assert.match(output,/자료 범위/)
      if(id==='Mercury')assert.match(output,/위성 없음/)
      if(id==='Moon')assert.match(output,/통과 없음/)
      if(typeof index==='string')await event(index)
      await p.keyboard.press('Escape')
    }
  }
  if(channel==='chrome'){
    await lesson(p,'spring')
    await show('timeline')
    await expand('rules')
    await p.click('#zone')
    await p.waitForFunction(()=>document.querySelector('#zones').innerText.includes('KST 2025-03-20 18:01:00'))
    await p.click('#zone')
    // A delayed orbit download must not consume any of the remaining stop interval.
    let release
    const blocked=new Promise(resolve=>{release=resolve})
    await p.route('**/orbits/*.bin',async route=>{await blocked;await route.continue()})
    await p.fill('#instant','2011-01-01T00:00:00')
    await p.locator('#instant').blur()
    await p.waitForSelector('canvas[aria-busy]')
    await p.fill('#until','2011-01-01T00:00:01')
    await p.click('#stop-at')
    await p.selectOption('#rate','1')
    await p.waitForTimeout(1150)
    assert.equal(await p.inputValue('#instant'),'2011-01-01T00:00')
    const hide=hidden=>p.evaluate(v=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:v})
      document.dispatchEvent(new Event('visibilitychange'))
    },hidden)
    await hide(true)
    await p.waitForTimeout(1200)
    assert.equal(await p.inputValue('#instant'),'2011-01-01T00:00')
    release()
    await p.waitForSelector('canvas:not([aria-busy])')
    await p.waitForTimeout(1100)
    assert.equal(await p.inputValue('#instant'),'2011-01-01T00:00')
    await hide(false)
    await p.waitForFunction(()=>document.querySelector('#instant').value==='2011-01-01T00:00:01')
    assert.equal(await p.getAttribute('#play','aria-label'),'재생')
    await p.locator('#speed-range').evaluate(input=>{input.value='2';input.dispatchEvent(new Event('input'))})
    assert.equal(await p.inputValue('#custom'),'100')
    await p.check('#keep')
    await p.click('#reverse')
    await p.click('#now')
    assert.equal(await p.getAttribute('#reverse','aria-pressed'),'true')
    assert.equal(await p.inputValue('#custom'),'100')
    await p.uncheck('#keep')
    await p.click('#now')
    assert.equal(await p.getAttribute('#reverse','aria-pressed'),'false')
    assert.equal(await p.inputValue('#rate'),'1')
    console.log('KST, suspended playback, delayed data, resume, now PASS')
  }
  await browser.close()
}
try{
  for(const name of process.argv.length>2?process.argv.slice(2):['chrome','msedge','firefox'])await verify(name)
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{
  for(const b of browsers)await b.close()
  await server.close()
}
