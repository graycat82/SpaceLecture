import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {AstroTime} from 'astronomy-engine'

const dir='reports/phase28/boundaries'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const browser=await chromium.launch({channel:'chrome'})
const results=[]
try{
  for(const edge of [1,36,71])for(const sign of [1,-1])for(const saveData of [false,true]){
    const page=await browser.newPage({viewport:{width:960,height:640}})
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(saveData=>Object.defineProperty(navigator,'connection',{value:{saveData}}),saveData)
    await page.route('**/orbits/*.bin',async route=>{
      requests.push(route.request().url().split('/').pop())
      if(requests.length>1)await new Promise(resolve=>setTimeout(resolve,250))
      await route.continue()
    })
    const boundary=AstroTime.FromTerrestrialTime(-36526+1024*edge).date.getTime()
    const utc=new Date(boundary-sign*120*86400000).toISOString().slice(0,-1)
    const target=sign===1?edge:edge-1
    await page.goto(server.resolvedUrls.local[0]+'?metrics&body=Io&utc='+utc)
    await page.waitForSelector('canvas[data-orbits]')
    const before=await page.evaluate(()=>{
      const canvas=document.querySelector('canvas')
      const initial=JSON.parse(canvas.dataset.orbits)
      window.bad=[]
      // Inspect every published frame, including frames held during a miss.
      window.running=true
      return initial
    })
    await page.evaluate(({boundary,target,sign})=>{
      const canvas=document.querySelector('canvas')
      requestAnimationFrame(function check(){
        const ms=JSON.parse(canvas.dataset.appearance).ms
        const {index}=JSON.parse(canvas.dataset.orbits)
        if((sign*(ms-boundary)>=0)!==(index===target))window.bad.push({ms,index})
        if(window.running)requestAnimationFrame(check)
      })
      if(sign<0)document.querySelector('#reverse').click()
      const rate=document.querySelector('#rate')
      rate.value='2629746'
      if(!rate.value)throw Error('missing monthly speed')
      rate.dispatchEvent(new Event('change'))
    },{boundary,target,sign})
    await page.waitForFunction(target=>JSON.parse(document.querySelector('canvas').dataset.orbits).index===target,target)
    const {after,bad}=await page.evaluate(()=>{
      window.running=false
      document.querySelector('#play').click()
      return {after:JSON.parse(document.querySelector('canvas').dataset.orbits),bad:window.bad}
    })
    const row={edge,sign,saveData,requests,bad,after,stall:after.waitMs-before.waitMs}
    results.push(row)
    console.log(row)
    await writeFile(dir+'/runs.json',JSON.stringify(results,null,2))
    assert.deepEqual(errors,[])
    assert.deepEqual(bad,[])
    assert.equal(requests.length,2)
    assert.equal(after.hits,saveData?0:1)
    assert.equal(after.bytes,before.bytes)
    await page.close()
  }
  console.log('PASS')
}catch(error){
  for(const context of browser.contexts())for(const page of context.pages())await page.screenshot({path:dir+'/failure.png'})
  throw error
}finally{await browser.close();await server.close()}
