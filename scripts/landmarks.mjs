// Aim from an independently constructed radial direction. Read the displayed
// map coordinates back after a real pointer event on the production canvas.
import {createServer,preview} from 'vite'
import {chromium} from 'playwright'
import {Matrix4,Quaternion,Vector3} from 'three'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import landmarks from '../tests/fixtures/landmarks.json' with {type:'json'}
import manifest from '../docs/atlas-checksums.json' with {type:'json'}

const dir='reports/phase12'
await mkdir(dir,{recursive:true})
const modules=await createServer({server:{middlewareMode:true,hmr:false}})
const {snapshot}=await modules.ssrLoadModule('/src/ephemeris.ts')
const {bodies,settings}=await modules.ssrLoadModule('/src/display.ts')
await modules.close()
const server=await preview({preview:{host:'127.0.0.1',port:0}})
const rad=Math.PI/180
function direction(lon,lat){
  return new Vector3(Math.cos(lon*rad)*Math.cos(lat*rad),Math.sin(lon*rad)*Math.cos(lat*rad),Math.sin(lat*rad))
}
// Encode pixel addresses in a synthetic 2:1 chart. Only Io's shader path
// returns raw texels; all mapped satellite paths share this same UV lookup.
function gpuSamples({shader,points}){
  const gl=document.createElement('canvas').getContext('webgl2',{antialias:false})
  const program=gl.createProgram()
  function compile(type,source){
    const code=gl.createShader(type)
    gl.shaderSource(code,'#version 300 es\nprecision highp float;\n'+source)
    gl.compileShader(code)
    if(!gl.getShaderParameter(code,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(code))
    gl.attachShader(program,code)
  }
  compile(gl.VERTEX_SHADER,'void main(){gl_Position=vec4(0,0,0,1);gl_PointSize=1.;}')
  compile(gl.FRAGMENT_SHADER,shader+`
    uniform vec3 p;
    uniform sampler2D atlas;
    out vec4 color;
    void main(){color=vec4(moonColor(501,p,atlas),1.);}`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.viewport(0,0,1,1)
  gl.disable(gl.DITHER)
  const w=2048,h=1024
  const data=new Uint8Array(w*h*4)
  for(let i=0;i<w*h;i++){
    data[4*i]=i
    data[4*i+1]=i>>8
    data[4*i+2]=i>>16
    data[4*i+3]=255
  }
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,data)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST)
  const p=gl.getUniformLocation(program,'p')
  return points.map(point=>{
    gl.uniform3fv(p,point)
    gl.drawArrays(gl.POINTS,0,1)
    const b=new Uint8Array(4)
    gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,b)
    if(gl.getError()||b[3]!==255)throw Error('UV readback')
    const i=b[0]+256*b[1]+65536*b[2]
    return [i%w+.5,Math.floor(i/w)+.5]
  })
}
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[],rows=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',e=>{if(e.type()==='error')errors.push(e.text())})
  await page.goto(server.resolvedUrls.local[0]+'?fixed')
  await page.waitForSelector('canvas[data-mode=space]')
  for(const [id,points] of Object.entries(landmarks)){
    const {width,height}=manifest.files[id]
    const shots=[...points]
    if(id==='Phobos'||id==='Miranda')shots.push(['west',-179.95,10],['east',179.95,10],['north',21,89.9],['south',-31,-89.9])
    for(const [name,lon,lat] of shots){
      // Pick the brightest of eight orbital phases to expose the landmark.
      const samples=Array.from({length:8},(_,i)=>{
        const f=snapshot(Math.round(Date.UTC(2025,0,1)+i*10800000*bodies[id].period))
        const ray=direction(lon,lat).applyMatrix3(f.rotation[id])
        const score=ray.dot(f.centers.Sun.clone().sub(f.centers[id]).normalize())
        return {f,ray,score}
      })
      const {f,ray}=samples.sort((a,b)=>b.score-a.score)[0]
      const rotation=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(ray,new Vector3(),new Vector3(0,0,1)))
      const pose={anchor:id,selected:id,offset:ray.multiplyScalar(4*bodies[id].radius).toArray(),rotation:rotation.toArray(),
        site:null,yaw:0,pitch:0,tracking:false,earthView:false,speed:1}
      const scene={v:1,ms:f.ms,pose,display:{...settings(false),air:false},fov:38,learning:false,fixed:true,
        clock:{zone:'UTC',rate:1,watch:'Sun',upper:true,horizon:'upper',solar:false}}
      // Repeat named targets with a known yaw and integer screen pixels.
      // Keep the centre run independent of pixel rounding at the poles.
      for(const yaw of points.some(p=>p[0]===name)?[0,.075]:[0]){
        pose.rotation=rotation.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0,1,0),yaw)).toArray()
        await page.evaluate(s=>{location.hash='scene='+encodeURIComponent(JSON.stringify(s))},scene)
        await page.waitForFunction(id=>document.querySelector('canvas').dataset.target===id&&
          document.querySelector('#land').hidden&&document.querySelector('#info').hidden,id)
        const screenX=640+Math.round(400*Math.tan(yaw)/Math.tan(19*rad))
        await page.mouse.click(screenX,400)
        await page.waitForSelector('#land')
        await page.click('[data-panel=info]')
        const label=await page.innerText('#info dl dd:last-child')
        const [a,b]=label.match(/-?[\d.]+/g).map(Number)
        const deg=direction(b,a).angleTo(direction(lon,lat))/rad
        const px=Math.hypot(((b-lon+540)%360-180)*width/360,(a-lat)*height/180)
        console.log(id,name,label,deg,px)
        if(yaw){
          assert.ok(deg<.15&&px<2)
          Object.assign(rows.at(-1),{screenX,offsetLon:b,offsetLat:a,offsetDeg:deg,offsetPx:px})
          continue
        }
        assert.ok(deg<.0001&&px<.001)
        rows.push({id,name,lon,lat,clickLon:b,clickLat:a,deg,px})
        await page.screenshot({path:dir+'/'+id+'-'+name+'.png'})
      }
    }
  }
  assert.equal(rows.length,48)
  const shader=await readFile('src/moon.glsl','utf8')
  const pixels=await page.evaluate(gpuSamples,{shader,points:rows.map(r=>direction(r.lon,r.lat).toArray())})
  for(const [i,row] of rows.entries()){
    const [x,y]=pixels[i]
    row.gpuPx=Math.hypot(x-2048*(row.lon/360+.5),y-1024*(row.lat/180+.5))
    assert.ok(row.gpuPx<.75,row.name+' '+row.gpuPx)
  }
  assert.deepEqual(errors,[])
  await writeFile(dir+'/clicks.json',JSON.stringify(rows,null,2))
  console.log('PASS',rows.length)
}finally{
  await browser?.close()
  await server.close()
}
