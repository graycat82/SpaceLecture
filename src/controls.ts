import {dragScale,preferences} from './bindings'
import type {Navigation} from './navigation'

const get=(id:string)=>document.getElementById(id)!
export const compact=matchMedia('(pointer:coarse), (max-width:760px)')

// Keep one instance of each clock control and its existing event handlers.
export function layout(hide:()=>void){
  const read=get('read-time'),study=get('study')
  const fields=['reverse','instant','zone','rate','custom','now'].map(get)
  const instant=get('instant') as HTMLInputElement
  const full=get('fullscreen')
  function arrange(){
    if(compact.matches){
      get('time-inputs').append(...fields)
      get('screen').prepend(study)
    }else{
      read.before(...fields)
      get('minimal').before(study)
      read.textContent='탐색'
      read.setAttribute('aria-label','시간 탐색')
    }
  }
  arrange()
  compact.addEventListener('change',arrange)
  // Keep the scrollable sheet above the virtual keyboard.
  function viewport(){
    const v=window.visualViewport
    if(!v||v.scale!==1)return
    document.documentElement.style.setProperty('--view-height',v.height+'px')
    document.documentElement.style.setProperty('--view-top',v.offsetTop+'px')
    if(document.activeElement?.matches('section input'))document.activeElement.scrollIntoView({block:'nearest'})
  }
  viewport()
  window.visualViewport?.addEventListener('resize',viewport)
  window.visualViewport?.addEventListener('scroll',viewport)
  const label=()=>{full.textContent=document.fullscreenEnabled?(document.fullscreenElement?'전체 화면 종료':'전체 화면'):'화면 숨김'}
  label()
  document.addEventListener('fullscreenchange',label)
  full.onclick=async()=>{
    if(!document.fullscreenEnabled)return hide()
    try{
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }catch{hide()}
  }
  return ({pivot,speed}:Navigation)=>{
    if(!compact.matches)return
    const text=instant.value.padEnd(19,':00').replace('T',' ')+' '+get('zone').textContent+'\n'+get('play-state').textContent
    if(read.textContent!==text){
      read.textContent=text
      read.setAttribute('aria-label','시간 탐색 '+text)
    }
    const pilot=get('pilot')
    const meter=get('adjust').querySelector('output')!
    const value=pivot?'확대':speed===1?'속도':'×'+Number(speed.toPrecision(2))
    if(meter.textContent!==value)meter.textContent=value
    if(pilot.classList.contains('pivot')!==pivot){
      pilot.classList.toggle('pivot',pivot)
      get('slower').setAttribute('aria-label',pivot?'축소':'속도 감소')
      get('faster').setAttribute('aria-label',pivot?'확대':'속도 증가')
    }
  }
}

