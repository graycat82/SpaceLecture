import { reflector } from './lighting'
import { maskLabel } from './occultation'
import { accepts, type Rule, END, START, shift, SimulationClock, utcTime, wallTime, type Zone, type steps } from './time'
import { localSun, solarHour, type Frame, type Navigation } from './navigation'
import { bodies, spinSign, type SceneTarget } from './display'
import { findEvent, marsTransit, companionsOf, observe, horizonMargin, rad, type Horizon } from './observation'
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

export function timeline(initial:number, stopped:boolean, notify:(s:string)=>void) {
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
  function playback(stop:boolean) {
    const now=performance.now(),ms=clock.at(now),rule=clock.rule
    if(rule && (!accepts(rule,ms,direction)||(!stop&&rule.kind==='stop'&&ms===rule.at))){
      clock=new SimulationClock(ms,now,0)
      describe()
      notify('시간 규칙을 해제했습니다.')
    }
    range.value=String(Math.log10(speed()))
    range.setAttribute('aria-valuetext','×'+speed())
    paused=stop
    clock.setRate(now,paused||suspended||waiting?0:direction*speed())
    get('play').querySelector('path')!.setAttribute('d',paused?'M7 4l12 8-12 8Z':'M8 5v14M16 5v14')
    get('play').setAttribute('aria-label',paused?'재생':'일시정지')
    get('reverse').setAttribute('aria-pressed',String(direction<0))
    get('fast').hidden=paused||speed()<86400
  }
  const toggle=()=>playback(!paused)
  function seek(ms:number,rule=clock.rule) {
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
      seek(t,r)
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
  slider.oninput=()=>seek(shift(base,zone,unit.value as keyof typeof steps,+slider.value))
  slider.onchange=()=>{slider.value='0'; base=current()}
  slider.onfocus=()=>{base=current()}
  // Context loss and a background tab may overlap. Resume only after both clear.
  function suspend(lost:boolean){
    const blocked=lost||document.hidden
    if(blocked===suspended)return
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
  const events=get('events')
  let searchKey=''
  const signature=(ms:number,world:SceneTarget,site:Site)=>[ms,world,site.lat,site.lon,site.height,watched(),basis(),zone].join('/')
  playback(stopped)
  return {
    toggle,seek,
    schedule(nav:Navigation,ms:number,jump:(t:number,id:SceneTarget)=>void){
      const {site,anchor:world}=nav
      if(!site||world==='Sun')return
      seek(ms)
      const selected=watched()??companionsOf(world)[0]
      const key=searchKey=signature(ms,world,site)
      events.textContent='검색 중…'
      // Paint the pending state before running the bounded crossing solver.
      requestAnimationFrame(()=>requestAnimationFrame(()=>{
        if(searchKey!==key)return
        events.textContent=zone+' · 시각을 선택하면 해당 방향을 봅니다.'
        try{
          const buttons:HTMLButtonElement[]=[]
          for(const id of ['Sun',selected] as SceneTarget[]){
            if(!id){
              const p=document.createElement('p')
              p.textContent=world==='Pluto'?'명왕성 위성 자료 미지원':'위성 없음'
              events.append(p)
              break
            }
            let t=ms
            const seen=new Set<boolean>()
            for(let i=0;i<2;i++){
              const result=findEvent(t,1,world,site,id!=='Sun',basis(),selected,Math.min(END-1,ms+189*86400000))
              if(result.ms===undefined||seen.has(result.rising)){
                const p=document.createElement('p')
                p.textContent=bodies[id].name+' · '+(result.ms===undefined?result.message:'반대 방향 교차 없음')
                events.append(p)
                break
              }
              seen.add(result.rising)
              const at=result.ms
              t=at
              const button=document.createElement('button')
              button.textContent=result.message+'　'+stamp(at).replace('T',' ')
              button.dataset.ms=String(at)
              button.onclick=()=>{if(searchKey===key)jump(at,id)}
              buttons.push(button)
            }
          }
          events.append(...buttons.sort((a,b)=>Number(a.dataset.ms)-Number(b.dataset.ms)))
        }catch{events.textContent='궤도 자료 부족 · 다시 시도하세요.'}
      }))
    },
    // Freeze the exact sampled instant. Overlapping tab suspension keeps its own gate.
    wait(on:boolean,ms:number){
      if(waiting===on)return
      waiting=on
      clock=new SimulationClock(ms,performance.now(),0,clock.rule)
      playback(paused)
    },
    suspend,
    watched,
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
      seek(ms,state.rule)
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
    at(now:number){
      const ms=clock.at(now)
      if(!paused && ((clock.rule?.kind==='stop'&&ms===clock.rule.at)||(clock.rule?.kind!=='loop'&&(direction>0 ? ms===END-1 : ms===START)))) playback(true)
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
      if(searchKey&&(!site||signature(frame.ms,nav.anchor,site)!==searchKey)){
        searchKey=''
        events.replaceChildren()
      }
      local.hidden=!site || !get<HTMLInputElement>('showSolar').checked
      get('observatory').hidden=!site
      if(!site || nav.anchor==='Sun') return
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
      const secondary=watched(), horizon=basis()
      get('transit').hidden=nav.anchor!=='Mars'||!secondary
      const key=[frame.ms,site.lat,site.lon,site.height,nav.anchor,secondary,horizon].join('/')
      if(!get('timeline').hidden && key!==lastReading){
        lastReading=key
        const earth=nav.anchor==='Earth'
        const {sun,other,mask,normal,incidence,direct,transmission,reflected}=observe(frame,nav.anchor,site,secondary)
        const target=secondary?other:sun
        const rows=[
          ['중심 고도 · 방위각',angle(target.altitude)+' / '+angle(target.azimuth)],
          ['태양 입사각',angle(incidence)],
          ['광선에 수직 · 차폐 전',normal.toFixed(1)+' W/m²'],
          ['수평면 직달광',direct.toPrecision(4)+' W/m²'],
          ['고리 투과율',bodies[nav.anchor].ring?(transmission*100).toFixed(2)+'%':'해당 없음'],
          ['수평면 1차 반사광',reflector(nav.anchor)||nav.anchor==='Saturn'?reflected.toPrecision(3)+' W/m²':'추정 제외'],
          ['태양 가림',horizonMargin(nav.anchor,site,sun,'upper')<0?'지평선 아래':maskLabel(mask)],
        ]
        readings.innerHTML=rows.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')
        get('basis').textContent=(horizon==='center'?'중심 · 수학적 지평선 기준':
          ({upper:'상단',disc:'중심',lower:'하단'}[horizon]+' · 타원체 지평선'+(earth?', 표준 굴절 반영':'')))+
          '. 고도는 굴절 전, 방위각은 북쪽부터 동쪽으로 잽니다. 지형·대기 감쇠 제외. 반사광은 지구·달, 목성의 위성, 토성 고리만 추정합니다.'
      }
      const n=Math.floor(solarHour(localSun(frame,nav.anchor),site.lon,spinSign(nav.anchor))*3600)
      local.textContent='현지 태양시 '+new Date(n*1000).toISOString().slice(11,19)
    },
    transit(nav:Navigation){
      const id=watched()
      if(!nav.site || nav.anchor!=='Mars' || (id!=='Phobos'&&id!=='Deimos'))return
      const ms=marsTransit(current(),nav.site,id)
      if(ms===undefined){notify('다음 3일의 지원 구간에 보이는 통과가 없습니다.');return}
      seek(ms)
      notify(bodies[id].name+' 태양면 통과 시작 · 실제 속도로 관측하세요.')
      return ms
    },
    find(nav: Navigation,sign:1|-1) {
      if(!nav.site || nav.anchor==='Sun') return
      const result=findEvent(current(),sign,nav.anchor,nav.site,!!watched(),basis(),watched())
      notify(result.message)
      if(result.ms!==undefined)seek(result.ms)
      return result.ms
    },
  }
}
