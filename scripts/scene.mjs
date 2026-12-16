import { chromium } from 'playwright'
import { preview } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const root = server.resolvedUrls.local[0]
const dir = 'reports/phase2'
let browser
try {
  await mkdir(dir, { recursive: true })
  browser = await chromium.launch({ channel: process.env.BROWSER || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors = []
  page.on('console', m => { if (m.type()==='error') { errors.push(m.text()); console.log(m.text()) } })
  page.on('pageerror', e => { errors.push(e.message); console.log(e.message) })
  page.on('response', r => { if (r.status()>=400) errors.push(r.url()) })
  const click = selector => page.locator(selector).click({timeout:3000})
  const key = k => page.keyboard.press(k)
  const tick = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const open = async (query='') => {
    await page.goto(root+query)
    await page.waitForSelector('main:visible',{timeout:15000})
    await tick()
  }
  const shot = name => page.screenshot({ path: dir+'/'+name+'.png' })
  const query = '?utc=2025-01-01T00:00:00.000&fixed'
  const references = [
    ['day','Earth',.35,4], ['night','Earth',Math.PI,4], ['back','Earth',2.55,4],
    ['half','Moon',Math.PI/2,4], ['full','Moon',0,4],
    ['near','Sun',0,3.38], ['far','Sun',0,23],
  ]
  await open()
  await shot('start')
  console.log('start',await page.evaluate(() => performance.getEntriesByType('resource')
    .reduce((total,entry)=>total+entry.transferSize,0)))
  for (const [name,body,angle,range] of references) {
    await open(query+'&body='+body+'&angle='+angle+'&range='+range)
    await key('h')
    await tick()
    const first = await shot(name)
    await tick()
    assert.deepEqual(Buffer.compare(first,await page.screenshot()),0,'unstable '+name)
    console.log(name,first.length)
  }
  await open(query)
  await click('[data-panel=search]')
  await page.fill('input[type=search]','moon')
  await key('Enter')
  await page.waitForSelector('canvas[data-target=Moon]')
  // The default lunar view follows Earth even after a large date change.
  await tick()
  assert.match(await page.locator('#numbers').textContent(), /1\.5%/)
  await page.fill('input[type=datetime-local]', '2025-01-14T09:00:00')
  await page.locator('input[type=datetime-local]').blur()
  await tick()
  assert.match(await page.locator('#numbers').textContent(), /99\.\d%|100\.0%/)
  await shot('moon-earth')
  await click('[data-panel=search]')
  await page.fill('input[type=search]','태양')
  await click('[data-body=Sun]')
  await page.waitForSelector('canvas[data-target=Sun]')
  await click('[data-panel=search]')
  await page.fill('input[type=search]','')
  await click('[data-body=Earth]')
  await page.waitForSelector('canvas[data-target=Earth]')
  await key('Tab')
  assert.ok(await page.locator('main.minimal').count())
  await key('Escape')
  await click('[data-panel=settings]')
  for (const id of ['names','clouds','axis','grid','figures','orbit','ecliptic','equator','galaxy']) await click('#toggle-'+id)
  await page.waitForLoadState('networkidle')
  await tick()
  await shot('guides')
  const states = () => page.locator('#switches input').evaluateAll(items => items.map(e => e.checked))
  const saved = await states()
  for(let i=0;i<3;i++){
    await key('h')
    await tick()
    assert.ok(await page.locator('main').isHidden())
    assert.ok(await page.evaluate(() => document.elementFromPoint(35,35).tagName==='CANVAS'))
    if(!i) await shot('hidden')
    await key('h')
    assert.deepEqual(await states(),saved)
  }
  await open(query)
  assert.deepEqual(await states(),saved)
  assert.ok(await page.locator('#name').isHidden())
  assert.ok(await page.locator('#numbers').isVisible())
  const before = await page.locator('#numbers').textContent()
  const time = await page.locator('input[type=datetime-local]').inputValue()
  await key('h')
  await key('Space')
  await page.keyboard.down('w')
  await page.waitForTimeout(1150)
  await page.keyboard.up('w')
  await key('Escape')
  assert.notEqual(await page.locator('#numbers').textContent(),before)
  assert.notEqual(await page.locator('input[type=datetime-local]').inputValue(),time)
  await page.evaluate(()=>localStorage.setItem('spacelecture.display.v1','{'))
  await open(query)
  const defaults = await states()
  assert.ok(defaults[0] && !defaults[3] && defaults[11])
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{ get(){throw new Error('denied')} }))
  await open(query+'&angle=.18&range=1.6')
  assert.deepEqual(await states(),defaults)
  await click('[data-panel=settings]')
  await click('#toggle-grid')
  await click('#toggle-grid')
  await key('Escape')
  const cdp = await page.context().newCDPSession(page)
  for (const [width,height] of [[1280,720],[1920,1080],[3840,2160]]) {
    for (const scale of [1,1.25]) {
      await cdp.send('Emulation.setDeviceMetricsOverride',{
        width:width/scale,height:height/scale,deviceScaleFactor:scale,mobile:false,
      })
      for (const id of ['search','settings','info']) {
        await click('[data-panel='+id+']')
        await tick()
        const issues = await page.evaluate(() => {
          const controls = [...document.querySelectorAll('header, section:not([hidden]), #clock, #selection')]
          const problems = []
          for (const [i,node] of controls.entries()) {
            const a = node.getBoundingClientRect()
            if(a.left<0 || a.top<0 || a.right>innerWidth+.5 || a.bottom>innerHeight+.5 ||
              node.scrollWidth>node.clientWidth+1) problems.push(node.id+' clipped')
            for(const other of controls.slice(i+1)){
              const b=other.getBoundingClientRect()
              if (a.left<b.right && a.right>b.left && a.top<b.bottom && a.bottom>b.top)
                problems.push(node.id+' overlaps '+other.id)
            }
          }
          return problems
        })
        if (id==='settings') await shot('layout-'+width+'-'+scale)
        assert.deepEqual(issues,[],width+' '+scale+' '+id+' '+issues.join(','))
        await key('Escape')
      }
    }
  }
  assert.deepEqual(errors,[])
  await writeFile(dir+'/results.json',JSON.stringify({ browser:browser.version(),query,references,errors },null,2))
  console.log('Scene checks passed')
} finally {
  await browser?.close()
  await server.close()
}
