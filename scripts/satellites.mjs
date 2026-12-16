import { chromium, firefox } from 'playwright'
import { preview } from 'vite'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const channel=process.env.BROWSER||'chrome'
const dir='reports/phase6/'+channel
let browser
try{
  await mkdir(dir,{recursive:true})
  browser=channel==='firefox'?await firefox.launch():await chromium.launch({channel})
  const page=await browser.newPage({viewport:{width:1120,height:760}})
  const errors=[]
  page.on('pageerror',e=>{console.error(e);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  const click=s=>page.locator(s).click()
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])')
  const shot=async name=>{
    await page.waitForTimeout(350)
    await page.screenshot({path:dir+'/'+name+'.png'})
    assert.deepEqual(errors,[])
    console.log(name)
  }
  const open=async id=>{
    await page.goto(server.resolvedUrls.local[0]+'?body='+id+'&utc=2025-01-01T00:00:00.000')
    await wait('space')
    await click('#zone')
  }
  await open('Earth')
  console.log(browser.version(),await page.evaluate(()=>performance.getEntriesByType('resource').reduce((n,r)=>n+r.transferSize,0)))
  await click('[data-panel=search]')
  assert.equal(await page.locator('[data-body]').count(),32)
  await page.fill('input[type=search]','포보스')
  await click('[data-body=Phobos]')
  await wait('fly')
  await wait('tracking')
  for(const [id,count] of [['Phobos',2],['Mars',3],['Titan',2],['Saturn',8],['Mercury',1]]){
    if(id!=='Phobos')await open(id)
    await shot(id)
    await page.mouse.click(560,380)
    await click('#land')
    await wait('surface')
    await click('[data-panel=timeline]')
    assert.equal(await page.locator('#watch option').count(),count)
    assert.equal(await page.locator('#watch').isVisible(),count>1)
    if(count>1)await page.selectOption('#watch',{index:count-1})
    await page.fill('#instant','1900-01-02T00:00:00')
    await page.locator('#instant').blur()
    await page.waitForTimeout(350)
    await wait('surface')
    assert.match(await page.inputValue('#instant'),/^1900/)
    await shot(id+'-site')
    if(count>1)await click('#aim')
    else await click('[data-panel=timeline]')
    await page.keyboard.down('w')
    await page.waitForTimeout(400)
    await page.keyboard.up('w')
    await click('#return')
    await wait('return')
    await wait('space')
  }
  await open('Mars')
  await click('[data-panel=info]')
  await page.fill('[name=lat]','-17.15344')
  await page.fill('[name=lon]','158.05771')
  await click('#site button')
  await click('#land')
  await wait('surface')
  await click('[data-panel=timeline]')
  await page.selectOption('#watch','Phobos')
  await click('#transit')
  await page.waitForSelector('#search-status',{state:'hidden'})
  // The independent 0.25 s scan gives 04:29:42.988 UTC. Input displays whole seconds.
  assert.equal(await page.inputValue('#instant'),'2025-01-01T04:29:42')
  await page.fill('#instant','2025-01-01T04:30:00')
  await page.locator('#instant').blur()
  await shot('transit')
  for(const id of ['Moon','Deimos','Io','Europa','Ganymede','Callisto','Mimas','Enceladus','Tethys','Dione','Rhea','Iapetus','Miranda','Ariel','Umbriel','Titania','Oberon','Triton','Nereid','Proteus']){
    await open(id)
    await shot(id)
  }
  console.log('PASS')
}finally{
  await browser?.close()
  await server.close()
}
