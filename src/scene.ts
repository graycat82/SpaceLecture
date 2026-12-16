import {
  BackSide, BufferGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter,
  Line, LineBasicMaterial, Matrix4, Mesh, PerspectiveCamera, RedFormat,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, Vector3,
  WebGLRenderer,
} from 'three'
import { decode } from 'tiff'
import { AstroTime } from 'astronomy-engine'
import { positions, snapshot } from './ephemeris'
import { bodies, type Settings, type Target } from './display'
import { type Navigation, targets, surfacePoint } from './navigation'
import { a, b } from './observer'
import { apparentSun, companion, eclipse, flux, refraction } from './observation'
import shadowCode from './shadow.glsl?raw'
import ground from './ground.frag?raw'
import surface from './surface.frag?raw'
import sky from './sky.frag?raw'

type Frame = ReturnType<typeof snapshot>
const pole = new Vector3(0, 0, 1)
const root = import.meta.env.BASE_URL + 'maps/'

// Decode to a bounded GPU size. Masks contain scalar data rather than sRGB colour.
async function load(file: string, mask = false) {
  let texture: Texture
  const response = await fetch(root + file)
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
    const bitmap = await createImageBitmap(await response.blob(), {
      imageOrientation: 'flipY', ...(file.startsWith('2k') ? {} : { resizeWidth: 4096, resizeHeight: 2048 }),
    })
    texture = new Texture(bitmap)
    texture.flipY = false
    texture.needsUpdate = true
  }
  if (!mask) texture.colorSpace = SRGBColorSpace
  texture.wrapS = RepeatWrapping
  texture.anisotropy = 4
  return texture
}

// The trajectory is relative to the parent at each sample, in target radii.
function orbitPoints(target: Target, ms: number) {
  if (target === 'Sun') return []
  const parent = target === 'Moon' ? 'Earth' : 'Sun'
  const period = target === 'Moon' ? 27.32 : 365.26
  const points = []
  for (let i = -90; i <= 90; i++) {
    const state = positions(new AstroTime(new Date(ms + i * period * 86400000 / 180)))
    points.push(state[target].sub(state[parent]).divideScalar(bodies[target].radius))
  }
  return points
}

