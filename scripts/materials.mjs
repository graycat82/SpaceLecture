import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import {cpus} from 'node:os'
import assert from 'node:assert/strict'

const baseline=!!process.env.BASELINE,bench=!!process.env.BENCH
const dir='reports/phase24/'+(baseline?'before':'after')
await mkdir(dir,{recursive:true})
const server=await preview({build:{outDir:process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const errors=[],rad=Math.PI/180,start=Date.UTC(2025,0,1)
const gas=['Jupiter','Saturn','Uranus','Neptune']

// A standalone run checks the current build. A retained control adds parity checks.
async function control(file){
  if(baseline)return
  const json=await readFile('reports/phase24/before/'+file+'.json','utf8').catch(e=>{
    if(e.code!=='ENOENT')throw e
  })
  return json && JSON.parse(json)
}

// Use the same scene decoder as a shared link, including the computed Mars sunset.
async function setup(size,quality,video=false){
  const mobile=quality==='auto'
  const page=await browser.newPage({viewport:size,hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?3:1,
    recordVideo:video?{dir,size}:undefined})
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(q=>{
    localStorage.setItem('spacelecture.quality',q)
    let seed=2400
    Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  },quality)
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-resources]')
  const device=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),scale:devicePixelRatio,ready:performance.now()}
  })
  const click=s=>page.locator(s).evaluate(b=>b.click())
  await click('[data-panel=library]')
  await page.selectOption('#lesson','mars')
  await click('#open-lesson')
  await page.waitForSelector('canvas[data-mode=surface]')
  await click('[data-panel=library]')
  await click('#share')
  const mars=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
  assert.equal(mars.pose.anchor,'Mars')
  const read=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
  async function open([name,id,lat,lon,ms=start,yaw=0,pitch=-11,height=gas.includes(id)?50:.0017],effects=true){
    const scene=structuredClone(mars)
    if(id!=='Mars'){
      scene.ms=ms
      Object.assign(scene.pose,{anchor:id,selected:id,offset:[100000,0,0],site:{lat:lat*rad,lon:lon*rad,height},yaw:yaw*rad,pitch:pitch*rad})
    }
    if(!effects)Object.assign(scene.display,{air:false,clouds:false,detail:false,shadow:false,effects:false})
    await page.evaluate(s=>{
      history.replaceState(null,'',location.pathname+location.search)
      location.hash='scene='+encodeURIComponent(JSON.stringify(s))
    },scene)
    await page.waitForFunction(({ms,pose})=>{
      const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return a.ms===ms&&a.pose.anchor===pose.anchor&&a.pose.site?.height===pose.site.height&&
        a.pose.site.lon===pose.site.lon&&a.pose.site.lat===pose.site.lat
    },scene)
    await page.waitForSelector('canvas[data-mode=surface]:not([aria-busy])')
    if(await page.isVisible('#hide'))await click('#hide')
    await page.waitForTimeout(400)
    assert.deepEqual(errors,[])
    return read()
  }
  return {page,open,read,click,device}
}
const cases=[['sea','Earth',0,180],['sunset','Mars'],['bands','Jupiter',0,180]]
async function benchmark(){
  const size={width:1920,height:1080}
  const {page,open,device}=await setup(size,'normal')
  const report={...device,size,quality:'normal',cpu:cpus()[0].model,browser:browser.version(),runs:{}}
  console.log(report)
  const before=await control('bench')
  for(const row of cases){
    const a=await open(row)
    assert.ok(a.detail)
    console.log(row[0],a.pose.site,a.fov,a.ms)
    const runs=report.runs[row[0]]={pose:a.pose,ms:a.ms,fov:a.fov,samples:[]}
    if(before)assert.deepEqual(camera(runs),camera(before.runs[row[0]]))
    await page.waitForTimeout(10000)
    for(let i=0;i<3;i++){
      const stats=await page.evaluate(()=>new Promise(resolve=>{
        const frames=[],canvas=document.querySelector('canvas')
        let start,prev
        function frame(t){
          start??=t
          if(prev)frames.push(t-prev)
          prev=t
          if(t-start<60000)return requestAnimationFrame(frame)
          frames.sort((a,b)=>a-b)
          const {mapBytes}=JSON.parse(canvas.dataset.appearance)
          const pct=p=>frames[Math.floor(frames.length*p)]
          resolve({fps:frames.length*1000/(t-start),p50:pct(.5),p95:pct(.95),max:frames.at(-1),
            long:frames.filter(x=>x>50).length,mapBytes,resources:canvas.dataset.resources})
        }
        requestAnimationFrame(frame)
      }))
      runs.samples.push(stats)
      console.log(row[0],i,stats)
      await writeFile(dir+'/bench.json',JSON.stringify(report,null,2))
      assert.deepEqual(errors,[])
    }
  }
  await page.close()
}

