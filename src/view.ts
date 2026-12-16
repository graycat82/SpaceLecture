import {
  CircleGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  Scene, ShaderMaterial, Vector3, WebGLRenderer,
} from 'three'
import { a, b, fixed, localAxes, relativeToObserver, type Site } from './observer'
import type { snapshot } from './ephemeris'

// Create an ellipsoid patch around the observer. Subtract its origin in doubles
// before conversion to float32. Close-up vertices retain millimetre detail.
function patch(site: Site, span: number) {
  const geometry = new PlaneGeometry(2, 2, 192, 96)
  const { position, normal } = geometry.attributes
  const origin = fixed(site)
  // Rotate a unit sphere so the centre vertex is the chosen geodetic site.
  const basis = localAxes(Math.atan2(origin.z / b, Math.hypot(origin.x, origin.y) / a), site.lon)
  const point = new Vector3()
  const radii = new Vector3(a, a, b)
  for (let i = 0; i < position.count; i++) {
    const lat = position.getY(i) * span / 2
    const lon = position.getX(i) * span
    point.copy(basis.up).multiplyScalar(Math.cos(lat) * Math.cos(lon))
      .addScaledVector(basis.east, Math.cos(lat) * Math.sin(lon))
      .addScaledVector(basis.north, Math.sin(lat))
    const up = point.clone().divide(radii).normalize()
    point.multiply(radii).sub(origin)
    position.setXYZ(i, point.x, point.y, point.z)
    normal.setXYZ(i, up.x, up.y, up.z)
  }
  return geometry
}

export function createView(canvas: HTMLCanvasElement, site: Site) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  const scene = new Scene()
  const camera = new PerspectiveCamera(42)
  const { up, north } = localAxes(site.lat, site.lon)
  camera.up.copy(north)
  camera.lookAt(up.clone().negate())
  const sun = new Vector3()
  const material = new ShaderMaterial({
    uniforms: { sun: { value: sun } },
    vertexShader: `
      varying vec3 n;
      varying vec3 eyeNormal;
      varying vec3 view;
      void main() {
        n = normal;
        eyeNormal = normalMatrix * normal;
        view = -(modelViewMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * vec4(-view,1.);
      }`,
    fragmentShader: `
      varying vec3 n;
      varying vec3 eyeNormal;
      varying vec3 view;
      uniform vec3 sun;
      void main() {
        vec3 u = normalize(n);
        vec2 angle = vec2(atan(u.y,u.x), asin(clamp(u.z,-1.,1.))) * 5.729578;
        vec2 width = max(fwidth(angle),vec2(0.000001));
        vec2 lines = abs(fract(angle + .5) - .5) / width;
        float grid = 1. - smoothstep(.15,1.,min(lines.x, lines.y));
        float rim = pow(1.-clamp(dot(normalize(eyeNormal),normalize(view)),0.,1.),3.);
        float day = max(0., dot(u,sun));
        gl_FragColor = vec4(vec3(.006,.025,.06) + vec3(.02,.16,.29)*day
          + vec3(.06,.27,.38)*grid*.55 + vec3(.12,.6,.9)*rim,1.);
        #include <colorspace_fragment>
      }`,
  })
  const ground = new Mesh(new PlaneGeometry(), material)
  // Two depth witnesses bracket the ellipsoid. Only the gold one should be visible.
  const marker = new Mesh(new CircleGeometry(1, 40), new MeshBasicMaterial({ color: 0xffca81 }))
  marker.quaternion.copy(camera.quaternion)
  const buried = new Mesh(marker.geometry, new MeshBasicMaterial({ color: 0xff0033 }))
  buried.quaternion.copy(camera.quaternion)
  scene.add(ground, marker, buried)
  let previousSpan = 0

  function render(frame: ReturnType<typeof snapshot>, height: number) {
    const { clientWidth: w, clientHeight: h } = canvas
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.near = height * 0.1
    camera.far = height * 5 + 3 * a
    camera.updateProjectionMatrix()
    // Quantised levels prevent geometry allocation on every frame.
    const span = Math.min(Math.PI, 2 ** Math.ceil(Math.log2(height * Math.max(2, camera.aspect) / a)))
    if (span !== previousSpan) {
      ground.geometry.dispose()
      ground.geometry = patch(site, span)
      previousSpan = span
    }
    ground.position.copy(up).multiplyScalar(-height)
    const offset = Math.max(0.00005, height * 0.0001)
    marker.position.copy(up).multiplyScalar(offset - height)
    buried.position.copy(up).multiplyScalar(-offset - height)
    marker.scale.setScalar(height * 0.006)
    buried.scale.setScalar(Math.min(height * 0.012, 0.1))
    sun.copy(relativeToObserver(frame.centers.Sun, frame.centers.Earth, frame.rotation.Earth, site)).normalize()
    renderer.render(scene, camera)
  }
  return { renderer, render }
}
