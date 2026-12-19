import { preview } from 'vite'
import { chromium, webkit } from 'playwright'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const apple=process.env.BROWSER==='webkit'
const out='reports/phase28/season-preview/'+(process.env.SEASON_RUN||Date.now())
await mkdir(out,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=apple?await webkit.launch():await chromium.launch({channel:'chrome'})
const errors=[]
try{
  const continuous=process.env.SEASON_PLAY==='1'
  for(const [width,height] of continuous?[[800,600]]:[[1024,720],[360,760],[740,360]]){
    const p=await browser.newPage({viewport:{width,height},hasTouch:width<800,deviceScaleFactor:1})
    p.on('pageerror',e=>{errors.push(e.message);console.error(e)})
    p.on('console',m=>{if(m.type()==='error')console.log(m.text())})
    const click=selector=>width<800?p.tap(selector):p.click(selector)
    const shot=name=>p.screenshot({path:out+'/'+width+'-'+name+'.png'})
    const url=server.resolvedUrls.local[0]+'?metrics&utc='
    await p.goto(url+'2025-01-01T00:00:00.000')
    await p.waitForSelector('canvas[data-mode]')
    if(await p.isVisible('#welcome'))await click('#welcome [value=skip]')
    await click('[data-panel=library]')
    await p.selectOption('#lesson','winter')
    await click('#open-lesson')
    await p.waitForSelector('#library',{state:'hidden'})
    await click('[data-panel=library]')
    const state=async()=>p.evaluate(()=>[document.querySelector('#instant').value,
      document.querySelector('#play').ariaLabel,document.querySelector('canvas').dataset.target])
    const before=await state()
    await click('#season-start')
    await p.waitForSelector('#season svg text')
    if(continuous){
      const start=Date.now()
      for(let i=0;i<12;i++){
        await p.waitForFunction(index=>document.querySelector('#season select').selectedIndex===index,i,{timeout:90000})
        console.log(i+1,Date.now()-start,await p.textContent('#season-caption'))
        await shot('stage-'+(i+1))
      }
      await p.waitForFunction(()=>document.querySelector('#season-play').textContent.includes('다시 보기'))
      console.log('automatic playback',Date.now()-start,'ms')
      await click('#season-close')
      await p.waitForSelector('#library')
      assert.deepEqual(await state(),before)
      await p.close()
      continue
    }
    await click('#season-play')
    const stamp=()=>p.locator('#season svg').textContent()
    const a=await stamp()
    await p.waitForTimeout(250)
    assert.equal(await stamp(),a)
    for(const [i,pos] of [[0,0],[1,550],[2,0],[4,500],[4,850],[5,320],[6,550],[7,0],[8,1000],[9,650],[10,0],[11,0]]){
      await p.selectOption('#season select',{index:i})
      await p.locator('#season input').evaluate((e,v)=>{e.value=v;e.dispatchEvent(new Event('input'))},String(pos))
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
      if(i===11)assert.match(await stamp(),/14시간 46분.*9시간 35분.*5시간 12분/)
      if(i===8)assert.match(await stamp(),/14시간 25분/)
      await shot(i+'-'+pos)
    }
    await click('#season-restart')
    await click('#season-next')
    const start=await stamp()
    await p.waitForFunction(s=>document.querySelector('#season svg').textContent!==s,start)
    await click('#season-prev')
    if(width<800)await click('#season-close')
    else await p.keyboard.press('Escape')
    await p.waitForSelector('#library')
    assert.deepEqual(await state(),before)
    await click('#season-start')
    await p.waitForSelector('#season svg text')
    await click('#season-close')
    if(width===1024){
      // Exercise cancellation and failure outside the lesson's orbit block.
      await p.goto(url+'1901-01-01T00:00:00.000')
      await p.waitForSelector('canvas[data-mode]')
      await click('[data-panel=library]')
      const remote=await state()
      const pose=()=>p.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance).pose)
      const original=await pose()
      await p.route('**/orbits/44.bin',route=>route.fulfill({status:503}),{times:1})
      await click('#season-start')
      await p.waitForFunction(()=>document.querySelector('#season-caption').textContent.includes('못했습니다'))
      await click('#season-close')
      assert.deepEqual(await state(),remote)
      await click('#season-start')
      await p.waitForSelector('#season svg text')
      await p.keyboard.press('k')
      await click('#season-close')
      await p.waitForFunction(()=>JSON.parse(document.querySelector('canvas').dataset.appearance).ms===Date.parse('1901-01-01T00:00:00Z'))
      assert.deepEqual(await pose(),original)
      assert.deepEqual(await state(),remote)
      console.log('503, retry, keyboard isolation and original orbit/pose PASS')
    }
    await p.close()
    console.log(browser.version(),width,height,'PASS')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close();await server.close()}
