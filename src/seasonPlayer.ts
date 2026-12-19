import { Matrix4, Vector3 } from 'three'
import { bodies, settings } from './display'
import { snapshot } from './ephemeris'
import { lessons } from './lesson'
import { Navigation, surfacePoint } from './navigation'
import { rad } from './observation'
import { orbits } from './orbits'
import type { createScene } from './scene'
import { orbitModel, seasonDay, seoul, sequence, solarPosition } from './season'
import { overlay } from './seasonOverlay'
import './season.css'

// One modal owns a temporary camera. The caller retains the live clock, pin,
// surface pose, display options and history without serializing a bookmark.
export function seasonPlayer(scene:Awaited<ReturnType<typeof createScene>>,restore:()=>void){
  const dialog=document.querySelector<HTMLDialogElement>('#season')!
  const svg=dialog.querySelector('svg')!
  const menu=dialog.querySelector('select')!,slider=dialog.querySelector('input')!
  const button=(id:string)=>dialog.querySelector<HTMLButtonElement>('#season-'+id)!
  const caption=dialog.querySelector<HTMLElement>('#season-caption')!
  const footer=dialog.querySelector<HTMLElement>('.season-bottom')!
  const play=button('play')
  const display={...settings(false),clouds:false}
  const keys=new Set<string>()
  let days:ReturnType<typeof seasonDay>[]=[]
  let cues:ReturnType<typeof sequence>=[]
  let orbit:ReturnType<typeof orbitModel>
  let nav:Navigation|undefined
  let index=0,elapsed=0,paused=false,ready=false,previous=''
  let generation=0
  let rollback:(()=>void)|undefined

  function select(i:number){
    index=i
    elapsed=0
    ready=false
    menu.selectedIndex=i
    caption.textContent=cues[i].caption
    button('prev').disabled=i===0
    button('next').disabled=i===cues.length-1
    if(paused)pause(true)
    previous=''
  }
  function pause(stop:boolean){
    paused=stop
    play.textContent=stop?'▶ 계속':'Ⅱ 일시정지'
  }
  function toggle(){
    if(index===cues.length-1&&elapsed>=cues[index].seconds)select(0)
    pause(!paused)
  }
  function move(step:number){
    if(nav&&cues[index+step])select(index+step)
  }
  menu.onchange=()=>select(menu.selectedIndex)
  button('prev').onclick=()=>move(-1)
  button('next').onclick=()=>move(1)
  button('restart').onclick=()=>{select(0);pause(false)}
  play.onclick=toggle
  slider.oninput=()=>{
    pause(true)
    elapsed=cues[index].seconds*slider.valueAsNumber/1000
  }
  dialog.onkeydown=e=>{
    if(!nav||e.target===menu||e.target===slider)return
    if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
      e.preventDefault()
      move(e.code==='ArrowLeft'?-1:1)
    }else if(e.code==='Space'){
      e.preventDefault()
      if(!e.repeat)toggle()
    }
  }
  function close(){
    if(!dialog.open)return
    generation++
    rollback?.()
    rollback=undefined
    nav=undefined
    dialog.close()
    svg.replaceChildren()
    restore()
  }
  dialog.oncancel=e=>{e.preventDefault();close()}
  button('close').onclick=close
  function fail(){
    nav=undefined
    caption.textContent='장면을 준비하지 못했습니다. 종료 후 다시 열어 주세요.'
    dialog.classList.add('waiting')
  }
  async function start(){
    const id=++generation
    rollback=orbits.checkpoint()
    dialog.classList.add('waiting')
    caption.textContent='서울의 일출과 일몰을 계산하고 있어요…'
    dialog.showModal()
    try{
      // The fixed 2025 dates share a single orbit block. A closed dialog must
      // not restart playback when its pending resource finishes.
      await orbits.prepare(lessons.spring.ms)
      if(id!==generation)return
      if(!cues.length){
        days=[seasonDay('summer'),seasonDay('winter')]
        orbit=orbitModel()
        cues=sequence(days[0],days[1])
        cues.forEach((c,i)=>menu.add(new Option((i+1)+' / '+cues.length+'　'+c.title)))
      }
      nav=new Navigation(snapshot(lessons.summer.ms),'Earth')
      dialog.classList.remove('waiting')
      select(0)
      pause(false)
      play.focus()
    }catch(error){
      if(id===generation){console.warn(error);fail()}
    }
  }
  // Only advance once a frame has reached the screen. Direct seeks and
  // sequential playback reconstruct the same pose from the selected cue.
  function draw(dt:number){
    if(!nav)return
    if(!paused&&ready){
      elapsed+=dt
      if(elapsed>=cues[index].seconds){
        if(index<cues.length-1)select(index+1)
        else{elapsed=cues[index].seconds;pause(true);play.textContent='▶ 다시 보기'}
      }
    }
    const cue=cues[index],p=elapsed/cue.seconds
    slider.value=String(Math.round(p*1000))
    const ms=Math.round(cue.from+(cue.to-cue.from)*p)
    const w=svg.clientWidth,h=svg.clientHeight,bottom=footer.offsetTop-10
    const key=[index,ms,w,h,bottom].join('/')
    if(previous===key)return
    const f=snapshot(ms)
    nav.site=undefined
    display.axis=cue.kind==='intro'||cue.kind==='globe'
    if(cue.kind==='sky'){
      nav.site=seoul
      const sun=solarPosition(f)
      nav.face(sun.az,Math.max(0,sun.alt))
      nav.update(f,0,keys)
    }else{
      const normal=orbit.normal
      const camera=orbit.eye.clone()
      const focal=h/(2*Math.tan(19*rad))
      if(cue.kind==='orbit'){
        // Frame the Sun and the true orbit without rotating with Earth's motion.
        const r=Math.min(w*.316,h*.35)
        camera.addScaledVector(normal,.30).setLength(orbit.summer.length()*focal/r)
        nav.offset.copy(camera).add(f.centers.Sun).sub(f.centers.Earth)
      }else{
        if(cue.kind==='intro')camera.copy(surfacePoint('Earth',seoul)).applyMatrix3(f.rotation.Earth)
        else camera.addScaledVector(normal,.55)
        const reserve=cue.kind==='globe'&&(h>=550||w<510)?72:12
        const r=Math.max(42,Math.min(w*.35,h*.30,bottom-h/2-reserve))
        nav.offset.copy(camera).setLength(bodies.Earth.radius*Math.hypot(1,focal/r))
      }
      nav.rotation.setFromRotationMatrix(new Matrix4().lookAt(camera,new Vector3(),normal))
    }
    ready=!!scene.draw(f,nav,display,true,dt)
    if(!ready)return
    overlay(svg,nav,f,cue,days,orbit,bottom)
    previous=key
  }
  return {dialog,start,close,draw(dt:number){
    // A failed educational overlay must not stop the application's frame loop.
    try{draw(dt)}catch(error){console.warn(error);fail()}
  }}
}
