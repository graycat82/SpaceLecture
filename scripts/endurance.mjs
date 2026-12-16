import { preview } from 'vite'
import { chromium } from 'playwright'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const dir='reports/phase9'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  const errors=[],samples=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000')
  await page.waitForSelector('canvas[data-resources]')
  await page.selectOption('#rate','3600')
  const start=Date.now()
  async function sample(label){
    const data=await page.evaluate(()=>({
      time:document.querySelector('#instant').value,
      playing:document.querySelector('#play').getAttribute('aria-label')==='일시정지',
      gpu:document.querySelector('canvas').dataset.resources.split(',').map(Number),
    }))
    samples.push({label,elapsed:Date.now()-start,...data})
    await writeFile(dir+'/endurance.json',JSON.stringify({samples,errors},null,2))
    assert.ok(data.playing)
    assert.deepEqual(errors,[])
  }
  await sample('start')
  const destinations=['Mars','Jupiter','Saturn','Neptune','Venus']
  for(let i=0;i<20;i++){
    for(const id of [destinations[i%destinations.length],'Earth']){
      await page.click('[data-panel=search]')
      await page.click('#results [data-body='+id+']')
      await page.waitForSelector('canvas[data-mode=tracking][data-target='+id+']')
      await sample(id)
    }
    console.log('round trip',i+1,samples.at(-1))
  }
  while(Date.now()-start<1800000){
    await page.waitForTimeout(30000)
    await sample('cruise')
    console.log(samples.at(-1))
  }
  const tail=samples.slice(-10)
  assert.ok(tail.every(s=>s.gpu[0]<=tail[0].gpu[0]+2&&s.gpu[1]<=tail[0].gpu[1]+1))
  assert.ok(Date.parse(tail.at(-1).time+'Z')-Date.parse(samples[0].time+'Z')>=1799000*3600)
  console.log('PASS')
}finally{
  await browser?.close()
  await server.close()
}
