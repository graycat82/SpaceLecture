import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {preview} from 'vite'
import {chromium} from 'playwright'

const before=!!process.env.BASELINE
const root='reports/phase25',dir=root+(before?'/before':'/after')
await mkdir(dir,{recursive:true})
const server=await preview({build:{outDir:process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const errors=[],report={version:browser.version(),views:{},quality:{}}
const epoch='2025-01-01T00:00:00.000'
const base=server.resolvedUrls.local[0]+'?metrics&'
async function setup(phone){
  const page=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1280,height:720},
    isMobile:phone,hasTouch:phone,deviceScaleFactor:phone?3:1})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(()=>{
    localStorage.setItem('spacelecture.quality','normal')
    let seed=25
    Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  })
  return page
}
async function open(page,body,angle,range,utc=epoch,fixed=true){
  await page.goto(base+new URLSearchParams({body,angle,range,utc})+(fixed?'&fixed':''))
  await page.waitForSelector('canvas[data-mode=space][data-resources]')
  await page.locator('#hide').evaluate(b=>b.click())
  await page.waitForTimeout(500)
  assert.deepEqual(errors,[])
}

// Collect only a small image during visual checks. No readbacks during
// frame-time measurements. Diameter and centre are in framebuffer pixels.
async function sample(page,ms,visual){
  return page.evaluate(({ms,visual})=>new Promise(resolve=>{
    const c=document.querySelector('canvas'),frames=[]
    const ctx=visual?new OffscreenCanvas(160,90).getContext('2d',{willReadFrequently:true}):null
    function tick(t){
      const a=JSON.parse(c.dataset.appearance)
      const {exposure,diameter,projection,reflectors,pairs,skyGain,visibility,mapBytes}=a
      const f={t,exposure,diameter,x:projection[0],y:projection[1],reflectors,pairs,skyGain,visibility,mapBytes,
        ratio:Number(c.dataset.resources.split(',').at(-1)),width:c.width}
      if(ctx){
        ctx.drawImage(c,0,0,160,90)
        const p=ctx.getImageData(0,0,160,90).data
        let total=0,edge=0,n=0
        for(let i=0;i<p.length;i+=4){
          const v=(p[i]+p[i+1]+p[i+2])/3
          const d=Math.hypot(i/4%160+.5-80*(1+f.x),Math.floor(i/640)+.5-45*(1-f.y))
          total+=v
          if(Math.abs(d-80*diameter/c.width)<1){edge+=v;n++}
        }
        f.mean=total/14400
        f.rim=n?edge/n:null
      }
      frames.push(f)
      if(t-frames[0].t<ms)requestAnimationFrame(tick)
      else resolve(frames)
    }
    requestAnimationFrame(tick)
  }),{ms,visual})
}

async function views(){
  const page=await setup(false)
  for(const [name,body,angle,range,utc] of [
    ['sun','Sun',0,18],['back','Earth',2.55,4],
    ['moons','Jupiter',.12,16,'2025-01-01T05:00:00.000'],
    ['rings','Saturn',-.045,8,'2025-05-06T12:00:00.000'],
    ['night','Neptune',2.7,9],['limb','Sun',0,3.38],
    ['dusk','Earth',1.6,4],['litRings','Saturn',.45,8,'2017-06-15T12:00:00.000']
  ]){
    await open(page,body,angle,range,utc)
    if(name==='night'){
      await page.locator('#toggle-galaxy').evaluate(b=>b.click())
      await page.waitForSelector('canvas[data-galaxy="4k"]')
    }
    const frames=await sample(page,400,true)
    const a=frames[0]
    assert.ok(frames.every(f=>f.exposure===1.25&&f.mean>0&&f.diameter===a.diameter))
    assert.ok(frames.every(f=>Math.abs(f.mean-a.mean)<.1))
    console.log(name,a.mean,a.rim,a.diameter,a.pairs,a.reflectors)
    report.views[name]=frames
    await page.screenshot({path:dir+'/'+name+'.png'})
  }
  await open(page,'Sun',0,35,epoch,false)
  await page.keyboard.press('g')
  await page.waitForSelector('canvas[data-mode=fly]')
  const approach=await sample(page,5100,true)
  assert.ok(approach.at(-1).diameter>approach[0].diameter)
  assert.ok(approach.every(f=>f.mean>0&&f.exposure>=.99&&f.exposure<=1.65))
  report.approach=approach
  await page.close()
}

