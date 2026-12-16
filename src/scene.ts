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
  const textures = new Map<Target, Promise<Texture>>([['Earth', Promise.resolve(day)]])
  const u = {
    body: { value: 0 }, surface: { value: day }, nightMap: { value: night },
    cloudsMap: { value: cloudsMap }, oceanMap: { value: ocean },
    sky: { value: stars }, patterns: { value: null as Texture | null },
    exposure: { value: 1.2 }, drift: { value: 0 }, radiusSin: { value: 0 },
    center: { value: new Vector3() }, light: { value: new Vector3() }, sunlight: { value: new Vector3() },
    localLight: { value: new Vector3() },
    air: { value: true }, clouds: { value: true }, shadow: { value: true },
    equator: { value: false }, grid: { value: false }, ecliptic: { value: false },
    stars: { value: true }, galaxy: { value: false }, figures: { value: false },
  }
  const globe = new Mesh(new SphereGeometry(1, 192, 128), new ShaderMaterial({
    uniforms: u, fragmentShader: surface, vertexShader: `
      varying vec2 mapUV;
      varying vec3 normalEye;
      varying vec3 toEye;
      void main(){
        mapUV=uv;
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
  scene.add(globe, background, axis, orbit)
  let target: Target = 'Earth'
  let request = 0
  let longitude = 0, latitude = 0, distance = 4
  let trackEarth = false
  let orbitEpoch = -Infinity
  let figures: Promise<Texture> | undefined

  function viewpoint(frame: Frame, angle?: number, range = 4) {
    trackEarth = target === 'Moon' && angle === undefined
    const origin = frame.centers[target]
    const source = target === 'Sun' || (target === 'Moon' && angle === undefined) ? 'Earth' : 'Sun'
    const dir = frame.centers[source].clone().sub(origin).normalize()
    if (angle !== undefined) dir.applyAxisAngle(new Vector3().crossVectors(dir,pole).normalize(), angle)
    longitude = Math.atan2(dir.y, dir.x) + (angle === undefined && target === 'Earth' ? 1.26 : 0)
    latitude = angle === undefined && target === 'Earth' ? .24 : Math.asin(dir.z)
    distance = range
  }

  async function select(next: Target, frame: Frame) {
    const id = ++request
    if (!textures.has(next)) textures.set(next, load(bodies[next].file).catch(error => {
      textures.delete(next)
      throw error
    }))
    const map = await textures.get(next)!
    if (id !== request) return false
    target = next
    u.surface.value = map
    u.body.value = target === 'Earth' ? 0 : target === 'Moon' ? 1 : 2
    globe.scale.y = target === 'Earth' ? 0.99664718 : 1
    orbitEpoch = -Infinity
    viewpoint(frame)
    return true
  }

  function move(dx: number, dy: number, zoom = 0) {
    if (dx || dy) trackEarth = false
    longitude += dx
    latitude = Math.max(-1.56, Math.min(1.56, latitude + dy))
    distance = Math.max(1.35, Math.min(90, distance * Math.exp(zoom)))
  }

  function draw(frame: Frame, settings: Settings, guides: boolean, dt: number, fixedExposure = false) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    const ratio = Math.min(devicePixelRatio, 1.5)
    if (canvas.width !== Math.floor(w*ratio) || canvas.height !== Math.floor(h*ratio)) {
      renderer.setDrawingBufferSize(w, h, ratio)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    if (trackEarth) viewpoint(frame, undefined, distance)
    camera.position.set(Math.cos(longitude)*Math.cos(latitude), Math.sin(longitude)*Math.cos(latitude),
      Math.sin(latitude)).multiplyScalar(distance)
    camera.lookAt(0,0,0)
    camera.updateMatrixWorld()
    background.position.copy(camera.position)
    // SphereGeometry local axes are prime meridian, north, west.
    globe.quaternion.setFromRotationMatrix(new Matrix4().setFromMatrix3(frame.rotation[target]).multiply(
      new Matrix4().makeRotationX(Math.PI / 2)))
    axis.quaternion.copy(globe.quaternion)
    axis.visible = guides && settings.axis
    orbit.visible = guides && settings.orbit && target !== 'Sun'
    if (orbit.visible) {
      if (Math.abs(frame.ms - orbitEpoch) > 3600000) {
        orbit.geometry.dispose()
        orbit.geometry = new BufferGeometry().setFromPoints(orbitPoints(target, frame.ms))
        orbitEpoch = frame.ms
      }
      orbit.position.copy(frame.centers[target === 'Earth' ? 'Sun' : 'Earth'])
        .sub(frame.centers[target]).divideScalar(bodies[target].radius)
    }

    u.center.value.copy(camera.position).normalize().negate()
    u.radiusSin.value = 1/distance
    u.light.value.copy(frame.centers.Sun).sub(frame.centers[target]).normalize()
    u.sunlight.value.copy(u.light.value).transformDirection(camera.matrixWorldInverse)
    u.localLight.value.copy(u.light.value).applyQuaternion(globe.quaternion.clone().invert())
    const phase = (1 - u.center.value.dot(u.light.value)) / 2
    const goal = target === 'Sun' ? 1 : 1.64 - .52 * phase
    u.exposure.value = fixedExposure ? 1.25 : goal + (u.exposure.value-goal)*Math.exp(-dt*4)
    u.drift.value = (frame.ms / 86400000 * .022) % 1
    for (const key of ['air','clouds','shadow','stars','galaxy'] as const) u[key].value = settings[key]
    for (const key of ['equator','grid','ecliptic','figures'] as const) u[key].value = guides && settings[key]
    if (u.figures.value && !figures) {
      figures = load('constellation_figures.jpg', true)
      figures.then(texture => { u.patterns.value = texture }).catch(() => {
        canvas.dispatchEvent(new Event('maperror'))
      })
    }
    renderer.render(scene, camera)
    return { phase, height: (distance-1)*bodies[target].radius, target, distance }
  }
  return { select, move, draw, viewpoint }
}
