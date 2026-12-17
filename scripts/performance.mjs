import { preview } from 'vite'
import { chromium } from 'playwright'
import { mkdir,writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import assert from 'node:assert/strict'

const mobile=!!process.env.MOBILE
const lighting=process.env.LIGHT_BENCH
const appearance=process.env.APPEARANCE_BENCH
const dir=process.env.RUN_DIR??(mobile?'reports/phase19':appearance?'reports/phase13/'+appearance:lighting?'reports/phase11/'+lighting:process.env.ORBIT_BENCH?'reports/phase10':'reports/phase18')
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const full=!!process.env.BENCH
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage(mobile?{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:3}:{viewport:{width:1920,height:1080}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  if(!mobile&&!appearance&&!lighting)await page.addInitScript(()=>localStorage.setItem('spacelecture.quality','normal'))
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
  const click=id=>mobile?page.tap(id):page.click(id)
  async function measure(name,seconds=60){
    await page.waitForTimeout(full?(appearance && seconds<60?2000:10000):800)
    await page.screenshot({path:dir+'/'+name+'.png'})
    const results=report.runs[name]=[]
    for(let i=0;i<(full?3:1);i++){
      if(i)await page.waitForTimeout(10000)
      const stats=await page.evaluate(({drag,duration,search})=>new Promise(resolve=>{
        const slider=document.querySelector('#scrub')
        const data=[]
        // Sample the actual drawing buffer before compositing. A synchronous full
        // read on every frame would dominate the frame-time distribution.
        const source=document.querySelector('canvas')
        const probe=document.createElement('canvas')
        probe.width=128
        probe.height=72
        const ctx=probe.getContext('2d',{willReadFrequently:true})
        let inspected=0,black=0
        let start,previous,next=0,queries=0
        function sample(t){
          start??=t
          if(previous)data.push(t-previous)
          previous=t
          if(t-start>=inspected*1000){
            ctx.drawImage(source,0,0,128,72)
            if(!ctx.getImageData(0,0,128,72).data.some((v,i)=>i%4!==3&&v>0))black++
            inspected++
          }
          if(search&&t>=next&&document.querySelector('#search-status').hidden){
            document.querySelector(search==='calendar'?'#calendar-run':'#schedule').click()
            next=t+10000
            queries++
          }
          if(drag){
            slider.value=String(Math.round(10*Math.sin((t-start)/1000)))
            slider.dispatchEvent(new Event('input'))
          }
          if(t-start<duration)return requestAnimationFrame(sample)
          data.sort((a,b)=>a-b)
          const pct=p=>data[Math.floor(data.length*p)]
          const canvas=document.querySelector('canvas')
          const {mapBytes,tracks}=JSON.parse(canvas.dataset.appearance)
          resolve({inspected,black,heap:performance.memory?.usedJSHeapSize,mapBytes,buffers:tracks?.bytes,queries,fps:data.length*1000/(t-start),p50:pct(.5),p95:pct(.95),max:data.at(-1),
            long:data.filter(x=>x>50).length,gpu:document.querySelector('canvas').dataset.resources})
        }
        requestAnimationFrame(sample)
      }),{duration:full?seconds*1000:1200,drag:name==='drag',search:['events','calendar'].includes(name)?name:null})
      results.push(stats)
      if(name==='calendar'||name==='events')stats.worker=await page.getAttribute('#events','data-timing')
      const file=process.env.ORBIT_BENCH?'orbit':full?'benchmark':'quick'
      await writeFile(dir+'/'+file+'.json',JSON.stringify(report,null,2))
      console.log(name,i,stats)
      assert.deepEqual(errors,[])
      assert.equal(stats.black,0,name+' black frame')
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
  async function compareAppearance(){
    // Use the same viewport and quality on both sides of each comparison.
    const names=process.env.PLANETS?.split(',')??['Earth','Sun','Moon','Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune']
    for(const body of names){
      const angle=['Moon','Mercury'].includes(body)?1.45:body==='Saturn'?2.65:.35
      const utc=body==='Saturn'?'2017-06-15T12:00:00.000':'2025-01-01T00:00:00.000'
      await page.goto(server.resolvedUrls.local[0]+'?metrics&utc='+utc+'&body='+body+'&angle='+angle)
      await page.waitForSelector('canvas[data-resources]')
      await click('[data-panel=settings]')
      await page.selectOption('#quality','normal')
      const keys=body==='Earth'?['detail','air','shadow','clouds','vivid','fixed']:
        body==='Sun'?['detail','effects']:body==='Venus'?['detail','clouds']:['detail']
      for(const key of keys){
        const control=key==='fixed'?'#fixed':'#toggle-'+key
        const initial=await page.isChecked(control)
        for(const on of [false,true]){
          await page.setChecked(control,on)
          await page.keyboard.press('Escape')
          await measure(body+'-'+key+'-'+Number(on),Number(process.env.COMPARE_SECONDS||60))
          await click('[data-panel=settings]')
        }
        await page.setChecked(control,initial)
        if(process.env.DETAIL_ONLY)break
      }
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
      await click('[data-panel=settings]')
      await page.selectOption('#quality','normal')
      await page.uncheck('#toggle-galaxy')
      await click('[data-panel=explore]')
      await page.selectOption('#plane','north')
      await click('[data-region=planets]')
      await page.waitForSelector('canvas[data-mode=fly]')
      await page.waitForSelector('canvas[data-mode=space]')
      await measure('planets')
      await lesson('solar')
      await click('[data-panel=timeline]')
      await click('#tools summary')
      await page.selectOption('#phenomenon','Mercury')
      await page.selectOption('#span','30')
      await measure('events')
      await page.waitForSelector('#search-status',{state:'hidden'})
      assert.ok(report.runs.events.every(run=>run.queries>0))
    }
  }
  async function phone(){
    await measure('lowOrbit')
    for(const id of ['mars','solar','saturn','jupiter']){
      await lesson(id)
      await measure(id)
    }
    await lesson('spring')
    await page.keyboard.press('o')
    await measure('orbit')
    await click('[data-panel=explore]')
    await click('[data-region=planets]')
    await page.waitForSelector('canvas[data-mode=fly]')
    await page.waitForSelector('canvas[data-mode=space]')
    await measure('planets')
    await click('#read-time')
    await page.locator('#scrub').scrollIntoViewIfNeeded()
    await measure('drag')
    await click('#timeline .close')
    await lesson('summer')
    await measure('off')
    await click('[data-panel=settings]')
    await click('#toggle-galaxy')
    await page.waitForSelector('canvas:is([data-galaxy="2k"],[data-galaxy="4k"])')
    await click('#settings .close')
    await measure('galaxy')
    await click('[data-panel=settings]')
    await page.selectOption('#quality','low')
    await click('#settings .close')
    await measure('low')
    await click('[data-panel=settings]')
    await page.selectOption('#quality','auto')
    await click('#settings .close')
  }
  async function extensions(){
    if(!mobile)await page.keyboard.press('Escape')
    await lesson('solar')
    await click('#read-time')
    await click('#passage-next')
    await click('#passage-start')
    await click('#passage-loop')
    await measure('passage')
    await click('#passage-end')
    await click('[data-panel=search]')
    await click('#search .open-map')
    await page.waitForSelector('#places')
    await measure('map')
    if(mobile)await click('#places .close')
    else await page.keyboard.press('Escape')
    await lesson('solar')
    await click('#read-time')
    await page.evaluate(()=>{
      document.querySelector('#tools').open=true
      document.querySelector('#calendar').open=true
      document.querySelector('#calendar-days').value='30'
    })
    await measure('calendar')
    assert.ok(report.runs.calendar.every(run=>run.queries>0))
  }
  if(mobile)await phone()
  else if(appearance)await compareAppearance()
  else if(lighting)await compareLighting()
  else await standard()
  if(process.env.RUN_DIR)await extensions()
  console.log('PASS')
}catch(error){
  for(const context of browser?.contexts()??[])for(const page of context.pages())
    await page.screenshot({path:dir+'/failure.png'}).catch(()=>{})
  throw error
}finally{
  await browser?.close()
  await server.close()
}
