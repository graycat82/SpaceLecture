import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {preview} from 'vite'
import {mkdir} from 'node:fs/promises'

const out='reports/phase22'
await mkdir(out,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const epoch=Date.UTC(2025,0,1)
const errors=[]
const rad=Math.PI/180
async function verify(touch){
  const page=await browser.newPage({hasTouch:touch,viewport:touch?{width:390,height:844}:{width:1280,height:720}})
  page.setDefaultTimeout(45000)
  const click=s=>touch?page.tap(s):page.click(s)
  const read=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
  const paint=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
  const at=t=>page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===t,t)
  const seek=async s=>{
    await page.evaluate(s=>{history.replaceState(null,'',location.pathname+location.search);location.hash='scene='+encodeURIComponent(JSON.stringify(s))},s)
    await page.waitForSelector('canvas[data-mode=surface]:not([aria-busy])')
    await at(s.ms)
    await paint()
  }
  const shot=name=>page.screenshot({path:out+'/'+(touch?'touch':'pc')+'-'+name+'.png'})
  const timeline=()=>click('#read-time')
  const start=async(sign='next')=>{
    await timeline()
    await click('#passage-'+sign)
    await page.waitForSelector('#passage-start')
    await shot('preview')
    if(sign==='prev')await click('#scope')
    await click('#passage-start')
    await page.waitForSelector('#passage')
    await paint()
    return Number(await page.getAttribute('#passage','data-contact'))
  }
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000')
    await page.waitForSelector('canvas[data-mode=space]')
    await click('[data-panel=library]')
    await click('#share')
    const original=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
    const site={lat:13.97907*rad,lon:-160.88316*rad,height:.0017}
    const scene={...original,pose:{...original.pose,site,selected:'Moon'},fov:3,
      clock:{...original.clock,zone:'UTC',watch:'Moon',horizon:'upper',rate:-3600,rule:{kind:'loop',start:epoch-86400000,end:epoch+86400000}}}
    await seek(scene)
    await timeline()
    await click('#event')
    await page.waitForSelector('#timeline',{state:'hidden'})
    await paint()
    const contact=(await read()).ms
    assert.equal(contact,Date.parse('2025-01-01T05:31:50.737Z'))
    console.log('existing event',contact)
    await seek(scene)
    assert.equal(await start(),contact)
    await click('#passage-pause')
    await paint()
    const paused=await read()
    assert.ok(paused.ms<contact)
    for(const mode of ['wide','zoom','auto']){
      await page.selectOption('#framing',mode)
      await paint()
      const state=await read()
      assert.equal(state.ms,paused.ms)
      assert.equal(state.pose.yaw,paused.pose.yaw)
      assert.ok(state.fov>=1.5&&state.fov<=38)
      if(mode==='wide')assert.equal(state.fov,38)
    }
    // A v1 share keeps the ordinary lens and does not serialize a running player.
    if(!touch){
      await click('[data-panel=library]')
      await click('#share')
      const saved=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
      assert.equal(saved.fov,scene.fov)
      assert.equal(saved.ms,paused.ms)
      assert.equal(saved.clock.watch,'Moon')
      await click('[data-panel=library]')
      await page.waitForSelector('#library',{state:'hidden'})
    }
    await click('#passage-loop')
    await page.evaluate(()=>{
      const c=document.querySelector('canvas')
      window.series=[]
      window.record=new MutationObserver(()=>{
        const {ms,projection,fov}=JSON.parse(c.dataset.appearance)
        window.series.push([ms,projection,fov])
      })
      window.record.observe(c,{attributes:true,attributeFilter:['data-appearance']})
    })
    await shot('before')
    await click('#passage-pause')
    await page.waitForFunction(t=>window.series.some(([ms])=>ms===t),contact)
    await shot('contact')
    await page.waitForFunction(t=>window.series.some(([ms])=>ms>t+60000),contact)
    await shot('after')
    const loops=touch?1:Number(process.env.PASSAGE_LOOPS||1)
    if(!touch)await page.waitForFunction(({t,n})=>window.series.at(-1)[0]<t&&
      window.series.filter(([ms])=>ms===t).length>=n,{t:contact,n:loops},{timeout:loops*45000})
    const series=await page.evaluate(()=>{window.record.disconnect();return window.series})
    assert.equal(series.filter(([ms])=>ms===contact).length,loops)
    if(!touch){
      const wraps=series.filter(([ms],i)=>i&&ms<series[i-1][0])
      assert.equal(wraps.length,loops)
      assert.ok(wraps.every(([ms])=>ms===contact-300000))
      console.log('exact wraps',wraps.length)
    }
    assert.ok(series.every(([,p])=>Math.abs(p[0])<.01&&Math.abs(p[1])<1))
    console.log(touch?'touch':'desktop',contact,series.length,series.find(([ms])=>ms===contact))
    await click('#passage-back')
    await at(epoch)
    assert.equal((await read()).fov,3)
    assert.equal(await page.inputValue('#rate'),'3600')
    assert.equal(await page.getAttribute('#reverse','aria-pressed'),'true')
    assert.match(await page.textContent('#rule-status'),/반복/)
    if(touch)return
    for(const rate of [1,3600,86400,2629746]){
      const s={...scene,ms:epoch+rate,clock:{...scene.clock,rate}}
      await seek(s)
      await start(rate===1?'prev':'next')
      if(rate===1){
        await click('#passage-pause')
        const t=(await read()).ms
        await click('#passage-end')
        await at(t)
        await paint()
        assert.equal((await read()).fov,38)
      }else if(rate===3600){
        await page.fill('#instant','2025-01-01T10:10:10')
        await page.locator('#instant').blur()
        await at(Date.UTC(2025,0,1,10,10,10))
      }else if(rate===86400){
        await timeline()
        await page.selectOption('#watch','Sun')
        await page.keyboard.press('Escape')
      }else{
        const hide=hidden=>page.evaluate(hidden=>{
          Object.defineProperty(document,'hidden',{value:hidden,configurable:true})
          document.dispatchEvent(new Event('visibilitychange'))
        },hidden)
        await hide(true)
        await paint()
        const t=(await read()).ms
        await page.waitForTimeout(250)
        assert.equal((await read()).ms,t)
        await hide(false)
        await page.mouse.move(640,360)
        await page.mouse.down()
        await page.mouse.move(710,375)
        await page.mouse.up()
      }
      await page.waitForSelector('#passage',{state:'hidden'})
      await paint()
      const frozen=await read()
      await paint()
      assert.equal((await read()).ms,frozen.ms)
      assert.equal(frozen.pose.tracking,false)
      assert.equal(await page.inputValue('#rate'),String(rate))
      console.log('manual exit',rate,frozen.ms)
    }
    const polar={...scene,ms:Date.UTC(2025,5,21),pose:{...scene.pose,site:{...site,lat:85*rad}},
      clock:{...scene.clock,watch:'Sun',rule:undefined}}
    await seek(polar)
    await timeline()
    await click('#passage-next')
    await page.waitForSelector('#passage-details:has-text("백야")')
    assert.match(await page.innerText('#passage-details'),/48시간/)
    assert.ok(await page.isHidden('#passage-start'))
    console.log('polar non-event PASS')
  }catch(e){await shot('failure');console.error(await page.innerText('main'));throw e}
  finally{await page.close()}
}
try{
  console.log(browser.version())
  await verify(false)
  await verify(true)
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{await browser.close();await server.close()}
