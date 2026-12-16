import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {chromium} from 'playwright'
import {preview} from 'vite'

const out='reports/phase10'
await mkdir(out,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const errors=[]
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const click=s=>page.click(s)
  // Catalog and observation readings are populated by the next animation frame.
  const painted=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  const panel=async()=>{await click('[data-panel=timeline]');await painted()}
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])')
  const share=async()=>{
    await click('[data-panel=library]')
    await click('#share')
    return page.inputValue('#link')
  }
  // Sample a whole row through the disc before the browser clears the buffer.
  await page.addInitScript(()=>{
    // Compare pixel counts at a fixed render scale even under concurrent GPU load.
    localStorage.setItem('spacelecture.quality','normal')
    window.disc=()=>{
      const c=document.querySelector('canvas'),gl=c.getContext('webgl2')
      const rgba=new Uint8Array(16*4)
      gl.readPixels((c.width>>1)-8,c.height>>1,16,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
      return Array.from(rgba.filter((_,i)=>i%4===0))
    }
    const observer=new MutationObserver(()=>{
      if(document.querySelector('canvas[data-mode=surface]')){
        window.first=window.disc()
        observer.disconnect()
      }
    })
    observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-mode']})
  })
  const stamp='2025-01-01T00:00:00'
  for(const [id,lon,alt] of [['Neptune',-180,-3.65],['Pluto',-110,-.10],['Phobos',0,-1.23],['Deimos',0,-1.73]]){
    const outer=id==='Neptune'||id==='Pluto'
    await page.goto(base+'?body='+id+'&utc='+stamp+'.000')
    await wait('space')
    await click('#zone')
    await page.keyboard.down('w')
    await page.waitForTimeout(160)
    await page.keyboard.up('w')
    await click('[data-panel=info]')
    await page.fill('[name=lat]','0')
    await page.fill('[name=lon]',String(lon))
    await click('#site button')
    await click('#land')
    await wait('surface')
    await panel()
    if(outer){
      await click('#scope')
      await click('#aim')
      const link=await share()
      // Delay even with a warm browser cache. Verify the first restored frame.
      let requests=0
      await page.route('**/2k_sun.jpg',async route=>{
        requests++
        await new Promise(resolve=>setTimeout(resolve,900))
        await route.continue()
      })
      await page.goto(link)
      await wait('surface')
      const first=await page.evaluate(()=>window.first)
      await panel()
      await click('#scope')
      await page.waitForTimeout(13000)
      await click('#scope')
      await page.keyboard.press('Escape')
      await page.waitForTimeout(250)
      const late=await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r(window.disc()))))
      const width=row=>row.filter(red=>red>235).length
      console.log(id,'first/late red profiles',first,late)
      assert.equal(await page.evaluate(()=>document.querySelector('canvas').height),1080)
      assert.equal(requests,1)
      assert.ok(width(first)>=4 && width(first)<=8)
      assert.equal(width(late),width(first))
      assert.ok(late[7]>235 && late[0]<180)
      await page.unroute('**/2k_sun.jpg')
      await page.screenshot({path:out+'/'+id+'.png'})
      await panel()
    }
    await click('#event')
    await page.waitForSelector('#search-status',{state:'hidden'})
    await wait('surface')
    const instant=await page.inputValue('#instant')
    assert.notEqual(instant,stamp)
    if(!outer)assert.equal(instant,id==='Phobos'?'2025-01-01T02:51:34':'2025-01-01T15:23:19')
    await panel()
    const readings=await page.textContent('#readings')
    assert.match(readings,/방위각/)
    assert.ok(Math.abs(parseFloat(await page.textContent('#readings dd'))-alt)<.01,readings)
    assert.equal(await page.isChecked('#scope'),false)
    await page.screenshot({path:out+'/'+id+'-contact.png'})
    await click('[data-panel=search]')
    await painted()
    const row=await page.textContent('[data-body='+id+']')
    assert.ok(row.includes(id))
    assert.equal(await page.getAttribute('canvas','data-target'),id)
    await click('[data-panel=info]')
    assert.ok((await page.textContent('#info h2')).includes(id))
    const size=await page.locator('#info dd').nth(2).textContent()
    assert.ok(row.endsWith(size),row+' vs '+size)
    const scene=JSON.parse(decodeURIComponent((await share()).split('#scene=')[1]))
    assert.equal(scene.pose.anchor,id)
    assert.equal(new Date(scene.ms).toISOString().slice(0,19),instant)
    console.log(id,instant,row,readings.slice(0,42))
    if(!outer){
      await panel()
      await page.selectOption('#criterion','lower')
      await click('#previous')
      await page.waitForSelector('#search-status',{state:'hidden'})
      assert.ok((await page.inputValue('#instant'))<instant)
      await page.goto(await share())
      await wait('surface')
      await panel()
      assert.equal(await page.inputValue('#criterion'),'lower')
    }
  }
  // Jump from a clear sky to totality without preloading the Moon via a preset.
  await click('[data-panel=library]')
  await page.selectOption('#lesson','solar')
  await click('#open-lesson')
  await page.waitForSelector('#library',{state:'hidden'})
  const solar=JSON.parse(decodeURIComponent((await share()).split('#scene=')[1]))
  const peak=new Date(solar.ms).toISOString().slice(0,19)
  solar.ms+=14*86400000
  let moonRequests=0
  await page.route('**/4k_moon.webp',async route=>{
    moonRequests++
    await new Promise(resolve=>setTimeout(resolve,1200))
    await route.continue()
  })
  await page.goto(base+'?live=1#scene='+encodeURIComponent(JSON.stringify(solar)))
  await wait('surface')
  assert.equal(moonRequests,0)
  await page.fill('#instant',peak)
  await page.locator('#instant').blur()
  await page.waitForSelector('canvas[aria-busy=true]')
  assert.match(await page.textContent('#status'),/가림/)
  await wait('surface')
  const red=await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r(window.disc()[8]))))
  assert.equal(moonRequests,1)
  assert.ok(red<60)
  console.log('live totality',peak,red)
  assert.deepEqual(errors,[])
  // A failed mandatory map must produce a recoverable state, not an empty sky.
  await page.route('**/2k_sun.jpg',route=>route.abort(),{times:1})
  await page.goto(base+'?body=Neptune')
  await page.waitForSelector('#recovery')
  assert.match(await page.textContent('#recovery'),/자료/)
  await click('#retry')
  await wait('space')
  console.log('PASS',browser.version())
}finally{
  await browser?.close()
  await server.close()
}
