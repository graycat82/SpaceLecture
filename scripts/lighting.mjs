import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
import { chromium } from 'playwright'
import { preview } from 'vite'

// Run production GLSL directly on a single pixel, without colour management,
// exposure or antialiasing. RGB24 packing preserves tiny transit fractions.
function sample({shader,sets}){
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
    uniform int mode;
    out vec4 rgba;
    void main(){
      vec3 origin=vec3(51573.2448714,-14216.2915134,-25136.0210439)/60268.;
      vec3 light=normalize(vec3(1295565652.,-357126763.,676830373.));
      float t=ringTransmission(7,origin,light,vec3(0,0,1));
      float f=obscuration(vec3(0));
      float value=mode==0?f:(1.-f)*t;
      vec3 n=vec3(.96,0,.28);
      if(mode==2)value=ringBounce(n,n,n,vec3(0,0,1),vec3(1,0,0));
      if(mode==3)value=reflectedLight(vec3(0),vec3(0,0,1));
      float a=floor(value*8388608.+.5);
      rgba=vec4(mod(a,256.),mod(floor(a/256.),256.),floor(a/65536.),255.)/255.;
    }`)
  gl.linkProgram(program)
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  gl.viewport(0,0,1,1)
  gl.disable(gl.DITHER)
  const loc=name=>gl.getUniformLocation(program,name)
  const angle=.0047
  gl.uniform3f(loc('sourcePos'),0,0,1000)
  gl.uniform1f(loc('sourceSize'),1000*Math.sin(angle))
  gl.uniform3f(loc('bouncePos'),0,0,2)
  gl.uniform1f(loc('bouncePower'),.5)
  return sets.map(({discs})=>{
    gl.uniform1i(loc('count'),discs.length)
    const data=discs.flatMap(([x,y,r])=>{
      const d=Math.hypot(x,y),k=100*Math.sin(d*angle)/(d||1)
      return [k*x,k*y,100*Math.cos(d*angle),100*Math.sin(r*angle)]
    })
    if(data.length)gl.uniform4fv(loc('occluders[0]'),data)
    return [0,1,2,3].map(mode=>{
      gl.uniform1i(loc('mode'),mode)
      gl.drawArrays(gl.POINTS,0,1)
      const p=new Uint8Array(4)
      gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)
      if(gl.getError()||p[3]!==255)throw Error('GPU readback')
      return (p[0]+256*p[1]+65536*p[2])/8388608
    })
  })
}

const dir='reports/phase11'
await mkdir(dir,{recursive:true})
const sets=JSON.parse(await readFile('tests/fixtures/masks.json','utf8'))
sets.push({discs:[],area:0})
const shader=await readFile('src/shadow.glsl','utf8')+'\n'+await readFile('src/rings.glsl','utf8')
const server=await preview({preview:{host:'127.0.0.1',port:0}})
let browser
try{
  browser=await chromium.launch({channel:'chrome'})
  const page=await browser.newPage({viewport:{width:1280,height:800}})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  const results=await page.evaluate(sample,{shader,sets})
  console.log('GPU [mask, residual, ring bounce, body bounce]',results)
  for(const [i,[f,residual,ring,body]] of results.entries()){
    assert.ok(Math.abs(ring-.00952798769)<1e-6)
    assert.equal(body,.125)
    assert.ok(f>=0&&f<=1&&Math.abs(f-sets[i].area)<(i===0?1e-7:2e-5),'mask '+i)
    assert.ok(residual>=0&&residual<=1-f+1e-7)
    assert.ok(Math.abs(residual-(1-sets[i].area)*.10509390139)<2e-5,'ring '+i)
  }
  const open=async query=>{
    await page.goto(server.resolvedUrls.local[0]+'?'+query)
    await page.waitForSelector('canvas[data-mode=space]')
    await page.click('#zone')
    await page.click('[data-panel=info]')
  }
  await open('body=Earth&utc=2019-11-11T15:20:00.000')
  await page.waitForSelector('#info:has-text("수성 태양면 통과 · 0.002638%")')
  await page.screenshot({path:dir+'/transit.png'})
  let baseline
  for(const fixed of [false,true]){
    await open('body=Saturn&utc=2017-06-15T12:00:00.000'+(fixed?'&fixed':''))
    if(fixed)await page.click('#study')
    await page.fill('[name=lat]','-30')
    await page.fill('[name=lon]','-15.411')
    await page.click('#site button')
    await page.click('#land')
    await page.waitForSelector('canvas[data-mode=surface]')
    await page.click('[data-panel=timeline]')
    await page.waitForSelector('#readings dd')
    const readings=await page.innerText('#readings')
    console.log({fixed,readings})
    await page.screenshot({path:dir+'/surface-'+fixed+'.png'})
    assert.match(readings,/10\.51%/)
    assert.match(readings,/0\.7755 W/)
    if(fixed)assert.equal(readings,baseline)
    baseline=readings
  }
  assert.deepEqual(errors,[])
  console.log('PASS',browser.version())
}finally{
  await browser?.close()
  await server.close()
}
