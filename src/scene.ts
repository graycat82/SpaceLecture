import { resource } from './resource'
import {
  BackSide, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  Line, LineBasicMaterial, MathUtils, Matrix4, Mesh, PerspectiveCamera, RedFormat,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, Vector3,
  WebGLRenderer,
} from 'three'
import { phenomena } from './phenomena'
import { budget, Resolution } from './quality'
import { skyMap } from './skyMap'
import { createStars, constellationLayer, galaxyLayer, coordinateText, skyGain } from './celestial'
import { decode } from 'tiff'
import type { snapshot } from './ephemeris'
import { orbitLines } from './orbitLines'
import { members } from './systems'
import moonCode from './moon.glsl?raw'
import { bodies, isSatellite, parentOf, type Settings, type SceneTarget as Target } from './display'
import { type Navigation, type DiscView, targets, surfacePoint, coordinates } from './navigation'
import { makeRing } from './rings'
import profile from './rings.glsl?raw'
import { localAxes } from './observer'
import { sightline } from './apparent'
import { apparentSun, flux } from './observation'
import { blockerCenter, candidates, maskAt } from './occultation'
import { reflections, ringLight } from './lighting'
import shadowCode from './shadow.glsl?raw'
import ground from './ground.frag?raw'
import surface from './surface.frag?raw'
import sky from './sky.frag?raw'

type Frame = ReturnType<typeof snapshot>
const pole = new Vector3(0, 0, 1)

// Decode to a bounded GPU size. Masks contain scalar data rather than sRGB colour.
async function load(file: string, mask = false, cap=4096,signal?:AbortSignal) {
  let texture: Texture
  const response = await resource('maps/'+file,signal)
  if (!response.ok) throw new Error(file)
  if (file.endsWith('.tif')) {
    // Deflate + horizontal prediction in the RGB ocean mask. Keep one channel.
    const [{ width, height, data }] = decode(await response.arrayBuffer())
    const red = new Uint8Array(width * height)
    for (let i=0; i<red.length; i++) red[i] = data[i*3]
    texture = new DataTexture(red, width, height, RedFormat)
    texture.flipY = true
    texture.generateMipmaps = true
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.needsUpdate = true
  } else {
    const blob=await response.blob()
    const full=await createImageBitmap(blob,{imageOrientation:'flipY'})
    const width=full.width
    const bitmap=width<=cap?full:await resize(blob,cap).finally(()=>full.close())
    texture = new Texture(bitmap)
    if(width>2048)texture.userData={blob,width}
    texture.flipY = false
    texture.needsUpdate = true
  }
  if (!mask) texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.anisotropy = 4
  return texture
}

function resize(blob:Blob,width:number){
  return createImageBitmap(blob,{imageOrientation:'flipY',resizeWidth:width,resizeQuality:'high'})
}

// Keep shared uniform references stable. A released or superseded decode cannot publish.
function fit(texture:Texture,cap:number){
  const state=texture.userData
  if(!state.blob)return
  const width=Math.min(state.width,cap)
  if(state.request===width)return
  state.request=width
  const job=state.job=Symbol()
  const previous=texture.image as ImageBitmap
  if(previous.width===width)return
  resize(state.blob,width).then(bitmap=>{
    if(state.job!==job){bitmap.close();return}
    texture.dispose()
    previous.close()
    texture.image=bitmap
    texture.needsUpdate=true
  }).catch(()=>{/* retain the working map until the next quality change */})
}

// Estimated mip-chain storage of loaded maps, excluding driver and framebuffer costs.
function mapBytes(maps:(Texture|null|undefined)[]){
  let bytes=0
  for(const map of new Set(maps)){
    if(!map)continue
    const image=map.image as {width:number,height:number}
    bytes+=map.mipmaps?.length?map.mipmaps.reduce((n,m)=>n+('data' in m?m.data.byteLength:0),0):
      Math.ceil(image.width*image.height*(map.format===RedFormat?1:4)*4/3)
  }
  return bytes
}

