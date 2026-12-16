import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase14'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const size={width:1280,height:720}
  const page=await browser.newPage({viewport:size,recordVideo:{dir,size}})
  const video=page.video(),errors=[],results={}
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.addInitScript(()=>localStorage.setItem('spacelecture.quality','normal'))
  const click=s=>page.click(s)
  const key=k=>page.keyboard.press(k)
  const read=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
  const shot=async name=>{
    await page.waitForTimeout(220)
    await page.screenshot({path:dir+'/'+name+'.png'})
    assert.deepEqual(errors,[])
  }
  const start=Date.UTC(2025,0,1),rad=Math.PI/180
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-resources]')
  await click('[data-panel=library]')
  await click('#share')
  const scene=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
  scene.fixed=false
  Object.assign(scene.clock,{zone:'UTC',horizon:'upper',rate:2629746})
  // Restore through the public scene format. The first frame recomputes
  // offset and orientation from the geodetic site and the local heading.
  async function open(id,lat,lon,height,ms=start,yaw=0,pitch=-10,watch='Sun'){
    scene.ms=ms
    scene.clock.watch=watch
    Object.assign(scene.pose,{anchor:id,selected:id,offset:[100000,0,0],tracking:false,
      site:{lat:lat*rad,lon:lon*rad,height},yaw:yaw*rad,pitch:pitch*rad})
    await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},scene)
    await page.waitForFunction(({ms,pose})=>{
      const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return a.ms===ms && a.pose.anchor===pose.anchor && a.pose.site?.height===pose.site.height &&
        a.pose.site.lon===pose.site.lon && a.pose.site.lat===pose.site.lat
    },scene)
    await key('h')
  }
  const summer=Date.UTC(2025,5,22,0,2)
  const samples=[
    ['coast','Earth',37.75,-122.56,start+72000000],['inland','Earth',22,12,start+43200000],
    ['polar','Earth',78,-42,summer+43200000],['far','Moon',0,180],['dust','Mars',0,-90],
    ['haze','Titan',0,0],['rock','Phobos',0,0],['dense','Venus',0,-55],
    ['bands','Jupiter',0,180],['rings','Saturn',0,0],['cyan','Uranus',0,0],['blue','Neptune',0,180],
  ]
  for(const [name,id,lat,lon,ms] of samples){
    const low=['Jupiter','Saturn','Uranus','Neptune'].includes(id)?50:.0017
    for(const h of [low,100]){
      await open(id,lat,lon,h,ms,0,h===100&&id==='Phobos'?-90:h===100?-18:-11)
      await shot(name+(h===100?'-high':''))
      const a=await read()
      assert.equal(a.pose.site.height,h)
      if(h===low)assert.equal(a.coverage,1)
    }
    console.log(name,'PASS')
  }
  // Sample both sides of each contact at the equator, upper limb criterion.
  const readings=async()=>{
    await key('h')
    await click('[data-panel=timeline]')
    await page.waitForTimeout(170)
    const value=await page.innerText('#readings')
    assert.equal(await page.inputValue('#criterion'),'upper')
    await key('Escape')
    await key('h')
    return value
  }
  const events=[
    ['sunrise',1735711185085,113],['sunset',1735754856469,247],
    ['moonrise',1735716001396,115],['moonset',1735760805058,247],
  ]
  scene.fov=3
  for(const [name,time,az] of events){
    const heights=[]
    for(const side of [-1,1]){
      const label=name+(side<0?'-before':'-after')
      await open('Earth',0,0,.0017,time+side*360000,az,0,name.startsWith('moon')?'Moon':'Sun')
      await shot(label)
      const value=results[label]=await readings()
      heights.push(parseFloat(value.match(/-?[\d.]+°/)[0]))
    }
    assert.ok(Math.min(...heights)<-1 && Math.max(...heights)>0,name)
    assert.equal(heights[0]<heights[1],name.endsWith('rise'))
    console.log(name,heights)
  }
  scene.fov=38
  for(const [name,ms,az] of [['midnight',summer,0],['winter',Date.UTC(2025,11,21,11,58),180]]){
    await open('Earth',78,0,.0017,ms,az,3)
    await shot(name)
    const value=results[name]=await readings()
    assert.equal(parseFloat(value.match(/-?[\d.]+°/)[0])>0,name==='midnight')
  }
  scene.fov=3
  for(const m of [1494,1495,1496]){
    await open('Io',0,0,.0017,start+m*60000,72,81)
    await shot('io'+m)
    const value=results[m]=await readings()
    console.log(m,value.split('\n').at(-1))
  }
  scene.fov=38
  assert.match(results[1496],/100\.000%/)
  // Rendering toggles must leave the geometric event definition intact.
  await open('Earth',0,0,.0017,events[0][1],113,0)
  const before=await readings()
  await key('h')
  await click('[data-panel=settings]')
  for(const id of ['air','clouds','effects'])await click('#toggle-'+id)
  await page.selectOption('#quality','low')
  await key('Escape')
  await key('h')
  assert.equal(await readings(),before)
  // Resume the atmosphere and start over land, so the low-quality check
  // also records a visible foreground while the interface is hidden.
  await open('Earth',22,12,.0017,start+43200000,0,-12)
  const initial=await read()
  await page.mouse.move(580,320)
  await page.mouse.down()
  await page.mouse.move(740,430,{steps:6})
  await page.mouse.up()
  await page.mouse.wheel(0,-160)
  await page.keyboard.down('Shift')
  for(const k of ['w','d','e'])await page.keyboard.down(k)
  await page.waitForTimeout(420)
  for(const k of ['e','d','w','Shift'])await page.keyboard.up(k)
  const moved=await read()
  assert.ok(!moved.detail && moved.pose.site.height>initial.pose.site.height)
  assert.notEqual(moved.pose.pitch,initial.pose.pitch)
  assert.notEqual(moved.pose.speed,initial.pose.speed)
  for(const k of ['Control','s','a','q'])await page.keyboard.down(k)
  await page.waitForTimeout(340)
  for(const k of ['q','a','s','Control'])await page.keyboard.up(k)
  assert.ok((await read()).pose.site.height<moved.pose.site.height)
  await key('Space')
  await page.waitForTimeout(540)
  await key('Space')
  assert.ok((await read()).ms>initial.ms)
  await shot('hidden')
  assert.ok(await page.locator('#return').isHidden())
  await key('h')
  await click('#return')
  await page.waitForSelector('canvas[data-mode=return]')
  const transition=await page.evaluate(()=>new Promise(resolve=>{
    const c=document.querySelector('canvas'),frames=[]
    function capture(){
      const {coverage,pose}=JSON.parse(c.dataset.appearance)
      frames.push([coverage,...pose.rotation])
      if(c.dataset.mode==='space')resolve(frames)
      else requestAnimationFrame(capture)
    }
    capture()
  }))
  assert.ok(transition.some(([v])=>v>0 && v<1))
  assert.equal(transition.at(-1)[0],0)
  results.transition=transition
  await click('[data-panel=info]')
  await page.fill('[name=lat]','22')
  await page.fill('[name=lon]','12')
  await click('#site button')
  await click('#land')
  await page.waitForSelector('canvas[data-mode=land]')
  await page.waitForFunction(()=>{
    const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
    return a.coverage>0 && a.coverage<1
  })
  await page.waitForSelector('canvas[data-mode=surface]')
  assert.equal((await read()).coverage,1)
  await shot('touchdown')
  assert.deepEqual(errors,[])
  await writeFile(dir+'/observations.json',JSON.stringify(results,null,2))
  await page.close()
  console.log('PASS',await video.path())
}finally{
  await browser?.close()
  await server.close()
}