// Matched still frames and camera motion. Never sample during a timed run.
const scenes=[...cases,
  ['coast','Earth',37.75,-122.56,start+72000000],
  ['inland','Earth',22,12,start+43200000],['polar','Earth',78,-42,Date.UTC(2025,5,22,12,2)],
  ['grazing','Earth',0,-96,start,247,-5],['night','Earth',37.566,126.978,start+54000000],
  ['far','Moon',0,180],['rock','Mercury',0,0],['dense','Venus',0,-55],
  ['haze','Titan',0,0],['ice','Europa',0,0],['stones','Phobos',0,0],
  ['rings','Saturn',0,0],['cyan','Uranus',0,0],['blue','Neptune',0,180],
  ['shore','Earth',37.75,-122.56,start+72000000,90,-54,18],
  ['bay','Earth',37.75,-122.56,start+72000000,90,-68,100],
  ['dayIce','Europa',0,15,start,90,-24],['dayRock','Mercury',0,180],
  ['lowRock','Mercury',0,68,start,90,-12],['lowMoon','Moon',0,81,start,90,-12]]
const camera=({pose,ms,fov})=>({site:pose.site,yaw:pose.yaw,pitch:pose.pitch,anchor:pose.anchor,ms,fov})

// Inspect pixels inside the render tick, before WebGL discards the framebuffer.
async function measure(page,duration=0,height){
  return page.evaluate(({duration,height})=>new Promise(resolve=>{
    const source=document.querySelector('canvas')
    const ctx=new OffscreenCanvas(96,54).getContext('2d',{willReadFrequently:true})
    let start,previous,peak=0,min=Infinity,count=0
    function tick(t){
      start??=t
      ctx.drawImage(source,0,0,96,54)
      const data=ctx.getImageData(0,0,96,54).data
      let total=0,change=0,sky=0,ground=0
      for(let i=0;i<data.length;i+=4){
        const l=(data[i]+data[i+1]+data[i+2])/3
        total+=l
        if(i<96*6*4)sky+=l
        if(i>=96*48*4)ground+=l
        if(previous)change+=Math.abs(l-(previous[i]+previous[i+1]+previous[i+2])/3)
      }
      previous=data
      peak=Math.max(peak,change/(96*54))
      min=Math.min(min,total/(96*54))
      count++
      const moving=height!==undefined && JSON.parse(source.dataset.appearance).pose.site.height!==height
      if(t-start<duration || (moving && t-start<20000))requestAnimationFrame(tick)
      else resolve({count,peak,min,sky:sky/576,ground:ground/576})
    }
    requestAnimationFrame(tick)
  }),{duration,height})
}

