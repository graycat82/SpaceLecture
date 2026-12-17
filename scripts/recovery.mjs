import { preview } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const root=server.resolvedUrls.local[0]+'?utc=2025-01-01T00:00:00.000'
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  const ready=()=>page.waitForSelector('canvas[data-mode=space]:not([aria-busy])')
  async function retry(text){
    await page.waitForSelector('#recovery')
    assert.match(await page.textContent('#recovery'),text)
    await page.click('#retry')
    await ready()
    assert.equal(await page.isHidden('#recovery'),true)
    console.log('retry',text)
  }
  await page.addInitScript(()=>{
    if(location.search.includes('refresh'))return
    const get=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:get.call(this,type,...args)
    }
  })
  await page.goto(root)
  await retry(/WebGL 2/)
  const url=root+'&refresh=1'
  for(const [route,handler,message] of [
    ['**/version.json',r=>r.fulfill({json:{revision:'older'}}),/새 버전/],
    ['**/4k_earth_daymap.webp',r=>r.abort(),/자료/],
    ['**/orbits/*.bin',r=>r.fulfill({body:Buffer.alloc(8)}),/자료/],
    ['**/assets/index-*.js',r=>r.abort(),/앱을/],
  ]){
    await page.route(route,handler,{times:1})
    await page.goto(url)
    await retry(message)
  }
  await page.click('#zone')
  await page.selectOption('#rate','3600')
  const time=()=>page.inputValue('#instant')
  // Simulate the browser events rather than relying on window focus in headless Chrome.
  const hidden=value=>page.evaluate(v=>{
    Object.defineProperty(document,'hidden',{configurable:true,value:v})
    document.dispatchEvent(new Event('visibilitychange'))
  },value)
  await hidden(true)
  await page.waitForTimeout(200)
  const stopped=await time()
  await page.waitForTimeout(350)
  assert.equal(await time(),stopped)
  await page.evaluate(()=>{
    window.lose=document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context')
    window.lose.loseContext()
  })
  await page.waitForSelector('#recovery')
  await hidden(false)
  await page.waitForTimeout(250)
  assert.equal(await time(),stopped)
  await page.evaluate(()=>window.lose.restoreContext())
  await page.waitForSelector('#recovery',{state:'hidden'})
  await page.waitForTimeout(400)
  assert.notEqual(await time(),stopped)
  assert.ok((await page.screenshot()).length>50000)
  console.log('visibility + WebGL context restore PASS')
  await page.click('#play')
  const seek=async t=>{
    await page.fill('#instant',t)
    await page.locator('#instant').blur()
  }
  let attempts=0
  await page.route('**/orbits/0.bin',async r=>{
    if(++attempts===1)await r.abort()
    else await r.continue()
  })
  await seek('1900-01-02T00:00:00')
  await page.waitForSelector('canvas[aria-busy=true]')
  await ready()
  assert.equal(attempts,2)
  await page.route('**/orbits/71.bin',async r=>{
    await new Promise(resolve=>setTimeout(resolve,800))
    await r.continue()
  })
  await seek('2100-12-30T00:00:00')
  await page.waitForSelector('canvas[aria-busy=true]')
  await seek('2025-01-01T00:00:00')
  await ready()
  await page.waitForTimeout(1100)
  assert.ok((await time()).startsWith('2025-01-01T00:00'))
  await page.click('[data-panel=library]')
  await page.selectOption('#lesson','solar')
  await page.click('#open-lesson')
  await page.waitForSelector('canvas[data-mode=surface]')
  await page.click('[data-panel=timeline]')
  await page.waitForSelector('#readings:has-text("개기")')
  const reading=await page.textContent('#readings')
  for(const mode of ['low','normal','high','auto']){
    await page.click('[data-panel=settings]')
    await page.selectOption('#quality',mode)
    await page.waitForFunction(mode=>document.querySelector('canvas').width===(mode==='low'?768:1280),mode)
    await page.click('[data-panel=timeline]')
    assert.equal(await page.textContent('#readings'),reading)
  }
  assert.deepEqual(errors,[])
  console.log('orbit retry, latest date and quality PASS')

  // Sample the rendered frame synchronously. A slow 8K decode must not blank the 4K sky.
  await page.goto(server.resolvedUrls.local[0]+'?metrics&upload='+(process.env.UPLOAD||'split')+'&refresh=1&fixed&utc=2025-06-18T00:00:00.000&angle=0.18&range=15')
  await ready()
  await page.click('[data-panel=settings]')
  await page.check('#toggle-galaxy')
  await page.waitForSelector('canvas[data-galaxy="4k"]')
  await page.route('**/milkyway-8k.webp',async r=>{
    await new Promise(resolve=>setTimeout(resolve,500))
    await r.continue()
  })
  const stats=await page.evaluate(()=>new Promise(resolve=>{
    const canvas=document.querySelector('canvas')
    const probe=document.createElement('canvas')
    probe.width=64
    probe.height=36
    const ctx=probe.getContext('2d',{willReadFrequently:true})
    let last,baseline,min=Infinity,max=0,long=0,count=0,settled=0
    function sample(t){
      ctx.drawImage(canvas,0,0,64,36)
      const region=ctx.getImageData(20,1,24,12).data
      let sum=0
      for(let i=1;i<region.length;i+=4)sum+=region[i]
      if(last&&t-last>50)long++
      if(last)max=Math.max(max,t-last)
      last=t
      min=Math.min(min,sum)
      if(!count){baseline=sum;document.querySelector('#toggle-ultra').click()}
      if(canvas.dataset.galaxy==='8k')settled++
      if(++count>500||settled>=10){
        resolve({state:canvas.dataset.galaxy,baseline,min,final:sum,max,count,long,codec:canvas.dataset.codec,upload:canvas.dataset.upload,swap:canvas.dataset.swap})
      }else requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  }))
  console.log('4K → 8K',stats)
  assert.equal(stats.state,'8k')
  assert.ok(stats.baseline>0&&stats.min>.7*stats.baseline)
  assert.ok(Math.abs(stats.final/stats.baseline-1)<.15)
  assert.deepEqual(errors,[])
}finally{
  await browser?.close()
  await server.close()
}
