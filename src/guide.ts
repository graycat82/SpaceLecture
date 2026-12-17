import { bodies, guides, type Settings, type SceneTarget } from './display'
import { snapshot } from './ephemeris'
import type { Frame, Navigation } from './navigation'
import { displayAltitude } from './apparent'
import { companion, directions, horizonDip, rad } from './observation'
import { START, END } from './time'

// Perspective projection in the local east/north/up frame, independent of display scale.
export function project(az:number,alt:number,yaw:number,pitch:number,focal:number){
  const side=Math.sin(az-yaw)*Math.cos(alt),forward=Math.cos(az-yaw)*Math.cos(alt)
  const depth=forward*Math.cos(pitch)+Math.sin(alt)*Math.sin(pitch)
  if(depth<.1)return
  return [side*focal/depth,(forward*Math.sin(pitch)-Math.sin(alt)*Math.cos(pitch))*focal/depth]
}

export function createGuide(){
  const layer=document.getElementById('guide-layer')!
  const note=document.getElementById('path-note')!
  const main=layer.closest('main')!
  let previous='',sampleKey=''
  let samples:ReturnType<typeof directions>[]=[]
  return (frame:Frame,nav:Navigation,values:Settings,watch:SceneTarget|undefined,scope:boolean)=>{
    const {anchor:world,site}=nav
    const flags=(Object.keys(guides) as (keyof typeof guides)[]).map(k=>values[k])
    if(!site||world==='Sun'||nav.flight||!flags.some(Boolean)||main.hidden||main.classList.contains('minimal')){
      if(previous){layer.replaceChildren();previous='';note.textContent=''}
      return
    }
    const {yaw,pitch}=nav.pose(),w=innerWidth,h=innerHeight,ms=frame.ms
    const selected=watch??companion(world)
    const path=values.sunPath||values.moonPath&&selected
    const station=[world,site.lat,site.lon,site.height,selected].join('/')
    const key=[station,yaw,pitch,nav.roll,scope,w,h,values.air,...flags,path?ms:0].join('/')
    if(key===previous)return
    previous=key
    const focal=h/(2*Math.tan((scope?1.5:19)*rad))
    // Match the camera's temporary roll while tracking through the zenith.
    const c=Math.cos(nav.roll),s=Math.sin(nav.roll)
    const point=(az:number,alt:number)=>{
      const p=project(az,alt,yaw,pitch,focal)
      if(p)return [w/2+c*p[0]-s*p[1],h/2+s*p[0]+c*p[1]]
    }
    const parts:string[]=[]
    function text(p:number[]|undefined,label:string,offset=0){
      if(p&&p[0]>=0&&p[0]<=w&&p[1]>=0&&p[1]<=h)
        parts.push('<text x="'+p[0]+'" y="'+(p[1]+offset)+'">'+label+'</text>')
    }
    function line(points:(number[]|undefined)[],color:string){
      let d='',move=true
      for(const p of points){
        if(!p){move=true;continue}
        d+=(move?'M':'L')+p[0].toFixed(1)+' '+p[1].toFixed(1)
        move=false
      }
      if(d)parts.push('<path d="'+d+'" stroke="'+color+'"/>')
    }
    if(values.horizonLine)line(Array.from({length:361},(_,i)=>point(i*rad,-horizonDip(world,site,i*rad))),'#ddf7ff')
    if(values.compass)['북','동','남','서'].forEach((name,i)=>text(point(i*Math.PI/2,0),name,-12))
    if(values.ticks){
      const step=scope?1:10
      for(let i=0;i<360;i+=step)text(point(i*rad,0),i+'°',20)
      for(let i=-90;i<=90;i+=step)if(i)text(point(yaw,i*rad),'─ '+i+'°')
    }
    if(path){
      // Quantize the sample grid, but always insert the exact current position.
      const hours=Math.min(6,(bodies[world].period||1)*6,selected?bodies[selected].period*6:6)
      const stride=Math.round(hours*3600000/24),slot=Math.floor(ms/stride)
      const cache=station+'/'+slot
      if(sampleKey!==cache){
        samples=[]
        for(let i=-23;i<=24;i++){
          const t=(slot+i)*stride
          if(t>=START&&t<END)samples.push(directions(snapshot(t),world,site,selected))
        }
        sampleKey=cache
      }
      const current=directions(frame,world,site,selected)
      const index=Math.min(24,slot-Math.ceil(START/stride)+1)
      const series=samples.slice()
      series.splice(index,0,current)
      function trace(which:'sun'|'other',color:string){
        const points=series.map(s=>{
          const {azimuth,altitude}=s[which]
          return point(azimuth,displayAltitude(world,site!,values.air,altitude))
        })
        line(points,color)
        const p=points[index]
        if(p)parts.push('<circle data-object="'+which+'" cx="'+p[0]+'" cy="'+p[1]+'" r="6" stroke="'+color+'"/>')
      }
      if(values.sunPath)trace('sun','#ffd16d')
      if(values.moonPath&&selected)trace('other','#67e8ff')
      note.textContent='전후 약 '+hours.toFixed(1)+'시간 · 금색 태양'+(selected?' / 하늘색 '+bodies[selected].name:world==='Pluto'?' · 위성 자료 미지원':' · 동반 천체 없음')+' · 지평선 아래도 연장'
    }else note.textContent=selected?'':world==='Pluto'?'명왕성 위성 자료 미지원':'동반 천체 없음'
    layer.innerHTML=parts.join('')
  }
}
