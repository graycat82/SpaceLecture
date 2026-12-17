import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Float32BufferAttribute,
  Points, ShaderMaterial, Sprite, SpriteMaterial, SRGBColorSpace, Vector3,
  type PerspectiveCamera, type Scene, type Texture,
} from 'three'
import labels from './constellations.json'

const deg=Math.PI/180
export function direction(ra:number,dec:number){
  const r=Math.cos(dec*deg)
  return new Vector3(r*Math.cos(ra*deg),r*Math.sin(ra*deg),Math.sin(dec*deg))
}

export function equatorial(p:Vector3){
  return {ra:(360+Math.atan2(p.y,p.x)/deg)%360,dec:Math.atan2(p.z,Math.hypot(p.x,p.y))/deg}
}

export function coordinateText(p:Vector3){
  const {ra,dec}=equatorial(p)
  const minutes=Math.round(ra*4)%1440
  const two=(n:number)=>String(n).padStart(2,'0')
  return 'J2000　'+two(Math.floor(minutes/60))+'ʰ '+two(minutes%60)+'ᵐ　'+(dec<0?'−':'+')+Math.abs(dec).toFixed(2)+'°'
}

// Display palette interpolated in linear RGB from blue through white to amber.
// Missing B−V is neutral. Compress the magnitude range for an SDR screen.
export function tint(bv:number|null){
  const white=new Vector3(1,.96,.89)
  if(bv===null)return white
  if(bv<.35)return white.lerp(new Vector3(.42,.66,1),Math.min(1,(.35-bv)/.7))
  return white.lerp(new Vector3(1,.41,.16),Math.min(1,(bv-.35)/1.45))
}
export const intensity=(mag:number)=>10**(-.23*mag)
type Star=[number,number,number,number,number|null]

// Approximate visual adaptation, independent of the irradiance measurements.
// The atmosphere suppresses starlight during daylight, except in an eclipse.
export function skyGain(sunElevationSin:number,visibility:number,haze:number,moonlit:number,opaque:boolean){
  const t=Math.max(0,Math.min(1,(sunElevationSin+.26)/.29))
  const daylight=t*t*(3-2*t)*visibility
  return (1-haze*(opaque?1:daylight))*(1-.67*haze*moonlit)
}

// Use the same model-view rotation as the background. No orbital translation
// or separate sidereal rotation is added to the camera's local horizon.
export async function createStars(){
  const response=await fetch(import.meta.env.BASE_URL+'stars.json',{cache:'no-cache'})
  if(!response.ok)throw Error('항성 목록 로드 실패')
  const catalog:Star[]=await response.json()
  const positions:number[]=[],colors:number[]=[],levels:number[]=[]
  for(const [,ra,dec,mag,bv] of catalog){
    positions.push(...direction(ra,dec).multiplyScalar(80).toArray())
    colors.push(...tint(bv).toArray())
    levels.push(intensity(mag))
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('tint',new Float32BufferAttribute(colors,3))
  geometry.setAttribute('level',new Float32BufferAttribute(levels,1))
  const material=new ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,blending:AdditiveBlending,
    uniforms:{gain:{value:1},pixelRatio:{value:1},sunDir:{value:new Vector3()},vivid:{value:false}},
    vertexShader:`
      attribute float level;
      attribute vec3 tint;
      uniform float gain,pixelRatio;
      uniform bool vivid;
      uniform vec3 sunDir;
      varying vec3 light;
      void main(){
        float glare=smoothstep(.94,1.,dot(normalize(position),sunDir));
        light=mix(vec3(1.),tint,vivid?1.:.68)*level*gain*(1.-.97*glare);
        gl_PointSize=(3.2+5.*sqrt(level))*pixelRatio;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 light;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float d=dot(p,p);
        float glow=exp(-d*21.)+.062*exp(-d*5.);
        gl_FragColor=vec4(1.-exp(-light*glow*2.7),1.);
        #include <colorspace_fragment>
      }`,
  })
  const stars=new Points(geometry,material)
  stars.renderOrder=-.8
  return stars
}

