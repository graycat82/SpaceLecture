import { preview } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'

const dir='reports/phase26/pointing'
await mkdir(dir,{recursive:true})
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  for(const [body,width,height,targets] of [
    ['Earth',390,844,['Sun','Moon']],['Mars',1280,720,['Sun','Phobos','Deimos']],
    ['Jupiter',844,390,['Sun','Io','Europa','Ganymede','Callisto']],['Mercury',320,568,['Sun']]
  ]){
    const mobile=width!==1280
    const page=await browser.newPage({viewport:{width,height},hasTouch:mobile,isMobile:mobile})
    const errors=[]
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
    const press=s=>mobile?page.tap(s):page.click(s)
    const read=()=>page.evaluate(()=>JSON.parse(document.querySelector('canvas').dataset.appearance))
    const shot=name=>page.screenshot({path:dir+'/'+body+'-'+name+'.png'})
    try{
      await page.goto(server.resolvedUrls.local[0]+'?metrics&utc=2025-01-01T00:00:00.000&body='+body)
      await page.waitForSelector('canvas[data-mode=space]')
      await press('[data-panel=info]')
      await page.fill('[name=lat]','35')
      await page.fill('[name=lon]','127')
      await press('#site button')
      await press('#land')
      await page.waitForSelector('canvas[data-mode=surface]')
      const initial=await read()
      assert.equal(await page.locator('#bearing-switch').getAttribute('aria-pressed'),'false')
      await press('#bearing-switch')
      await page.waitForSelector('[data-bearing=Sun]')
      assert.ok(await page.evaluate(()=>{
        const info=document.querySelector('#selection').getBoundingClientRect()
        const toggle=document.querySelector('#bearing-switch').getBoundingClientRect()
        return info.right<=toggle.left||info.top>=toggle.bottom
      }),'switch overlaps landing information')
      assert.deepEqual((await page.locator('[data-bearing]').evaluateAll(nodes=>nodes.map(n=>n.dataset.bearing))).sort(),[...targets].sort())
      await shot('on')
      for(const id of targets){
        await press('[data-bearing='+id+']')
        // A visible ring at the optical centre must correspond to the button just pressed.
        await page.waitForFunction(id=>{
          const ring=document.querySelector('[data-bearing='+id+']').previousElementSibling
          const r=ring.getBoundingClientRect()
          return !ring.hidden&&Math.hypot(r.x+r.width/2-innerWidth/2,r.y+r.height/2-innerHeight/2)<.1
        },id,{timeout:15000})
        const result=await read()
        assert.deepEqual(result.pose.site,initial.pose.site)
        assert.equal(result.pose.selected,initial.pose.selected)
        assert.equal(result.ms,initial.ms)
        assert.equal(result.pose.tracking,false)
        console.log(body,id,result.pose.yaw,result.pose.pitch)
        await shot(id)
      }
      await press('#bearing-switch')
      await page.waitForSelector('[data-bearing]',{state:'hidden'})
      await press('#return')
      await page.waitForSelector('#bearing-switch',{state:'hidden'})
      assert.deepEqual(errors,[])
    }catch(e){await shot('error');throw e}
    finally{await page.close()}
  }
  console.log('PASS',browser.version())
}finally{await browser?.close();await server.close()}