// Canvas contacts, joystick and lift each own their pointer IDs. Never convert
// the last finger of a pinch or a cancelled gesture into a landing tap.
export function controls(canvas:HTMLCanvasElement,nav:Navigation,close:()=>void,
  pick:(x:number,y:number)=>void,interrupt:()=>void,restore:()=>void){
  const ui=document.querySelector('main')!
  const points=new Map<number,{x:number;y:number;tap:boolean;start:number}>()
  const axis={x:0,y:0,lift:0}
  // The stick contributes an analogue vector to the same movement path as WASD.
  const pad=get('stick'),knob=pad.querySelector('i')!
  let mouse=false
  let driver:number|undefined,lift:number|undefined
  function release(){
    driver=undefined
    axis.x=axis.y=0
    knob.style.transform=''
  }
  function reset(){
    release()
    points.clear()
    lift=undefined
    axis.lift=0
  }
  for(const event of ['blur','pagehide','orientationchange'])window.addEventListener(event,reset)
  document.addEventListener('visibilitychange',reset)
  canvas.addEventListener('webglcontextlost',reset)
  function steer(e:PointerEvent){
    if(e.pointerId!==driver)return
    const r=pad.getBoundingClientRect()
    const dx=e.clientX-r.left-r.width/2,dy=e.clientY-r.top-r.height/2
    const length=Math.hypot(dx,dy),scale=Math.max(length,r.width*.32)
    axis.x=length<5?0:dx/scale
    axis.y=length<5?0:dy/scale
    knob.style.transform='translate('+axis.x*25+'px,'+axis.y*25+'px)'
  }
  pad.onpointerdown=e=>{
    if(driver!==undefined)return
    driver=e.pointerId
    pad.setPointerCapture(driver)
    interrupt()
    steer(e)
  }
  pad.onpointermove=steer
  pad.onlostpointercapture=pad.onpointerup=pad.onpointercancel=e=>{if(e.pointerId===driver)release()}
  for(const button of document.querySelectorAll<HTMLElement>('#lift button')){
    button.onpointerdown=e=>{
      if(lift!==undefined)return
      lift=e.pointerId
      button.setPointerCapture(lift)
      interrupt()
      axis.lift=Number(button.dataset.lift)
    }
    button.onpointerup=button.onlostpointercapture=button.onpointercancel=e=>{
      if(e.pointerId===lift){lift=undefined;axis.lift=0}
    }
  }
  function adjust(step:number){
    // Follow the desktop wheel convention in both camera modes.
    if(nav.pivot)nav.zoom(2**(-step/4))
    else nav.speed=Math.max(.05,Math.min(1000,nav.speed*2**(step/2)))
  }
  get('slower').onclick=()=>adjust(-1)
  get('faster').onclick=()=>adjust(1)
  canvas.onwheel=e=>{
    if(e.ctrlKey)return
    e.preventDefault()
    const {wheel,reverse}=preferences()
    adjust(Math.sign(e.deltaY)*(reverse?1:-1)*wheel/100)
  }
  canvas.onpointerdown=e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return
    mouse=e.pointerType==='mouse'
    const dismiss=compact.matches&&!!document.querySelector('section:not([hidden])')
    close()
    canvas.focus({preventScroll:true})
    for(const p of points.values())p.tap=false
    points.set(e.pointerId,{x:e.clientX,y:e.clientY,tap:!dismiss&&!points.size&&driver===undefined&&lift===undefined,start:e.timeStamp})
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove=e=>{
    const p=points.get(e.pointerId)
    if(!p)return
    const dx=e.clientX-p.x,dy=e.clientY-p.y
    if(p.tap&&Math.hypot(dx,dy)<(e.pointerType==='touch'?8:4))return
    p.tap=false
    interrupt()
    if(points.size===2){
      const other=[...points.values()].find(q=>q!==p)!
      const distance=(x:number,y:number)=>Math.max(12,Math.hypot(x-other.x,y-other.y))
      nav.zoom(distance(p.x,p.y)/distance(e.clientX,e.clientY))
    }else if(points.size===1){
      // Orbiting moves the eye as well, reversing the apparent surface motion.
      const [x,y]=e.pointerType==='mouse'?dragScale(preferences(),nav.pivot):[.004,.004]
      nav.turn(dx*x,dy*y)
    }
    p.x=e.clientX
    p.y=e.clientY
  }
  // A cancelled gesture must not leave a parallel stick or lift contact latched.
  window.addEventListener('pointercancel',reset)
  canvas.onlostpointercapture=e=>{points.delete(e.pointerId)}
  canvas.onpointerup=e=>{
    const p=points.get(e.pointerId)
    points.delete(e.pointerId)
    if(!p?.tap||Math.hypot(e.clientX-p.x,e.clientY-p.y)>8)return
    if(e.pointerType!=='mouse'&&e.timeStamp-p.start>450)return
    if(ui.hidden||(compact.matches&&ui.classList.contains('minimal')))return restore()
    interrupt()
    pick(e.clientX,e.clientY)
  }
  canvas.ondblclick=()=>{if(mouse&&nav.pin&&!ui.hidden)get('land').click()}
  return {axis,reset}
}
