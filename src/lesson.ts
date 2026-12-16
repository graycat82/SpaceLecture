import { groups } from './systems'
import { Matrix4, Vector3 } from 'three'
import { bodies, guides, keys, settings, type Settings } from './display'
import { floorHeight, Navigation, type Frame } from './navigation'
import { observe, rad, refraction, apparentSun, companionsOf } from './observation'
import { accepts, END, START } from './time'
import type { ClockState } from './timeline'

export interface Lesson {
  v:1
  ms:number
  pose:ReturnType<Navigation['pose']>
  clock:ClockState
  display:Settings
  fov:3|38
  learning:boolean
  fixed:boolean
}

export const fragment=(s:Lesson)=>'#scene='+encodeURIComponent(JSON.stringify(s))
const between=(x:number,min:number,max:number)=>Number.isFinite(x)&&x>=min&&x<=max
const vector=(v:number[],n:number)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite)

// URL fragments and browser storage are untrusted. Only copy supported fields.
export function decode(hash:string):Lesson|undefined{
  if(!hash.startsWith('#scene=')||hash.length>6000)return
  try{
    const s:Lesson=JSON.parse(decodeURIComponent(hash.slice(7)))
    const {v,ms,pose:p,clock:c,display,fov,learning,fixed}=s
    if(v!==1||!Number.isInteger(ms)||!between(ms,START,END-1))return
    const {anchor,selected,offset,rotation,site,yaw,pitch,tracking,earthView,speed}=p
    if(![anchor,selected,c.watch].every(id=>typeof id==='string'&&Object.hasOwn(bodies,id)))return
    if(!vector(offset,3)||!between(Math.hypot(...offset),bodies[anchor].polar,1e14)||
      !vector(rotation,4)||Math.abs(Math.hypot(...rotation)-1)>1e-5||
      !between(yaw,-1e9,1e9)||!between(pitch,-Math.PI/2,Math.PI/2)||!between(speed,.05,1000))return
    const {group='one',pivot=false}=p
    if(!groups.includes(group)||typeof pivot!=='boolean'||(pivot&&(site||tracking||earthView||anchor!==selected)))return
    if(earthView&&(anchor!=='Moon'||selected!=='Moon'||site!==null))return
    if(site!==null&&(anchor==='Sun'||!between(site.lat,-Math.PI/2,Math.PI/2)||
      !between(site.lon,-Math.PI,Math.PI)||!between(site.height,floorHeight(anchor),100)))return
    if(fov!==38&&!(site&&fov===3))return
    const {zone,rate,watch,upper,horizon,solar,keep,rule}=c
    if(keep!==undefined&&typeof keep!=='boolean')return
    if(rule!==undefined&&!accepts(rule,ms,rate))return
    if(horizon!==undefined&&!['center','upper','disc','lower'].includes(horizon))return
    if((zone!=='KST'&&zone!=='UTC')||!Number.isFinite(rate)||!between(Math.abs(rate),.01,31556952))return
    if(watch!=='Sun'&&(!site||!companionsOf(anchor).includes(watch)))return
    // Older share links inherit the default shading level.
    for(const k of Object.keys(guides))if(!Object.hasOwn(display,k))Object.assign(display,{[k]:false})
    if(display && !Object.hasOwn(display,'detail'))display.detail=true
    if(![tracking,earthView,learning,fixed,upper,solar,...keys.map(k=>display[k])].every(x=>typeof x==='boolean'))return
    const clean=settings(false)
    for(const key of keys)clean[key]=display[key]
    return {v,ms,pose:{anchor,selected,group,pivot,offset,rotation,site:site&&{lat:site.lat,lon:site.lon,height:site.height},
      yaw,pitch,tracking,earthView,speed},clock:{zone,rate,watch,upper,horizon,solar,keep,rule:rule && (rule.kind==='stop'?{kind:rule.kind,at:rule.at}:{kind:rule.kind,start:rule.start,end:rule.end})},display:clean,fov,learning,fixed}
  }catch{return}
}