async function quality(phone){
  const page=await setup(phone)
  await open(page,'Jupiter',.12,16,'2025-01-01T05:00:00.000',false)
  const click=s=>page.locator(s).evaluate(b=>b.click())
  const wait=state=>page.waitForSelector('canvas[data-galaxy="'+state+'"]')
  for(const mode of ['low','normal','high','auto']){
    await page.evaluate(mode=>{
      const q=document.querySelector('#quality')
      q.value=mode
      q.dispatchEvent(new Event('change'))
    },mode)
    await page.waitForTimeout(500)
    const t=await page.evaluate(()=>performance.now())
    await click('#toggle-galaxy')
    await page.waitForFunction(()=>['2k','4k'].includes(document.querySelector('canvas').dataset.galaxy))
    const delay=await page.evaluate(()=>performance.now())-t
    const state=await page.getAttribute('canvas','data-galaxy')
    if(mode==='low')assert.equal(state,'2k')
    if(mode==='normal')assert.equal(state,'4k')
    await page.waitForTimeout(1000)
    const frames=await sample(page,2500,false)
    const a=frames[0],d=frames.slice(1).map((f,i)=>f.t-frames[i].t).sort((a,b)=>a-b)
    const stats={delay,state,frames:d.length,fps:1000*d.length/(frames.at(-1).t-a.t),
      p50:d[Math.floor(.5*d.length)],p95:d[Math.floor(.95*d.length)],ratio:a.ratio,
      pairs:a.pairs,sources:a.reflectors,mapBytes:a.mapBytes}
    if(!before)assert.ok(frames.every(f=>f.reflectors>0&&f.reflectors<=f.pairs&&f.pairs<=23))
    const label=(phone?'touch':'pc')+'-'+mode
    console.log(label,JSON.stringify(stats))
    report.quality[label]=stats
    if(mode==='normal'){
      const start=await page.evaluate(()=>performance.now())
      await click('#toggle-ultra')
      await wait('8k')
      stats.ultra=await page.evaluate(()=>performance.now())-start
      await click('#toggle-ultra')
      await wait('4k')
    }
    await click('#toggle-galaxy')
    await wait('off')
    assert.ok(await page.isChecked('#toggle-stars'))
    assert.deepEqual(errors,[])
  }
  await page.close()
}

