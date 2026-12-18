// Exercise actual pointer events and the rendered mesh, independently of the pick routine.
import assert from 'node:assert/strict'
import {createServer,preview} from 'vite'
import {chromium} from 'playwright'
import {Quaternion,Vector3} from 'three'
import {mkdir,writeFile} from 'node:fs/promises'

const dir='reports/phase20'
await mkdir(dir,{recursive:true})
const modules=await createServer({server:{middlewareMode:true,hmr:false}})
const {snapshot}=await modules.ssrLoadModule('/src/ephemeris.ts')
const {settings}=await modules.ssrLoadModule('/src/display.ts')
const {findEvent,rad}=await modules.ssrLoadModule('/src/observation.ts')
const {apparentCenter}=await modules.ssrLoadModule('/src/apparent.ts')
const {coordinates}=await modules.ssrLoadModule('/src/navigation.ts')
await modules.close()
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000'
const errors=[],picks=[],tracks=[]
const epoch=Date.UTC(2025,0,1)
const width=960,height=600
const state=page=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
const wait=async(page,mode,timeout=30000)=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])',{timeout})
const paint=page=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
let browser

// WGS-like reference ellipsoid in km, zero altitude at the clicked skin.
function project(pin,before){
  const {lat,lon}=pin
  const a=6378.1366,b=a*.996647180302104
  const n=a/Math.sqrt(1-(1-(b/a)**2)*Math.sin(lat)**2)
  const r=n*Math.cos(lat)
  const point=new Vector3(r*Math.cos(lon),r*Math.sin(lon),n*(b/a)**2*Math.sin(lat))
  point.applyMatrix3(snapshot(before.ms).rotation.Earth).multiplyScalar(before.scale)
    .sub(new Vector3(...before.pose.offset)).applyQuaternion(new Quaternion(...before.pose.rotation).invert())
  const focal=height/(2*Math.tan(19*rad))
  return [width/2-focal*point.x/point.z,height/2+focal*point.y/point.z]
}
async function pointer(dpr,touch,quality,expected,land){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr,hasTouch:touch,isMobile:touch})
  page.on('pageerror',e=>errors.push(e.message))
  await page.addInitScript(q=>{
    localStorage.setItem('spacelecture.quality',q)
    if(q!=='auto')return
    // Only the 75% touch projection fixture needs a steady frame clock.
    // Keep native paints and cancellation, but sample at 50 Hz between the
    // auto-quality thresholds. Slow/fast windows are tested in mobile.test.ts.
    const raf=window.requestAnimationFrame.bind(window)
    let last,time
    window.requestAnimationFrame=callback=>raf(now=>{
      if(now!==last){
        time=last===undefined?now:time+20
        last=now
      }
      callback(time)
    })
  },quality)
  await page.goto(base)
  await wait(page,'space')
  const press=async(x,y)=>touch?page.touchscreen.tap(x,y):page.mouse.click(x,y)
  for(const learning of [false,true]){
    if(learning){
      await page.keyboard.press('Escape')
      await page.evaluate(()=>document.querySelector('#study').click())
      await page.waitForFunction(()=>JSON.parse(document.querySelector('canvas').dataset.appearance).scale>1.1399)
    }
    const before=await state(page)
    const x=width/2+86,y=height/2-40
    // Sample the framebuffer at the CSS hit point immediately after the app paints.
    const {rgb,ratio,widthRatio}=await page.evaluate(([x,y])=>new Promise(done=>requestAnimationFrame(()=>{
      const c=document.querySelector('canvas'),gl=c.getContext('webgl2'),p=new Uint8Array(4)
      gl.readPixels(Math.floor(x*c.width/c.clientWidth),c.height-1-Math.floor(y*c.height/c.clientHeight),
        1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)
      done({rgb:Array.from(p.slice(0,3)),ratio:c.height/innerHeight,widthRatio:c.width/innerWidth})
    })),[x,y])
    assert.equal(ratio,expected)
    assert.equal(widthRatio,expected)
    assert.ok(Math.max(...rgb)>0)
    await press(x,y)
    await page.waitForSelector('#land')
    const {pin}=await state(page)
    const [px,py]=project(pin,before)
    const error=Math.hypot(px-x,py-y)
    console.log('pick',dpr,ratio,touch,learning,error)
    assert.ok(error<=1)
    picks.push({dpr,ratio,touch,learning,error,rgb})
    if(land&&learning){
      if(touch)await page.tap('#land')
      else await page.click('#land')
      // A 5 s descent needs at least 63 paints with the 80 ms simulation cap.
      // Allow slow software rendering without changing the target or the pin check.
      await wait(page,'surface',90000)
      assert.deepEqual((await state(page)).pose.site,pin)
      await page.screenshot({path:dir+'/landing-'+dpr+'.png',scale:'css'})
    }
  }
  await page.close()
}

