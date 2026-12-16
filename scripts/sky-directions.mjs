// Exercise the actual WebGL programs from a Vite test page. Read pixels
// immediately after drawing so the test needs no preserveDrawingBuffer.
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdir,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const server=await createServer({server:{host:'127.0.0.1',port:0}})
await server.listen()
const browser=await chromium.launch({channel:'chrome'})
const dir='reports/phase7'
try{
  await mkdir(dir,{recursive:true})
  const page=await browser.newPage({viewport:{width:960,height:640}})
  const errors=[]
  page.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());console.error(m.text())}})
  await page.goto(server.resolvedUrls.local[0]+'credits.html')
  const metrics=await page.evaluate(async()=>{
    const [{createScene},{snapshot},{orbits},{Navigation},{settings},{direction}]=await Promise.all(
      ['scene','ephemeris','orbits','navigation','display','celestial'].map(id=>import('./src/'+id+'.ts')))
    const canvas=document.createElement('canvas')
    const output=document.createElement('output')
    output.id='equatorial'
    document.body.replaceChildren(canvas,output)
    document.body.style='margin:0;padding:0;max-width:none'
    canvas.style='width:960px;height:640px'
    const ms=Date.UTC(2025,2,20)
    await orbits.prepare(ms)
    const scene=await createScene(canvas)
    const f=snapshot(ms)
    const nav=new Navigation(f,'Earth')
    const opts=settings()
    const gl=canvas.getContext('webgl2')
    const w=960,h=640
    const draw=()=>scene.draw(f,nav,opts,true,1/60,true)
    function pixels(){
      draw()
      const data=new Uint8Array(w*h*4)
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,data)
      return data
    }
    const forward=direction(0,-90)
    function aim(ra,dec){
      const v=direction(ra,dec)
      nav.offset.copy(v).multiplyScalar(1e5)
      nav.rotation.setFromUnitVectors(forward,v)
    }
    const result={}
    for(const [name,ra,dec] of [['Polaris',37.95454,89.26411],['Sirius',101.28716,-16.71612]]){
      aim(ra,dec)
      const first=pixels()
      nav.offset.multiplyScalar(2)
      const second=pixels()
      opts.stars=false
      const blank=pixels()
      opts.stars=true
      let peak=0,delta=0
      for(let y=316;y<324;y++)for(let x=476;x<484;x++){
        const i=(y*w+x)*4+1
        peak=Math.max(peak,first[i]-blank[i])
        delta=Math.max(delta,Math.abs(first[i]-second[i]))
      }
      result[name]={peak,delta}
    }

    // Independently project sightlines into the decoded top-down image.
    // Compare the rendered field to the right solution and both mirror images.
    opts.stars=false
    opts.galaxy=true
    draw()
    while(canvas.dataset.galaxy==='loading')await new Promise(requestAnimationFrame)
    const map=new Image()
    map.src='maps/milkyway-4k.webp'
    await map.decode()
    const ctx=new OffscreenCanvas(map.width,map.height).getContext('2d')
    ctx.drawImage(map,0,0)
    const source=ctx.getImageData(0,0,map.width,map.height).data
    const scale=2*Math.tan(19*Math.PI/180)/h
    const linear=x=>x<.04045?x/12.92:((x+.055)/1.055)**2.4
    const srgb=x=>x<.0031308?12.92*x:1.055*x**(1/2.4)-.055
    for(const [name,ra,dec] of [['centre',266.405,-28.936],['seam',180,-63],['north',30,60],['zero',0,-45]]){
      aim(ra,dec)
      const frame=pixels()
      const sums=[0,0,0]
      let count=0
      for(let y=8;y<h;y+=6)for(let x=8;x<w;x+=6){
        const v=forward.clone().set((x+.5-w/2)*scale,(y+.5-h/2)*scale,-1)
          .applyQuaternion(nav.rotation).normalize()
        const u=.5-Math.atan2(v.y,v.x)/(2*Math.PI)
        const t=.5-Math.asin(v.z)/Math.PI
        const actual=frame[(y*w+x)*4+1]
        for(const [k,[s,r]] of [[u,t],[1-u,t],[u,1-t]].entries()){
          const ix=Math.floor(s*map.width)%map.width
          const iy=Math.min(map.height-1,Math.floor(r*map.height))
          const value=linear(source[4*(iy*map.width+ix)+1]/255)
          const expected=255*srgb(1-Math.exp(-1.25*(.0014+.135*value)))
          sums[k]+=Math.abs(expected-actual)
        }
        count++
      }
      result[name]=sums.map(v=>v/count)
    }
    return result
  })
  console.log(metrics)
  await writeFile(dir+'/orientation.json',JSON.stringify(metrics,null,2))
  assert.deepEqual(errors,[])
  for(const name of ['Polaris','Sirius']){
    assert.ok(metrics[name].peak>35)
    assert.equal(metrics[name].delta,0)
  }
  for(const name of ['centre','seam','north','zero']){
    const [error,raFlip,decFlip]=metrics[name]
    assert.ok(error<4 && error<raFlip && error<decFlip,name)
  }
}finally{
  await browser.close()
  await server.close()
}
