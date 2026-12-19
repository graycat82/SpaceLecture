import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile,stat} from 'node:fs/promises'
import {Quaternion,Vector3} from 'three'
import assert from 'node:assert/strict'

const dir='reports/phase13/motion'
await mkdir(dir,{recursive:true})
const server=await preview({build:{outDir:process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const size={width:1280,height:720}
  const page=await browser.newPage({viewport:size,recordVideo:{dir,size}})
  const video=page.video()
  const errors=[],samples={}
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const click=selector=>page.click(selector)
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']')
  const open=async(body,query='')=>{
    await page.goto(server.resolvedUrls.local[0]+'?metrics&body='+body+'&utc=2025-01-01T00:00:00.000'+query)
    await wait('space')
    await page.waitForTimeout(400)
  }
  // Record the actual time and shader inputs presented during each segment.
  const sample=async(name,ms)=>{
    const frames=await page.evaluate(duration=>new Promise(resolve=>{
      const data=[],start=performance.now()
      const canvas=document.querySelector('canvas')
      function next(t){
        data.push({t,...JSON.parse(canvas.dataset.appearance)})
        if(t-start<duration)requestAnimationFrame(next)
        else resolve(data)
      }
      requestAnimationFrame(next)
    }),ms)
    samples[name]=frames
    const a=frames[0],b=frames.at(-1)
    const speed=(b.ms-a.ms)/(b.t-a.t)
    console.log(name,frames.length,speed,[...new Set(frames.map(f=>f.segments))],a.ringSide,b.ringSide)
    assert.ok(frames.length>5)
    for(const f of frames)assert.ok(f.exposure>=.99&&f.exposure<=1.65)
    await page.screenshot({path:dir+'/'+name+'.png'})
    return {a,b,speed,frames}
  }
  await open('Earth','&fixed&angle=.42')
  const paused=await sample('paused',650)
  assert.deepEqual(paused.a.spin,paused.b.spin)
  assert.equal(paused.a.drift,paused.b.drift)
  assert.equal(paused.speed,0)
  await click('#play')
  const live=await sample('live',1300)
  assert.ok(Math.abs(live.speed-1)<.1)
  assert.ok(live.b.drift>live.a.drift)
  await page.selectOption('#rate','2629746')
  const forward=await sample('month',1800)
  await click('#reverse')
  const back=await sample('reverse',1800)
  await click('#play')
  for(const [run,sign] of [[forward,1],[back,-1]]){
    assert.ok(Math.abs(run.speed/2629746-sign)<.08)
    const delta=run.b.drift-run.a.drift-.022*(run.b.ms-run.a.ms)/86400000
    assert.ok(Math.abs(delta-Math.round(delta))<1e-6)
    assert.ok(run.frames.every(f=>f.exposure===1.25))
  }
  // Test the sign of the actual rotating mesh relative to its own pole.
  for(const [id,sign] of [['Earth',1],['Venus',-1],['Jupiter',1]]){
    await open(id)
    await page.selectOption('#rate','3600')
    const {a,b}=await sample(id,1350)
    const q=new Quaternion(...a.spin).invert().multiply(new Quaternion(...b.spin))
    assert.ok(new Vector3(1,0,0).applyQuaternion(q).z*sign<0,id)
    if(id==='Venus')assert.ok(b.wind>a.wind)
    await click('#play')
  }
  await open('Saturn','&angle=-.06&range=1.7')
  await page.keyboard.down('Space')
  const crossing=await sample('crossing',700)
  await page.keyboard.up('Space')
  assert.ok(crossing.a.ringSide*crossing.b.ringSide<0,'did not cross ring plane')
  await open('Earth','&range=90&angle=.32')
  await page.keyboard.press('g')
  await wait('fly')
  const approach=await sample('approach',5100)
  assert.deepEqual([...new Set(approach.frames.map(f=>f.segments))],[32,80,192])
  await wait('tracking')
  await click('[data-panel=settings]')
  await page.selectOption('#quality','low')
  await page.keyboard.press('Escape')
  const low=await sample('low',450)
  assert.ok(low.frames.every(f=>!f.detail))
  assert.deepEqual(errors,[])
  await writeFile(dir+'/frames.json',JSON.stringify(samples))
  await page.close()
  const path=await video.path()
  assert.ok((await stat(path)).size>10000)
  console.log('PASS',path)
}finally{
  await browser?.close()
  await server.close()
}