// Text is rendered before nearer bodies and terrain so even partial labels
// are occulted correctly. Only allocate glyph textures in the current view.
export function constellationLayer(scene:Scene){
  const entries=labels.map(({position,name})=>({
    name,point:direction(position[0],position[1]).multiplyScalar(70),sprite:null as Sprite|null,
  }))
  function label(text:string){
    const canvas=document.createElement('canvas')
    canvas.width=320
    canvas.height=56
    const ctx=canvas.getContext('2d')!
    ctx.font='500 26px system-ui'
    ctx.textAlign='center'
    ctx.fillStyle='#b6def7'
    ctx.shadowColor='#000'
    ctx.shadowBlur=6
    ctx.fillText(text,160,37)
    const map=new CanvasTexture(canvas)
    map.colorSpace=SRGBColorSpace
    const sprite=new Sprite(new SpriteMaterial({map,depthTest:false,depthWrite:false}))
    sprite.renderOrder=-.6
    scene.add(sprite)
    return sprite
  }
  let enabled=false
  return (camera:PerspectiveCamera,height:number,show:boolean)=>{
    if(!enabled&&!show)return
    enabled=show
    const occupied:Vector3[]=[]
    for(const item of entries){
      if(item.sprite)item.sprite.visible=false
      if(!show)continue
      const p=item.point.clone().project(camera)
      if(p.z>1||Math.abs(p.x)>.94||Math.abs(p.y)>.94)continue
      if(occupied.some(q=>Math.abs(q.x-p.x)*height*camera.aspect<230 && Math.abs(q.y-p.y)*height<50))continue
      occupied.push(p)
      const sprite=item.sprite??=label(item.name)
      sprite.visible=true
      sprite.position.copy(item.point)
      const unit=-item.point.clone().applyMatrix4(camera.matrixWorldInverse).z*2*Math.tan(camera.fov*deg/2)/height
      sprite.scale.set(160*unit,28*unit,1)
    }
  }
}

// At most one resident galaxy map. Ignore obsolete decodes and fall back
// to 4K if the device limit or the high-resolution download prevents 8K.
export function galaxyLayer(canvas:HTMLCanvasElement,limit:number,
  load:(file:string,mask:boolean,signal:AbortSignal)=>Promise<Texture>,uniform:{value:Texture|null}){
  let request:AbortController|undefined, current:string|undefined
  let resident=''
  function release(texture:Texture|null){
    if(!texture)return
    texture.dispose()
    if(texture.image instanceof ImageBitmap)texture.image.close()
  }
  return (enabled:boolean,high:boolean,cap=limit)=>{
    const size=enabled?(cap<4096?'2k':high&&cap>=8192?'8k':'4k'):''
    if(size===current)return
    current=size
    request?.abort()
    if(!size){
      release(uniform.value)
      uniform.value=null
      resident=''
      canvas.dataset.galaxy='off'
      return
    }
    // Leave the previous sky visible until the replacement bitmap has decoded.
    canvas.dataset.galaxy='loading'
    const {signal}=request=new AbortController()
    async function prepare(resolution:string):Promise<void>{
      if(resident===resolution){
        canvas.dataset.galaxy=resident
        return
      }
      try{
        const texture=await load('milkyway-'+resolution+'.webp',false,signal)
        if(signal.aborted){release(texture);return}
        const start=performance.now(),previous=uniform.value
        uniform.value=texture
        const swap=performance.now()
        release(previous)
        if(canvas.dataset.upload)canvas.dataset.swap=JSON.stringify({publish:swap-start,release:performance.now()-swap})
        resident=resolution
        canvas.dataset.galaxy=resolution
      }catch{
        if(signal.aborted)return
        if(resolution==='8k')return prepare('4k')
        canvas.dataset.galaxy=resident||'error'
        canvas.dispatchEvent(new Event('maperror'))
      }
    }
    void prepare(size)
  }
}
