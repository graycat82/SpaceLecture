import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const out='reports/phase14'
await mkdir(out,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:720}})
  const errors=[],samples=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const click=s=>page.click(s)
  const wait=mode=>page.waitForSelector('canvas[data-mode='+mode+']:not([aria-busy])')
  await page.goto(server.resolvedUrls.local[0]+'?metrics&body=Mars&utc=2025-01-01T00:00:00.000')
  await wait('space')
  // Keep one renderer alive across changes of destination and idle eviction.
  const sample=async label=>{
    const s=await page.evaluate(()=>{
      const {resources,appearance}=document.querySelector('canvas').dataset
      const {maps,coverage,pose}=JSON.parse(appearance)
      return {maps,coverage,id:pose.anchor,gpu:resources.split(',').map(Number)}
    })
    samples.push({label,...s})
    assert.deepEqual(errors,[])
    return s
  }
  const worlds=['Mars','Venus','Moon','Jupiter','Mercury']
  for(let i=0;i<20;i++){
    const id=worlds[i%5]
    if(i){
      await click('[data-panel=search]')
      await click('#results [data-body='+id+']')
      await wait('tracking')
    }
    await click('[data-panel=info]')
    await click('#site button')
    await click('#land')
    await wait('land')
    await wait('surface')
    const ground=await sample('surface')
    assert.equal(ground.id,id)
    assert.equal(ground.coverage,1)
    assert.ok(ground.maps.includes(id))
    await click('#return')
    await wait('return')
    await wait('space')
    const space=await sample('space')
    assert.equal(space.coverage,0)
    console.log(i+1,id,space.gpu,space.maps.join(','))
    await writeFile(out+'/cycles.json',JSON.stringify(samples))
  }
  // Compare repeated visits to the same view after the first warm-up round.
  for(const id of worlds){
    const group=samples.filter(s=>s.id===id && s.label==='space').slice(1)
    for(const s of group)assert.ok(s.gpu[0]<=group[0].gpu[0]+1 && s.gpu[1]<=group[0].gpu[1]+1)
    assert.ok(samples.some(s=>!s.maps.includes(id)),id+' never evicted')
  }
  console.log('PASS')
}finally{
  await browser?.close()
  await server.close()
}
