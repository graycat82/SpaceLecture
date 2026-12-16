import { END, START, shift, SimulationClock, utcTime, wallTime, type Zone, type steps } from './time'
import { localSun, solarHour, type Frame, type Navigation } from './navigation'
import { snapshot } from './ephemeris'
import { localAxes, type Site } from './observer'

// Bracket crossings in simulation time, even if playback skips an entire day.
export function crossing(start: number, stop: number, step: number, height: (ms:number)=>number) {
  const direction=Math.sign(stop-start)
  let left=start, before=height(left)
  while (direction*(stop-left)>0) {
    let right=left+direction*Math.min(step,Math.abs(stop-left))
    const after=height(right)
    if((before<0)!==(after<0)) {
      while(Math.abs(right-left)>500) {
        const mid=Math.round((left+right)/2)
        if ((height(mid)<0)===(before<0)) left=mid
        else right=mid
      }
      return { ms:right, rising:direction*(after-before)>0 }
    }
    left=right
    before=after
  }
}

export function solarCrossing(ms:number, direction:number, id:'Earth'|'Moon', site: Site) {
  const up=localAxes(site.lat,site.lon).up
  const hours=id==='Earth'?48:840
  const end=Math.min(END-1,Math.max(START,ms+direction*hours*3600000))
  return crossing(ms,end,id==='Earth'?600000:7200000,t=>localSun(snapshot(t),id).dot(up))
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
  let resume=false, base=initial, edited=false
  const speed=()=>rate.value==='custom'?Math.max(.01,Math.min(31556952,Number(custom.value)||1)):+rate.value
  const current=()=>clock.at(performance.now())
  function playback(stop:boolean) {
    paused=stop
    clock.setRate(performance.now(),paused?0:direction*speed())
    get('play').querySelector('path')!.setAttribute('d',paused?'M7 4l12 8-12 8Z':'M8 5v14M16 5v14')
    get('play').setAttribute('aria-label',paused?'재생':'일시정지')
    get('reverse').setAttribute('aria-pressed',String(direction<0))
    get('fast').hidden=paused||speed()<86400
  }
  const toggle=()=>playback(!paused)
  function seek(ms:number) {
    edited=true
    clock=new SimulationClock(ms,performance.now(),0)
    playback(true)
    input.value=wallTime(ms,zone).slice(0,19)
  }
  function limits() {
    input.min=wallTime(START,zone).slice(0,19)
    input.max=wallTime(END-1,zone).slice(0,19)
    input.setAttribute('aria-label',zone+' 날짜와 시간')
    get('zone').textContent=zone
  }
  limits()
  get('play').onclick=toggle
  get('reverse').onclick=()=>{ direction*=-1; playback(false) }
  get('zone').onclick=()=>{zone=zone==='KST'?'UTC':'KST'; limits();input.value=wallTime(current(),zone).slice(0,19)}
  rate.onchange=()=>{custom.hidden=rate.value!=='custom'; playback(false)}
  custom.onchange=()=>{custom.value=String(speed()); playback(false)}
  get('precise').onclick=()=>{rate.value='1'; custom.hidden=true; playback(false)}
  get('now').onclick=()=>{
    direction=1
    seek(Date.now())
    get('precise').click()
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
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) {resume=!paused;playback(true)}
    else if(resume){playback(false);notify('백그라운드 동안 시계를 정지했습니다.')}
  })
  playback(stopped)
  return {
    toggle,
    takeEdit() {
      const changed=edited
      edited=false
      return changed
    },
    at(now:number){
      const ms=clock.at(now)
      if(!paused && (direction>0 ? ms===END-1 : ms===START)) playback(true)
      if(document.activeElement!==input) {
        const wall=wallTime(ms,zone).slice(0,19)
        if(input.value!==wall) input.value=wall
      }
      return ms
    },
    surface(frame:Frame, nav:Navigation) {
      const local=get('solar')
      const site=nav.site
      local.hidden=!site || !get<HTMLInputElement>('showSolar').checked
      if(!site || nav.anchor==='Sun') return
      const n=Math.floor(solarHour(localSun(frame,nav.anchor),site.lon)*3600)
      local.textContent='현지 태양시 '+new Date(n*1000).toISOString().slice(11,19)
    },
    find(nav: Navigation) {
      if(!nav.site || nav.anchor==='Sun') return
      const event=solarCrossing(current(),direction,nav.anchor,nav.site)
      if(event) {seek(event.ms); notify('태양 중심 · '+(event.rising?'지평선 상승':'지평선 하강'))}
      else notify('탐색 구간 내 지평선 통과가 없습니다.')
      return event
    },
  }
}
