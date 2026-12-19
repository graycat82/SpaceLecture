import {command,groups} from './bindings'
import {pilotSettings} from './pilotSettings'
import { overview,members,systemParent,type Group,type Region,type Plane } from './systems'
import { orbits } from './orbits'
import { snapshot } from './ephemeris'
import { angularSize,createCatalog,diameter } from './catalog'
import { createGuide } from './guide'
import { createBearings } from './bearings'
import { conditions,forecast } from './confidence'
import { showComparison, showFacts } from './facts'
import { guides as surfaceOptions, bodies, isSatellite, keys, options, persist, settings, type SceneTarget as Target } from './display'
import { createScene } from './scene'
import { savePlace } from './placeStore'
import type { Place } from './places'
import type { placePanel } from './placePanel'
import { composition,PassagePlayer,type Framing } from './passage'
import { utcTime,wallTime } from './time'
import { maskLabel } from './occultation'
import { displayAltitude } from './apparent'
import { observe, flux, solarMask } from './observation'
import { timeline } from './timeline'
import { Navigation, surfacePoint, targets, approachRange, floorHeight } from './navigation'
import './app.css'
import './mobile.css'
import {compact,controls,layout} from './controls'
import { decode, lessons, preset, type Lesson, type LessonId } from './lesson'
import { library } from './library'
import { seasonPlayer } from './seasonPlayer'
import { exportRatio } from './export'

