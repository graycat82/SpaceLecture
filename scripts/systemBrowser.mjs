import {preview} from 'vite'
import {chromium} from 'playwright'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'

// Exercise only the production UI and its opt-in metrics.
export async function checkSystems(check){
  const dir='reports/phase15'
  await mkdir(dir,{recursive:true})
  const server=await preview({preview:{host:'127.0.0.1',port:0}})
  let browser
  try{
    browser=await chromium.launch({channel:'chrome'})
    const page=await browser.newPage({viewport:{width:1920,height:1080}})
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
    await page.addInitScript(()=>localStorage.setItem('spacelecture.quality','normal'))
    const click=s=>page.click(s)
    const key=k=>page.keyboard.press(k)
    const panel=id=>click('[data-panel='+id+']')
    const wait=m=>page.waitForSelector('canvas[data-mode='+m+']:not([aria-busy])')
    const read=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
    const shot=name=>page.screenshot({path:dir+'/'+name+'.png'})
    const base=server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000&body='
    const open=async id=>{
      await page.goto(base+id)
      await wait('space')
    }
    const show=async(group,plane='north')=>{
      await click('[data-panel=explore]')
      await page.selectOption('#plane',plane)
      await click('[data-region='+group+']')
      await wait('fly')
      await wait('space')
      const a=await read()
      assert.ok(a.pose.pivot && a.pose.group===group)
    }
    await check({page,dir,click,key,panel,wait,read,shot,open,show})
    assert.deepEqual(errors,[])
    console.log('PASS',browser.version())
  }finally{
    await browser?.close()
    await server.close()
  }
}