async function visuals(){
  const {page,open,read}=await setup({width:1280,height:720},'normal',true)
  const report={},video=page.video()
  const shot=name=>page.screenshot({path:dir+'/'+name+'.png'})
  for(const row of scenes){
    const [name,id]=row
    await open(row)
    await page.waitForTimeout(750)
    const a=await read()
    const still=await measure(page,160)
    await shot(name)
    if(!baseline && name==='night')assert.ok(still.ground<still.sky+85,'overbright night map')
    if(!baseline && name==='coast'){
      // Shadow control should change the lit surface but never move the camera.
      await page.locator('#toggle-shadow').evaluate(b=>b.click())
      await page.waitForTimeout(180)
      const clear=await measure(page)
      assert.deepEqual(camera(await read()),camera(a))
      console.log('coast shadow on/off',still.ground,clear.ground)
      assert.ok(clear.ground>still.ground+1)
      await shot('no-shadow')
      await page.locator('#toggle-shadow').evaluate(b=>b.click())
    }
    const lift=gas.includes(id)
    await page.keyboard.down('w')
    await page.mouse.move(650,340)
    await page.mouse.down()
    const sample=measure(page,880)
    await page.mouse.move(785,384,{steps:18})
    await page.waitForTimeout(140)
    await page.mouse.up()
    await page.keyboard.up('w')
    await page.keyboard.down('Space')
    await page.waitForTimeout(260)
    const motion=await sample
    await page.keyboard.up('Space')
    const b=await read()
    console.log(name,still.min,still.peak,motion.count,motion.min,motion.peak)
    assert.deepEqual(errors,[])
    assert.ok(still.peak<1,name+' stopped view drift')
    assert.ok(still.min>0 && motion.min>0 && motion.count>2,name+' missing frames')
    assert.notEqual(a.pose.yaw,b.pose.yaw)
    assert.notDeepEqual([a.pose.site.lat,a.pose.site.lon],[b.pose.site.lat,b.pose.site.lon])
    if(lift)assert.ok(b.pose.site.height>50)
    report[name]={...camera(a),still,motion}
  }
  // Sweep through both height limits with real input, across the date line.
  for(const id of ['Jupiter','Saturn']){
    await open([id,id,0,179.999,start,90,-8])
    await page.keyboard.down('Shift')
    await page.keyboard.down('w')
    for(const [key,limit] of [['Space',100],['c',50]]){
      await page.keyboard.down(key)
      const sweep=await measure(page,0,limit)
      console.log(id,limit,sweep)
      assert.equal((await read()).pose.site.height,limit)
      assert.ok(sweep.count>2 && sweep.min>0)
      await page.keyboard.up(key)
      await shot(id+limit)
      assert.ok((await read()).pose.site.lon<0)
    }
    await page.keyboard.up('w')
    await page.keyboard.up('Shift')
  }
  await writeFile(dir+'/scenes.json',JSON.stringify(report,null,2))
  const prev=await control('scenes')
  if(prev)for(const [name,{still,motion,...pose}] of Object.entries(prev)){
    const {still:now,motion:move,...current}=report[name]
    assert.deepEqual(current,pose,name)
    console.log('peak changes',name,still.peak,now.peak,motion.peak,move.peak)
  }

  // The eclipse is nonzero, so equality cannot be satisfied by a missing mask.
  const eclipse=['total','Earth',31.72,-97.37,Date.UTC(2024,3,8,18,40,1)]
  const check=async(effects=true)=>{
    await open(eclipse,effects)
    if(!await page.isVisible('main'))await page.keyboard.press('h')
    await page.click('#read-time')
    await page.waitForFunction(()=>document.querySelector('#readings').textContent.includes('100.000%'))
    const readings=await page.innerText('#readings')
    const state=camera(await read())
    await page.click('#passage-next')
    await page.click('#passage-start')
    await page.waitForSelector('#passage')
    const contact=Number(await page.getAttribute('#passage','data-contact'))
    assert.ok(contact>state.ms)
    await page.click('#passage-back')
    await page.waitForSelector('#passage',{state:'hidden'})
    await page.waitForSelector('canvas[data-mode=surface]:not([aria-busy])')
    return {readings,state,contact}
  }
  const original=await check()
  console.log(original)
  await writeFile(dir+'/contact.json',JSON.stringify(original))
  const oldContact=await control('contact')
  if(oldContact)assert.deepEqual(original,oldContact)
  assert.deepEqual(await check(false),original)
  await page.evaluate(()=>{
    const q=document.querySelector('#quality')
    q.value='low'
    q.dispatchEvent(new Event('change'))
  })
  await page.waitForFunction(()=>!JSON.parse(document.querySelector('canvas').dataset.appearance).detail)
  assert.deepEqual(await check(),original)
  await page.close()
  await video.saveAs(dir+'/motion.webm')
  await video.delete()

  for(const quality of ['low','auto']){
    const phone=quality==='auto'
    const {page,open,read}=await setup(phone?{width:390,height:844}:{width:1280,height:720},quality)
    for(const row of cases){
      await open(row)
      await page.waitForTimeout(phone?2700:450)
      const a=await read()
      if(!phone)assert.equal(a.detail,false)
      const values=await measure(page,150)
      console.log(quality,row[0],a.detail,a.cap,values.sky,values.ground)
      assert.ok(Math.abs(values.sky-values.ground)>2)
      await page.screenshot({path:dir+'/'+quality+'-'+row[0]+'.png'})
    }
    await page.close()
  }
  assert.deepEqual(errors,[])
}

try{
  if(bench)await benchmark()
  else await visuals()
  console.log('PASS')
}finally{
  await browser.close()
  await server.close()
}
