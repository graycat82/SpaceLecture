import assert from 'node:assert/strict'
import {mkdir,readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {preview} from 'vite'
import maps from '../src/atlases.json' with {type:'json'}

const dir='reports/phase12'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const base=server.resolvedUrls.local[0]
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const queue=Object.keys(maps)
  const completed=[]
  // Exercise the public search and flight controls even for synthetic moons.
  async function worker(){
    const page=await browser.newPage({viewport:{width:1120,height:760}})
    const errors=[],loaded=new Set()
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
    page.on('response',r=>{
      if(r.status()>=400)errors.push(r.url())
      if(r.ok())loaded.add(r.url())
    })
    const click=s=>page.click(s)
    const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])')
    while(queue.length){
      const id=queue.shift()
      console.log('start',id)
      loaded.clear()
      await page.goto(base+'?fixed&utc=2025-01-01T00:00:00.000')
      await wait('space')
      await click('#zone')
      await click('[data-panel=search]')
      await page.fill('input[type=search]',id)
      await click('[data-body='+id+']')
      await wait('fly')
      await wait('tracking')
      assert.equal(await page.getAttribute('canvas','data-target'),id)
      const {key,file}=maps[id]
      if(file)assert.ok(loaded.has(base+'maps/'+file),id)
      await page.keyboard.press('h')
      assert.ok(await page.isHidden('main'))
      await page.screenshot({path:dir+'/'+id+'.png'})
      await page.keyboard.press('h')
      await page.mouse.click(560,380)
      await page.waitForSelector('#land')
      await click('[data-panel=info]')
      const description=await page.innerText('#description')
      assert.ok(description.includes(id==='Moon'?'Solar System Scope':key||'추정'),description)
      if(id==='Nereid')assert.match(description,/자전축과 기준 경도는 추정/)
      assert.match(await page.innerText('#info dl'),/지도 위도/)
      await click('[data-panel=info]')
      await click('#land')
      await wait('surface')
      assert.equal(await page.getAttribute('canvas','data-target'),id)
      await page.fill('#instant','2035-07-02T04:00:00')
      await page.locator('#instant').blur()
      await page.waitForTimeout(500)
      await wait('surface')
      assert.match(await page.inputValue('#instant'),/^2035-07-02/)
      if(id==='Io'){
        await click('[data-panel=library]')
        const pending=page.waitForEvent('download')
        await click('#png')
        const download=await pending
        const bytes=await readFile(await download.path())
        for(const credit of ['jup1vss2','NASA/JPL-Caltech','USGS','CC BY 4.0'])assert.ok(bytes.includes(credit))
        await click('[data-panel=library]')
      }
      await click('#return')
      await wait('return')
      await wait('space')
      assert.deepEqual(errors,[])
      completed.push(id)
      console.log('PASS',id)
    }
    await page.close()
  }
  await Promise.all([worker(),worker(),worker()])
  assert.equal(new Set(completed).size,22)
  console.log('PASS 22',browser.version())
}finally{
  await browser?.close()
  await server.close()
}