export async function createScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(38, 1, .01, 60000)
  camera.up.copy(pole)
  const memoryHint=(navigator as Navigator & {deviceMemory?:number}).deviceMemory
  const mobile=matchMedia('(pointer:coarse)').matches
  const connection=(navigator as Navigator & {connection?:{saveData:boolean;effectiveType?:string}}).connection
  const saveData=mobile&&(connection?.saveData||connection?.effectiveType?.includes('2g'))
  const quality=new Resolution(mobile)
  let saved:string|null=null
  try{saved=localStorage.getItem('spacelecture.quality')}catch{/* private mode */}
  quality.set(saved??(saveData?'low':'auto'))
  if(saveData||Number(memoryHint)<=4||!navigator.onLine)quality.constrain()
  // Auto starts at 75% on touch screens before any maps are decoded.
  let cap=budget(quality.sample(0,devicePixelRatio),renderer.capabilities.maxTextureSize,memoryHint).map
  const [day, night, cloudsMap, ocean, stars, photosphere] = await Promise.all([
    load(bodies.Earth.file,false,cap), load('2k_earth_nightmap.jpg'), load('4k_earth_clouds.webp', true,cap),
    load('2k_earth_specular_map.tif', true), createStars(), load(bodies.Sun.file,false,cap),
  ])
  const textures: Partial<Record<Target,Texture>> = {Earth:day,Sun:photosphere}
  // Shared shadow calculation, independent uniforms for each coordinate frame.
  const lighting=()=>({
    sourcePos:{value:new Vector3()}, occluders:{value:new Float32Array(30*4)},
    bouncePos:{value:new Vector3()}, bouncePower:{value:0}, count:{value:0},
    prime:{value:new Vector3()}, sourceSize:{value:0}, irradiance:{value:1},
  })
  const u = {
    planetAxis:{value:new Vector3()}, wind:{value:0}, gas:{value:false}, metersPerUnit:{value:1},
    ...lighting(), visibility:{value:1}, opaqueVisibility:{value:1},
    body: { value: 0 }, surface: { value: day }, nightMap: { value: night },
    cloudsMap: { value: cloudsMap }, oceanMap: { value: ocean },
    sky: { value: null as Texture|null }, patterns: { value: null as Texture | null },
    exposure: { value: 1.2 }, drift: { value: 0 }, radiusSin: { value: 0 },
    center: { value: new Vector3() }, light: { value: new Vector3() }, sunlight: { value: new Vector3() },
    solarDirection: { value: new Vector3() }, solarRadius: { value: 0 },
    airBlend: { value: 0 }, sunBloom: { value: 0 }, zenith: { value: new Vector3() },
    localLight: { value: new Vector3() },
    air: { value: true }, clouds: { value: true }, shadow: { value: true },
    equator: { value: false }, grid: { value: false }, ecliptic: { value: false },
    detail:{value:false}, solarPole:{value:new Vector3()}, solarPixels:{value:0},
    skyGain:{value:1}, vivid:{value:false}, coordinates:{value:false}, galaxy: { value: false }, figures: { value: false },
  }
  scene.add(stars)
  const drawEffects=phenomena(scene)
  const drawNames=constellationLayer(scene)
  const galaxy=galaxyLayer(canvas,renderer.capabilities.maxTextureSize,skyMap(renderer,canvas),u.sky)
  const readout=document.getElementById('equatorial')!
  const globe = new Mesh(new SphereGeometry(1, 192, 128), new ShaderMaterial({
    uniforms: u, fragmentShader: profile+shadowCode+moonCode+surface, vertexShader: `
      varying vec3 offsetEye;
      varying vec2 mapUV;
      varying vec3 normalEye;
      varying vec3 toEye;
      void main(){
        mapUV=uv;
        offsetEye=mat3(viewMatrix)*mat3(modelMatrix)*position/length(modelMatrix[0].xyz);
        normalEye=normalMatrix*normal;
        vec4 eye=modelViewMatrix*vec4(position,1.);
        toEye=-eye.xyz;
        gl_Position=projectionMatrix*eye;
      }`,
  }))
  // Render first at a moderate radius, independent of the distant orbital depth range.
  const background = new Mesh(new SphereGeometry(100, 48, 32), new ShaderMaterial({
    uniforms: u, side: BackSide, depthTest: false, depthWrite: false, fragmentShader: sky, vertexShader: `
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
  }))
  background.renderOrder = -1
  const axis = new Line(new BufferGeometry().setFromPoints([new Vector3(0,-1.31,0),new Vector3(0,1.31,0)]),
    new LineBasicMaterial({ color: 0x96e5ff }))
  const drawOrbits=orbitLines(scene)
  scene.add(background, axis)
  // Render far to near. Compress distance and radius together so angular size
  // survives the journey between the Sun and a metre-high surface observer.
  const models = targets.map(id => {
    const uniforms = { ...u, ...lighting(), viewLocal:{value:new Vector3()}, discSize:{value:0},
      body:{value:bodies[id].shader}, planetAxis:{value:new Vector3()}, wind:{value:0}, cloudsMap:{value:cloudsMap}, surface:{value:day},
      sunlight:{value:new Vector3()}, localLight:{value:new Vector3()} }
    const material = new ShaderMaterial({ uniforms, vertexShader:globe.material.vertexShader,
      fragmentShader:profile+shadowCode+moonCode+surface, depthTest:false, depthWrite:true })
    const mesh = new Mesh(globe.geometry,material)
    scene.add(mesh)
    const ringInputs=bodies[id].ring?lighting():undefined
    const ring=ringInputs&&makeRing(id,ringInputs)
    if(ring)scene.add(ring)
    return {id,mesh,uniforms,ring,ringInputs}
  })
  const local = { ...u, coverage:{value:0}, wave:{value:0}, layers:{value:new Vector3()}, inverse:{value:new Matrix4()}, origin:{value:new Vector3()},
    c:{value:0}, middle:{value:1}, polar:{value:1}, anchorMeters:{value:new Vector3()} }
  const terrain = new Mesh(background.geometry,new ShaderMaterial({
    uniforms:local,vertexShader:background.material.vertexShader,fragmentShader:profile+shadowCode+moonCode+ground,
    side:BackSide,depthTest:false,depthWrite:false,
  }))
  // Interleave transparent rings with their parent, behind nearer moons.
  for(const object of [terrain,axis,...models.map(m=>m.mesh)])object.material.transparent=true
  terrain.renderOrder=2*targets.length+3
  scene.add(terrain)
  let figures: Promise<Texture> | undefined

  type MapJob={controller:AbortController;result:Promise<void>;users:Set<AbortSignal>;resident:boolean}
  const pending=new Map<Target,MapJob>()
  const qualityNames={auto:'자동',low:'낮음',normal:'보통',high:'높음'}
  const note=document.querySelector('#quality-note')
  const small=new SphereGeometry(1,32,20)
  const medium=new SphereGeometry(1,80,48)
  const unused=new Map<Target,number>()
  function release(texture:Texture){
    texture.userData.job=undefined
    texture.dispose()
    if(texture.image instanceof ImageBitmap)texture.image.close()
  }
  const retryAt=new Map<Target,number>()
  let venusClouds:Texture|undefined
  // The active view and multiple commands can share one decode. Only abandon
  // an exclusive request. Late completions cannot replace a newer job.
  function prepare(id:Target,owner?:AbortSignal){
    unused.delete(id)
    if(!bodies[id].file){textures[id]=day;return}
    if(textures[id])return
    let job=pending.get(id)
    if(!job){
      const controller=new AbortController()
      const {signal}=controller
      const files=[bodies[id].file]
      if(id==='Venus')files.push('2k_venus_atmosphere.jpg')
      const result=Promise.allSettled(files.map(file=>load(file,false,cap,signal))).then(parts=>{
        const maps=parts.flatMap(p=>p.status==='fulfilled'?[p.value]:[])
        const failure=parts.find(p=>p.status==='rejected')
        if(signal.aborted||failure){
          maps.forEach(release)
          if(failure)throw failure.reason
          return
        }
        textures[id]=maps[0]
        if(maps[1])venusClouds=maps[1]
      }).finally(()=>{
        if(pending.get(id)===job)pending.delete(id)
      })
      job={controller,result,users:new Set(),resident:false}
      pending.set(id,job)
    }
    if(!owner)job.resident=true
    else if(!job.users.has(owner)){
      const task=job
      task.users.add(owner)
      owner.addEventListener('abort',()=>{
        task.users.delete(owner)
        if(!task.resident&&!task.users.size&&pending.get(id)===task){
          pending.delete(id)
          task.controller.abort()
        }
      },{once:true})
    }
    return job.result
  }

  // An eclipse is misleading if the Sun appears before the foreground disc.
  // Determine the required maps at the destination, before changing the live camera.
  function prepareView(frame:Frame,pose:ReturnType<Navigation['pose']>,watch:Target,signal:AbortSignal){
    const {anchor,selected,site}=pose
    const required=new Set<Target>([anchor,selected])
    if(site)required.add(watch)
    if(anchor!=='Sun'){
      const offset=site?surfacePoint(anchor,site).applyMatrix3(frame.rotation[anchor]):
        new Vector3(...pose.offset)
      const eye=offset.add(frame.centers[anchor])
      const sun=apparentSun(frame,anchor,eye).sub(eye)
      for(const id of maskAt(frame,anchor,eye,sun).blockers)required.add(id)
    }
    return Promise.all(Array.from(required,id=>prepare(id,signal)))
  }

  function requestMap(id:Target){
    prepare(id)?.catch(()=>{
      retryAt.set(id,performance.now()+10000)
      canvas.dispatchEvent(new Event('maperror'))
    })
  }

  // Publish only completed draws. A pending map must not replace the last pick projection.
  const unproject=new Matrix4()
  let presented:{frame:Frame;discs:DiscView[]}|undefined
  function pick(nav:Navigation,x:number,y:number){
    if(!presented)return
    const rect=canvas.getBoundingClientRect()
    const ray=new Vector3((x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height,.5)
      .applyMatrix4(unproject).normalize()
    return nav.pick(presented.frame,ray,presented.discs)
  }

  let blend=0,adaptedSky:number|undefined
  function draw(frame: Frame, nav: Navigation, settings: Settings, guides: boolean, dt: number, fixedExposure=false, field=38, learning=false, outputRatio?:number) {
    const w=canvas.clientWidth, h=canvas.clientHeight
    const ratio=Math.min(outputRatio??quality.sample(dt,devicePixelRatio),limit/w,limit/h)
    if (canvas.width!==Math.floor(w*ratio) || canvas.height!==Math.floor(h*ratio)) {
      renderer.setDrawingBufferSize(w,h,ratio)
      camera.aspect=w/h
      camera.updateProjectionMatrix()
    }
    const fov=nav.site?field:38
    const near=bodies[nav.anchor].radius<400?.001:.01
    if(camera.fov!==fov || camera.near!==near){
      camera.near=near
      camera.fov=fov
      camera.updateProjectionMatrix()
    }
    camera.quaternion.copy(nav.rotation)
    camera.updateMatrixWorld()
    const sun=frame.centers.Sun
    const eye=frame.centers[nav.anchor].clone().add(nav.offset)
    const solar=(nav.anchor==='Sun'?sun.clone():apparentSun(frame,nav.anchor,eye)).sub(eye)
    const mask=maskAt(frame,nav.anchor,eye,solar)
    const masks=mask.blockers
    u.visibility.value=u.opaqueVisibility.value=1-mask.fraction
    // Use the same geodetic normal and height on both sides of touchdown.
    const site=nav.site??(nav.flight?.site?coordinates(nav.anchor,
      nav.offset.clone().applyMatrix3(frame.rotation[nav.anchor].clone().transpose())):undefined)
    if(site && bodies[nav.anchor].ring){
      const inv=frame.rotation[nav.anchor].clone().transpose()
      u.visibility.value*=ringLight(nav.anchor,nav.offset.clone().applyMatrix3(inv),solar.clone().applyMatrix3(inv)).transmission
    }
    // Never render an unobscured photosphere while an occulting map is pending.
    for(const id of masks){
      if(textures[id])continue
      if(pending.has(id))prepare(id)
      else if(performance.now()>=(retryAt.get(id)??0))requestMap(id)
      return
    }
    // Bend visible discs towards the zenith near the terrestrial horizon.
    // Keep the actual shadow geometry and the clock independent of rendering.
    const up=new Vector3(0,0,1)
    if(site) {
      const {lat,lon}=site
      up.set(Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat))
        .applyMatrix3(frame.rotation[nav.anchor])
    }
    const sorted = models.map(model=>{
      const center=sightline(frame,nav.anchor,nav.offset,model.id,site,settings.air,eye)
      return {...model,center,range:center.length()/bodies[model.id].radius}
    }).sort((x,y)=>y.center.length()-x.center.length())
    // Physical distances never include the teaching scale. Ease back to
    // physical radii before touchdown or during an eclipse.
    const study=learning && !nav.site && !nav.flight && !nav.pin && u.visibility.value>=1
    blend+=((study?1:0)-blend)*(1-Math.exp(-dt*9))
    if(Math.abs(blend-Number(study))<.001)blend=Number(study)
    const nearest=site?sorted.find(x=>x.id===nav.anchor)!:sorted.reduce((x,y)=>x.range<y.range?x:y)
    const {id:target,center,range}=nearest
    const selected=sorted.find(item=>item.id===nav.selected)!
    u.center.value.copy(center).normalize()
    u.radiusSin.value=1/range
    u.body.value=nearest.uniforms.body.value
    u.surface.value=textures[target] ?? day
    u.light.value.copy(sun).sub(frame.centers[target]).normalize()

    u.solarPole.value.copy(pole).applyMatrix3(frame.rotation.Sun)
    u.solarRadius.value=bodies.Sun.radius/solar.length()
    // Halo and glare follow the displayed Sun, not the unbent light path.
    u.solarDirection.value.copy(sorted.find(m=>m.id==='Sun')!.center).normalize()
    if(site)u.zenith.value.copy(up)
    else u.zenith.value.copy(u.center.value).negate()
    const altitude=site?.height??(range-1)*bodies[target].radius
    u.airBlend.value=settings.air && !['Moon','Sun','Mercury','Pluto'].includes(target) && (!isSatellite(target)||target==='Titan')
      ? Math.exp(-Math.max(0,altitude)/(bodies[target].giant?180:target==='Venus'||target==='Titan'?60:17)) : 0
    // Share daylight glare across the sky and photosphere. Preserve the limb
    // near the horizon, in telescope views and as the solar disc is covered.
    u.sunBloom.value=site && target==='Earth' ? u.airBlend.value
      *MathUtils.smoothstep(up.dot(u.solarDirection.value),.01,.18)
      *MathUtils.smoothstep(fov,3,38)*u.visibility.value**2 : 0
    const phase=(1-selected.center.clone().normalize().dot(
      frame.centers.Sun.clone().sub(frame.centers[nav.selected]).normalize()))/2
    // Dark adaptation is slower than the response to returning sunlight.
    // Use the physical solar disc, independent of the learning scale.
    const eclipse=1-u.visibility.value
    const glare=Math.min(1,u.solarRadius.value*12)*u.visibility.value
    const goal=target==='Sun'?1:Math.min(1.64,1.64-.52*phase+.19*eclipse-.09*glare)
    const response=goal>u.exposure.value?2.4:4.6
    u.exposure.value=fixedExposure?1.25:goal+(u.exposure.value-goal)*Math.exp(-dt*response)
    const days=frame.ms/86400000
    u.drift.value=(days*.022)%1
    // Night adaptation depends on local solar altitude, eclipse and lunar phase.
    const moon=frame.centers.Moon.clone().sub(eye)
    const moonlit=site && nav.anchor==='Earth'
      ? Math.max(0,moon.normalize().dot(up))*(1-moon.dot(u.solarDirection.value))*.5 : 0
    const haze=site?u.airBlend.value:0
    const opaque=target==='Titan'||target==='Venus'
    const sky=skyGain(up.dot(u.solarDirection.value),u.visibility.value,haze,moonlit,opaque)
      *(target==='Sun'?.12:1-.58*glare)
    // Fixed captures must not depend on the preceding view or frame rate.
    if(fixedExposure || adaptedSky===undefined || opaque&&site)adaptedSky=sky
    else adaptedSky+=(sky-adaptedSky)*(1-Math.exp(-dt*(sky>adaptedSky?1.65:6)))
    const gain=adaptedSky
    u.skyGain.value=gain
    u.vivid.value=settings.vivid
    const profileBudget=budget(ratio,limit,memoryHint)
    cap=profileBudget.map
    for(const texture of Object.values(textures))fit(texture,cap)
    fit(cloudsMap,cap)
    const label=(quality.recovering?'임시 절약 · 선택 '+qualityNames[quality.mode]+' · ':'')+Math.round(ratio*100)+'% · 지도 최대 '+cap+'px · '+(profileBudget.low?'대기 간략 · 구름 그림자 및 효과 생략':'세부 효과 설정 적용')
    if(note&&note.textContent!==label)note.textContent=label
    u.detail.value=settings.detail && !profileBudget.low
    u.solarPixels.value=u.solarRadius.value*h*ratio/(2*Math.tan(fov*Math.PI/360))
    u.coordinates.value=guides&&settings.coordinates
    readout.hidden=!u.coordinates.value
    if(!readout.hidden){
      const text=coordinateText(camera.getWorldDirection(new Vector3()))
      if(readout.textContent!==text)readout.textContent=text
    }
    stars.visible=settings.stars&&gain>.001
    const star=stars.material.uniforms
    star.gain.value=gain*(settings.vivid?1.45:.85)
    star.sunDir.value.copy(u.solarDirection.value)
    star.vivid.value=settings.vivid
    star.pixelRatio.value=ratio
    drawNames(camera,h,guides&&settings.constellations)
    galaxy(settings.galaxy,settings.ultra,profileBudget.sky)
    u.galaxy.value=!!u.sky.value
    for (const key of ['air','clouds','shadow'] as const) u[key].value=settings[key]
    if(profileBudget.low)u.shadow.value=false
    for (const key of ['equator','grid','ecliptic','figures'] as const) u[key].value=guides && settings[key]
    if (u.figures.value && !figures) {
      figures=load('constellation_figures.jpg',true)
      figures.then(texture=>{u.patterns.value=texture}).catch(()=>{
        canvas.dispatchEvent(new Event('maperror'))
        window.setTimeout(()=>{figures=undefined},10000)
      })
    }

    // Rings and solid receivers share the same occultation data. A ring
    // extends the receiver cone but keeps the parent's equatorial unit.
    function shadowInputs(uniforms:ReturnType<typeof lighting>,id:Target,transform:Matrix4,extent:number){
      const unit=bodies[id].radius
      const source=id==='Sun'?sun:apparentSun(frame,id)
      const group=candidates(frame,id,frame.centers[id],source.clone().sub(frame.centers[id]),extent*unit)
      // All potential blockers fit WebGL2 even if every other body aligns.
      if(group.length>uniforms.occluders.value.length/4)throw Error('차폐 천체 버퍼 크기 초과')
      uniforms.sourcePos.value.copy(source).sub(frame.centers[id]).applyMatrix4(transform).divideScalar(unit)
      uniforms.sourceSize.value=bodies.Sun.radius/unit
      uniforms.count.value=group.length
      for(const [i,other] of group.entries()){
        blockerCenter(frame,id,other).clone().sub(frame.centers[id]).applyMatrix4(transform)
          .divideScalar(unit).toArray(uniforms.occluders.value,i*4)
        uniforms.occluders.value[4*i+3]=bodies[other].radius/unit
      }
    }

    const indirect=reflections(frame)
    function illuminate(uniforms:ReturnType<typeof lighting>,id:Target,transform:Matrix4){
      if(id==='Sun')return
      const unit=bodies[id].radius
      shadowInputs(uniforms,id,transform,1)
      const reflected=indirect.get(id)
      if(reflected)uniforms.bouncePos.value.copy(reflected.position).applyMatrix4(transform)
      if(id==='Saturn'||isSatellite(id))uniforms.prime.value.set(1,0,0).applyMatrix3(frame.rotation[id]).applyMatrix4(transform)
      const power=flux(frame.centers[id].distanceTo(frame.centers.Sun))/1361
      uniforms.irradiance.value=fixedExposure || bodies[id].shader<3 ? power : power**.055
      // Lift faint reflected detail in the interactive view only. Fixed exposure
      // preserves the physical ratio to sunlight for image comparisons.
      const gain=fixedExposure?1:id==='Moon'?256:id==='Earth'?512:uniforms.irradiance.value/power
      uniforms.bouncePower.value=(reflected?.power??0)*gain
    }
    const polarRatio=bodies[target].polar/bodies[target].radius
    const cameraLocal=center.clone().applyMatrix3(frame.rotation[target].clone().transpose())
    cameraLocal.y*=bodies[target].radius/bodies[target].middle
    cameraLocal.z/=polarRatio
    // Crossfade the analytic horizon over the mapped globe at 2–6% clearance.
    const blendNear=Math.max(0,Math.min(1,(1.06-cameraLocal.length()/bodies[target].radius)/.04))
    local.coverage.value=target==='Sun'?0:blendNear*blendNear*(3-2*blendNear)
    terrain.visible=local.coverage.value>0
    if (terrain.visible) {
      // Evaluate the small difference |eye|²-1 on CPU before float conversion.
      const inv=frame.rotation[target].clone().transpose()
      // Reduce UTC phases before float conversion. No incremental weather state.
      local.wave.value=(frame.ms%32000)/32000*Math.PI*2
      local.layers.value.set(days%3/3,days%7/7,days%13/13).multiplyScalar(2*Math.PI)
      local.inverse.value.setFromMatrix3(inv)
      illuminate(local,target,local.inverse.value)
      local.polar.value=bodies[target].radius/bodies[target].polar
      u.metersPerUnit.value=bodies[target].radius*1000
      u.gas.value=bodies[target].giant
      local.origin.value.copy(center).negate().applyMatrix3(inv).divideScalar(bodies[target].radius)
      local.anchorMeters.value.copy(local.origin.value).multiplyScalar(bodies[target].radius*1000)
      for (const key of ['x','y','z'] as const) local.anchorMeters.value[key]%=8192
      local.middle.value=bodies[target].radius/bodies[target].middle
      local.origin.value.y*=local.middle.value
      local.origin.value.z*=local.polar.value
      local.c.value=local.origin.value.lengthSq()-1
      u.localLight.value.copy(u.light.value).applyMatrix3(inv)
    }
    const focalPixels=canvas.height/(2*Math.tan(fov*Math.PI/360))
    const labels=[]
    const group=members(nav.group,nav.selected)
    const scoped=nav.group!=='one' && nav.pivot
    const inView=(id:Target)=>id===nav.selected || group.some(body=>body===id)
    const neighbours=scoped && blend>0?sorted.filter(item=>inView(item.id)):[]
    // A moon can be nearer to its parent in parent radii than the observer
    // is to the moon in moon radii. Check every large disc along the sightline.
    const foreground=sorted.filter(item=>item.range<35)
    // Keep the whole label clear of a foreground disc, including its edges.
    const labelMargin=2*Math.tan(fov*Math.PI/360)*70/h
    const discs:DiscView[]=[]
    let selectedScale=1
    for(const [index,{id,mesh,uniforms,ring,ringInputs,center:p,range:r}] of sorted.entries()){
      // Do not let enlarged discs swallow a neighbouring marker in an overview.
      let limitScale=scoped && !inView(id)?1:r*.38
      if(scoped && inView(id)){
        for(const other of neighbours){
          if(id!==other.id)limitScale=Math.min(limitScale,.4*r*p.angleTo(other.center))
        }
      }
      const scale=1+blend*Math.max(0,Math.min(limitScale,Math.max(1.14,r*.012))-1)
      if(id===nav.selected)selectedScale=scale
      const size=4*scale/r
      const screen=p.clone().setLength(4).project(camera)
      const visible=screen.z<1 && Math.abs(screen.x)<1.15 && Math.abs(screen.y)<1.15
      if(guides && settings.names && !terrain.visible && visible && r>35 &&
        (!scoped || inView(id)) &&
        !foreground.some(item=>p.lengthSq()>item.center.lengthSq() &&
          p.angleTo(item.center)<Math.asin(Math.min(1,1/item.range))+labelMargin)){
        labels.push({id,x:(1+screen.x)*w/2,y:(1-screen.y)*h/2,scale})
      }
      // Keep nearby discs and the active flight even if their centres are offscreen.
      const pixels=2*focalPixels*scale/r
      mesh.geometry=pixels<36?small:pixels<230?medium:globe.geometry
      const needed=id===nav.selected||id===nav.anchor||id===target||r<8||
        (visible&&pixels>=1)||id==='Sun'||masks.includes(id)
      const resident=textures[id]
      if(needed)unused.delete(id)
      else if(resident&&resident!==day){
        const age=(unused.get(id)??0)+dt
        unused.set(id,age)
        if(age>12){
          release(resident)
          delete textures[id]
          unused.delete(id)
          if(id==='Venus'&&venusClouds){
            release(venusClouds)
            venusClouds=undefined
            uniforms.cloudsMap.value=cloudsMap
          }
        }
      }
      // Offscreen targets load on demand, or earlier when selected for approach.
      if(needed&&pending.has(id))prepare(id)
      if (!textures[id] && !pending.has(id) && performance.now()>=(retryAt.get(id)??0)) {
        if(needed)
          requestMap(id)
      }
      mesh.visible=!(local.coverage.value===1 && id===target) && !!textures[id]
      // Near the surface the terrain shader replaces the globe but remains pickable.
      if(mesh.visible||terrain.visible&&id===target)
        discs.push({id,center:p,scale,pixels:Math.min(pixels,pixels/ratio)})
      mesh.renderOrder=index*2
      mesh.position.copy(p).setLength(4)
      mesh.scale.set(size,size*bodies[id].polar/bodies[id].radius,size*bodies[id].middle/bodies[id].radius)
      mesh.quaternion.setFromRotationMatrix(new Matrix4().setFromMatrix3(frame.rotation[id])
        .multiply(new Matrix4().makeRotationX(Math.PI/2)))
      uniforms.surface.value=textures[id] ?? day
      // Unloaded or fully replaced globes need no lighting work. Rings
      // can still be visible from the surface of their parent.
      if(mesh.visible||ring)illuminate(uniforms,id,camera.matrixWorldInverse)
      const light=sun.clone().sub(frame.centers[id]).normalize()
      uniforms.planetAxis.value.copy(pole).applyMatrix3(frame.rotation[id]).transformDirection(camera.matrixWorldInverse)
      if(id==='Venus' && venusClouds)uniforms.cloudsMap.value=venusClouds
      // Wrap phase in double precision before conversion to GL floats.
      uniforms.wind.value=id==='Venus'?(days*(.25-1/243))%1:(days/18)%1
      uniforms.discSize.value=pixels
      if(id==='Earth')uniforms.viewLocal.value.copy(p).negate().applyQuaternion(mesh.quaternion.clone().invert()).divideScalar(bodies[id].radius)
      if(ring && ringInputs){
        const inv=frame.rotation[id].clone().transpose()
        ring.visible=!!textures[id]
        ring.position.copy(mesh.position)
        ring.scale.setScalar(size)
        ring.quaternion.setFromRotationMatrix(new Matrix4().setFromMatrix3(frame.rotation[id]))
        const ru=ring.material.uniforms
        ru.eye.value.copy(p).negate().applyMatrix3(inv).divideScalar(bodies[id].radius*scale)
        ru.sun.value.copy(light).applyMatrix3(inv)
        shadowInputs(ringInputs,id,new Matrix4().setFromMatrix3(inv),bodies[id].ring)
        ru.detail.value=u.detail.value
        ru.vivid.value=settings.vivid
        ru.brightness.value=uniforms.irradiance.value*u.exposure.value
        ring.renderOrder=index*2+1
      }
      uniforms.sunlight.value.copy(light).transformDirection(camera.matrixWorldInverse)
      uniforms.localLight.value.copy(light).applyQuaternion(mesh.quaternion.clone().invert())
    }
    const discPixels=h*ratio/(2*Math.tan(fov*Math.PI/360)*selected.range)
    drawEffects(nav.selected,selected.mesh,selected.uniforms.localLight.value,discPixels,
      settings.effects&&!profileBudget.low&&!terrain.visible&&!nav.site&&!learning,dt)
    axis.visible=guides && settings.axis && !terrain.visible
    axis.position.copy(selected.mesh.position)
    axis.scale.copy(selected.mesh.scale)
    axis.quaternion.copy(selected.mesh.quaternion)
    axis.renderOrder=2*targets.length+2
    const tracks=drawOrbits(guides && settings.orbit && !terrain.visible?group:[],frame,nav,focalPixels)
    let marker: Vector3 | undefined
    if(nav.pin && guides) {
      const disc=discs.find(d=>d.id===nav.anchor)
      const p=surfacePoint(nav.anchor,{...nav.pin,height:0}).applyMatrix3(frame.rotation[nav.anchor])
      const normal=localAxes(nav.pin.lat,nav.pin.lon).up.applyMatrix3(frame.rotation[nav.anchor])
      if(disc){
        const relative=p.multiplyScalar(disc.scale).add(disc.center)
        if(relative.dot(normal)<0)marker=relative.setLength(4).project(camera)
      }
    }
    renderer.render(scene,camera)
    unproject.multiplyMatrices(camera.matrixWorld,camera.projectionMatrixInverse)
    presented={frame,discs}
    if(import.meta.env.PROD && diagnostics){
      const {memory,render}=renderer.info
      const mesh=selected.mesh
      canvas.dataset.appearance=JSON.stringify({
        mapBytes:mapBytes([...Object.values(textures),cloudsMap,night,ocean,venusClouds,u.sky.value,u.patterns.value]),
        cap,earthWidth:(day.image as ImageBitmap).width,cloudWidth:(cloudsMap.image as ImageBitmap).width,cloudShadow:u.shadow.value,
        fov,projection:selected.mesh.position.clone().project(camera).toArray(),scale:selectedScale,
        reflectors:indirect.sources,pairs:indirect.pairs,skyGain:gain,visibility:u.visibility.value,
        pin:nav.pin,ms:frame.ms,exposure:u.exposure.value,detail:u.detail.value,drift:u.drift.value,
        wind:selected.uniforms.wind.value,diameter:selected.uniforms.discSize.value,
        segments:mesh.geometry.parameters.widthSegments,
        ringSide:selected.ring?.material.uniforms.eye.value.z,
        shadows:selected.ring?.material.uniforms.count.value,
        spin:mesh.quaternion.toArray(),tracks,
        coverage:local.coverage.value,maps:Object.keys(textures),pose:nav.pose(),
      })
      canvas.dataset.resources=[memory.textures,memory.geometries,render.triangles,render.calls,ratio].join(',')
    }
    const localEye=nav.center(frame,nav.selected).negate().applyMatrix3(frame.rotation[nav.selected].clone().transpose())
    return {phase,labels,scale:selectedScale,height:coordinates(nav.selected,localEye).height,marker}
  }
  const gl=renderer.getContext()
  const limit=Math.min(renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    ...gl.getParameter(gl.MAX_VIEWPORT_DIMS))
  const diagnostics=new URLSearchParams(location.search).has('metrics')
  return { prepare, prepareView, pick, draw, limit, quality }
}
