import { preview } from 'vite'
import { chromium,firefox } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir,readFile,readdir,stat,writeFile } from 'node:fs/promises'

// Check the actual directory entries, even on case-insensitive filesystems.
async function verifyDist(){
  const files=new Set()
  // Only allow the catalog previews that have a corresponding credited map.
  const thumbs=new Set((await readdir('public/thumbs')).map(file=>'thumbs/'+file))
  let bytes=0
  for(const path of await readdir('dist',{recursive:true})){
    const info=await stat('dist/'+path)
    if(!info.isFile())continue
    const name=path.replaceAll('\\','/')
    if(thumbs.has(name)){
      assert.match(name,/^thumbs\/[\w-]+\.(?:webp|jpg)\.webp$/)
      assert.ok(info.size<10000)
    }else assert.match(name,/^(?:(index|credits)\.html|(?:version|stars)\.json|(?:licenses|astronomy-engine-LICENSE|d3-celestial-LICENSE)\.txt|Apache-2\.0\.txt|maps\/milkyway-4k\.ktx2|assets\/(?:(?:events\.worker-)?[\w-]+\.(?:js|css)|basis_transcoder-[\w-]+\.wasm)|maps\/(?:[24]k_[\w]+|PIA\d+|jpl_(?:jup|ura|mar)\d[a-z]{3}2|constellation_figures|milkyway-[48]k)\.(?:jpg|webp|tif)|orbits\/\d+\.bin)$/)
    assert.ok(info.size>0&&info.size<10000000,name)
    bytes+=info.size
    files.add(name)
  }
  assert.ok(bytes<500000000)
  const required=['version.json','stars.json','index.html','credits.html',
    'licenses.txt','d3-celestial-LICENSE.txt','astronomy-engine-LICENSE.txt']
  required.push('maps/milkyway-4k.ktx2','Apache-2.0.txt')
  for(const pattern of [/^assets\/events\.worker-[\w-]+\.js$/,/^assets\/KTX2Loader-[\w-]+\.js$/,
    /^assets\/basis_transcoder-[\w-]+\.js$/,/^assets\/basis_transcoder-[\w-]+\.wasm$/]){
    assert.ok([...files].some(file=>pattern.test(file)),String(pattern))
  }
  for(let i=0;i<72;i++)required.push('orbits/'+i+'.bin')
  for(const file of await readdir('public/maps'))required.push('maps/'+file)
  for(const thumb of thumbs)required.push(thumb,'maps/'+thumb.slice(7,-5))
  for(const name of required)assert.ok(files.has(name),name)
  const html=await readFile('dist/index.html','utf8')
  for(const [,asset] of html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)){
    assert.ok(asset.startsWith('/SpaceLecture/')&&files.has(asset.slice('/SpaceLecture/'.length)),asset)
  }
  console.log('dist',files.size,bytes)
}
const remote=process.env.PAGES_URL
if(!remote)await verifyDist()
const server=remote?null:await preview({preview:{host:'127.0.0.1',port:0}})
const base=remote||server.resolvedUrls.local[0]
const channel=process.env.BROWSER||(process.env.CI?'chromium':'chrome')
const dir='reports/phase18/'+(remote?'pages':'local')+'-'+channel
let browser
try{
  await mkdir(dir,{recursive:true})
  browser=channel==='firefox'?await firefox.launch():await chromium.launch(channel==='chromium'
    ?{args:['--enable-unsafe-swiftshader']}:{channel})
  const errors=[],paths=new Set()
  const report={base,channel,version:browser.version(),errors}
  async function open(url,checkEclipse=false){
    const page=await browser.newPage({viewport:{width:1120,height:720}})
    await page.addInitScript(()=>localStorage.setItem('spacelecture.quality','normal'))
    page.setDefaultTimeout(60000)
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    page.on('response',r=>{
      const path=new URL(r.url()).pathname
      paths.add(path)
      if(r.status()>=400)errors.push(r.status()+' '+path)
    })
    page.on('requestfailed',r=>{
      if(!/ABORT|cancel/i.test(r.failure()?.errorText||''))errors.push(r.url())
    })
    if(checkEclipse){
      // Read the first surface render, not a screenshot taken after late maps arrive.
      await page.addInitScript(()=>{
        const observer=new MutationObserver(()=>{
          const canvas=document.querySelector('canvas[data-mode=surface]')
          if(!canvas)return
          observer.disconnect()
          const gl=canvas.getContext('webgl2')
          const width=Math.floor(canvas.height*.13)
          const rgba=new Uint8Array(width*4)
          gl.readPixels(canvas.width>>1,canvas.height>>1,width,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
          window.eclipse=[rgba[0],Math.max(...rgba.filter((_,i)=>i>=width*3&&i%4===0))]
        })
        observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-mode']})
      })
      if(!remote)await page.route('**/4k_moon.webp',async route=>{
        await new Promise(resolve=>setTimeout(resolve,1100))
        await route.continue()
      })
    }
    await page.goto(url)
    await page.waitForSelector('canvas[data-mode]:not([aria-busy])')
    return page
  }
  const page=await open(base)
  report.initial=await page.evaluate(()=>({ms:performance.now(),bytes:performance.getEntriesByType('resource')
    .reduce((n,r)=>n+r.transferSize,0),revision:document.querySelector('#recovery').hidden}))
  console.log('initial',report.initial)
  assert.ok(report.initial.bytes<25000000&&report.initial.revision)
  const revision=await page.evaluate(async()=> (await (await fetch('version.json',{cache:'no-store'})).json()).revision)
  if(process.env.GITHUB_SHA)assert.equal(revision,process.env.GITHUB_SHA)
  report.revision=revision
  await page.click('#welcome [value=skip]')
  await page.waitForFunction(()=>localStorage.getItem('spacelecture.intro.v1')==='seen')
  await page.reload()
  await page.waitForSelector('canvas[data-mode=space]')
  await page.click('[data-panel=library]')
  await page.selectOption('#lesson','solar')
  await page.click('#open-lesson')
  await page.waitForSelector('canvas[data-mode=surface]')
  await page.click('[data-panel=library]')
  await page.click('#share')
  const link=await page.inputValue('#link')
  assert.ok(link.startsWith(base+'#scene='))
  const shared=await open(link,true)
  report.eclipse=await shared.evaluate(()=>window.eclipse)
  console.log('first eclipse frame',report.eclipse)
  assert.ok(report.eclipse[0]<55&&report.eclipse[1]>95,'missing lunar disc or corona')
  assert.equal(await shared.inputValue('#instant'),'2024-04-08T18:40:01')
  assert.equal(await shared.getAttribute('#play','aria-label'),'재생')
  assert.ok(await shared.isChecked('#scope'))
  await shared.screenshot({path:dir+'/shared.png'})
  await shared.close()
  const legacy=JSON.parse(decodeURIComponent(link.split('#scene=')[1]))
  delete legacy.pose.group
  delete legacy.pose.pivot
  delete legacy.display.detail
  delete legacy.clock.horizon
  delete legacy.clock.keep
  const old=await open(base+'#scene='+encodeURIComponent(JSON.stringify(legacy)))
  await old.waitForSelector('canvas[data-mode=surface]')
  assert.equal(await old.inputValue('#instant'),'2024-04-08T18:40:01')
  await old.close()
  const download=page.waitForEvent('download')
  await page.click('#png')
  await (await download).saveAs(dir+'/export.png')
  assert.equal((await readFile(dir+'/export.png')).readUInt32BE(16),1120)
  await page.click('[data-panel=timeline]')
  await page.click('#tools summary')
  await page.selectOption('#phenomenon','solar')
  await page.click('#schedule')
  await page.waitForSelector('#search-status',{state:'hidden'})
  await page.waitForSelector('#events button')
  assert.ok([...paths].some(p=>p.includes('/events.worker-')))
  console.log('legacy + PNG + Worker PASS')
  await page.click('[data-panel=settings]')
  await page.check('#toggle-galaxy')
  await page.waitForSelector('canvas[data-galaxy="4k"]')
  report.codec=await page.getAttribute('canvas','data-codec')
  if(await page.evaluate(()=>!!document.querySelector('canvas').getContext('webgl2').getExtension('EXT_texture_compression_bptc'))){
    assert.equal(report.codec,'ktx2')
    assert.ok([...paths].some(p=>p.endsWith('.wasm')))
  }
  await page.check('#toggle-ultra')
  await page.waitForSelector('canvas[data-galaxy="8k"]')
  await page.uncheck('#toggle-galaxy')
  await page.waitForSelector('canvas[data-galaxy=off]')
  await page.keyboard.press('Escape')
  // Force non-adjacent orbit segments, including both ends of the supported interval.
  for(const time of ['1900-01-02T00:00:00','2100-12-30T00:00:00']){
    await page.fill('#instant',time)
    await page.locator('#instant').blur()
    const index=time.startsWith('1900')?0:71
    await page.waitForFunction(i=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('/orbits/'+i+'.bin')),index)
    await page.waitForSelector('canvas[data-mode=surface]:not([aria-busy])')
    assert.equal((await page.inputValue('#instant')).slice(0,16),time.slice(0,16))
    assert.ok(await page.isHidden('#recovery'))
  }
  await page.click('[data-panel=library]')
  await page.selectOption('#lesson','saturn')
  await page.click('#open-lesson')
  await page.waitForSelector('canvas[data-target=Saturn][data-mode=space]')
  await page.screenshot({path:dir+'/saturn.png'})
  for(const file of ['Apache-2.0.txt','credits.html','licenses.txt','astronomy-engine-LICENSE.txt','d3-celestial-LICENSE.txt']){
    const res=await page.request.get(base+file)
    assert.ok(res.ok(),file)
  }
  const blocks=[...paths].filter(p=>p.endsWith('.bin'))
  assert.ok(blocks.length>=3)
  report.paths=[...paths]
  await writeFile(dir+'/report.json',JSON.stringify(report,null,2))
  assert.deepEqual(errors,[])
  console.log('PASS',base,revision,channel,blocks)
}catch(error){
  for(const context of browser?.contexts()??[])for(const page of context.pages())
    await page.screenshot({path:dir+'/failure.png'}).catch(()=>{})
  throw error
}finally{
  await browser?.close()
  await server?.close()
}
