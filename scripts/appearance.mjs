import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile,readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

// Match phase 2 and 5 cameras. Do not re-use browser preferences across runs.
const epoch='2025-01-01T00:00:00.000'
const views=[
  ['day','Earth',.35,4],['night','Earth',Math.PI,4],['back','Earth',2.55,4],
  ['half','Moon',Math.PI/2,4],['full','Moon',0,4],['crescent','Moon',2.45,4],
  ['near','Sun',0,3.38],['far','Sun',0,23],
  ['north','Saturn',.45,8,'2017-06-15T12:00:00.000'],
  ['south','Saturn',-.45,8,'2032-05-12T12:00:00.000'],
  ['edge','Saturn',0,8,'2025-05-06T12:00:00.000'],
  ['shadow','Saturn',1.1,8,'2017-06-15T12:00:00.000'],
  ['entry','Saturn',-.06,1.7,'2025-05-06T12:00:00.000'],
  ['eclipse','Moon',0,4,'2022-11-08T10:59:09.000'],
  ['io','Jupiter',0,4,'2025-01-01T05:00:00.000'],
  ...['Mercury','Venus','Mars','Jupiter','Uranus','Neptune','Pluto'].map(id=>[id,id,id==='Mercury'?1.55:.45,id==='Uranus'||id==='Neptune'?9:4]),
]
const phase=process.env.BASELINE?'before':'after'
const dir='reports/phase13/'+phase
await mkdir(dir,{recursive:true})
const server=await preview({build:{outDir:process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  await page.addInitScript(()=>{
    let seed=13013
    Math.random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    localStorage.setItem('spacelecture.quality','normal')
  })
  const open=async query=>{
    await page.goto(base+'?metrics&'+query)
    await page.waitForSelector('canvas[data-mode=space][data-resources]')
    await page.keyboard.press('h')
    await page.waitForTimeout(360)
  }
  const shot=async name=>{
    const first=await page.screenshot({path:dir+'/'+name+'.png'})
    assert.deepEqual(errors,[])
    return first
  }
  for(const [name,id,angle,range,utc=epoch] of views){
    await open(new URLSearchParams({body:id,utc,angle,range,fixed:''}))
    const a=await shot(name)
    await page.waitForTimeout(100)
    assert.ok(a.equals(await page.screenshot()),name+' drift')
    console.log(name,a.length)
  }
  await writeFile(dir+'/views.json',JSON.stringify(views))
  if(!process.env.BASELINE){
    const baseline=await readFile('reports/phase13/before/views.json','utf8').catch(e=>{
      if(e.code!=='ENOENT')throw e
    })
    if(baseline)assert.deepEqual(JSON.parse(baseline),views)
    // Check the same ring geometry at automatic exposure and in backlight.
    for(const id of ['Saturn','Uranus','Neptune']){
      await open(new URLSearchParams({body:id,utc:views[8][4],angle:id==='Saturn'?2.65:.45,range:8}))
      await shot(id+'-auto')
    }
    await page.keyboard.press('h')
    await page.click('[data-panel=settings]')
    await page.check('#fixed')
    await page.uncheck('#toggle-detail')
    await page.waitForFunction(()=>{
      const s=JSON.parse(document.querySelector('canvas').dataset.appearance)
      return !s.detail && s.exposure===1.25
    })
    await page.keyboard.press('Escape')
    await page.click('[data-panel=library]')
    await page.click('#share')
    await page.goto((await page.inputValue('#link')).replace(/\?.*#/,'#'))
    await page.waitForSelector('canvas[data-mode=space]')
    assert.ok(await page.isChecked('#fixed'))
    assert.ok(!await page.isChecked('#toggle-detail'))
    assert.deepEqual(errors,[])
  }
  console.log('PASS',browser.version())
}finally{
  await browser?.close()
  await server.close()
}
