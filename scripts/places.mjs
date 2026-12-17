import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {preview} from 'vite'
import {chromium} from 'playwright'

const dir='reports/phase23'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const base=server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000'
const key='spacelecture.places.v1',books='spacelecture.bookmarks.v1'
const rad=Math.PI/180

async function verify(touch){
  const device=touch?'touch':'desktop'
  const page=await browser.newPage({hasTouch:touch,viewport:touch?{width:390,height:844}:{width:1280,height:720},permissions:['clipboard-read','clipboard-write']})
  page.setDefaultTimeout(40000)
  const errors=[]
  const timings=async()=>console.log(device,'map transfers',await page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(e=>e.initiatorType==='img'&&e.name.includes('/maps/'))
    .map(e=>[e.name.split('/').pop(),e.transferSize,e.encodedBodySize])))
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r=>{if(!r.url().startsWith(server.resolvedUrls.local[0])&&!/^(data|blob):/.test(r.url()))errors.push(r.url())})
  const click=s=>touch?page.tap(s):page.click(s)
  const state=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])')
  const shot=name=>page.screenshot({path:dir+'/'+device+'-'+name+'.png'})
  const map=async()=>{
    await click('[data-panel=search]')
    await click('#search .open-map')
    await page.waitForSelector('#places')
  }
  const choose=async(id,q)=>{
    await page.selectOption('#map-world',id)
    if(q){
      await page.fill('#map-query',q)
      await click('#map-results button')
    }
  }
  const storage=k=>page.evaluate(k=>localStorage.getItem(k),k)
  const event=async()=>{
    await click('#read-time')
    await click('#passage-next')
    await click('#passage-start')
    await page.waitForSelector('#passage')
    const t=await page.getAttribute('#passage','data-contact')
    await click('#passage-back')
    await page.waitForSelector('#passage',{state:'hidden'})
    await wait('surface')
    return t
  }
  try{
    await page.goto(base)
    await wait('space')
    const initial=await state()
    assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/placePanel-')).length),0)
    await click('[data-panel=search]')
    await page.evaluate(()=>{
      document.querySelector('#search .open-map').addEventListener('click',()=>window.start=performance.now(),{once:true})
      new MutationObserver(()=>{if(window.start&&!window.first)window.first=performance.now()-window.start})
        .observe(document.querySelector('#map-results'),{childList:true})
    })
    await click('#search .open-map')
    await page.waitForSelector('#chart img:visible')
    console.log(device,'index',await page.evaluate(()=>[window.first,performance.getEntriesByType('resource')
      .filter(e=>e.name.includes('/placePanel-')).map(e=>[e.transferSize,e.encodedBodySize])]))
    assert.equal(await page.locator('#map-world option').count(),31)
    assert.equal(await page.locator('#map-world option[value=Sun]').count(),0)
    await page.evaluate(()=>{
      document.querySelector('#map-query').addEventListener('input',()=>window.queryStart=performance.now(),{once:true,capture:true})
      new MutationObserver(()=>window.queryTime=performance.now()-window.queryStart)
        .observe(document.querySelector('#map-results'),{childList:true})
    })
    await page.fill('#map-query','London')
    console.log(device,'London filter ms',await page.evaluate(()=>window.queryTime))
    assert.equal(await page.locator('#map-results button').count(),2)
    await page.fill('#map-query','없는이름')
    assert.match(await page.innerText('#map-results'),/결과 없음/)
    const box=await page.locator('#chart').boundingBox()
    const x=box.x+box.width*.25,y=box.y+box.height*.5
    if(touch)await page.touchscreen.tap(x,y)
    else await page.mouse.click(x,y)
    const readPair=async()=> (await page.inputValue('#map-pair')).split(',').map(Number)
    const coord=await readPair()
    assert.ok(Math.abs(coord[1]+90)<2&&Math.abs(coord[0])<2)
    await page.focus('#chart')
    await page.keyboard.press('ArrowRight')
    assert.ok(Math.abs((await readPair())[1]-coord[1]-1)<1e-6)
    await page.fill('#map-pair','37.566 N, -126 W')
    assert.ok(await page.isDisabled('#map-go'))
    await page.fill('#map-pair','37.566 N, 126.978 E')
    await click('#map-copy')
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'37.566, 126.978')
    await page.fill('#map-pair','')
    await page.locator('#map-pair').press('Control+v')
    assert.ok(await page.isEnabled('#map-go'))
    await choose('Nereid')
    assert.match(await page.innerText('#map-source'),/전체 추정/)
    await choose('Titan')
    await page.waitForSelector('#chart img:visible')
    assert.match(await page.innerText('#map-source'),/공백/)
    await shot('titan')
    await timings()
    await click('#map-cancel')
    assert.deepEqual((await state()).pose,initial.pose)
    let ms=initial.ms
    for(const [id,q] of [['Earth','서울 Seoul'],['Moon','Apollo 11'],['Mars','예제로'],['Jupiter','']]){
      await map()
      await choose(id,q)
      if(id==='Jupiter'){
        await page.fill('#map-pair','10, -20')
        assert.match(await page.innerText('#map-preview'),/50 km/)
      }else await page.waitForSelector('#chart img:visible')
      const [lat,lon]=await readPair()
      await shot(id)
      const fits=await page.evaluate(()=>{
        const pane=document.querySelector('#places'),button=document.querySelector('#map-go')
        return button.getBoundingClientRect().bottom<=pane.getBoundingClientRect().bottom&&pane.scrollWidth<=pane.clientWidth
      })
      assert.ok(fits,'visible confirmation '+id)
      await click('#map-star')
      await click('#map-star')
      await click('#map-go')
      if(id!=='Earth')await wait('fly')
      await wait('land')
      await wait('surface')
      const current=await state()
      assert.equal(current.ms,ms)
      assert.equal(current.pose.anchor,id)
      assert.ok(Math.abs(current.pose.site.lat/rad-lat)<1e-7&&Math.abs(current.pose.site.lon/rad-lon)<1e-7)
      assert.equal(current.pose.site.height,id==='Jupiter'?50:.0017)
      console.log(device,id,current.ms,lat,lon)
      if(id==='Earth'){
        await map()
        await click('#map-current')
        await shot('current')
        await click('#map-cancel')
        await click('#read-time')
        await click('[data-step="1"][data-unit=day]')
        ms+=86400000
        await page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===t,ms)
        await page.keyboard.press('Escape')
        const t=await event()
        await click('[data-panel=library]')
        await click('#save')
        await click('#share')
        const url=await page.inputValue('#link')
        assert.doesNotMatch(decodeURIComponent(url),/서울|Seoul|favorites|recent|map-query/)
        const saved=JSON.parse(decodeURIComponent(url.split('#scene=')[1]))
        assert.equal(saved.clock.zone,'KST')
        delete saved.clock.horizon
        await page.goto(base)
        await wait('space')
        await click('[data-panel=library]')
        await click('#bookmarks button:first-child')
        await wait('surface')
        assert.equal(await event(),t)
        await page.goto(base+'#scene='+encodeURIComponent(JSON.stringify(saved)))
        await wait('surface')
        assert.equal(await event(),t)
        console.log(device,'bookmark / old v1',t)
        await click('#read-time')
        await click('#zone')
        await page.keyboard.press('Escape')
      }
    }
    await timings()
    await click('#return')
    await wait('space')
    const data=JSON.parse(await storage(key))
    assert.equal(data.recent.length,4)
    assert.equal(data.favorites.length,4)
    // An interrupted approach must never commit a new recent location.
    await map()
    await choose('Moon','Apollo 12')
    await click('#map-go')
    await wait('fly')
    await click('#cancel')
    await wait('space')
    assert.deepEqual(JSON.parse(await storage(key)),data)
    // A cross-body location-only bookmark also approaches before landing.
    await click('[data-panel=library]')
    await click('#bookmarks button:text-is("위치만")')
    await wait('fly')
    await wait('land')
    await wait('surface')
    const restored=await state()
    assert.equal(restored.pose.anchor,'Earth')
    assert.equal(restored.ms,ms)
    assert.ok(Math.abs(restored.pose.site.lat/rad-37.566)<1e-7)
    assert.equal(await page.textContent('#zone'),'UTC')
    const original=await storage(books)
    assert.ok(original)
    await map()
    await click('#map-list summary')
    await click('#map-list .row button:last-child')
    const raw=await storage(key)
    assert.equal(JSON.parse(raw).favorites.length,3)
    await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('full','QuotaExceededError')}})
    await click('#map-star')
    assert.match(await page.innerText('#map-message'),/실패/)
    assert.equal(await storage(key),raw)
    assert.equal(await storage(books),original)
    await page.reload()
    await wait('surface')
    await page.evaluate(k=>localStorage.setItem(k,'{bad'),key)
    await map()
    await click('#map-star')
    assert.equal(await storage(key),'{bad')
    assert.equal(await storage(books),original)
    assert.deepEqual(errors,[])
    console.log(device,'PASS')
  }catch(e){await shot('failure');console.error(errors,await page.innerText('main'));throw e}
  finally{await page.close()}
}
try{
  console.log(browser.version())
  for(const touch of [false,true])await verify(touch)
}finally{await browser.close();await server.close()}
