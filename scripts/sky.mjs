import { preview } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir,writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const dir='reports/phase7'
const full=!!process.env.BENCH
const browser=await chromium.launch({channel:'chrome'})
try{
  await mkdir(dir,{recursive:true})
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  const errors=[]
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
  const wait=state=>page.waitForSelector('canvas[data-galaxy="'+state+'"]')
  const click=id=>page.locator('#toggle-'+id).click()
  const panel=()=>page.locator('[data-panel=settings]').click()
  const shot=async name=>{
    await page.waitForTimeout(450)
    await page.screenshot({path:dir+'/'+name+'.png'})
    assert.deepEqual(errors,[])
  }
  await page.goto(server.resolvedUrls.local[0]+'?utc=2025-06-18T00:00:00.000&angle=0.18&range=15')
  await page.waitForSelector('canvas[data-mode=space]')
  await wait('off')
  const info=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    const resources=performance.getEntriesByType('resource')
    return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),scale:devicePixelRatio,
      ready:performance.now(),bytes:resources.reduce((n,r)=>n+r.transferSize,0),
      maps:resources.filter(r=>r.name.includes('milkyway')).length}
  })
  assert.equal(info.maps,0)
  const report={...info,version:browser.version(),cpu:cpus()[0].model,results:{}}
  console.log(report)
  for(const state of ['off','4k','8k']){
    const start=await page.evaluate(()=>performance.now())
    if(state!=='off'){
      await panel()
      await click(state==='4k'?'galaxy':'ultra')
      await wait(state)
      await panel()
    }
    const cost=await page.evaluate(start=>({
      load:performance.now()-start,bytes:performance.getEntriesByType('resource')
        .filter(r=>r.name.includes('milkyway')&&r.startTime>=start).reduce((n,r)=>n+r.transferSize,0),
    }),start)
    await shot('sky-'+state)
    await page.waitForTimeout(full?10000:500)
    const timings=[]
    report.results[state]={...cost,timings}
    for(let trial=0;trial<(full?3:1);trial++){
      const stats=await page.evaluate(duration=>new Promise(resolve=>{
        const frames=[]
        let t0,last
        function frame(t){
          if(last)frames.push(t-last)
          last=t
          t0??=t
          if(t-t0<duration)return requestAnimationFrame(frame)
          frames.sort((a,b)=>a-b)
          const pct=p=>frames[Math.floor(frames.length*p)]
          resolve({fps:frames.length*1000/(t-t0),p50:pct(.5),p95:pct(.95),
            max:frames.at(-1),over50:frames.filter(x=>x>50).length})
        }
        requestAnimationFrame(frame)
      }),full?60000:1500)
      timings.push(stats)
      console.log(state,trial,stats)
      await writeFile(dir+(full?'/benchmark.json':'/quick.json'),JSON.stringify(report,null,2))
    }
  }
  await panel()
  for(const id of ['figures','constellations','coordinates','vivid'])await click(id)
  await panel()
  await page.waitForSelector('#equatorial:visible')
  await shot('guides')
  await page.keyboard.press('h')
  await page.waitForSelector('#equatorial',{state:'hidden'})
  await shot('clean')
  await page.keyboard.press('h')
  await panel()
  await click('galaxy')
  await wait('off')
  await click('galaxy')
  await click('galaxy')
  await wait('off')
  await panel()
  await shot('cancelled')
  await page.reload()
  await page.waitForSelector('#equatorial:visible')
  assert.ok(await page.isChecked('#toggle-constellations'))
  await wait('off')
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{
  await browser.close()
  await server.close()
}
