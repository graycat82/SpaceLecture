import { chromium, firefox } from 'playwright'
import { preview } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import os from 'node:os'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try {
  const channel=process.env.BROWSER||'chrome'
  const dir='reports/phase4/'+channel
  await mkdir(dir,{recursive:true})
  browser=channel==='firefox'?await firefox.launch():await chromium.launch({channel})
  const page=await browser.newPage({viewport:{width:1920,height:1080}})
  const errors=[]
  page.on('pageerror',e=>{console.error(e); errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){console.error(m.text());errors.push(m.text())}})
  const click=s=>page.locator(s).click()
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']')
  const panel=()=>click('[data-panel=timeline]')
  const set=async value=>{
    await page.fill('#instant',value)
    await page.locator('#instant').blur()
    await page.waitForTimeout(300)
  }
  const time=()=>page.inputValue('#instant')
  const open=async query=>{
    await page.goto(server.resolvedUrls.local[0]+'?'+query)
    await wait('space')
    await click('#zone')
  }
  const land=async(lat,lon)=>{
    await click('[data-panel=info]')
    await page.fill('[name=lat]',String(lat))
    await page.fill('[name=lon]',String(lon))
    await click('#site button')
    await click('#land')
    await wait('surface')
  }
  await open('utc=2024-04-08T18:40:01.000&range=1.06&angle=0')
  const stats=await page.evaluate(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {gpu:ext&&gl.getParameter(ext.UNMASKED_RENDERER_WEBGL),scale:devicePixelRatio,
      ready:performance.now(),bytes:performance.getEntriesByType('resource').reduce((a,b)=>a+b.transferSize,0)}
  })
  Object.assign(stats,{browser:browser.version(),cpu:os.cpus()[0].model})
  console.log(stats)
  const shot=async name=>{
    assert.deepEqual(errors,[])
    await page.waitForTimeout(450)
    await page.screenshot({path:dir+'/'+name+'.png'})
    console.log(name,await time())
  }
  const measure=async name=>{
    await shot(name)
    stats[name]=[]
    if(process.env.BENCH)await page.waitForTimeout(10000)
    for(let i=0;i<(process.env.BENCH?3:1);i++){
      const result=await page.evaluate(duration=>new Promise(resolve=>{
        const frames=[]
        let first,prev
        function sample(t){
          if(prev)frames.push(t-prev)
          else first=t
          prev=t
          if(t-first<duration)return requestAnimationFrame(sample)
          frames.sort((a,b)=>a-b)
          const p=q=>frames[Math.floor(frames.length*q)]
          resolve({fps:frames.length*1000/(t-first),median:p(.5),p95:p(.95),max:frames.at(-1),
            stalls:frames.filter(x=>x>100).length,heap:performance.memory?.usedJSHeapSize})
        }
        requestAnimationFrame(sample)
      }),process.env.BENCH?60000:1200)
      stats[name].push(result)
      console.log(name,result.fps)
      await writeFile(dir+(process.env.BENCH?'/bench.json':'/results.json'),JSON.stringify(stats,null,2))
    }
  }
  await page.mouse.move(960,540)
  await page.mouse.down()
  await page.mouse.move(960,236,{steps:8})
  await page.mouse.up()
  await measure('orbit')
  await land(31.72,-97.37)
  await panel()
  await click('#event')
  await page.waitForSelector('#search-status',{state:'hidden'})
  assert.match(await time(),/^2024-04-09T00:/)
  await measure('sunset')
  await set('2024-04-09T04:00:00')
  await shot('night')
  await click('#reverse')
  await page.selectOption('#rate','3600')
  await page.waitForTimeout(450)
  await click('#play')
  assert.ok((await time())<'2024-04-09T04:00')
  await set('2024-04-08T18:40:01')
  await panel()
  await page.waitForSelector('#readings:has-text("개기")')
  const readings=await page.textContent('#readings')
  assert.match(readings,/100.000%/)
  await click('#scope')
  assert.equal(await page.textContent('#readings'),readings)
  await click('#aim')
  await measure('total')
  // Compare the dark lunar interior with the bright inner corona on the actual frame.
  const pixels=await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>{
    const gl=document.querySelector('canvas').getContext('webgl2')
    // Keep the original 100–139 CSS pixel band even under adaptive resolution.
    const scale=gl.drawingBufferWidth/1920
    const rgba=new Uint8Array(Math.round(140*scale)*4)
    gl.readPixels(gl.drawingBufferWidth>>1,gl.drawingBufferHeight>>1,rgba.length/4,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
    resolve([rgba[0],Math.max(...rgba.filter((v,i)=>i>=4*Math.round(100*scale)&&i%4===0)),scale])
  })))
  console.log('disc / corona',pixels)
  assert.ok(pixels[0]<55 && pixels[1]>95)
  await panel()
  await shot('readings')
  await click('[data-panel=settings]')
  await click('#toggle-air')
  await panel()
  assert.equal(await page.textContent('#readings'),readings)
  await shot('vacuum')
  await page.selectOption('#watch','other')
  await click('#previous')
  await page.waitForSelector('#search-status',{state:'hidden'})
  assert.ok((await time())<'2024-04-08T18:40:01')
  await panel()
  await page.selectOption('#criterion','center')
  await click('#event')
  await page.waitForSelector('#search-status',{state:'hidden'})
  await click('#return')
  await wait('space')
  await shot('return')
  await open('body=Moon&utc=2022-11-08T10:59:09.000')
  await shot('lunar')
  await land(0,0)
  await panel()
  await page.selectOption('#watch','other')
  await click('#event')
  await page.waitForSelector('#search-status',{state:'hidden'})
  await page.waitForSelector('#hint:has-text("35일")')
  assert.equal(await time(),'2022-11-08T10:59:09')
  await click('#aim')
  await shot('earth-from-moon')
  // Compare fixed exposure to the auto-exposed observation at the same site.
  await open('utc=2024-04-08T18:40:01.000&fixed')
  await land(31.72,-97.37)
  await panel()
  await page.waitForSelector('#readings:has-text("개기")')
  assert.equal(await page.textContent('#readings'),readings)
  // Under a clear sky the annulus must leave the solar rim visible.
  await open('utc=2023-10-14T16:29:57.000')
  await land(37.9967,-111.17)
  await panel()
  await page.waitForSelector('#readings:has-text("금환")')
  await click('#scope')
  await click('#aim')
  await shot('annular')
  assert.deepEqual(errors,[])
} finally {
  await browser?.close()
  await server.close()
}