// Compare the physical panel across builds, then change only rendering
// controls. Use a fresh UTC for every observation so stale readings fail.
async function observations(){
  const page=await setup(false)
  await page.goto(base+'utc='+epoch)
  await page.waitForSelector('canvas[data-resources]')
  await page.click('[data-panel=library]')
  await page.click('#share')
  const scene=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
  const state={},rad=Math.PI/180
  const openSite=async(id,iso,lat,lon,yaw,pitch)=>{
    scene.ms=Date.parse(iso)
    scene.clock.watch='Sun'
    scene.clock.zone='UTC'
    Object.assign(scene.pose,{anchor:id,selected:id,offset:[100000,0,0],tracking:false,
      yaw:yaw*rad,pitch:pitch*rad,site:{lat:lat*rad,lon:lon*rad,height:id==='Saturn'?50:.0017}})
    await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},scene)
    await page.waitForFunction(s=>{
      const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return a.ms===s.ms&&a.pose.anchor===s.pose.anchor&&a.pose.site?.lat===s.pose.site.lat
    },scene)
  }
  for(const [id,iso,lat,lon,yaw,pitch] of [
    ['Earth','2024-04-08T18:40:01Z',31.72,-97.37,185,65.8],
    ['Moon','2022-11-08T10:59:09Z',0,0,0,85],
    ['Io','2025-01-02T00:56:00Z',0,0,72,81],
    ['Mars','2025-01-01T04:30:00Z',-17.15343905212623,158.05771068209214,0,46],
    ['Saturn','2017-06-15T12:00:00Z',-30,-15.411,0,0],
    ['Triton','2025-01-01T00:00:00Z',0,0,0,87]
  ]){
    await openSite(id,iso,lat,lon,yaw,pitch)
    await page.click('#read-time')
    await page.waitForTimeout(280)
    const read=()=>page.locator('#readings dd').allTextContents()
    const original=await read()
    assert.equal(original.length,7)
    await page.screenshot({path:dir+'/'+id+'-panel.png'})
    // Restore a freshly decoded scene to recompute even cached panel values.
    scene.fixed=true
    scene.display.vivid=true
    await openSite(id,iso,lat,lon,yaw,pitch)
    await page.waitForTimeout(300)
    await page.click('#read-time')
    await page.waitForTimeout(220)
    assert.deepEqual(await read(),original)
    scene.fixed=false
    scene.display.vivid=false
    state[id]=original
    console.log(id,original.slice(3))
  }
  if(!before){
    const raw=await readFile(root+'/before/readings.json','utf8').catch(e=>{if(e.code!=='ENOENT')throw e})
    if(raw)for(const [id,values] of Object.entries(JSON.parse(raw))){
      for(const i of [0,1,2,3,4,6])assert.equal(state[id][i],values[i],id)
    }
    assert.match(state.Triton[5],/해왕성/)
    assert.equal(state.Mars[5],'추정 제외')
  }
  // Observe adaptation on both sides of the same total eclipse.
  const series=[]
  for(const iso of ['2024-04-08T17:00:00Z','2024-04-08T18:40:01Z','2024-04-08T20:30:00Z']){
    await openSite('Earth',iso,31.72,-97.37,185,65.8)
    await page.keyboard.press('h')
    const frames=await sample(page,1600,true)
    console.log(iso,frames[0].skyGain,frames.at(-1).skyGain,frames.at(-1).exposure)
    series.push(frames)
  }
  if(!before){
    assert.ok(series[0].at(-1).skyGain<.01&&series[1].at(-1).skyGain>.9&&series[2].at(-1).skyGain<.01)
    for(const frames of series)for(let i=1;i<frames.length;i++){
      const limit=.65*(1-Math.exp(-.0046*(frames[i].t-frames[i-1].t)))
      assert.ok(Math.abs(frames[i].exposure-frames[i-1].exposure)<=limit+.002)
    }
  }
  await writeFile(dir+'/readings.json',JSON.stringify(state))
  await writeFile(dir+'/eclipse.json',JSON.stringify(series))
  assert.deepEqual(errors,[])
  await page.close()
}

// Section 5 timing pass. Record the interval statistics without any pixel
// readback and keep the session separate from the short quality comparisons.
async function benchmark(){
  const page=await setup(false)
  await page.setViewportSize({width:1920,height:1080})
  await open(page,'Jupiter',.12,16,'2025-01-01T05:00:00.000')
  const results=[]
  await page.waitForTimeout(10000)
  for(let i=0;i<3;i++){
    const frames=await sample(page,60000,false)
    const a=frames[0]
    const dt=frames.slice(1).map((f,j)=>f.t-frames[j].t).sort((a,b)=>a-b)
    const stats={fps:dt.length*1000/(frames.at(-1).t-a.t),p50:dt[Math.floor(dt.length*.5)],
      p95:dt[Math.floor(dt.length*.95)],long:dt.filter(t=>t>50).length,max:dt.at(-1),
      pairs:a.pairs,sources:a.reflectors,mapBytes:a.mapBytes,ratio:a.ratio}
    assert.ok(frames.every(f=>f.diameter===a.diameter&&f.exposure===1.25&&f.width===1920))
    console.log('1080p',i,JSON.stringify(stats))
    results.push(stats)
    await writeFile(dir+'/bench.json',JSON.stringify(results))
  }
  assert.deepEqual(errors,[])
  await page.close()
}

try{
  if(process.env.BENCH)await benchmark()
  else if(!process.env.PANELS_ONLY){
    await views()
    await quality(false)
    await quality(true)
    assert.deepEqual(errors,[])
    await writeFile(dir+'/report.json',JSON.stringify(report))
    if(!before){
      const old=await readFile(root+'/before/report.json','utf8').catch(e=>{if(e.code!=='ENOENT')throw e})
      if(old){
        for(const [name,frames] of Object.entries(JSON.parse(old).views)){
          const a=frames[0],b=report.views[name][0]
          assert.deepEqual([a.x,a.y,a.diameter],[b.x,b.y,b.diameter],name)
        }
      }
    }
  }
  if(!process.env.BENCH)await observations()
  console.log('PASS')
}finally{
  await browser.close()
  await server.close()
}