const nasa='https://science.nasa.gov/'
const seasons='https://nrc.canada.ca/en/certifications-evaluations-standards/canadas-official-time/when-do-seasons-start'
const polar=nasa+'earth/earth-observatory/months-in-the-midnight-sun-154342/'
function entry(title:string,date:string,rate:number,note:string,source:string){
  return {title,ms:Date.parse(date+'Z'),rate,note,source}
}
export const lessons={
  solar:entry('개기일식','2024-04-08T18:40:01',10,'미국 텍사스에서 달이 태양을 완전히 가립니다. 재생해 어느 가장자리부터 빛이 돌아오는지 살펴보세요.',
    'https://eclipse.gsfc.nasa.gov/SEpath/SEpath2001/SE2024Apr08Tpath.html'),
  lunar:entry('개기월식','2022-11-08T10:59:09',300,'지구 본그림자 안에서 붉어진 달이 점차 밝아지는 모습을 관찰하세요.',
    'https://eclipse.gsfc.nasa.gov/LEplot/LEplot2001/LE2022Nov08T.pdf'),
  spring:entry('춘분','2025-03-20T09:01',86400,'낮과 밤의 경계가 두 극을 지납니다. 이후 북극의 낮이 길어집니다.',seasons),
  summer:entry('하지','2025-06-21T02:42',3600,'북극이 밝은 쪽으로 기울어 북반구의 낮이 길어집니다.',seasons),
  autumn:entry('추분','2025-09-22T18:19',86400,'낮과 밤의 경계가 두 극을 지납니다. 이후 남극의 낮이 길어집니다.',seasons),
  winter:entry('동지','2025-12-21T15:03',3600,'남극이 밝은 쪽으로 기울어 남반구의 낮이 길어집니다.',seasons),
  midnight:entry('백야','2025-06-22T00:02',300,'북위 78°의 자정입니다. 북쪽 지평선 위에서 태양이 다시 올라옵니다.',polar),
  dark:entry('극야','2025-12-21T11:58',300,'북위 78°의 정오입니다. 남쪽 하늘을 보며 시간 탐색에서 태양 고도가 음수인지 확인하세요.',polar),
  earth:entry('달에서 본 지구','2025-03-29T11:00',3600,'달 앞면에서 망원으로 지구를 봅니다. 밝은 원반 위를 지나는 대륙을 살펴보세요.',nasa+'moon/facts/'),
  mars:entry('화성 일몰','2025-01-01T00:00',30,'적도에서 서쪽을 봅니다. 지평선으로 내려가는 태양 둘레의 푸른빛은 근사 표현입니다.',
    nasa+'solar-system/planets/mars/what-does-a-sunrise-sunset-look-like-on-mars/'),
  jupiter:entry('목성 위성 그림자','2025-01-01T05:00',300,'구름 띠 위에서 위성이 드리운 작고 둥근 그림자가 이동합니다.',nasa+'photojournal/the-shadow-of-io/'),
  saturn:entry('토성 고리 그림자','2017-06-15T12:00',86400,'고리와 행성 표면을 가로지르는 어두운 띠의 위치를 구별해 보세요.',nasa+'resource/me-and-my-shadow/'),
}
export type LessonId=keyof typeof lessons

// Construct the pose from the same ephemeris snapshot used for the first frame.
export function preset(id:LessonId,f:Frame):Lesson{
  const display=settings(false)
  const clock:ClockState={zone:'UTC',rate:lessons[id].rate,upper:true,solar:true,watch:'Sun'}
  let nav:Navigation
  if(id==='lunar')nav=new Navigation(f,'Moon')
  else if(id==='jupiter')nav=new Navigation(f,'Jupiter',.23,3.7)
  else if(id==='saturn'){
    // View the winter hemisphere from below the rings, away from their shadow cone.
    nav=new Navigation(f,'Saturn')
    const north=new Vector3(0,0,1).applyMatrix3(f.rotation.Saturn)
    nav.offset.projectOnPlane(north).normalize().applyAxisAngle(north,.45)
      .addScaledVector(north,-.32).setLength(bodies.Saturn.radius*5)
    nav.rotation.setFromRotationMatrix(new Matrix4().lookAt(nav.offset,new Vector3(),north))
  }
  else if(['spring','summer','autumn','winter'].includes(id)){
    nav=new Navigation(f,'Earth')
    const north=new Vector3(0,0,1).applyMatrix3(f.rotation.Earth)
    const sun=apparentSun(f).sub(f.centers.Earth)
    nav.offset.crossVectors(sun,north).setLength(bodies.Earth.radius*4.5)
    nav.rotation.setFromRotationMatrix(new Matrix4().lookAt(nav.offset,new Vector3(),north))
    display.axis=display.equator=true
    display.clouds=false
  }else{
    const world=id==='mars'?'Mars':id==='earth'?'Moon':'Earth'
    nav=new Navigation(f,world)
    const sun=apparentSun(f,world).sub(f.centers[world]).applyMatrix3(f.rotation[world].clone().transpose())
    // At the Martian equator set the local solar hour angle just before sunset.
    const west=(Math.atan2(sun.y,sun.x)+89.4*rad+3*Math.PI)%(2*Math.PI)-Math.PI
    const lat=id==='solar'?31.72:world==='Earth'?78:0
    const lon=id==='solar'?-97.37*rad:id==='mars'?west:0
    nav.site={lat:lat*rad,lon,height:floorHeight(world)}
    const {sun:disc,other}=observe(f,world,nav.site)
    if(id==='earth'){
      clock.watch='Earth'
      nav.face(other.azimuth,other.altitude)
    }else if(id==='solar')nav.face(disc.azimuth,disc.altitude+refraction(nav.site.height,disc.altitude))
    else nav.face(disc.azimuth,id==='midnight'?6*rad:2*rad)
    nav.update(f,0,new Set())
  }
  return {v:1,ms:f.ms,pose:nav.pose(),clock,display,fov:id==='solar'||id==='earth'?3:38,learning:false,fixed:false}
}
