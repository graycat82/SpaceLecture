import { eventPanel } from './eventPanel'
import { reflector } from './lighting'
import { maskLabel } from './occultation'
import { accepts, type Rule, END, START, shift, SimulationClock, utcTime, wallTime, type Zone, type steps } from './time'
import { localSun, solarHour, type Frame, type Navigation } from './navigation'
import { bodies, spinSign, type SceneTarget } from './display'
import { findEvent, companionsOf, observe, horizonMargin, rad, type Horizon } from './observation'
import type { Site } from './observer'
export { crossing } from './observation'

// Keep the geometric-centre shortcut on the same solver as the panel.
export function solarCrossing(ms:number,direction:1|-1,id:'Earth'|'Moon',site:Site){
  const event=findEvent(ms,direction,id,site,false,false)
  if(event.ms!==undefined)return {ms:event.ms,rising:event.rising}
}

export type ClockState={
  zone:Zone; rate:number; watch:SceneTarget; upper:boolean; solar:boolean
  keep?:boolean; rule?:Rule
  horizon?:Horizon // v1 links without this field use the legacy upper flag.
}

export function timeline(initial:number, stopped:boolean, notify:(s:string)=>void, onSeek:()=>void) {
  const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
  const input=get<HTMLInputElement>('instant')
  const rate=get<HTMLSelectElement>('rate')
  const custom=get<HTMLInputElement>('custom')
  const slider=get<HTMLInputElement>('scrub')
  const unit=get<HTMLSelectElement>('unit')
  let zone:Zone='KST', direction=1, paused=stopped
  let clock=new SimulationClock(initial,performance.now(),paused?0:1)
  let waiting=false, suspended=false, base=initial, edited=false
  const speed=()=>rate.value==='custom'?Math.max(.01,Math.min(31556952,Number(custom.value)||1)):+rate.value
  const current=()=>clock.at(performance.now())
  const from=get<HTMLInputElement>('from'),until=get<HTMLInputElement>('until')
  const keep=get<HTMLInputElement>('keep'),range=get<HTMLInputElement>('speed-range')
  const stamp=(t:number)=>wallTime(t,zone).slice(0,19)
  const read=(field:HTMLInputElement)=>utcTime(field.value+(field.value.length===16?':00':'')+'.000',zone)
  function describe(){
    const r=clock.rule
    get('rule-status').textContent=r?zone+' · '+(r.kind==='stop'?'정지 '+stamp(r.at):'반복 '+stamp(r.start)+' ~ '+stamp(r.end)):''
  }
  function playIcon(stop:boolean){
    const button=get('play')
    const label=stop?'재생':'일시정지'
    if(button.getAttribute('aria-label')===label)return
    button.querySelector('path')!.setAttribute('d',stop?'M7 4l12 8-12 8Z':'M8 5v14M16 5v14')
    button.setAttribute('aria-label',label)
  }
  function playback(stop:boolean) {
    const now=performance.now(),ms=clock.at(now),rule=clock.rule
    if(rule && (!accepts(rule,ms,direction)||(!stop&&rule.kind==='stop'&&ms===rule.at))){
      clock=new SimulationClock(ms,now,0)
      describe()
      notify('시간 규칙을 해제했습니다.')
    }
    range.value=String(Math.log10(speed()))
    range.setAttribute('aria-valuetext','×'+speed())
    if(!stop)panel.stop()
    paused=stop
    clock.setRate(now,paused||suspended||waiting?0:direction*speed())
    playIcon(paused)
    get('reverse').setAttribute('aria-pressed',String(direction<0))
    get('fast').hidden=paused||speed()<86400
  }
  const toggle=()=>playback(!paused)
  // A whole scrub gesture is one edit. Internal restores and rule updates
  // must not replace the user's last position in time.
  const undo=get<HTMLButtonElement>('undo-time')
  let previous=initial
  undo.onclick=()=>seek(previous)
  get('jump-events').onclick=()=>get('passage-prev').focus()
  function seek(ms:number,rule=clock.rule,restoring=false,origin=current()) {
    if(!restoring&&ms!==origin){
      previous=origin
      undo.disabled=false
      undo.title=stamp(previous)+' '+zone
    }
    if(!restoring)onSeek()
    panel.stop()
    edited=true
    if(rule&&!accepts(rule,ms,direction)){rule=undefined;notify('범위를 벗어나 시간 규칙을 해제했습니다.')}
    clock=new SimulationClock(ms,performance.now(),0,rule)
    describe()
    playback(true)
    input.value=wallTime(ms,zone).slice(0,19)
  }
  function limits() {
    input.min=wallTime(START,zone).slice(0,19)
    input.max=wallTime(END-1,zone).slice(0,19)
    input.setAttribute('aria-label',zone+' 날짜와 시간')
    get('zone').textContent=zone
    if(!undo.disabled)undo.title=stamp(previous)+' '+zone
  }
  function fields(){
    const r=clock.rule,t=current()
    from.value=stamp(r?.kind==='loop'?r.start:t)
    until.value=stamp(r?r.kind==='loop'?r.end:r.at:shift(t,zone,'hour',direction))
    describe()
  }
  limits()
  fields()
  get('rules').ontoggle=()=>{if(get<HTMLDetailsElement>('rules').open&&!clock.rule)fields()}
  range.oninput=()=>{
    rate.value='custom'
    custom.hidden=false
    custom.value=String(Math.min(31556952,Number((10**Number(range.value)).toPrecision(5))))
    playback(false)
  }
  function apply(kind:Rule['kind']){
    try{
      const t=current()
      const r:Rule=kind==='loop'?{kind,start:read(from),end:read(until)}:{kind,at:read(until)}
      if(!accepts(r,t,direction)||(r.kind==='stop'&&r.at===t))throw Error()
      seek(t,r,false,t)
      notify('설정 완료 · 재생 버튼으로 시작하세요.')
    }catch{notify(kind==='loop'?'현재 시각을 포함하는 시작 < 목표 구간을 지정하세요.':'재생 방향에 있는 목표를 지정하세요.')}
  }
  get('loop').onclick=()=>apply('loop')
  get('stop-at').onclick=()=>apply('stop')
  function clear(){
    clock=new SimulationClock(current(),performance.now(),0)
    playback(paused)
    describe()
  }
  get('clear-rule').onclick=clear
  get('play').onclick=toggle
  get('reverse').onclick=()=>{ direction*=-1; playback(false) }
  get('zone').onclick=()=>{zone=zone==='KST'?'UTC':'KST'; limits();fields();input.value=wallTime(current(),zone).slice(0,19)}
  rate.onchange=()=>{custom.hidden=rate.value!=='custom'; playback(false)}
  custom.onchange=()=>{custom.value=String(speed()); playback(false)}
  get('precise').onclick=()=>{rate.value='1'; custom.hidden=true; playback(false)}
  get('now').onclick=()=>{
    clear()
    seek(Date.now())
    if(keep.checked)playback(false)
    else {direction=1;get('precise').click()}
  }
  input.onchange=()=>{
    try {
      const wall=input.value.length===16?input.value+':00':input.value
      seek(utcTime(wall+'.000',zone))
    } catch {
      input.value=wallTime(current(),zone).slice(0,19)
      notify('1900~2100년 UTC 범위의 날짜를 입력하세요.')
    }
  }
  function step(amount:number,field=unit.value as keyof typeof steps) {
    seek(shift(current(),zone,field,amount))
  }
  for(const btn of document.querySelectorAll<HTMLButtonElement>('[data-step]'))
    btn.onclick=()=>step(+btn.dataset.step!,btn.dataset.unit as keyof typeof steps)
  for(const control of [unit,input]) control.onwheel=e=>{
    if(e.ctrlKey)return
    e.preventDefault()
    step(-Math.sign(e.deltaY))
  }
  // A relative timeline uses the drag origin, never the previous input value.
  slider.onpointerdown=()=>{base=current()}
  slider.oninput=()=>seek(shift(base,zone,unit.value as keyof typeof steps,+slider.value),clock.rule,false,base)
  slider.onchange=()=>{slider.value='0'; base=current()}
  slider.onfocus=()=>{base=current()}
  // Context loss and a background tab may overlap. Resume only after both clear.
  function suspend(lost:boolean,frameMs:number){
    const blocked=lost||document.hidden
    if(blocked===suspended)return
    // A visibility event can arrive between animation frames. Freeze the displayed
    // instant, not a later wall-clock sample that was never shown to the observer.
    if(blocked&&!paused&&!waiting&&!edited)
      clock=new SimulationClock(frameMs,performance.now(),0,clock.rule)
    suspended=blocked
    playback(paused||clock.rule?.kind==='stop'&&current()===clock.rule.at)
    if(!blocked&&!paused)notify('중단된 동안 시계를 정지했습니다.')
  }
  let lastWorld:SceneTarget|undefined
  const watched=()=>watch.selectedOptions[0]?.dataset.id as SceneTarget|undefined
  const watch=get<HTMLSelectElement>('watch')
  const criterion=get<HTMLSelectElement>('criterion')
  const basis=()=>criterion.value as Horizon
  const readings=get('readings')
  let lastReading=''
  const angle=(x:number)=>(x/rad).toFixed(2)+'°'
  const panel=eventPanel(watched,basis,()=>zone,seek,notify)
  playback(stopped)
  return {
    toggle,seek,playIcon,schedule:panel.schedule,cancelSearch:panel.stop,
    // Freeze the exact sampled instant. Overlapping tab suspension keeps its own gate.
    wait(on:boolean,ms:number){
      if(waiting===on)return
      waiting=on
      clock=new SimulationClock(ms,performance.now(),0,clock.rule)
      playback(paused)
    },
    suspend,
    watched,
    velocity:()=>paused||suspended?0:direction*speed(),
    state:():ClockState=>({zone,rule:clock.rule,keep:keep.checked,rate:direction*speed(),watch:watched()??'Sun' as SceneTarget,
      upper:basis()==='upper',horizon:basis(),solar:get<HTMLInputElement>('showSolar').checked}),
    restore(state:ClockState,ms:number){
      zone=state.zone
      direction=Math.sign(state.rate)
      limits()
      rate.value=String(Math.abs(state.rate))
      if(!rate.value)rate.value='custom'
      custom.hidden=rate.value!=='custom'
      custom.value=String(Math.abs(state.rate))
      criterion.value=state.horizon??(state.upper?'upper':'center')
      get<HTMLInputElement>('showSolar').checked=state.solar
      keep.checked=state.keep??false
      clock=new SimulationClock(ms,performance.now(),0)
      seek(ms,state.rule,true)
      fields()
    },
    selectWatch(id:SceneTarget){
      watch.selectedIndex=Math.max(0,Array.from(watch.options).findIndex(o=>o.dataset.id===id))
      lastReading=''
    },
    takeEdit() {
      const changed=edited
      edited=false
      return changed
    },
    at(now:number,sample?:number,clipPaused=false){
      // The passage owns the paused clock until manual takeover or exit.
      if(sample!==undefined)clock=new SimulationClock(sample,now,0)
      const ms=clock.at(now)
      get('uncertainty').hidden=ms<Date.UTC(2050,0,1)
      if(!paused && ((clock.rule?.kind==='stop'&&ms===clock.rule.at)||(clock.rule?.kind!=='loop'&&(direction>0 ? ms===END-1 : ms===START)))) playback(true)
      const state=get('play-state')
      const caption=sample!==undefined?'감상 '+(clipPaused?'정지':'재생'):
        (waiting?'대기':paused?'정지':'재생')+' · '+(direction>0?'정방향':'역방향')+' ×'+speed()
      if(state.textContent!==caption)state.textContent=caption
      if(!get('timeline').hidden){
        const delta=Math.trunc((ms-Date.now())/1000),seconds=Math.abs(delta)
        const text='현재보다 '+Math.floor(seconds/86400)+'일 '+new Date(seconds*1000).toISOString().slice(11,19)+(delta<0?' 전':' 후')
        if(get('difference').textContent!==text)get('difference').textContent=text
      }
      if(document.activeElement!==input) {
        const wall=wallTime(ms,zone).slice(0,19)
        if(input.value!==wall) input.value=wall
      }
      if(get<HTMLDetailsElement>('rules').open&&!get('timeline').hidden)
        get('zones').textContent=['UTC','KST'].map(z=>z+' '+wallTime(ms,z as Zone).slice(0,19).replace('T',' ')).join('\n')
      return ms
    },
    surface(frame:Frame, nav:Navigation) {
      const local=get('solar')
      const site=nav.site
      local.hidden=!site || !get<HTMLInputElement>('showSolar').checked
      get('observatory').hidden=!site
      get('jump-events').hidden=!site
      if(!site || nav.anchor==='Sun'){panel.update(frame.ms,nav);return}
      if(lastWorld!==nav.anchor){
        lastWorld=nav.anchor
        watch.replaceChildren(new Option('태양','Sun'))
        const group=companionsOf(nav.anchor)
        watch.hidden=!group.length
        for(const id of group){
          const option=new Option(bodies[id].name,group.length===1?'other':id)
          option.dataset.id=id
          watch.add(option)
        }
      }
      panel.update(frame.ms,nav)
      const secondary=watched(), horizon=basis()
      get('transit').hidden=nav.anchor!=='Mars'||!secondary
      const key=[frame.ms,site.lat,site.lon,site.height,nav.anchor,secondary,horizon].join('/')
      if(!get('timeline').hidden && key!==lastReading){
        lastReading=key
        const earth=nav.anchor==='Earth'
        const {sun,other,mask,normal,incidence,direct,transmission,reflected}=observe(frame,nav.anchor,site,secondary)
        const target=secondary?other:sun
        const source=reflector(nav.anchor)
        const rows=[
          ['중심 고도 · 방위각',angle(target.altitude)+' / '+angle(target.azimuth)],
          ['태양 입사각',angle(incidence)],
          ['광선에 수직 · 차폐 전',normal.toFixed(1)+' W/m²'],
          ['수평면 직달광',direct.toPrecision(4)+' W/m²'],
          ['고리 투과율',bodies[nav.anchor].ring?(transmission*100).toFixed(2)+'%':'해당 없음'],
          ['수평면 1차 반사광',reflected===undefined?'추정 제외':(source?bodies[source].name:'고리')+' · '+reflected.toPrecision(3)+' W/m²'],
          ['태양 가림',horizonMargin(nav.anchor,site,sun,'upper')<0?'지평선 아래':maskLabel(mask)],
        ]
        readings.innerHTML=rows.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
        get('basis').textContent=(horizon==='center'?'중심 · 수학적 지평선 기준':
          ({upper:'상단',disc:'중심',lower:'하단'}[horizon]+' · 타원체 지평선'+(earth?', 표준 굴절 반영':'')))+
          '. 고도는 굴절 전, 방위각은 북쪽부터 동쪽으로 잽니다. 지형·대기 감쇠 제외. 1차 반사광은 모행성·달·토성 고리의 근사값입니다. 추정 제외는 자료나 모델이 없는 경우입니다.'
      }
      const n=Math.floor(solarHour(localSun(frame,nav.anchor),site.lon,spinSign(nav.anchor))*3600)
      local.textContent='현지 태양시 '+new Date(n*1000).toISOString().slice(11,19)
    },
  }
}
