import { orbits } from './orbits'
import { snapshot } from './ephemeris'
import { SimulationClock, wallTime } from './time'
import { createView } from './view'
import './style.css'

async function start() {
  const response = await fetch(import.meta.env.BASE_URL + 'site.json')
  if (!response.ok) throw new Error('기준점 자료 로드 실패')
  const { name, latitude, longitude } = await response.json()
  const site = { lat: latitude * Math.PI / 180, lon: longitude * Math.PI / 180, height: 0 }
  const { render, renderer } = createView(document.querySelector('canvas')!, site)
  document.querySelector('#site')!.textContent = name + ' · ' + latitude + '° N  ' + longitude + '° E'
  const time = document.querySelector('time')!
  const slider = document.querySelector('input')!
  const altitude = document.querySelector('output')!
  const list = document.querySelector('dl')!
  const labels = { Sun: '태양', Moon: '달', Jupiter: '목성', Io: '이오', Neptune: '해왕성' }
  const entries = Object.entries(labels).map(([key, label]) => {
    const term = document.createElement('dt')
    term.textContent = label
    const value = document.createElement('dd')
    list.append(term, value)
    return { key: key as keyof typeof labels, value }
  })

  await orbits.prepare(Date.now())
  const clock = new SimulationClock(Date.now(), performance.now())
  const eye = 0.0017
  const km = (value: number) => Math.round(value).toLocaleString('ko-KR')
  let lastSecond = -1
  let lastZoom = ''
  // One timestamp per frame, including the camera's distance scale.
  function draw(now: number) {
    const frame = snapshot(clock.at(now))
    const { centers } = frame
    const range = centers.Neptune.distanceTo(centers.Earth) / eye
    if (lastSecond === -1) slider.value = String(1000 * Math.log(18000 / eye) / Math.log(range))
    const height = eye * range ** (slider.valueAsNumber / 1000)
    render(frame, height)
    const second = Math.floor(frame.ms / 1000)
    if (second !== lastSecond || slider.value !== lastZoom) {
      time.textContent = wallTime(frame.ms, 'KST').slice(0, 19).replace('T', ' ') + ' KST'
      altitude.textContent = height < 1 ? (height * 1000).toFixed(1) + ' m' : km(height) + ' km'
      for (const { key, value } of entries) value.textContent = km(centers[key].distanceTo(centers.Earth))
      lastSecond = second
      lastZoom = slider.value
    }
    const info = renderer.info
    window.dispatchEvent(new CustomEvent('space-frame', { detail: {
      now, height, calls: info.render.calls, triangles: info.render.triangles,
      textures: info.memory.textures, geometries: info.memory.geometries,
    } }))
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
}

start().catch(error => {
  document.querySelector('main')!.textContent = '초기화 실패 · WebGL2 지원 및 기준점 자료를 확인하세요.'
  console.error(error)
})
