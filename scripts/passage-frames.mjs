// Recover altitude from the rendered mesh in fixed 3° telescope views.
// No reliance on pixel brightness (the unlit Moon can be nearly black).
import assert from 'node:assert/strict'
import {createServer,preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'

const modules=await createServer({server:{middlewareMode:true,hmr:false}})
const {snapshot}=await modules.ssrLoadModule('/src/ephemeris.ts')
const {directions,findEvent,horizonDip,rad}=await modules.ssrLoadModule('/src/observation.ts')
const {composition}=await modules.ssrLoadModule('/src/passage.ts')
await modules.close()
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const page=await browser.newPage({viewport:{width:960,height:600}})
const out='reports/phase22'
await mkdir(out,{recursive:true})
const rows=[],errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-mode=space]')
  await page.click('[data-panel=library]')
  await page.click('#share')
  const base=JSON.parse(decodeURIComponent((await page.inputValue('#link')).split('#scene=')[1]))
  for(const [lat,lon] of [[37.5665,126.978],[13.97907,-160.88316]]){
    const site={lat:lat*rad,lon:lon*rad,height:.0017}
    for(const watch of ['Sun','Moon'])for(const horizon of ['upper','disc','lower','center']){
      let start=base.ms
      for(let i=0;i<2;i++){
        const e=findEvent(start,1,'Earth',site,watch==='Moon',horizon,'Moon')
        start=e.ms
        const air=horizon!=='center'
        const frames=[]
        for(const delta of [-10000,0,10000]){
          const ms=e.ms+delta,f=snapshot(ms)
          const view=composition(f,'Earth',site,watch,air,'zoom',1.6)
          const {sun,other}=directions(f,'Earth',site,'Moon')
          const target=watch==='Moon'?other:sun
          const s={...base,ms,fov:3,pose:{...base.pose,site,selected:watch,yaw:view.azimuth,pitch:view.pitch},
            display:{...base.display,air},clock:{...base.clock,watch,horizon}}
          await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},s)
          await page.waitForFunction(t=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===t,ms)
          const {projection:[x,y],pose,fov}=await page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
          assert.equal(fov,3)
          assert.ok(Math.abs(x)<1e-6&&Math.abs(y)<1)
          const dip=air?horizonDip('Earth',site,target.azimuth):0
          const h=pose.pitch+Math.atan(y*Math.tan(fov*rad/2))+dip
          const z=Math.max(-1,Math.min(1,h/target.radius))
          const visible=(Math.acos(-z)+z*Math.sqrt(1-z*z))/Math.PI
          const margin=h+(horizon==='upper'?target.radius:horizon==='lower'?-target.radius:0)
          frames.push({ms,margin:margin/rad,visible})
        }
        const direction=e.rising?1:-1
        assert.ok(frames[0].margin*direction<0&&frames[2].margin*direction>0)
        assert.ok(direction*(frames[2].visible-frames[0].visible)>0)
        const expected=horizon==='upper'?0:horizon==='lower'?1:.5
        assert.ok(Math.abs(frames[1].visible-expected)<.005)
        rows.push({lat,lon,watch,horizon,event:e.message,frames})
        console.log(lat,horizon,e.message,frames.map(p=>p.visible.toFixed(5)))
      }
    }
  }
  assert.equal(rows.length,32)
  assert.deepEqual(errors,[])
  console.log('PASS',rows.length*3)
}finally{
  await writeFile(out+'/frames.json',JSON.stringify(rows))
  await browser.close()
  await server.close()
}
