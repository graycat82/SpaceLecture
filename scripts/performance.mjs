import { preview } from 'vite'
import { chromium } from 'playwright'
import { mkdir,writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import assert from 'node:assert/strict'

const lighting=process.env.LIGHT_BENCH
const dir=lighting?'reports/phase11/'+lighting:process.env.ORBIT_BENCH?'reports/phase10':'reports/phase9'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const full=!!process.env.BENCH
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2024-04-08T18:40:01.000&range=1.06&angle=0')
  await page.waitForSelector('canvas[data-resources]')
  const report=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),scale:devicePixelRatio,
      ready:performance.now(),bytes:performance.getEntriesByType('resource').reduce((a,b)=>a+b.transferSize,0),runs:{}}
  })
  Object.assign(report,{browser:browser.version(),cpu:cpus()[0].model})
  console.log(report)
  const click=id=>page.click(id)
  async function measure(name,seconds=60){
    await page.waitForTimeout(full?10000:800)
    await page.screenshot({path:dir+'/'+name+'.png'})
    const results=report.runs[name]=[]
    for(let i=0;i<(full?3:1);i++){
      const stats=await page.evaluate(({drag,duration})=>new Promise(resolve=>{
        const slider=document.querySelector('#scrub')
        const data=[]
        let start,previous
        function sample(t){
          start??=t
          if(previous)data.push(t-previous)
          previous=t
          if(drag){
            slider.value=String(Math.round(10*Math.sin((t-start)/1000)))
            slider.dispatchEvent(new Event('input'))
          }
          if(t-start<duration)return requestAnimationFrame(sample)
          data.sort((a,b)=>a-b)
          const pct=p=>data[Math.floor(data.length*p)]
          resolve({fps:data.length*1000/(t-start),p50:pct(.5),p95:pct(.95),max:data.at(-1),
            long:data.filter(x=>x>50).length,gpu:document.querySelector('canvas').dataset.resources})
        }
        requestAnimationFrame(sample)
      }),{duration:full?seconds*1000:1200,drag:name==='drag'})
      results.push(stats)
      const file=process.env.ORBIT_BENCH?'orbit':full?'benchmark':'quick'
      await writeFile(dir+'/'+file+'.json',JSON.stringify(report,null,2))
      console.log(name,i,stats)
      assert.deepEqual(errors,[])
    }
  }
  async function lesson(id){
    await click('[data-panel=library]')
    await page.selectOption('#lesson',id)
    await click('#open-lesson')
    await page.waitForSelector('#library',{state:'hidden'})
  }
  async function compareLighting(){
    // Capture every comparison at fixed exposure. Warm up each scene separately.
    for(const id of ['lunar','earthshine','saturn','jupiter']){
      if(process.env.LIGHT_SCENE && process.env.LIGHT_SCENE!==id)continue
      if(id==='earthshine'){
        await page.goto(server.resolvedUrls.local[0]+'?metrics&fixed&body=Moon&utc=2025-03-29T11:00:00.000')
      }else{
        await lesson(id)
        await click('[data-panel=library]')
        await click('#share')
        const s=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
        s.fixed=true
        await page.goto(server.resolvedUrls.local[0]+'?metrics&scene='+id+'#scene='+encodeURIComponent(JSON.stringify(s)))
      }
      await page.waitForSelector('canvas[data-resources]')
      await measure(id,id==='jupiter'?60:Number(process.env.COMPARE_SECONDS||60))
    }
  }
  async function standard(){
    if(!process.env.ORBIT_BENCH){
      await measure('lowOrbit')
      for(const id of ['mars','solar','saturn','jupiter']){
        await lesson(id)
        await measure(id)
      }
    }
    await lesson('spring')
    await page.keyboard.press('o')
    if(!process.env.ORBIT_BENCH)await measure('orbit')
    await click('[data-panel=timeline]')
    await page.focus('#scrub')
    await measure('drag')
    await page.keyboard.press('Escape')
    if(process.env.ORBIT_BENCH){
      // View the entire orbit from the north at 500 million km.
      await click('[data-panel=library]')
      await click('#share')
      const s=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
      Object.assign(s.pose,{anchor:'Sun',offset:[0,0,500000000],rotation:[0,0,0,1]})
      Object.assign(s.display,{orbit:true,axis:false,equator:false})
      await page.goto(server.resolvedUrls.local[0]+'?metrics&view=orbit#scene='+encodeURIComponent(JSON.stringify(s)))
      await page.waitForSelector('canvas[data-resources]')
      await measure('wideOrbit')
    }else{
      await lesson('summer')
      await measure('off')
      await click('[data-panel=settings]')
      await click('#toggle-galaxy')
      await page.waitForSelector('canvas[data-galaxy="4k"]')
      await page.keyboard.press('Escape')
      await measure('galaxy')
      await click('[data-panel=settings]')
      await page.selectOption('#quality','low')
      await page.keyboard.press('Escape')
      await measure('low')
    }
  }
  if(lighting)await compareLighting()
  else await standard()
  console.log('PASS')
}finally{
  await browser?.close()
  await server.close()
}
