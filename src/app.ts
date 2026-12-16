import { snapshot } from './ephemeris'
import { bodies, keys, options, persist, settings, type Target } from './display'
import { createScene } from './scene'
import { END, START, SimulationClock, utcTime, wallTime } from './time'
import './app.css'

const icons = {
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6',
  minimal: 'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5',
  eye: 'M2 12Q12 -3 22 12Q12 27 2 12M3 3l18 18',
  settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  pause: 'M8 5v14M16 5v14', play: 'M7 4l12 8-12 8Z',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.2',
  center: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M2 12h5m10 0h5M12 2v5m0 10v5',
}
const el = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const canvas = el<HTMLCanvasElement>('canvas')
const ui = el('main')
const loading = el('#loading')
const values = settings()
let timer = 0
function notify(message: string) {
  el('#hint').textContent = message
  clearTimeout(timer)
  timer = window.setTimeout(() => { el('#hint').textContent = '' }, 4200)
}

function panel(id = '') {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id
  for (const button of document.querySelectorAll<HTMLElement>('[data-panel]'))
    button.setAttribute('aria-expanded', String(button.dataset.panel === id))
  if (id === 'search') el('input[type=search]').focus()
}

function toggleMode(hide: boolean) {
  panel()
  if (hide) ui.hidden = !ui.hidden
  else ui.classList.toggle('minimal')
  canvas.focus()
}

