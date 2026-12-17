import {preview} from 'vite'
import {chromium,firefox} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const url=server.resolvedUrls.local[0]+'?metrics&fixed&utc=2025-06-18T00:00:00.000&angle=0.18&range=15'
const dir='reports/phase18/graphics'
const errors=[]
await mkdir(dir,{recursive:true})
// Use the same physical drawing-buffer size with three CSS viewport sizes.
async function desktop(browser,channel,dpr){
  const page=await browser.newPage({viewport:{width:3840/dpr,height:2160/dpr},deviceScaleFactor:dpr})
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(()=>{
    localStorage.setItem('spacelecture.display.v1','{bad')
    localStorage.setItem('spacelecture.quality','invalid')
  })
  await page.goto(url)
  await page.waitForSelector('canvas[data-resources]')
  assert.equal(await page.inputValue('#quality'),'auto')
  await page.click('[data-panel=settings]')
  await page.selectOption('#quality','high')
  await page.waitForFunction(()=>document.querySelector('canvas').width===3840)
  const result=await page.evaluate(()=>{
    const c=document.querySelector('canvas'),gl=c.getContext('webgl2')
    const ext=gl.getExtension('WEBGL_debug_renderer_info')
    return {gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),
      size:[gl.drawingBufferWidth,gl.drawingBufferHeight],dpr:devicePixelRatio,
      css:[innerWidth,innerHeight],note:document.querySelector('#quality-note').textContent}
  })
  console.log(channel,browser.version(),result)
  assert.deepEqual(result.size,[3840,2160])
  await page.screenshot({path:dir+'/'+channel+'-'+dpr+'.png'})
  await page.selectOption('#quality','low')
  await page.check('#toggle-galaxy')
  await page.waitForSelector('canvas[data-galaxy="2k"]')
  await page.waitForFunction(()=>{
    const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
    return a.earthWidth===2048&&a.cloudWidth===2048&&!a.detail&&!a.cloudShadow
  })
  await page.selectOption('#quality','normal')
  await page.waitForSelector('canvas[data-galaxy="4k"]')
  await page.waitForFunction(()=>{
    const a=JSON.parse(document.querySelector('canvas').dataset.appearance)
    return a.earthWidth===4096&&a.cloudWidth===4096
  })
  await page.keyboard.press('Escape')
  await page.keyboard.press('h')
  await page.waitForSelector('#instant',{state:'hidden'})
  await page.keyboard.press('h')
  await page.waitForSelector('#instant')
  await page.close()
  return result
}

// A corrupt file, a missing decoder and a missing extension must all keep a usable sky.
async function fallback(browser,kind){
  const page=await browser.newPage()
  page.on('pageerror',error=>errors.push(error.message))
  await page.addInitScript(kind=>{
    localStorage.setItem('spacelecture.quality','normal')
    if(kind==='unsupported'){
      const proto=WebGL2RenderingContext.prototype,get=proto.getExtension
      proto.getExtension=function(name){return name==='EXT_texture_compression_bptc'?null:get.call(this,name)}
    }
    if(kind==='memory')Object.defineProperty(navigator,'deviceMemory',{value:4})
  },kind)
  let requests=0
  await page.route('**/*.ktx2',r=>{
    requests++
    return kind==='corrupt'?r.fulfill({body:Buffer.alloc(32)}):r.continue()
  })
  if(kind==='wasm')await page.route('**/*.wasm',r=>r.abort())
  await page.goto(url)
  await page.waitForSelector('canvas[data-resources]')
  await page.click('[data-panel=settings]')
  await page.check('#toggle-galaxy')
  await page.waitForSelector('canvas[data-galaxy="'+(kind==='memory'?'2k':'4k')+'"]')
  assert.equal(await page.getAttribute('canvas','data-codec'),'webp')
  const bc7=await page.evaluate(()=>!!document.querySelector('canvas').getContext('webgl2').getExtension('EXT_texture_compression_bptc'))
  assert.equal(requests,bc7&&kind!=='memory'?1:0)
  if(kind==='corrupt'){
    let started=false
    await page.route('**/milkyway-8k.webp',async r=>{
      started=true
      await new Promise(resolve=>setTimeout(resolve,400))
      await r.continue()
    })
    await page.check('#toggle-ultra')
    await page.waitForSelector('canvas[data-galaxy=loading]')
    await page.uncheck('#toggle-ultra')
    await page.waitForTimeout(1600)
    assert.ok(started)
    assert.equal(await page.getAttribute('canvas','data-galaxy'),'4k')
  }
  console.log('fallback',kind,requests)
  await page.close()
}

try{
  for(const channel of ['chrome','msedge','firefox']){
    const browser=channel==='firefox'?await firefox.launch():await chromium.launch({channel})
    try{
      const rows=[]
      if(channel==='chrome')for(const kind of ['corrupt','wasm','unsupported','memory'])await fallback(browser,kind)
      for(const dpr of [1,1.25,1.5])rows.push(await desktop(browser,channel,dpr))
      await writeFile(dir+'/'+channel+'.json',JSON.stringify(rows,null,2))
    }finally{await browser.close()}
  }
  assert.deepEqual(errors,[])
  console.log('PASS')
}finally{await server.close()}