const icons = {
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M16 8l-2 6-6 2 2-6Z',
  back:'M20 12H4m7-7-7 7 7 7',
  bookmark:'M6 3h12v18l-6-4-6 4Z',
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
const recovery=el('#recovery')
function recover(message:string){
  loading.hidden=true
  el('#recovery span').textContent=message
  recovery.hidden=false
}

// Revalidate on entry and on return to a long-lived tab. Never loop on reload.
async function compatible(){
  if(!import.meta.env.PROD)return true
  const response=await fetch(import.meta.env.BASE_URL+'version.json',{cache:'no-store'})
  if(!response.ok)throw Error('버전 정보를 받지 못했습니다.')
  if((await response.json()).revision===import.meta.env.VITE_REVISION)return true
  recover('새 버전이 배포되었습니다. 최신 자료로 다시 열어 주세요.')
  return false
}
const values = settings()
let timer = 0
function notify(message: string) {
  el('#hint').textContent = message
  clearTimeout(timer)
  timer = window.setTimeout(() => { el('#hint').textContent = '' }, 4200)
}

// A panel can replace another panel. Return to the last visible launcher.
let launcher:HTMLElement|undefined
function dismiss(){
  panel()
  if(launcher?.getClientRects().length)launcher.focus()
  else canvas.focus()
}
function panel(id = '') {
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id
  for (const button of document.querySelectorAll<HTMLElement>('[data-panel]'))
    button.setAttribute('aria-expanded', String(button.dataset.panel === id))
  if(id){
    resetInput()
    el('#hint').textContent=''
    const section=el('#'+id)
    section.tabIndex=-1
    section.focus({preventScroll:true})
  }
  if (id === 'search'&&!compact.matches) el('input[type=search]').focus()
}

let resetInput=()=>{}

function toggleMode(hide: boolean) {
  resetInput()
  panel()
  if (hide) ui.hidden = !ui.hidden
  else ui.classList.toggle('minimal')
  el('#clock').inert=ui.classList.contains('minimal')
  el('#minimal').setAttribute('aria-pressed',String(ui.classList.contains('minimal')))
  canvas.focus()
}

async function start() {
  if(!canvas.getContext('webgl2',{antialias:true})){
    recover('WebGL 2를 사용할 수 없습니다. 브라우저의 하드웨어 가속과 그래픽 드라이버를 확인하세요.')
    return
  }
  if(!await compatible())return
  let learning=false
  const params = new URLSearchParams(location.search)
  const shared=decode(location.hash)
  let invalid=!!location.hash&&!shared
  let initial=shared?.ms??Date.now()
  if(!shared&&params.has('utc')){
    try{initial=utcTime(params.get('utc')!,'UTC')}catch{invalid=true}
  }
  let fixed=shared?.fixed??params.has('fixed')
  const exposureSwitch=el<HTMLInputElement>('#fixed')
  exposureSwitch.checked=fixed
  exposureSwitch.onchange=()=>{fixed=exposureSwitch.checked}
  const [scene]=await Promise.all([createScene(canvas),orbits.prepare(initial)])
  let frame = snapshot(initial)
  const quality=el<HTMLSelectElement>('#quality')
  quality.value=scene.quality.recovering?'low':scene.quality.mode
  quality.onchange=()=>{
    scene.quality.choose(quality.value)
    try{localStorage.setItem('spacelecture.quality',quality.value)}catch{/* session only */}
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-icon]')) {
    const path = icons[button.dataset.icon as keyof typeof icons]
    button.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+path+'"/></svg>')
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-panel]')) {
    const id=button.dataset.panel!
    button.setAttribute('aria-controls',id)
    button.setAttribute('aria-expanded','false')
    button.onclick = () => {
      launcher=button
      if(!el('#'+id).hidden)return dismiss()
      panel(id)
    }
  }
  const refreshLayout=layout(()=>toggleMode(true))
  for(const section of document.querySelectorAll('section')){
    const close=document.createElement('button')
    close.className='touch close'
    close.textContent='×'
    close.setAttribute('aria-label','패널 닫기')
    close.onclick=dismiss
    section.prepend(close)
  }
  el('#hide').onclick = () => toggleMode(true)
  for(const id of ['minimal','compact-mode','restore-minimal'])
    el('#'+id).onclick=()=>toggleMode(false)
  canvas.addEventListener('maperror', () => notify('일부 지도를 불러오지 못했습니다.'))
  function skyNote(){
    const mode=values.vivid?'감상 모드 · 천체와 은하수 색을 강조합니다.':'관측 모드 · J2000 고정 천구입니다.'
    const status=canvas.dataset.galaxy
    const quality=!values.galaxy?'':status==='error'?'은하수 로드 실패':status==='8k'?'은하수 8K':
      status==='2k'?'은하수 2K · 절약':status==='4k'?(values.ultra?'은하수 4K 대체 표시':'은하수 4K'):'은하수 로드 중'
    el('#sky-note').textContent=(quality?quality+' · ':'')+mode+' 항성 고유운동·시차·광행차 생략. 시리우스 기준 100년 고유운동 약 134″, 연주시차 0.38″, 지구 공전 광행차 약 20″.'
    el('#effect-note').hidden=!values.effects
  }
  new MutationObserver(skyNote).observe(canvas,{attributes:true,attributeFilter:['data-galaxy']})
  skyNote()
  for (const key of keys) {
    if(key==='air'||key==='stars'){
      const heading=document.createElement('h3')
      heading.textContent=key==='air'?'천체 표현':'밤하늘'
      el('#switches').append(heading)
    }
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.id = 'toggle-'+key
    input.checked = values[key]
    input.onchange = () => {
      values[key] = input.checked
      if(key==='names') el('#name').hidden=!values.names
      if(key==='numbers') el('#numbers').hidden=!values.numbers
      if(key==='ultra' && input.checked){
        values.galaxy=true
        el<HTMLInputElement>('#toggle-galaxy').checked=true
      }
      if(key==='effects' && input.checked)notify('현상 연출 · 해당 시각의 실측 자료가 아닙니다.')
      skyNote()
      persist(values)
    }
    label.append(input, options[key])
    el(key in surfaceOptions?'#guide-controls':'#switches').append(label)
  }

  // Only reset presentation preferences. Keep independent observation stores intact.
  el('#reset-display').onclick=()=>{
    Object.assign(values,settings(false))
    for(const key of keys)el<HTMLInputElement>('#toggle-'+key).checked=values[key]
    exposureSwitch.checked=fixed=false
    quality.value='auto'
    quality.dispatchEvent(new Event('change'))
    persist(values)
    skyNote()
    notify('표시 설정을 초기화했습니다.')
  }
  const time=timeline(initial,params.has('utc'),notify,interrupt)
  let lost=false
  let last=performance.now()
  // Keep the observer, clock rule and history intact while a second camera is active.
  const season=seasonPlayer(scene,()=>{
    ui.hidden=false
    resetInput()
    last=performance.now()
    time.wait(false,frame.ms)
    el('#season-start').focus()
  })
  // Resource pressure is temporary. Keep the user's saved preference for the next visit.
  function conserve(){
    scene.quality.constrain()
    orbits.anticipate(frame.ms,0)
    quality.value='low'
  }
  // Orbit downloads already retry automatically. Do not reload or lose the active site.
  window.addEventListener('offline',()=>{
    conserve()
    notify('연결이 끊겼습니다. 미수신 궤도는 연결 후 다시 불러옵니다.')
  })
  window.addEventListener('online',()=>notify('연결 복구 · 표시 설정에서 품질을 변경할 수 있습니다.'))
  document.addEventListener('visibilitychange',()=>{
    last=performance.now()
    time.suspend(lost,frame.ms)
    if(!document.hidden)void compatible().catch(()=>notify('연결을 확인하세요. 버전 확인에 실패했습니다.'))
  })
  canvas.addEventListener('webglcontextlost',event=>{
    event.preventDefault()
    lost=true
    season.close()
    conserve()
    time.suspend(true,frame.ms)
    recover('그래픽 연결이 끊겨 관측을 정지했습니다. 복구를 기다리거나 다시 불러오세요.')
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    lost=false
    time.suspend(false,frame.ms)
    recovery.hidden=true
    notify('그래픽 연결을 복원했습니다.')
  })
  const requested=params.get('body')
  const initialTarget=targets.find(id=>id===requested)??'Earth'
  const angle=params.has('angle')&&Number.isFinite(Number(params.get('angle')))?Number(params.get('angle')):undefined
  const nav=new Navigation(frame,initialTarget,angle,Math.max(1.06,Math.min(90,Number(params.get('range'))||approachRange(initialTarget))))
  if(!shared)await scene.prepare(initialTarget)
  // A single owner coordinates navigation and whole-scene changes. Date edits
  // invalidate pending work but leave already running flights under manual control.
  let pending:AbortController|undefined
  let opening=false
  let playing:{player:PassagePlayer;before:Lesson;title:string;field:number;ready:boolean}|undefined
  function interrupt(){
    if(playing)finishPassage()
    pending?.abort()
    pending=undefined
  }
  function begin(){
    interrupt()
    time.cancelSearch()
    resetInput()
    return pending=new AbortController()
  }
  const held=new Set<string>()
  // History contains poses, not a second clock. Bookmarks still own their UTC.
  const back=el<HTMLButtonElement>('#back-view')
  const paths=el<HTMLSelectElement>('#paths')
  const plane=el<HTMLSelectElement>('#plane')
  const history:{scene:Lesson;quality:string;plane:string}[]=[]
  function remember(savedScene=nav.flight||opening||orbitRequest?undefined:current()){
    if(!savedScene)return
    history.push({scene:savedScene,quality:scene.quality.mode,plane:plane.value})
    if(history.length>24)history.shift()
    back.disabled=false
  }
  back.onclick=async()=>{
    const entry=history.at(-1)
    if(!entry)return
    if(await open(entry.scene,true)){
      history.pop()
      back.disabled=!history.length
      plane.value=entry.plane
      quality.value=entry.quality
      scene.quality.set(entry.quality)
    }
  }
  function setPaths(group:Group|'off'){
    if(group!=='off')nav.group=group
    el<HTMLInputElement>('#toggle-orbit').checked=values.orbit=group!=='off'
  }
  paths.onchange=()=>setPaths(paths.value as Group|'off')
  const moons=el<HTMLButtonElement>('[data-region=moons]')
  for(const button of document.querySelectorAll<HTMLButtonElement>('[data-region]')){
    button.onclick=()=>{
      const goal=overview(frame,nav.selected,button.dataset.region as Region,plane.value as Plane,canvas.clientWidth/canvas.clientHeight)
      if(!goal)return
      interrupt()
      remember()
      held.clear()
      nav.show(frame,goal)
      setPaths(goal.group)
      panel()
      canvas.focus()
    }
  }
  const free=el<HTMLButtonElement>('#free'),pivot=el<HTMLButtonElement>('#pivot')
  function cameraMode(enabled:boolean){
    if(nav.pivot!==enabled||nav.tracking)remember()
    interrupt()
    nav.orbitMode(frame,enabled)
    panel()
    canvas.focus()
  }
  pivot.onclick=()=>cameraMode(true)
  free.onclick=()=>cameraMode(false)
  let controlsKey=''
  function updateExplorer(){
    const key=[nav.selected,nav.group,nav.pivot,values.orbit,!!nav.site].join('/')
    if(key===controlsKey)return
    controlsKey=key
    const available=members('moons',nav.selected).length>0
    moons.disabled=!available
    moons.textContent=available?bodies[systemParent(nav.selected)].name+' 위성계':'위성계 없음'
    paths.querySelector<HTMLOptionElement>('[value=moons]')!.disabled=!available
    paths.value=values.orbit?nav.group:'off'
    pivot.disabled=free.disabled=!!nav.site
    pivot.setAttribute('aria-pressed',String(nav.pivot))
    free.setAttribute('aria-pressed',String(!nav.pivot&&!nav.site))
  }
  function cancel(){
    interrupt()
    resetInput()
    nav.cancel()
    nav.pin=undefined
  }
  let places:ReturnType<typeof placePanel>|undefined
  let destination:{point:Place;view?:Lesson}|undefined
  const dismissMap=()=>{panel();canvas.focus()}
  for(const button of document.querySelectorAll('.open-map')){
    button.addEventListener('click',async()=>{
      const job=begin()
      try{
        const {placePanel}=await import('./placePanel')
        if(job!==pending)return
        places??=placePanel(nav,p=>action(p.world,'fly',p),dismissMap)
        panel('places')
        places.show()
      }catch{if(job===pending)notify('위치 목록을 열지 못했습니다. 다시 시도하세요.')}
      finally{if(job===pending)pending=undefined}
    })
  }
  async function action(id:Target,kind:'fly'|'focus'|'track',place?:Place,view?:Lesson){
    // During bookmark travel keep the desktop controls available until arrival.
    if(!view||compact.matches)panel()
    canvas.focus()
    const job=begin()
    try{
      await scene.prepare(id,job.signal)
      if(job!==pending)return
      remember()
      nav.pin=undefined
      if(place){
        const site={lat:place.lat*Math.PI/180,lon:place.lon*Math.PI/180,height:floorHeight(id)}
        destination={point:place,view}
        nav.cancel()
        if(id===nav.anchor&&!nav.site&&nav.offset.length()<10*bodies[id].radius)nav.land(frame,site)
        else nav.fly(frame,id,site)
      }else if(kind==='fly') nav.fly(frame,id)
      else {
        nav.focus(frame,id,kind==='track',values.air)
        if(nav.center(frame,id).length()>1000*bodies[id].radius)
          notify(compact.matches?'천체 정보에서 선택 천체로 이동하세요.':'먼 거리에서는 천체가 작게 보입니다. G 키로 접근하세요.')
      }
    }catch{if(job===pending)notify('천체 지도를 불러오지 못했습니다. 다시 시도하세요.')}
    finally{if(job===pending)pending=undefined}
  }
  el('#center').onclick=()=>action(nav.selected,'fly')
  el('#cancel').onclick=cancel
  el('#cancel-load').onclick=interrupt
  el('#land').onclick=()=>{interrupt();resetInput();remember();nav.land(frame);canvas.focus()}
  const scope=el<HTMLInputElement>('#scope')
  el('#return').onclick=()=>{interrupt();resetInput();remember();nav.leave();canvas.focus()}
  function aim(instant=frame.ms,crossing=false){
    if(orbitRequest || !nav.site || nav.anchor==='Sun')return
    const ms=instant
    const other=time.watched()
    const view=observe(snapshot(ms),nav.anchor,nav.site,other)
    const target=other?view.other:view.sun
    scene.prepare(other??'Sun')?.catch(()=>notify('천체 지도를 불러오지 못했습니다.'))
    if(crossing)scope.checked=false
    const altitude=displayAltitude(nav.anchor,nav.site,values.air,target.altitude)
    nav.face(target.azimuth,crossing?target.altitude+.03:altitude)
    panel()
    canvas.focus()
  }
  // One paused simulation clock backs the temporary player. A manual action
  // relinquishes the camera at the displayed instant, with the original lens.
  const strip=el('#passage')
  const framing=el<HTMLSelectElement>('#framing')
  const pause=el('#passage-pause'),loop=el('#passage-loop')
  const field=()=>playing?.field??(scope.checked?3:38)
  function finishPassage(){
    if(!playing)return
    const {before}=playing
    playing=undefined
    strip.hidden=true
    scope.checked=before.fov===3
    time.seek(frame.ms,before.clock.rule,true)
  }
  function preview(sign:1|-1){
    if(orbitRequest||opening||nav.flight)return
    interrupt()
    time.schedule(nav,frame.ms,sign,()=>{},async entry=>{
      // The user may change the lens or camera while reading the preview.
      const before=current(),range=entry.passage
      if(!before||!range)return
      // Use the normal atomic scene loader even when a wing crosses an orbit block.
      if(!await open({...before,ms:range.start,clock:{...before.clock,rule:undefined}}))return
      const stamp=wallTime(range.contact,before.clock.zone).slice(5,19).replace('T',' ')
      const title=entry.label+' · '+stamp+' '+before.clock.zone+' · '
      playing={before,player:new PassagePlayer(range),title,field:before.fov,ready:false}
      strip.dataset.contact=String(range.contact)
      loop.setAttribute('aria-pressed','false')
      el('#hint').textContent=''
      strip.hidden=false
      last=performance.now()
    })
  }
  el('#passage-prev').onclick=()=>preview(-1)
  el('#passage-next').onclick=()=>preview(1)
  pause.onclick=()=>{
    if(!playing)return
    const p=playing.player
    if(p.elapsed===16000){p.elapsed=0;p.paused=false}
    else p.paused=!p.paused
  }
  loop.onclick=()=>{
    if(!playing)return
    const p=playing.player
    p.repeat=!p.repeat
    loop.setAttribute('aria-pressed',String(p.repeat))
  }
  el('#passage-end').onclick=()=>{finishPassage();canvas.focus()}
  el('#passage-back').onclick=async()=>{
    if(!playing)return
    const {before}=playing
    finishPassage()
    await open(before)
  }
  // Observe clock changes before the controls apply their own settings.
  scope.addEventListener('change',()=>{
    const checked=scope.checked
    finishPassage()
    scope.checked=checked
  })
  for(const id of ['watch','criterion','rate','custom','speed-range'])
    el('#'+id).addEventListener('input',finishPassage,true)
  for(const id of ['reverse','precise','now','aim','zone','clear-rule','loop','stop-at'])
    el('#'+id).addEventListener('click',finishPassage,true)
  el('#play').addEventListener('click',e=>{
    if(playing){e.stopImmediatePropagation();pause.click()}
  },true)
  function trackPassage(){
    if(!playing||!nav.site||nav.anchor==='Sun')return
    const {player:p,before,title}=playing
    const view=composition(frame,nav.anchor,nav.site,before.clock.watch,values.air,
      framing.value as Framing,canvas.clientWidth/canvas.clientHeight)
    nav.face(view.azimuth,view.pitch)
    playing.field=view.fov
    const heading=el('#passage-title'),caption=title+view.fov.toFixed(1)+'°'
    if(heading.textContent!==caption)heading.textContent=caption
    el<HTMLProgressElement>('#passage-progress').value=p.elapsed
    const text=p.elapsed===16000?'다시':p.paused?'재개':'정지'
    if(pause.textContent!==text)pause.textContent=text
    time.playIcon(p.paused)
  }
  function runSearch(action:'calendar'|'compare'|'list'|'transit'|1|-1){
    if(orbitRequest||opening){notify('궤도 자료를 기다리는 중입니다.');return}
    time.schedule(nav,frame.ms,action,(ms,id)=>{
      time.selectWatch(id)
      time.seek(ms)
      if(action==='transit')scope.checked=true
      aim(ms,typeof action==='number')
    })
  }
  el('#transit').onclick=()=>runSearch('transit')
  el('#calendar-run').onclick=()=>runSearch('calendar')
  el('#compare-run').onclick=()=>runSearch('compare')
  el('#schedule').onclick=()=>runSearch('list')
  el('#aim').onclick=()=>aim()
  el('#event').onclick=()=>runSearch(1)
  el('#previous').onclick=()=>runSearch(-1)
  const form=el<HTMLFormElement>('#site')
  form.onsubmit=e=>{
    e.preventDefault()
    interrupt()
    const data=new FormData(form)
    nav.pin={lat:Number(data.get('lat'))*Math.PI/180,lon:Number(data.get('lon'))*Math.PI/180,height:floorHeight(nav.anchor)}
    panel()
    canvas.focus()
  }
  const catalog=createCatalog(action)
  const study=el('#study')
  study.onclick=()=>{
    learning=!learning
    study.setAttribute('aria-pressed',String(learning))
    if(learning)notify('학습 모드 · 크기만 확대합니다. 수치와 거리는 실제 기준입니다.')
    canvas.focus()
  }

  const input=controls(canvas,nav,()=>panel(),(x,y)=>{
    if(opening||lost||canvas.hasAttribute('aria-busy'))return
    const hit=scene.pick(nav,x,y)
    if(hit&&hit!=='Sun'&&!nav.pin)notify('원반이 너무 작습니다. 선택 천체로 접근한 뒤 지점을 다시 선택하세요.')
    if(hit==='Sun')notify('태양은 외부 관측만 가능합니다.')
  },interrupt,()=>toggleMode(!!ui.hidden))
  resetInput=()=>{input.reset();held.clear()}
  window.addEventListener('resize',resetInput)
  window.onblur=()=>held.clear()
  document.addEventListener('visibilitychange',()=>held.clear())
  document.addEventListener('focusin',e=>{if(e.target!==canvas)held.clear()})
  const pilot=pilotSettings(nav,resetInput,notify)
  window.onkeyup=e=>{
    const id=command(e.code)
    if(id)held.delete(id)
  }
  // Native modal focus containment and Escape take precedence over flight input.
  const messages={fly:'접근 중',land:'착륙 중',return:'궤도로 복귀 중'}
  const welcome=el<HTMLDialogElement>('#welcome')
  function showHelp(){
    resetInput()
    const mode=playing?'출몰 감상':nav.flight?messages[nav.flight.type]:nav.site?'표면 관측':nav.pivot?'중심 회전':nav.tracking?'추적':'자유 비행'
    el('#mode-help').textContent=bodies[nav.anchor].name+' · '+mode
    welcome.returnValue=''
    welcome.showModal()
    welcome.scrollTop=0
  }
  const introKey='spacelecture.intro.v1'
  welcome.onclose=()=>{
    try{localStorage.setItem(introKey,'seen')}catch{/* session only */}
    if(welcome.returnValue==='search'){
      el('[data-panel=search]').click()
      el('#search input').focus()
    }
  }
  el('#help').onclick=showHelp
  el('#home').onclick=()=>{
    interrupt()
    const live=current()
    if(!live)return
    const home:Lesson={...live,pose:new Navigation(frame,'Earth').pose(),fov:38,learning:false}
    void open(home,true).then(ok=>{if(ok)remember(live)})
  }
  window.onkeydown=e=>{
    if(welcome.open||pilot.dialog.open||season.dialog.open||e.defaultPrevented)return
    // Leave composition, browser accelerators, and native focus traversal alone.
    if(!loading.hidden||e.isComposing||e.keyCode===229||e.ctrlKey||e.altKey||e.metaKey||e.repeat)return
    if(e.code==='F1'){e.preventDefault();pilot.open();return}
    if(e.key==='Escape'){
      resetInput()
      // Stop a pending load first. Otherwise close overlays before stopping flight.
      if(ui.hidden)toggleMode(true)
      else if(pending){interrupt();panel()}
      else if(playing)finishPassage()
      else if(orbitRequest){time.seek(frame.ms);panel()}
      else if(document.querySelector('section:not([hidden])'))return dismiss()
      else if(ui.classList.contains('minimal'))toggleMode(false)
      else cancel()
      canvas.focus()
      return
    }
    if(e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.matches('input:not([type=checkbox]),select,textarea')))return
    if(e.key==='?'||(e.shiftKey&&e.code==='Slash')){e.preventDefault();pilot.toggle();return}
    if(e.code==='Space'&&e.target instanceof Element&&e.target.matches('button,input,summary'))return
    const code=command(e.code)
    if(!code)return
    if(e.code==='Space')e.preventDefault()
    if(e.target instanceof HTMLInputElement&&code!=='KeyH')return
    if(code==='KeyP'&&nav.site&&!ui.hidden&&!playing){
      if(ui.classList.contains('minimal'))toggleMode(false)
      launcher=el('#read-time')
      panel('timeline')
      el('#passage-prev').focus()
      return
    }
    if(code==='KeyM'&&!ui.hidden){toggleMode(false);return}
    if(code==='KeyJ'&&nav.pin){el('#land').click();return}
    if(code==='KeyR'&&nav.site){el('#return').click();return}
    if(['ShiftLeft','KeyZ'].includes(code)){
      held.add(code)
      return
    }
    if(nav.site&&['KeyQ','KeyE','KeyX'].includes(code))return
    if(code==='KeyX'){interrupt();nav.level();return}
    if(groups[0].includes(code)){
      e.preventDefault()
      interrupt()
      // Once flying, Space belongs to the camera even after dismissing a panel.
      if(document.activeElement!==canvas)canvas.focus({preventScroll:true})
      held.add(code)
    }
    if(code==='KeyH')toggleMode(true)
    if(code==='KeyK'){
      e.preventDefault()
      if(playing)pause.click()
      else time.toggle()
    }
    if(code==='KeyF')action(nav.selected,'focus')
    if(code==='KeyG')action(nav.selected,'fly')
    if(code==='KeyL')el('#toggle-names').click()
    if(code==='KeyO')el('#toggle-orbit').click()
    if(!ui.hidden && (code==='KeyI'||code==='KeyT')){
      if(ui.classList.contains('minimal'))toggleMode(false)
      const info=code==='KeyI'
      el('[data-panel='+(info?'info':'timeline')+']').click()
      if(info&&!form.hidden&&!el('#info').hidden)form.querySelector('input')?.focus()
      if(!info&&!el('#timeline').hidden)el('#instant').focus()
    }
  }

  const km=(value:number)=>value<1?(value*1000).toFixed(1)+' m':Math.round(value).toLocaleString('ko-KR')+' km'
  const degrees=(v:number)=>(v*180/Math.PI).toFixed(5)+'°'
  let previous=''
  let orbitRequest:Promise<void>|undefined
  function current(quiet=false):Lesson|undefined{
    if(opening||orbitRequest||canvas.hasAttribute('aria-busy')||nav.flight){
      if(!quiet)notify('장면 로딩과 이동이 끝난 후 다시 시도하세요.')
      return
    }
    const clock=time.state()
    if(!nav.site)clock.watch='Sun'
    const s:Lesson={v:1,ms:frame.ms,pose:nav.pose(),clock,display:{...values},
      fov:nav.site&&scope.checked?3:38,learning,fixed}
    return s
  }

  // Load the matching orbit block before replacing the clock and camera together.
  async function open(source:Lesson|LessonId,previousView=false){
    const job=begin()
    const saved=!previousView&&loading.hidden&&!nav.flight&&!orbitRequest?current():undefined
    const rollback=orbits.checkpoint()
    orbitRequest=undefined
    opening=true
    time.wait(true,frame.ms)
    canvas.setAttribute('aria-busy','true')
    if(!el('#stop-tour').hidden)panel()
    el('#cancel-load').hidden=false
    el('#status').textContent='관측 장면 준비 중…'
    el('#cancel').hidden=false
    // Abort synchronously so a new request starts from the last good frame.
    function finish(){
      opening=false
      el('#cancel-load').hidden=true
      previous=''
      canvas.removeAttribute('aria-busy')
      time.wait(false,frame.ms)
    }
    job.signal.addEventListener('abort',()=>{rollback();finish()},{once:true})
    try{
      const item=typeof source==='string'?lessons[source]:undefined
      const ms=previousView?frame.ms:typeof source==='string'?lessons[source].ms:source.ms
      await orbits.prepare(ms)
      if(job!==pending)return false
      const next=snapshot(ms)
      const s=typeof source==='string'?preset(source,next):source
      await scene.prepareView(next,s.pose,s.clock.watch,job.signal)
      if(job!==pending)return false
      if(saved)remember(saved)
      frame=next
      nav.restore(s.pose)
      if(!previousView)time.restore(s.clock,ms)
      else {
        // Restore observation options without pausing, seeking or changing rate.
        el<HTMLSelectElement>('#criterion').value=s.clock.horizon??(s.clock.upper?'upper':'center')
        el<HTMLInputElement>('#showSolar').checked=s.clock.solar
      }
      time.surface(frame,nav)
      time.selectWatch(s.clock.watch)
      learning=s.learning
      study.setAttribute('aria-pressed',String(learning))
      scope.checked=s.fov===3
      exposureSwitch.checked=fixed=s.fixed
      Object.assign(values,s.display)
      const reduced=values.ultra&&scene.limit<8192
      if(reduced)values.ultra=false
      for(const key of keys)el<HTMLInputElement>('#toggle-'+key).checked=values[key]
      skyNote()
      previous=''
      // The collapsed timeline must not expose the previous scene before its next draw.
      el('#conditions').textContent=''
      el('#link').hidden=true
      panel()
      ui.hidden=false
      if(ui.classList.contains('minimal'))toggleMode(false)
      canvas.focus()
      pending=undefined
      finish()
      notify(previousView?'이전 시점 · 현재 시각 유지':reduced?'장치 한도에 맞춰 은하수를 4K로 조정했습니다.':
        item?item.title+' · 재생 ×'+item.rate:'장면 복원 · '+wallTime(ms,s.clock.zone).slice(0,19).replace('T',' ')+' '+s.clock.zone+
          (forecast(ms)?' · ΔT 예측 주의':'')+' · 시간 탐색에서 관측 조건 확인')
      return true
    }catch{
      if(job===pending){
        interrupt()
        notify('장면 자료를 불러오지 못했습니다. 다시 선택해 주세요.')
      }
      return false
    }
  }

  const guides=()=>!ui.hidden&&!ui.classList.contains('minimal')
  const render=(dt:number,ratio?:number)=>scene.draw(frame,nav,values,guides(),dt,fixed,field(),learning,ratio)
  function capture(high:boolean){
    if(canvas.dataset.galaxy==='loading')throw Error()
    const image=document.createElement('canvas')
    const ratio=exportRatio(canvas.clientWidth,canvas.clientHeight,scene.limit,high,devicePixelRatio)
    // Copy within this task before WebGL discards its drawing buffer.
    try{
      if(!render(0,ratio))throw Error('관측 자료 대기 중')
      image.width=canvas.width
      image.height=canvas.height
      image.getContext('2d')!.drawImage(canvas,0,0)
      return image
    }finally{render(0)}
  }
  const guide=createGuide()
  const bearings=createBearings(id=>{
    if(orbitRequest||lost||opening||playing||canvas.hasAttribute('aria-busy'))return
    interrupt()
    resetInput()
    nav.turnTo(id)
    canvas.focus()
  })
  const bookmarks=library(current,open,(saved,pose)=>{
    if(!pose){time.seek(saved.ms);notify('저장 날짜 적용 · 일시정지');return}
    interrupt()
    const live=current()
    if(!live)return
    const {anchor,site}=saved.pose
    if(site&&anchor!=='Sun'&&anchor!==nav.anchor){
      void action(anchor,'fly',{world:anchor,lat:site.lat*180/Math.PI,lon:site.lon*180/Math.PI},saved)
      return
    }
    void open({...live,pose:saved.pose,fov:saved.fov,clock:{...live.clock,watch:saved.clock.watch}},true)
      .then(ok=>{if(ok)notify('저장 위치 적용 · 현재 시각 유지')})
  },capture,notify,interrupt)
  el('#season-start').onclick=()=>{
    if(playing||pending||lost){notify('진행 중인 감상이나 이동을 마친 뒤 시작하세요.');return}
    if(!current())return
    resetInput()
    time.cancelSearch()
    time.wait(true,frame.ms)
    ui.hidden=true
    void season.start()
  }
  window.addEventListener('hashchange',()=>{
    season.close()
    const s=decode(location.hash)
    if(!loading.hidden){if(s)interrupt();return}
    if(s)void open(s)
    else notify('잘못된 장면 또는 지원하지 않는 버전입니다.')
  })
  const connection=(navigator as Navigator & {connection?:{saveData:boolean;effectiveType?:string}}).connection
  const metrics=params.has('metrics')
  function draw(now:number){
    if(opening||lost){last=now;requestAnimationFrame(draw);return}
    // Finish pending orbit changes while suspended, without advancing a flight.
    // A modal suspends automatic flights and passages as well as held input.
    const dt=document.hidden||pilot.dialog.open?0:Math.max(0,Math.min(.08,(now-last)/1000))
    last=now
    if(season.dialog.open){
      season.draw(dt)
      requestAnimationFrame(draw)
      return
    }
    // Advance only after the preceding sample reached the screen.
    if(playing?.ready&&!document.hidden)playing.player.advance(dt*1000)
    if(playing)playing.ready=false
    const ms=time.at(now,playing?.player.ms,playing?.player.paused)
    const request=orbits.prepare(ms)
    if(!request){
      const limited=playing||!navigator.onLine||connection?.saveData||connection?.effectiveType?.includes('2g')
      orbits.anticipate(ms,limited?0:time.velocity())
      if(metrics)canvas.dataset.orbits=JSON.stringify(orbits.resident)
    }
    if(request){
      time.wait(true,ms)
      if(orbitRequest!==request){
        orbitRequest=request
        canvas.setAttribute('aria-busy','true')
        el('#status').textContent='위성 궤도를 불러오는 중…'
        previous=''
        request.catch(()=>{if(orbitRequest===request)notify('위성 자료 로드 실패 · 5초 후 재시도합니다.')})
      }
      requestAnimationFrame(draw)
      return
    }
    if(orbitRequest){orbitRequest=undefined;canvas.removeAttribute('aria-busy')}
    if(ms!==frame.ms)frame=snapshot(ms)
    trackPassage()
    const landing=nav.flight?.type==='land'
    nav.update(frame,dt,held,time.takeEdit(),input.axis,values.air)
    // Only a completed landing belongs in recent locations. Include direct
    // globe picks, but never let opening a shared scene write to local history.
    if(landing&&nav.site&&nav.anchor!=='Sun'){
      const point={world:nav.anchor,lat:nav.site.lat*180/Math.PI,lon:nav.site.lon*180/Math.PI}
      const arrived=destination?.point.world===nav.anchor?destination:undefined
      if(arrived?.view){
        // Restore just the saved surface attitude and instrument after touchdown.
        const {pose,fov,clock}=arrived.view
        nav.restore(pose)
        nav.update(frame,0,held,true,undefined,values.air)
        scope.checked=fov===3
        time.surface(frame,nav)
        time.selectWatch(clock.watch)
        if(!el('#library').hidden)panel()
        notify('저장 위치 도착 · 현재 시각 유지')
      }
      try{savePlace('recent',arrived?.point??point)}catch{notify('최근 위치를 저장하지 못했습니다.')}
    }
    if(!nav.flight)destination=undefined
    places?.update()
    refreshLayout(nav)
    if(!nav.site && scope.checked)scope.checked=false
    const view=render(dt)
    // The final recovery step occurs inside draw. Restore the selector in that frame.
    if(!scene.quality.recovering&&quality.value!==scene.quality.mode)quality.value=scene.quality.mode
    // An occluder texture may still be pending after the orbit block arrives.
    time.wait(!view||pilot.dialog.open,ms)
    if(!view){
      canvas.setAttribute('aria-busy','true')
      el('#status').textContent='태양 가림 자료를 기다리는 중…'
      previous=''
      requestAnimationFrame(draw)
      return
    }
    canvas.removeAttribute('aria-busy')
    if(playing)playing.ready=true
    const {height,phase,marker,labels,scale}=view
    updateExplorer()
    catalog(frame,nav,labels)
    const caption=!learning?'실제 비율':scale>1.001?'학습 ×'+scale.toFixed(2):'학습 · 실제 비율'
    if(study.textContent!==caption)study.textContent=caption
    const pin=el('#pin')
    pin.hidden=!marker || marker.z>1 || marker.z< -1
    if(marker && !pin.hidden) {
      pin.style.left=(1+marker.x)*50+'%'
      pin.style.top=(1-marker.y)*50+'%'
    }
    time.surface(frame,nav)
    guide(frame,nav,values,time.watched(),field())
    bearings(frame,nav,values,field(),guides()&&!playing)
    bookmarks(ms)
    showFacts(frame,nav.selected)
    showComparison(frame)
    const notes=el('#conditions')
    if(!notes.closest('section')!.hidden&&notes.closest('details')!.open){
      const state=current(true)
      const text=state?conditions(state):'장면 이동 중'
      if(notes.textContent!==text)notes.textContent=text
    }
    const id=nav.selected, body=bodies[id], point=nav.site??nav.pin
    pilot.refresh()
    const mode=nav.flight?.type??(nav.site?'surface':nav.tracking?'tracking':'space')
    if(!nav.flight)canvas.dataset.target=id
    if(canvas.dataset.mode!==mode)canvas.dataset.mode=mode
    const info=nav.site?'고도  '+km(nav.site.height)+(bodies[nav.anchor].giant?'　구름층 추정':'　근경 추정'):'고도  '+km(Math.max(0,height))+
      (id==='Moon'?'　위상 '+(phase*100).toFixed(1)+'%':'')
    const cloud=bodies[nav.anchor].giant
    const waiting=!!pending
    const status=waiting?'천체 지도 준비 중…':nav.flight?(cloud && nav.flight.type==='land'?'구름층 접근 중':messages[nav.flight.type]):point?
      (cloud?'구름층 위 관측':nav.site?bodies[nav.anchor].name+' 표면':'착륙 지점')+'　'+degrees(point.lat)+' / '+degrees(point.lon):
      nav.pivot?(compact.matches?'중심 회전 · 핀치로 거리 조절':'중심 회전 · 휠로 거리 조절'):(nav.tracking?'추적 중':'자유 비행')+'　'+km(nav.velocity(frame))+'/s'
    const viewKey=[id,mode,info,status,learning,Math.floor(ms/1000),values.names,values.numbers,ui.className].join('|')
    if(previous!==viewKey){
      previous=viewKey
      el('h1').textContent=body.name
      el('small').textContent=id.toUpperCase()
      el('#name').hidden=!values.names&&!ui.classList.contains('minimal')
      el('#numbers').hidden=!values.numbers
      el('#numbers').textContent=info
      el('#status').textContent=status
      el('#info h2').textContent=body.name+' · '+id
      el('#description').textContent=body.description+(body.giant?' 구름층 위 50~100km에서 비행합니다. 구름층의 간격·흐름·그림자는 시각적 추정입니다.':id==='Sun'?'':' 근거리 재질·요철과 대기 효과는 추정이며 관측 시각과 계산 지평선에 영향을 주지 않습니다.')
      const distance=nav.center(frame,id).length()
      const rows=[['적도 반지름',km(body.radius)],['중심 거리',km(distance)],['실제 각지름',angularSize(diameter(body.radius,distance))]]
      if(id!=='Sun'){
        const solar=frame.centers.Sun.clone().sub(frame.centers[id])
        rows.push(['중심 기준 일사량',flux(solar.length()).toFixed(2)+' W/m²'])
        rows.push(['중심 기준 태양 가림',maskLabel(solarMask(frame,id))])
      }
      // Landing fields use the surface normal. Show the corresponding radial
      // atlas location for comparisons with IAU feature coordinates.
      if(point && nav.anchor===id && (isSatellite(id)||id==='Moon')){
        const p=surfacePoint(id,{...point,height:0})
        rows.push(['지도 위도 · 동경',degrees(Math.atan2(p.z,Math.hypot(p.x,p.y)))+' / '+degrees(Math.atan2(p.y,p.x))])
      }
      el('#info dl').innerHTML=rows.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
      el('#site h3').textContent=body.giant?'구름층 관측 지점':'착륙 지점'
      el('#land').textContent=cloud?'구름층 위로 이동':'이곳에 착륙'
      form.hidden=id==='Sun'||id!==nav.anchor||!!nav.site||!!nav.flight
      el('#land').hidden=!nav.pin
      el('#return').hidden=!nav.site
      el('#cancel').hidden=!(waiting||nav.flight||nav.tracking||nav.pin)
    }
    requestAnimationFrame(draw)
  }
  // A URL can change even before the initial shared scene has finished loading.
  let startScene=shared
  do{
    const hash=location.hash
    const latest=decode(hash)
    if(latest)startScene=latest
    const ok=!startScene||await open(startScene)
    if(hash!==location.hash)continue
    if(!ok){
      recover('공유 장면의 관측 자료를 받지 못했습니다. 연결을 확인한 후 다시 시도하세요.')
      return
    }
    break
  }while(true)
  ui.hidden=false
  loading.hidden=true
  canvas.focus()
  if(!startScene)notify(invalid?'잘못된 장면 또는 지원하지 않는 버전입니다. 기본 화면을 엽니다.':compact.matches?'스틱으로 이동 · 드래그로 시선 변경 · 탭으로 지점 선택':'F1 · 조작 안내　드래그 · 시선　클릭 · 착륙 지점')
  // Explicit scene links and dated observations go straight to their destination.
  if(!location.hash&&!params.has('utc')&&!params.has('body')){
    let seen=false
    try{seen=localStorage.getItem(introKey)==='seen'}catch{/* no storage */}
    if(!seen)showHelp()
  }
  requestAnimationFrame(draw)
}
start().catch(error=>{
  recover('관측 자료를 받지 못했습니다. 인터넷 연결을 확인한 후 다시 시도하세요.')
  console.warn(error)
})