async function start() {
  const scene = await createScene(canvas)
  const clockInput = el<HTMLInputElement>('input[type=datetime-local]')
  const rate = el<HTMLSelectElement>('select')
  const searchInput = el<HTMLInputElement>('input[type=search]')
  const params = new URLSearchParams(location.search)
  const initial = params.has('utc') ? utcTime(params.get('utc')!, 'UTC') : Date.now()
  let paused = params.has('utc')
  let clock = new SimulationClock(initial, performance.now(), paused ? 0 : 1)
  let frame = snapshot(initial)
  let target: Target = 'Earth'
  let revision = 0
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-icon]')) {
    const path = icons[button.dataset.icon as keyof typeof icons]
    button.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>')
    const id = button.dataset.panel
    if (id) button.onclick = () => panel(el('#'+id).hidden ? id : '')
  }
  el('#hide').onclick = () => toggleMode(true)
  el('#minimal').onclick = () => toggleMode(false)
  el('#center').onclick = () => { scene.viewpoint(frame); panel() }
  canvas.addEventListener('maperror', () => notify('별자리 지도를 불러오지 못했습니다.'))
  for (const key of keys) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.id = 'toggle-'+key
    input.checked = values[key]
    input.onchange = () => {
      values[key] = input.checked
      persist(values)
    }
    label.append(input, options[key])
    el('#switches').append(label)
  }

  async function select(next: Target) {
    const current = ++revision
    panel()
    canvas.focus()
    try {
      if (!await scene.select(next, frame)) return
      target = next
      const body = bodies[target]
      el('h1').textContent = body.name
      el('small').textContent = target.toUpperCase()
      el('#info h2').textContent = body.name + ' · ' + target
      el('#description').textContent = {
        Earth: '구름과 대기는 시각적 근사입니다. 실제 기상 상태와 다를 수 있습니다.',
        Moon: '기본 시점은 지구 방향입니다. 위상은 현재 관측 방향의 조명 비율입니다.',
        Sun: '광구 무늬, 흑점과 코로나는 시각적 근사입니다. 실시간 태양 관측 영상이 아닙니다.',
      }[target]
      canvas.dataset.target = target
    } catch {
      if (current === revision) notify('천체 지도를 불러오지 못했습니다. 다시 선택하세요.')
    }
  }
  for (const key of Object.keys(bodies) as Target[]) {
    const button = document.createElement('button')
    button.dataset.body = key
    button.textContent = bodies[key].name + '　' + key
    button.onclick = () => select(key)
    el('#results').append(button)
  }
  searchInput.oninput = () => {
    for (const item of document.querySelectorAll<HTMLButtonElement>('#results button'))
      item.hidden = !item.textContent?.toLowerCase().includes(searchInput.value.trim().toLowerCase())
  }
  searchInput.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) document.querySelector<HTMLButtonElement>('#results button:not([hidden])')?.click()
  }

  // Preserve a stable epoch when inspecting a date or freezing a reference scene.
  function playback(stop: boolean) {
    paused = stop
    clock.setRate(performance.now(), paused ? 0 : +rate.value)
    el('#play path').setAttribute('d',paused ? icons.play : icons.pause)
    el('#play').setAttribute('aria-label',paused ? '재생' : '일시정지')
  }
  el('#play').onclick = () => playback(!paused)
  rate.onchange = () => playback(false)
  el('#now').onclick = () => {
    clock = new SimulationClock(Date.now(), performance.now())
    rate.value = '1'
    playback(false)
  }
  clockInput.min = wallTime(START,'KST').slice(0,19)
  clockInput.max = wallTime(END-1,'KST').slice(0,19)
  clockInput.onchange = () => {
    try {
      const wall = clockInput.value.length === 16 ? clockInput.value + ':00' : clockInput.value
      clock = new SimulationClock(utcTime(wall + '.000','KST'),performance.now(),0)
      playback(true)
    } catch { notify('1900~2100년 UTC 범위의 날짜를 입력하세요.') }
  }
  playback(paused)
  // Pointer and key control remain on the canvas when all overlays are hidden.
  const held = new Set<string>()
  canvas.onpointerdown = event => {
    panel()
    canvas.focus()
    canvas.setPointerCapture(event.pointerId)
  }
  canvas.onpointermove = e => {
    if (canvas.hasPointerCapture(e.pointerId)) scene.move(-e.movementX*.005, e.movementY*.005)
  }
  canvas.onwheel = e => scene.move(0,0,Math.sign(e.deltaY)*.095)
  window.onblur = () => held.clear()
  window.onkeyup = e => held.delete(e.code)
  window.onkeydown = e => {
    if (e.key === 'Escape') {
      if (ui.hidden) toggleMode(true)
      else if (ui.classList.contains('minimal')) toggleMode(false)
      else panel()
      canvas.focus()
      return
    }
    if (e.ctrlKey || e.altKey || e.metaKey || (e.target instanceof Element && e.target.matches('input:not([type=checkbox]),select'))) return
    if (e.repeat) return
    if (e.code === 'KeyH') toggleMode(true)
    if (e.code === 'Tab' && e.target === canvas && !ui.hidden) { e.preventDefault(); toggleMode(false) }
    if (e.code === 'Space') { e.preventDefault(); playback(!paused) }
    if (['KeyW','KeyS','KeyA','KeyD'].includes(e.code)) held.add(e.code)
  }

  const requested = params.get('body')
  await select(requested === 'Moon' || requested === 'Sun' ? requested : 'Earth')
  if (!canvas.dataset.target) throw new Error('지도 로드 실패')
  if (params.has('angle')) scene.viewpoint(frame, Number(params.get('angle')) || 0,
    Math.max(1.35,Math.min(90,Number(params.get('range')) || 4)))
  ui.hidden = false
  loading.hidden = true
  notify('H 키로 화면을 숨기고 다시 표시할 수 있습니다.')
  let last = performance.now()
  let previousInfo = ''
  function draw(now: number) {
    const dt = Math.max(0,Math.min(.1,(now-last)/1000))
    last = now
    const ms = clock.at(now)
    if (ms !== frame.ms) frame = snapshot(ms)
    if (!paused && ms === END-1) playback(true)
    const axis = (a: string,b: string) => Number(held.has(a))-Number(held.has(b))
    scene.move(dt*axis('KeyD','KeyA'),0,dt*axis('KeyS','KeyW'))
    const state = scene.draw(frame, values, !ui.hidden && !ui.classList.contains('minimal'), dt, params.has('fixed'))
    const km = (n: number) => Math.round(n).toLocaleString('ko-KR')+' km'
    const height = km(state.height)
    const phase = (state.phase*100).toFixed(1)+'%'
    const time = wallTime(ms,'KST').slice(0,19)
    if (document.activeElement !== clockInput && clockInput.value !== time) clockInput.value = time
    el('#name').hidden = !values.names && !ui.classList.contains('minimal')
    el('#numbers').hidden = !values.numbers
    const key = target + height + phase + time
    if (key !== previousInfo) {
      previousInfo = key
      el('#numbers').textContent = '고도  ' + height + (target === 'Moon' ? '　위상  '+phase : '')
      el('dl').innerHTML = '<dt>반지름</dt><dd>'+km(bodies[target].radius)+'</dd><dt>관측 고도</dt><dd>'+height+
        '</dd><dt>지구 중심 거리</dt><dd>'+km(frame.centers[target].distanceTo(frame.centers.Earth))+'</dd>'
    }
    requestAnimationFrame(draw)
  }
  requestAnimationFrame(draw)
}
start().catch(error => {
  loading.textContent = '관측 화면을 열 수 없습니다. WebGL2 지원과 자료 연결을 확인하세요.'
  console.error(error)
})
