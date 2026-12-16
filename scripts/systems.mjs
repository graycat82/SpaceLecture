import assert from 'node:assert/strict'
import {writeFile} from 'node:fs/promises'
import {checkSystems} from './systemBrowser.mjs'

await checkSystems(async({page,dir,read,shot,open,show})=>{
  // Repeat fixed views at 1080p. BENCH uses the full protocol.
  const full=!!process.env.BENCH,report={}
  for(const [body,region,count] of [['Earth','planets',9],['Earth','inner',4],['Earth','outer',5],
    ['Earth','moons',1],['Jupiter','moons',4],['Saturn','moons',7],['Neptune','moons',3]]){
    if(process.env.REGION && region!==process.env.REGION)continue
    await open(body)
    await show(region)
    const name=region+'-'+body
    await shot(name)
    const {tracks}=await read()
    assert.equal(tracks.ids.length,count)
    const runs=[]
    report[name]={tracks,runs}
    await page.waitForTimeout(full?10000:1500)
    for(let i=0;i<3;i++){
      const run=await page.evaluate(ms=>new Promise(resolve=>{
        const frames=[]
        let start,last
        function frame(t){
          if(last!==undefined)frames.push(t-last)
          start??=t
          last=t
          if(t-start<ms)return requestAnimationFrame(frame)
          frames.sort((a,b)=>a-b)
          resolve({fps:frames.length*1000/(t-start),p50:frames[Math.floor(frames.length*.5)],
            p95:frames[Math.floor(frames.length*.95)],max:frames.at(-1),gpu:document.querySelector('canvas').dataset.resources})
        }
        requestAnimationFrame(frame)
      }),full?60000:3000)
      runs.push(run)
      await writeFile(dir+(full?'/bench.json':'/quick.json'),JSON.stringify(report,null,2))
      console.log(name,count,tracks.bytes,run.fps,run.p95)
    }
  }
})