async function distant(){
  const page=await browser.newPage({viewport:{width,height}})
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(base)
  await wait(page,'space')
  for(const id of ['Venus','Saturn']){
    await page.click('[data-panel=search]')
    await page.click('[data-body='+id+'] ~ [data-action=focus]')
    await page.waitForSelector('canvas[data-target='+id+']')
    const {projection:[x,y]}=await state(page)
    assert.ok(Math.hypot(x*width/2,y*height/2)<1)
    await page.mouse.click(width/2,height/2)
    await page.waitForSelector('#hint:has-text("원반이 너무 작습니다")')
    assert.ok(await page.isHidden('#land'))
    assert.equal((await state(page)).pose.anchor,'Earth')
  }
  // Read inside the same task as visibilitychange, before any queued paint.
  await page.click('#play')
  await paint(page)
  const delta=await page.evaluate(async()=>{
    const c=document.querySelector('canvas')
    const ms=()=>JSON.parse(c.dataset.appearance).ms
    const next=()=>new Promise(done=>requestAnimationFrame(done))
    await next()
    Object.defineProperty(document,'hidden',{value:true,configurable:true})
    document.dispatchEvent(new Event('visibilitychange'))
    const last=ms()
    await next()
    await next()
    return ms()-last
  })
  assert.equal(delta,0)
  await page.close()
  console.log('unresolved Venus/Saturn and suspended frame PASS')
}

async function tracking(){
  const page=await browser.newPage({viewport:{width,height}})
  page.on('pageerror',e=>errors.push(e.message))
  await page.goto(base)
  await wait(page,'space')
  const sample=await state(page)
  const ground={lat:13.97907*rad,lon:-160.88316*rad,height:.0017}
  const moon=findEvent(epoch+5*3600000,1,'Earth',ground,true,'upper','Moon')
  const seoul={lat:37.5665*rad,lon:126.978*rad,height:.0017}
  const sun=findEvent(epoch-3*3600000,1,'Earth',seoul,false,'upper')
  assert.equal(moon.message,'월몰')
  assert.equal(sun.message,'일출')
  const f=snapshot(epoch)
  const point=apparentCenter(f,'Earth','Sun').clone().sub(f.centers.Earth).applyMatrix3(f.rotation.Earth.clone().transpose())
  const zenith={...coordinates('Earth',point),height:.0017}
  const cases=[['Moon',ground,moon.ms],['Sun',seoul,sun.ms],['Sun',zenith,epoch]]
  for(const [id,site,ms] of cases)for(const air of [false,true])for(const fov of [38,3]){
    const scene={v:1,ms:ms-60000,pose:{...sample.pose,site,selected:id,tracking:true},
      display:{...settings(false),air},fov,learning:false,fixed:true,
      clock:{zone:'UTC',rate:120,watch:id,upper:true,horizon:'upper',solar:false}}
    await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},scene)
    await page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===t,scene.ms)
    await paint(page)
    // Track mesh centre after every rendered frame, including the first frame after a date edit.
    await page.evaluate(()=>{
      window.samples=[]
      const c=document.querySelector('canvas')
      window.record=new MutationObserver(()=>{
        const {ms,projection:[x,y,z]}=JSON.parse(c.dataset.appearance)
        window.samples.push([ms,Math.hypot(x*innerWidth/2,y*innerHeight/2),z])
      })
      window.record.observe(c,{attributes:true,attributeFilter:['data-appearance']})
    })
    await paint(page)
    await page.click('#play')
    await page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms>t+60000,ms)
    await page.click('#play')
    await page.fill('#instant','2025-01-02T01:02:03')
    await page.locator('#instant').blur()
    await page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===t,Date.UTC(2025,0,2,1,2,3))
    const samples=await page.evaluate(()=>{window.record.disconnect();return window.samples})
    assert.ok(samples.some(s=>s[0]===scene.ms)&&samples.at(-1)[0]===Date.UTC(2025,0,2,1,2,3))
    assert.ok(samples.some(([t])=>t<ms)&&samples.some(([t])=>t>ms&&t<ms+86400000))
    assert.ok(samples.every(([,e,z])=>e<=1&&z>=-1&&z<=1))
    const peak=Math.max(...samples.map(s=>s[1]))
    tracks.push({id,site,ms,air,fov,peak,frames:samples.length})
    console.log('track',id,site.lat/rad,air,fov,peak,samples.length)
  }
  await page.close()
}
try{
  browser=await chromium.launch({channel:'chrome'})
  if(!process.env.TRACK_ONLY){
    for(const dpr of [1,3]){
      await pointer(dpr,false,'low',.6,false)
      await pointer(dpr,true,'auto',.75,false)
      await pointer(dpr,dpr===3,'normal',1,true)
    }
    // High quality respects the device cap, so use DPR 3 for 150%.
    await pointer(3,false,'high',1.5,false)
  }
  await distant()
  await tracking()
  assert.deepEqual(errors,[])
  console.log('PASS',browser.version())
}catch(error){
  for(const context of browser?.contexts()??[])for(const page of context.pages())
    await page.screenshot({path:dir+'/failure.png'}).catch(()=>{})
  throw error
}finally{
  await writeFile(dir+'/projection.json',JSON.stringify({picks,tracks,errors},null,2))
  await browser?.close()
  await server.close()
}
