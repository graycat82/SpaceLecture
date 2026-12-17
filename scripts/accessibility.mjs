import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'

const before=!!process.env.BASELINE
const root='reports/phase26/'
const out=root+(before?'before':'after')
await mkdir(out,{recursive:true})
const server=await preview({build:{outDir:before?root+'base':process.env.VIEW_DIST||'dist'},preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const base=server.resolvedUrls.local[0]
const page=await browser.newPage({viewport:{width:1280,height:720}})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const wait=m=>page.waitForSelector('canvas[data-mode='+m+']:not([aria-busy])')
const shot=name=>page.screenshot({path:out+'/'+name+'.png'})
const press=k=>page.keyboard.press(k)
const focused=s=>page.evaluate(s=>document.activeElement.matches(s),s)

async function tab(s){
  for(let i=0;i<80;i++){
    if(await focused(s)){console.log(s,i);return}
    await press('Tab')
  }
  throw Error('unreachable '+s)
}
// Sample flat pixels just inside each control and compare the actual fill
// against its computed foreground and the straight top edge of its border.
async function contrast(name){
  for(const selector of ['[data-panel=search]','#play','#selection button[data-panel]']){
    const control=page.locator(selector)
    const png=await control.screenshot()
    const ratios=await control.evaluate(async (el,data)=>{
      const img=new Image()
      img.src='data:image/png;base64,'+data
      await img.decode()
      const c=document.createElement('canvas')
      c.width=img.width
      c.height=img.height
      const ctx=c.getContext('2d')
      ctx.drawImage(img,0,0)
      function light(rgb){
        const [r,g,b]=Array.from(rgb,x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
        return .05+.2126*r+.7152*g+.0722*b
      }
      const pixel=y=>light(ctx.getImageData(Math.floor(c.width/2),y,1,1).data)
      const fill=pixel(3)
      return [light(getComputedStyle(el).color.match(/\d+/g))/fill,Math.max(pixel(0),pixel(1))/fill]
    },png.toString('base64'))
    console.log(name,selector,ratios)
    assert.ok(ratios[0]>=4.5&&ratios[1]>=3)
  }
}
async function route(){
  await page.goto(base+'?metrics&utc=2025-01-01T00:00:00.000')
  await wait('space')
  console.log(browser.version(),await page.getAttribute('canvas','data-appearance'))
  await shot('earth')
  if(!before)assert.equal(await page.locator('#results img[src]').count(),0)
  if(!before)await contrast('space')
  await page.evaluate(()=>{window.keys=[];window.addEventListener('keydown',e=>keys.push(e.key))})
  await tab('[data-panel=search]')
  await press('Enter')
  await shot('list')
  if(!before){
    await page.waitForFunction(()=>document.querySelector('[data-body=Sun] img')?.naturalWidth===96)
    assert.ok(await page.locator('#results img:not([src])').count()>0)
  }
  await page.keyboard.type('Mars')
  await press('Enter')
  await wait('tracking')
  assert.equal(await page.getAttribute('canvas','data-target'),'Mars')
  await press('i')
  await press('Enter')
  await press('j')
  await wait('surface')
  await shot('surface')
  await press(before?'t':'p')
  await tab('#passage-prev')
  await press('Enter')
  await page.waitForSelector('#passage-start')
  console.log(await page.innerText('#passage-details'))
  assert.match(await page.innerText('#passage-details'),/일몰/)
  await tab('#passage-start')
  await press('Enter')
  await page.waitForSelector('#passage')
  await shot('sunset')
  if(!before)await contrast('sunset')
  await press('Escape')
  await press('r')
  await wait('return')
  await page.waitForSelector('canvas[data-mode=tracking],canvas[data-mode=space]')
  console.log(await page.evaluate(()=>[keys.length,keys]))
}
async function checks(){
  const click=s=>page.click(s)
  const panel=id=>click('[data-panel='+id+']')
  const ready=()=>page.waitForSelector('canvas[data-mode]:not([aria-busy])')
  const records=()=>page.evaluate(()=>['bookmarks','places'].map(k=>localStorage.getItem('spacelecture.'+k+'.v1')))
  await panel('library')
  await click('#save')
  const saved=await records()
  assert.ok(saved.every(Boolean))
  await panel('settings')
  const oldTime=await page.inputValue('#instant')
  await click('#home')
  await page.waitForSelector('canvas[data-mode=space][data-target=Earth]')
  assert.equal(await page.inputValue('#instant'),oldTime)
  await page.goto(base)
  await page.waitForSelector('#welcome:modal')
  await shot('welcome')
  await press('Tab')
  assert.ok(await focused('#welcome [value=skip]'))
  await press('Enter')
  await page.waitForFunction(()=>localStorage.getItem('spacelecture.intro.v1')==='seen')
  await page.reload()
  await ready()
  assert.ok(await page.isHidden('#welcome'))
  await panel('settings')
  await click('#help')
  await press('Escape')
  assert.ok(await focused('#help'))
  await click('#help')
  await press('Enter')
  await page.waitForSelector('#search input:focus')
  await press('Escape')
  assert.ok(await focused('[data-panel=search]'))
  await press('m')
  assert.ok(await page.isHidden('header'))
  await press('Tab')
  assert.ok(await focused('#restore-minimal'))
  await press('Enter')
  await press('h')
  assert.ok(await page.isHidden('main'))
  await press('Escape')
  console.log('guide, focus, hide PASS')
  await panel('search')
  const groups={
    Sun:'Sun Mercury Venus Earth Mars Jupiter Saturn Uranus Neptune Pluto',
    Earth:'Moon',Mars:'Phobos Deimos',Jupiter:'Io Europa Ganymede Callisto',
    Saturn:'Mimas Enceladus Tethys Dione Rhea Titan Iapetus',
    Uranus:'Miranda Ariel Umbriel Titania Oberon',Neptune:'Triton Nereid Proteus'
  }
  assert.equal(await page.locator('[data-body]').count(),32)
  for(const [parent,ids] of Object.entries(groups))for(const id of ids.split(' ')){
    await page.fill('#search input',id)
    const body=page.locator((id==='Sun'?'#results div:not([data-parent])':'[data-parent='+parent+']')+' [data-body='+id+']')
    assert.ok(await body.isVisible(),id)
    assert.match(await body.innerText(),new RegExp((parent!=='Sun'?'위성':id==='Pluto'?'왜행성':id==='Sun'?'항성':'행성')+'[\\s\\S]*km'))
  }
  await page.fill('#search input','no such planet')
  assert.ok(await page.isVisible('#empty-results'))
  await press('Enter')
  assert.ok(await page.isVisible('#search'))
  await page.fill('#search input','화성')
  await click('[aria-label="화성 관측 조건"]')
  assert.match(await page.innerText('#results details[open]'),/686.98일.*지표 착륙.*태양·포보스·데이모스/)
  await click('[aria-label="화성 즐겨찾기"]')
  await page.fill('#search input','')
  await page.selectOption('#collection','recent')
  assert.ok(await page.isVisible('[data-body=Mars]'))
  await panel('settings')
  await click('#toggle-names')
  await click('#settings summary')
  await click('#reset-display')
  assert.ok(await page.isChecked('#toggle-names'))
  assert.deepEqual(await records(),saved)
  await page.reload()
  await ready()
  await panel('search')
  await page.selectOption('#collection','favorites')
  assert.deepEqual(await page.locator('[data-body]:visible').evaluateAll(ns=>ns.map(n=>n.dataset.body)),['Mars'])
  assert.deepEqual(await records(),saved)
  console.log('32 bodies and saved records PASS')
  await page.goto(base+'?metrics&utc=2024-01-30T15:00:00.000')
  await wait('space')
  await panel('timeline')
  await page.selectOption('#unit','month')
  await click('#unit + button')
  assert.match(await page.inputValue('#instant'),/^2024-02-29T00:00/)
  await click('#undo-time')
  assert.match(await page.inputValue('#instant'),/^2024-01-31T00:00/)
  await press('Escape')
  for(const rate of ['3600','86400','2629746','1']){
    await page.selectOption('#rate',rate)
    await page.waitForFunction(r=>document.querySelector('#play-state').textContent==='재생 · 정방향 ×'+r,rate)
    await click('#play')
    await page.waitForFunction(()=>document.querySelector('#play-state').textContent.startsWith('정지'))
    const ms=JSON.parse(await page.getAttribute('canvas','data-appearance')).ms
    assert.equal(Date.parse(await page.inputValue('#instant')+'+09:00'),Math.floor(ms/1000)*1000)
  }
  await click('#reverse')
  await page.waitForSelector('#play-state:has-text("역방향")')
  await click('#play')
  console.log('clock PASS')
  for(const width of [1920,3840]){
    await page.setViewportSize({width,height:width*9/16})
    for(const id of ['timeline','settings','search','info','library','explore']){
      await panel(id)
      assert.ok(await page.locator('#'+id).evaluate(e=>e.scrollWidth<=e.clientWidth+1&&e.getBoundingClientRect().bottom<document.querySelector('#clock').getBoundingClientRect().top),id)
    }
    await shot('desktop-'+width)
    await press('Escape')
  }
  console.log('desktop PASS')
  await page.close()
  const phone=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true})
  await phone.goto(base)
  await phone.waitForSelector('#welcome:modal')
  const sizes=[[320,568],[360,740],[390,844],[768,1024],[1024,768],[844,390],[568,320]]
  for(const [width,height] of sizes){
    await phone.setViewportSize({width,height})
    const visible=await phone.evaluate(()=>{
      const box=document.querySelector('#welcome')
      return box.scrollWidth<=box.clientWidth+1&&[...box.querySelectorAll('button')].every(b=>{
        const r=b.getBoundingClientRect()
        return r.width>=44&&r.height>=44&&r.bottom<=innerHeight&&document.elementFromPoint(r.x+10,r.y+10)===b
      })
    })
    assert.ok(visible,'guide buttons '+width)
    await phone.screenshot({path:out+'/first-'+width+'.png'})
  }
  await phone.setViewportSize({width:320,height:568})
  await phone.tap('#welcome [value=search]')
  await phone.waitForSelector('#search input:focus')
  await phone.tap('#search .close')
  await phone.tap('[data-panel=settings]')
  await phone.tap('#compact-mode')
  await phone.tap('#restore-minimal')
  await phone.tap('#hide')
  assert.deepEqual(await phone.evaluate(()=>[...document.body.children].filter(e=>e.getClientRects().length).map(e=>e.tagName)),['CANVAS'])
  await phone.touchscreen.tap(160,284)
  assert.ok(await phone.isHidden('#land')&&await phone.isVisible('main'))
  console.log('first touch, restore without picking PASS')
  // Check after landing too. The extra solar time line changes the clock height.
  for(const stage of ['orbit','surface']){
    if(stage==='surface'){
      await phone.setViewportSize({width:390,height:844})
      await phone.touchscreen.tap(195,422)
      await phone.tap('#land')
      await phone.waitForSelector('canvas[data-mode=surface]')
    }
    for(const [width,height] of sizes){
      await phone.setViewportSize({width,height})
      await phone.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
      const issues=await phone.evaluate(()=>{
        const nodes=[...document.querySelectorAll('header button,#pilot button,#selection button,#clock button')]
          .filter(e=>e.getClientRects().length)
        const errors=[]
        for(const [i,e] of nodes.entries()){
          const r=e.getBoundingClientRect(),name=e.id||e.dataset.panel
          if(r.width<44||r.height<44||r.left<0||r.top<0||r.right>innerWidth||r.bottom>innerHeight)errors.push(name)
          for(const f of nodes.slice(i+1)){
            const b=f.getBoundingClientRect()
            if(r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top)errors.push([name,f.id||f.dataset.panel])
          }
        }
        return errors
      })
      await phone.screenshot({path:out+'/'+stage+width+'.png'})
      assert.deepEqual(issues,[],stage+' '+width)
    }
    console.log(stage,'7 touch sizes PASS')
  }
}
try{
  await route()
  if(!before)await checks()
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
  await server.close()
}