export async function createScene(canvas: HTMLCanvasElement) {
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(38, 1, .01, 60000)
  camera.up.copy(pole)
  const [day, night, cloudsMap, ocean, stars] = await Promise.all([
    load(bodies.Earth.file), load('2k_earth_nightmap.jpg'), load('8k_earth_clouds.jpg', true),
    load('2k_earth_specular_map.tif', true), load('starmap_4k.jpg'),
  ])
  const textures: Partial<Record<Target,Texture>> = {Earth:day}
  // Shared shadow calculation, independent uniforms for each coordinate frame.
  const lighting=()=>({
    sourcePos:{value:new Vector3()}, blockerPos:{value:new Vector3()},
    sourceSize:{value:0}, blockerSize:{value:0}, irradiance:{value:1},
  })
  const u = {
    ...lighting(), visibility:{value:1},
    body: { value: 0 }, surface: { value: day }, nightMap: { value: night },
    cloudsMap: { value: cloudsMap }, oceanMap: { value: ocean },
    sky: { value: stars }, patterns: { value: null as Texture | null },
    exposure: { value: 1.2 }, drift: { value: 0 }, radiusSin: { value: 0 },
    center: { value: new Vector3() }, light: { value: new Vector3() }, sunlight: { value: new Vector3() },
    solarDirection: { value: new Vector3() }, solarRadius: { value: 0 },
    airBlend: { value: 0 }, zenith: { value: new Vector3() },
    localLight: { value: new Vector3() },
    air: { value: true }, clouds: { value: true }, shadow: { value: true },
    equator: { value: false }, grid: { value: false }, ecliptic: { value: false },
    stars: { value: true }, galaxy: { value: false }, figures: { value: false },
  }
  const globe = new Mesh(new SphereGeometry(1, 192, 128), new ShaderMaterial({
    uniforms: u, fragmentShader: shadowCode+surface, vertexShader: `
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
  const orbit = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0x7f9bb3 }))
  scene.add(background, axis, orbit)
  // Render far to near. Compress distance and radius together so angular size
  // survives the journey between the Sun and a metre-high surface observer.
  const models = targets.map((id,index) => {
    const uniforms = { ...u, ...lighting(), body:{value:index}, surface:{value:day},
      sunlight:{value:new Vector3()}, localLight:{value:new Vector3()} }
    const material = new ShaderMaterial({ uniforms, vertexShader:globe.material.vertexShader,
      fragmentShader:shadowCode+surface, depthTest:false, depthWrite:true })
    const mesh = new Mesh(globe.geometry,material)
    scene.add(mesh)
    return {id,mesh,uniforms}
  })
  const local = { ...u, inverse:{value:new Matrix4()}, origin:{value:new Vector3()},
    c:{value:0}, polar:{value:1}, anchorMeters:{value:new Vector3()} }
  const terrain = new Mesh(background.geometry,new ShaderMaterial({
    uniforms:local,vertexShader:background.material.vertexShader,fragmentShader:shadowCode+ground,
    side:BackSide,depthTest:false,depthWrite:false,
  }))
  terrain.renderOrder=10
  scene.add(terrain)
  let figures: Promise<Texture> | undefined
  let orbitEpoch=-Infinity
  let orbitBody: Target | undefined

  const pending = new Map<Target,Promise<void>>()
  const failed=new Set<Target>()
  function prepare(id: Target) {
    if (!textures[id] && !pending.has(id)) {
      pending.set(id,load(bodies[id].file).then(texture=>{ textures[id]=texture })
        .finally(()=>pending.delete(id)))
    }
    return pending.get(id)
  }

  function ray(x: number,y: number) {
    const rect=canvas.getBoundingClientRect()
    return new Vector3((x-rect.left)*2/rect.width-1,1-(y-rect.top)*2/rect.height,.5)
      .unproject(camera).normalize()
  }

  function draw(frame: Frame, nav: Navigation, settings: Settings, guides: boolean, dt: number, fixedExposure=false, telescope=false) {
    const w=canvas.clientWidth, h=canvas.clientHeight
    const ratio=Math.min(devicePixelRatio,1.5)
    if (canvas.width!==Math.floor(w*ratio) || canvas.height!==Math.floor(h*ratio)) {
      renderer.setDrawingBufferSize(w,h,ratio)
      camera.aspect=w/h
      camera.updateProjectionMatrix()
    }
    const fov=telescope && nav.site?3:38
    if(camera.fov!==fov){
      camera.fov=fov
      camera.updateProjectionMatrix()
    }
    camera.quaternion.copy(nav.rotation)
    camera.updateMatrixWorld()
    const sun=apparentSun(frame)
    const eye=frame.centers[nav.anchor].clone().add(nav.offset)
    const solar=sun.clone().sub(eye)
    const moon=frame.centers.Moon.clone().sub(eye)
    u.visibility.value=nav.anchor==='Earth'?1-eclipse(solar,moon,bodies.Moon.radius).fraction:1
    // Bend visible discs towards the zenith near the terrestrial horizon.
    // Keep the actual shadow geometry and the clock independent of rendering.
    const up=new Vector3(0,0,1)
    if(nav.site) {
      const {lat,lon}=nav.site
      up.set(Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat))
        .applyMatrix3(frame.rotation[nav.anchor])
    }
    const sorted = models.map(model=>{
      const center=model.id==='Sun'?solar:nav.center(frame,model.id)
      if(nav.site && nav.anchor==='Earth' && settings.air && model.id!=='Earth'){
        const elevation=Math.asin(Math.max(-1,Math.min(1,up.dot(center)/center.length())))
        const bend=refraction(nav.site.height,elevation)
        center.applyAxisAngle(center.clone().cross(up).normalize(),bend)
      }
      return {...model,center,range:center.length()/bodies[model.id].radius}
    }).sort((x,y)=>y.center.length()-x.center.length())
    const nearest=sorted.reduce((x,y)=>x.range<y.range?x:y)
    const {id:target,center,range}=nearest
    const selected=sorted.find(item=>item.id===nav.selected)!
    u.center.value.copy(center).normalize()
    u.radiusSin.value=1/range
    u.body.value=nearest.uniforms.body.value
    u.surface.value=textures[target] ?? day
    u.light.value.copy(sun).sub(frame.centers[target]).normalize()

    u.solarRadius.value=bodies.Sun.radius/solar.length()
    u.solarDirection.value.copy(solar).normalize()
    if(nav.site)u.zenith.value.copy(up)
    else u.zenith.value.copy(u.center.value).negate()
    u.airBlend.value=target==='Earth' && settings.air ? Math.exp(-Math.max(0,nav.site?nav.site.height:(range-1)*a)/17) : 0
    const phase=(1-selected.center.clone().normalize().dot(
      frame.centers.Sun.clone().sub(frame.centers[nav.selected]).normalize()))/2
    const goal=target==='Sun'?1:1.64-.52*phase
    u.exposure.value=fixedExposure?1.25:goal+(u.exposure.value-goal)*Math.exp(-dt*4)
    u.drift.value=(frame.ms/86400000*.022)%1
    for (const key of ['air','clouds','shadow','stars','galaxy'] as const) u[key].value=settings[key]
    for (const key of ['equator','grid','ecliptic','figures'] as const) u[key].value=guides && settings[key]
    if (u.figures.value && !figures) {
      figures=load('constellation_figures.jpg',true)
      figures.then(texture=>{u.patterns.value=texture}).catch(()=>canvas.dispatchEvent(new Event('maperror')))
    }

    function illuminate(uniforms:ReturnType<typeof lighting>,id:Target,transform:Matrix4){
      if(id==='Sun')return
      const other=companion(id), unit=bodies[id].radius
      uniforms.sourcePos.value.copy(sun).sub(frame.centers[id]).applyMatrix4(transform).divideScalar(unit)
      uniforms.blockerPos.value.copy(frame.centers[other]).sub(frame.centers[id]).applyMatrix4(transform).divideScalar(unit)
      uniforms.sourceSize.value=bodies.Sun.radius/unit
      uniforms.blockerSize.value=bodies[other].radius/unit
      uniforms.irradiance.value=flux(uniforms.sourcePos.value.length()*unit)/1361
    }
    terrain.visible=range<1.045 && target!=='Sun'
    if (terrain.visible) {
      // Evaluate the small difference |eye|²-1 on CPU before float conversion.
      const inv=frame.rotation[target].clone().transpose()
      local.inverse.value.setFromMatrix3(inv)
      illuminate(local,target,local.inverse.value)
      local.polar.value=target==='Earth'?a/b:1
      local.origin.value.copy(center).negate().applyMatrix3(inv).divideScalar(bodies[target].radius)
      local.anchorMeters.value.copy(local.origin.value).multiplyScalar(bodies[target].radius*1000)
      for (const key of ['x','y','z'] as const) local.anchorMeters.value[key]%=1024
      local.origin.value.z*=local.polar.value
      local.c.value=local.origin.value.lengthSq()-1
      u.localLight.value.copy(u.light.value).applyMatrix3(inv)
    }
    for(const [index,{id,mesh,uniforms,center:p,range:r}] of sorted.entries()){
      const size=4/r
      // Offscreen targets load on demand, or earlier when selected for approach.
      if (!textures[id] && !pending.has(id) && !failed.has(id)) {
        // Project at the same compressed range as the mesh, within the far plane.
        const screen=p.clone().setLength(4).project(camera)
        if((nav.site && u.visibility.value<1) || (screen.z<1 && Math.abs(screen.x)<1.15 && Math.abs(screen.y)<1.15))
          prepare(id)?.catch(()=>{failed.add(id); canvas.dispatchEvent(new Event('maperror'))})
      }
      mesh.visible=!(terrain.visible && id===target) && !!textures[id]
      mesh.renderOrder=index
      mesh.position.copy(p).setLength(4)
      mesh.scale.set(size,id==='Earth'?size*b/a:size,size)
      mesh.quaternion.setFromRotationMatrix(new Matrix4().setFromMatrix3(frame.rotation[id])
        .multiply(new Matrix4().makeRotationX(Math.PI/2)))
      uniforms.surface.value=textures[id] ?? day
      illuminate(uniforms,id,camera.matrixWorldInverse)
      const light=sun.clone().sub(frame.centers[id]).normalize()
      uniforms.sunlight.value.copy(light).transformDirection(camera.matrixWorldInverse)
      uniforms.localLight.value.copy(light).applyQuaternion(mesh.quaternion.clone().invert())
    }
    axis.visible=guides && settings.axis && !terrain.visible
    axis.position.copy(selected.mesh.position)
    axis.scale.copy(selected.mesh.scale)
    axis.quaternion.copy(selected.mesh.quaternion)
    axis.renderOrder=5
    orbit.visible=guides && settings.orbit && nav.selected!=='Sun' && !terrain.visible
    if(orbit.visible) {
      const id=nav.selected
      if(orbitBody!==id || Math.abs(frame.ms-orbitEpoch)>3600000){
        orbit.geometry.dispose()
        orbit.geometry=new BufferGeometry().setFromPoints(orbitPoints(id,frame.ms))
        orbitEpoch=frame.ms
        orbitBody=id
      }
      orbit.position.copy(nav.center(frame,id==='Earth'?'Sun':'Earth')).multiplyScalar(4/selected.center.length())
      orbit.scale.setScalar(4/selected.range)
      orbit.renderOrder=4
    }
    let marker: Vector3 | undefined
    if(nav.pin && guides) {
      const p=surfacePoint(nav.anchor,nav.pin).applyMatrix3(frame.rotation[nav.anchor])
      const relative=p.clone().add(nav.center(frame,nav.anchor))
      if(relative.dot(p)<0) marker=relative.project(camera)
    }
    renderer.render(scene,camera)
    return {phase,height:selected.center.length()-bodies[nav.selected].radius,marker}
  }
  return { prepare, ray, draw }
}
