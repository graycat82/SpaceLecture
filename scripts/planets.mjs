import { chromium, firefox } from 'playwright'
import { preview } from 'vite'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server=await preview({preview:{host:'127.0.0.1',port:0}})
const channel=process.env.BROWSER||'chrome'
const dir='reports/phase5/'+channel
let browser
try{
  await mkdir(dir,{recursive:true})
  browser=channel==='firefox'?await firefox.launch():await chromium.launch({channel})
  const page=await browser.newPage({viewport:{width:1440,height:900}})
  const errors=[]
  page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)})
  page.on('console',m=>{if(m.type()==='error'){console.log(m.text()); errors.push(m.text())}})
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  const click=s=>page.locator(s).click()
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']')
  const shot=async name=>{
    await page.waitForTimeout(450)
    await page.screenshot({path:dir+'/'+name+'.png'})
    assert.deepEqual(errors,[])
  }
  async function open(body,utc='2025-01-01T00:00:00.000',angle=0){
    await page.goto(server.resolvedUrls.local[0]+'?body='+body+'&utc='+utc+'&angle='+angle)
    await wait('space')
  }
  // At zero angle the view is along the incident sunlight.
  for(const [name,date,angle] of [['north','2017-06-15',.45],['south','2032-05-12',-.45],
    ['edge','2025-05-06',0],['shadow','2017-06-15',1.1]]){
    await open('Saturn',date+'T12:00:00.000',angle)
    await shot(name)
    console.log(name)
  }
  // Fly through the plane at 1.7 equatorial radii near Saturn's equinox.
  await page.goto(server.resolvedUrls.local[0]+'?body=Saturn&range=1.7&angle=-0.06&utc=2025-05-06T12:00:00.000')
  await wait('space')
  await shot('ring-entry')
  await page.keyboard.down('Space')
  await page.waitForTimeout(550)
  await page.keyboard.up('Space')
  await shot('ring-exit')
  await page.keyboard.press('g')
  await wait('tracking')
  await shot('ring-return')
  await open('Jupiter','2025-01-01T05:00:00.000')
  await shot('io-shadow')
  await open('Moon','2022-11-08T10:59:09.000')
  await click('[data-panel=info]')
  const eclipse=await page.textContent('#info dl')
  assert.match(eclipse,/개기/)
  await click('#study')
  await page.waitForTimeout(1000)
  assert.equal(await page.textContent('#info dl'),eclipse)
  await shot('eclipse')
  const results={}
  await open('Earth')
  await click('[data-panel=search]')
  await shot('catalog')
  const ids=await page.locator('#results div:not(.satellite) [data-body]').evaluateAll(nodes=>nodes.map(n=>n.dataset.body))
  assert.equal(ids.length,11)
  if(!process.env.QUICK){
    for(const [index,id] of ids.entries()){
      const button=page.locator('[data-body='+id+']')
      const korean=await button.evaluate(b=>b.firstChild.textContent.split(' ')[0])
      await page.fill('input[type=search]',korean)
      assert.ok(await button.isVisible())
      await page.fill('input[type=search]',id.toLowerCase())
      await button.click()
      await wait('fly')
      await page.waitForSelector('canvas[data-mode=tracking][data-target='+id+']')
      await shot(id)
      await click('[data-panel=info]')
      const readings=await page.textContent('#info dl')
      const gas=['Jupiter','Saturn','Uranus','Neptune'].includes(id)
      if(gas)assert.doesNotMatch(await page.innerText('#info'),/착륙/)
      if(id==='Sun')assert.ok(await page.locator('#site').isHidden())
      await click('#study')
      await page.waitForTimeout(1100)
      assert.match(await page.textContent('#study'),/학습 ×/)
      assert.equal(await page.textContent('#info dl'),readings)
      results[id]=readings
      console.log(id,readings)
      if(gas){
        await click('#site button')
        assert.match(await page.textContent('#land'),/구름층/)
        await click('#land')
        await wait('surface')
        assert.match(await page.textContent('#numbers'),/50 km/)
        assert.match(await page.textContent('#study'),/실제 비율/)
        await shot(id+'-cloud')
        await click('#return')
        await wait('space')
      }
      await click('#study')
      await page.waitForTimeout(950)
      assert.equal(await page.textContent('#study'),'실제 비율')
      if(index<ids.length-1)await click('[data-panel=search]')
    }
  }
  assert.deepEqual(errors,[])
  await writeFile(dir+'/results.json',JSON.stringify({browser:browser.version(),results,errors},null,2))
}finally{
  await browser?.close()
  await server.close()
}
