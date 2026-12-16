import { snapshot } from './ephemeris'
import { bodies, keys, options, persist, settings, type Target } from './display'
import { createScene } from './scene'
import { utcTime } from './time'
import { companion, observe, refraction } from './observation'
import { timeline } from './timeline'
import { Navigation, targets } from './navigation'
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
  const searchInput = el<HTMLInputElement>('input[type=search]')
  const params = new URLSearchParams(location.search)
  const initial = params.has('utc') ? utcTime(params.get('utc')!, 'UTC') : Date.now()
  let frame = snapshot(initial)
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-icon]')) {
    const path = icons[button.dataset.icon as keyof typeof icons]
    button.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>')
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const id=button.dataset.panel!
    button.onclick = () => panel(el('#'+id).hidden ? id : '')
  }
  el('#hide').onclick = () => toggleMode(true)
  el('#minimal').onclick = () => toggleMode(false)
  canvas.addEventListener('maperror', () => notify('일부 지도를 불러오지 못했습니다.'))
  for (const key of keys) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.id = 'toggle-'+key
    input.checked = values[key]
    input.onchange = () => {
      values[key] = input.checked
      if(key==='names') el('#name').hidden=!values.names
      if(key==='numbers') el('#numbers').hidden=!values.numbers
      persist(values)
    }
    label.append(input, options[key])
    el('#switches').append(label)
  }

  const time=timeline(initial,params.has('utc'),notify)
  const requested=params.get('body')
  const initialTarget=requested==='Moon'||requested==='Sun'?requested:'Earth'
  const angle=params.has('angle')?Number(params.get('angle'))||0:undefined
  const nav=new Navigation(frame,initialTarget,angle,Math.max(1.06,Math.min(90,Number(params.get('range'))||4)))
  await scene.prepare(initialTarget)
  let revision=0
  const held=new Set<string>()
  function cancel(){
    revision++
    nav.cancel()
    nav.pin=undefined
  }
  async function action(id:Target,kind:'fly'|'focus'|'track'){
    panel()
    canvas.focus()
    const token=++revision
    try{
      await scene.prepare(id)
      if(token!==revision)return
      nav.pin=undefined
      if(kind==='fly') nav.fly(frame,id)
      else {
        nav.focus(frame,id,kind==='track')
        if(nav.center(frame,id).length()>1000*bodies[id].radius)
          notify('먼 거리에서는 천체가 작게 보입니다. G 키로 접근하세요.')
      }
    }catch{notify('천체 지도를 불러오지 못했습니다. 다시 시도하세요.')}
  }
  el('#center').onclick=()=>action(nav.selected,'fly')
  el('#cancel').onclick=cancel
  el('#land').onclick=()=>{nav.land(frame);canvas.focus()}
  const scope=el<HTMLInputElement>('#scope')
  el('#return').onclick=()=>{nav.leave();canvas.focus()}
  function aim(sign?:1|-1){
    if(!nav.site || nav.anchor==='Sun')return
    const ms=sign?time.find(nav,sign):frame.ms
    if(ms===undefined)return
    const view=observe(snapshot(ms),nav.anchor,nav.site)
    const other=el<HTMLSelectElement>('#watch').value==='other'
    const target=other?view.other:view.sun
    scene.prepare(other?companion(nav.anchor):'Sun')?.catch(()=>notify('천체 지도를 불러오지 못했습니다.'))
    if(sign)scope.checked=false
    const bend=nav.anchor==='Earth' && values.air?refraction(nav.site.height,target.altitude):0
    nav.face(target.azimuth,target.altitude+(sign ? .03 : bend))
    panel()
    canvas.focus()
  }
  el('#aim').onclick=()=>aim()
  el('#event').onclick=()=>aim(1)
  el('#previous').onclick=()=>aim(-1)
  const form=el<HTMLFormElement>('#site')
  form.onsubmit=e=>{
    e.preventDefault()
    const data=new FormData(form)
    nav.pin={lat:Number(data.get('lat'))*Math.PI/180,lon:Number(data.get('lon'))*Math.PI/180,height:.0017}
    panel()
    canvas.focus()
  }
  for(const id of targets){
    const group=document.createElement('div')
    for(const [kind,label] of [['fly',bodies[id].name+'　'+id],['focus','초점 F'],['fly','이동 G'],['track','추적']] as const){
      const button=document.createElement('button')
      if(!group.childElementCount)button.dataset.body=id
      else button.dataset.action=kind
      button.textContent=label
      button.onclick=()=>action(id,kind)
      group.append(button)
    }
    el('#results').append(group)
  }
  searchInput.oninput=()=>{
    for(const group of document.querySelectorAll<HTMLElement>('#results div'))
      group.hidden=!group.firstElementChild?.textContent?.toLowerCase().includes(searchInput.value.trim().toLowerCase())
  }
  searchInput.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing)document.querySelector<HTMLButtonElement>('#results div:not([hidden]) button')?.click()
  }

  // A click selects a fixed point, while a drag only changes the view.
  let press:{x:number;y:number}|undefined
  canvas.onpointerdown=e=>{
    panel()
    canvas.focus()
    press={x:e.clientX,y:e.clientY}
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    if(!canvas.hasPointerCapture(e.pointerId))return
    if(press && Math.hypot(e.clientX-press.x,e.clientY-press.y)<4)return
    press=undefined
    revision++
    nav.turn(e.movementX*.004,e.movementY*.004)
  }
  canvas.onpointerup=e=>{
    if(!press)return
    press=undefined
    const hit=nav.pick(frame,scene.ray(e.clientX,e.clientY))
    if(hit==='Sun')notify('태양은 외부 관측만 가능합니다.')
  }
  canvas.ondblclick=()=>{if(nav.pin)nav.land(frame)}
  canvas.onwheel=e=>{
    if(e.ctrlKey)return
    e.preventDefault()
    nav.speed=Math.max(.05,Math.min(1000,nav.speed*2**(-Math.sign(e.deltaY)/2)))
  }
  window.onblur=()=>held.clear()
  document.addEventListener('visibilitychange',()=>held.clear())
  document.addEventListener('focusin',e=>{if(e.target!==canvas)held.clear()})
  window.onkeyup=e=>held.delete(e.code)
  window.onkeydown=e=>{
    if(e.key==='Escape'){
      if(ui.hidden)toggleMode(true)
      else if(document.querySelector('section:not([hidden])'))panel()
      else if(ui.classList.contains('minimal'))toggleMode(false)
      else if(nav.flight||nav.tracking||nav.pin)cancel()
      else cancel()
      canvas.focus()
      return
    }
    if(e.altKey||e.metaKey||e.repeat)return
    if(e.target instanceof Element && e.target.matches('input:not([type=checkbox]),select,textarea'))return
    if(e.code==='Tab' && e.target===canvas && !ui.hidden){
      e.preventDefault()
      toggleMode(false)
      return
    }
    if(['ShiftLeft','ShiftRight','ControlLeft','ControlRight'].includes(e.code)){
      held.add(e.code)
      return
    }
    if(['KeyW','KeyS','KeyA','KeyD','KeyQ','KeyE'].includes(e.code)){
      if(e.ctrlKey && e.target!==canvas)return
      e.preventDefault()
      revision++
      held.add(e.code)
    }
    if(e.ctrlKey)return
    if(e.code==='KeyH')toggleMode(true)
    if(e.code==='Space'){
      if(e.target instanceof Element && e.target.matches('button,input'))return
      e.preventDefault()
      time.toggle()
    }
    if(e.code==='KeyF')action(nav.selected,'focus')
    if(e.code==='KeyG')action(nav.selected,'fly')
    if(e.code==='KeyL')el('#toggle-names').click()
    if(e.code==='KeyO')el('#toggle-orbit').click()
    if(!ui.hidden && (e.code==='KeyI'||e.code==='KeyT')){
      ui.classList.remove('minimal')
      el('[data-panel='+(e.code==='KeyI'?'info':'timeline')+']').click()
    }
  }

  const km=(value:number)=>value<1?(value*1000).toFixed(1)+' m':Math.round(value).toLocaleString('ko-KR')+' km'
  const degrees=(v:number)=>(v*180/Math.PI).toFixed(5)+'°'
  const messages={fly:'접근 중',land:'착륙 중',return:'궤도로 복귀 중'}
  let last=performance.now()
  let previous=''
  function draw(now:number){
    const dt=Math.max(0,Math.min(.08,(now-last)/1000))
    last=now
    const ms=time.at(now)
    if(ms!==frame.ms)frame=snapshot(ms)
    nav.update(frame,dt,held,time.takeEdit())
    if(!nav.site && scope.checked)scope.checked=false
    const {height,phase,marker}=scene.draw(frame,nav,values,!ui.hidden&&!ui.classList.contains('minimal'),dt,params.has('fixed'),scope.checked)
    const pin=el('#pin')
    pin.hidden=!marker || marker.z>1 || marker.z< -1
    if(marker && !pin.hidden) {
      pin.style.left=(1+marker.x)*50+'%'
      pin.style.top=(1-marker.y)*50+'%'
    }
    time.surface(frame,nav)
    const id=nav.selected, body=bodies[id], point=nav.site??nav.pin
    const mode=nav.flight?.type??(nav.site?'surface':nav.tracking?'tracking':'space')
    if(!nav.flight)canvas.dataset.target=id
    if(canvas.dataset.mode!==mode)canvas.dataset.mode=mode
    const info=nav.site?'고도  '+km(nav.site.height):'고도  '+km(Math.max(0,height))+
      (id==='Moon'?'　위상 '+(phase*100).toFixed(1)+'%':'')
    const status=nav.flight?messages[nav.flight.type]:point?
      (nav.site?bodies[nav.anchor].name+' 표면':'착륙 지점')+'　'+degrees(point.lat)+' / '+degrees(point.lon):
      (nav.tracking?'추적 중':'자유 비행')+'　'+km(nav.velocity(frame))+'/s'
    const viewKey=[id,mode,info,status,Math.floor(ms/1000),values.names,values.numbers,ui.className].join('|')
    if(previous!==viewKey){
      previous=viewKey
      el('h1').textContent=body.name
      el('small').textContent=id.toUpperCase()
      el('#name').hidden=!values.names&&!ui.classList.contains('minimal')
      el('#numbers').hidden=!values.numbers
      el('#numbers').textContent=info
      el('#status').textContent=status
      el('#info h2').textContent=body.name+' · '+id
      el('#description').textContent={
        Earth:'구름과 대기는 시각적 근사입니다. 실제 기상 상태와 다를 수 있습니다.',
        Moon:'기본 시점은 지구 방향입니다. 위상은 현재 관측 방향의 조명 비율입니다.',
        Sun:'광구 무늬, 흑점과 코로나는 시각적 근사입니다. 실시간 태양 관측 영상이 아닙니다.',
      }[id]
      el('dl').innerHTML='<dt>반지름</dt><dd>'+km(body.radius)+'</dd><dt>중심 거리</dt><dd>'+km(nav.center(frame,id).length())+'</dd>'
      form.hidden=id==='Sun'||id!==nav.anchor||!!nav.site||!!nav.flight
      el('#land').hidden=!nav.pin
      el('#return').hidden=!nav.site
      el('#cancel').hidden=!(nav.flight||nav.tracking||nav.pin)
    }
    requestAnimationFrame(draw)
  }
  ui.hidden=false
  loading.hidden=true
  canvas.focus()
  notify('H · 화면 숨김　드래그 · 시선　클릭 · 착륙 지점')
  requestAnimationFrame(draw)
}
start().catch(error=>{
  loading.textContent='관측 화면을 열 수 없습니다. WebGL2 지원과 자료 연결을 확인하세요.'
  console.error(error)
})
