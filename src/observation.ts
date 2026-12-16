import { KM_PER_AU, GeoVector, Body } from 'astronomy-engine'
import { Vector3 } from 'three'
import { bodies, catalog, parentOf, isSatellite, type SceneTarget as Target } from './display'
import { snapshot } from './ephemeris'
import { surfacePoint, type Frame } from './navigation'
import { localAxes, type Site } from './observer'
import { END, START } from './time'

export type World = Exclude<Target,'Sun'>
export const rad = Math.PI/180
const companions=new Map<Target,Target[]>(catalog.map(id=>[id,parentOf(id)==='Sun'
  ? catalog.filter(m=>id!=='Sun' && parentOf(m)===id) : [parentOf(id)]]))
export const companionsOf=(world:Target)=>companions.get(world)!
export const hasCompanion=(world:World)=>companionsOf(world).length>0
export const companion=(world:World)=>companionsOf(world)[0]
export const flux = (km:number) => 1361*(KM_PER_AU/km)**2
const clamp = (x:number) => Math.max(-1,Math.min(1,x))

// Intersect two apparent discs on the tangent plane. Handle containment before
// dividing by the separation, including a perfectly concentric annulus.
export function overlap(s:number, r:number, d:number) {
  if(d>=s+r) return {kind:'없음',fraction:0}
  if(d<=Math.abs(s-r)) return r>=s ? {kind:'개기',fraction:1} : {kind:'금환',fraction:(r/s)**2}
  const x=(d*d+s*s-r*r)/(2*d)
  const area=s*s*Math.acos(clamp(x/s))+r*r*Math.acos(clamp((d-x)/r))-d*Math.sqrt(Math.max(0,s*s-x*x))
  return {kind:'부분',fraction:Math.max(0,Math.min(1,area/(Math.PI*s*s)))}
}

export function eclipse(sun:Vector3, blocker:Vector3, radius:number) {
  const solar=Math.asin(bodies.Sun.radius/sun.length())
  const other=Math.asin(clamp(radius/blocker.length()))
  const separation=sun.angleTo(blocker)
  const result=blocker.length()<sun.length()?overlap(solar,other,separation):{kind:'없음',fraction:0}
  return {...result,solar,other,separation}
}

// Apparent solar direction includes annual aberration. Keep geometric
// ephemerides intact for orbital mechanics and energy normalization.
export function apparentSun(frame:Frame) {
  const p=GeoVector(Body.Sun,new Date(frame.ms),true)
  return new Vector3(p.x,p.y,p.z).multiplyScalar(KM_PER_AU).add(frame.centers.Earth)
}

// Use the strongest mask where several projected discs overlap.
export function solarMask(frame:Frame,world:World,offset=new Vector3()){
  const eye=frame.centers[world].clone().add(offset)
  const sun=apparentSun(frame).sub(eye)
  if(hasCompanion(world)){
    return companionsOf(world).map(id=>eclipse(sun,frame.centers[id].clone().sub(eye),bodies[id].radius))
      .reduce((a,b)=>a.fraction>=b.fraction?a:b)
  }
  return {kind:'미지원',fraction:0,solar:Math.asin(bodies.Sun.radius/sun.length()),other:0,separation:Math.PI}
}

// Topocentric airless directions in a body-fixed east/north/up basis.
export function observe(frame:Frame,world:World,site:Site,selected=companion(world)) {
  const axes=localAxes(site.lat,site.lon)
  const origin=surfacePoint(world,site)
  const inv=frame.rotation[world].clone().transpose()
  function horizontal(id:Target) {
    const vector=(id==='Sun'?apparentSun(frame):frame.centers[id].clone()).sub(frame.centers[world]).applyMatrix3(inv).sub(origin)
    const altitude=Math.asin(clamp(vector.dot(axes.up)/vector.length()))
    const azimuth=(Math.atan2(vector.dot(axes.east),vector.dot(axes.north))+2*Math.PI)%(2*Math.PI)
    return {vector,altitude,azimuth,radius:Math.asin(bodies[id].radius/vector.length())}
  }
  const sun=horizontal('Sun')
  const other=hasCompanion(world)?horizontal(selected):sun
  const mask=solarMask(frame,world,origin.applyMatrix3(frame.rotation[world]))
  const normal=flux(sun.vector.length())
  const incidence=Math.PI/2-sun.altitude
  const direct=normal*Math.max(0,Math.sin(sun.altitude))*(1-mask.fraction)
  return {sun,other,mask,normal,incidence,direct}
}

// Standard 34 arcminutes at sea level, attenuated with altitude. The visual
// atmosphere switch is independent of the chosen event definition.
export function refraction(height:number,elevation=0){
  return 34/60*rad*Math.exp(-height/8-Math.max(0,elevation)*16)
}

export type Horizon='center'|'upper'|'disc'|'lower'

// Transform the ellipsoid to a unit sphere, as in ground.frag. At tangency
// (origin · ray)² = (|origin|² - 1)|ray|². The forward ray is horizontal
// minus up * tan(dip); take the root pointing towards the surface.
export function horizonDip(world:World,site:Site,azimuth:number){
  if(site.height<=0)return 0
  const {radius,middle,polar}=bodies[world]
  const axes=new Vector3(radius,middle,polar)
  const origin=surfacePoint(world,site).divide(axes)
  const {up,north,east}=localAxes(site.lat,site.lon)
  const horizontal=north.multiplyScalar(Math.cos(azimuth)).addScaledVector(east,Math.sin(azimuth)).divide(axes)
  up.divide(axes)
  const k=origin.lengthSq()-1, u=origin.dot(up), h=origin.dot(horizontal)
  const a=u*u-k*up.lengthSq()
  const b=h*u-k*horizontal.dot(up)
  const c=h*h-k*horizontal.lengthSq()
  return Math.atan((b+Math.sqrt(Math.max(0,b*b-a*c)))/a)
}

// All angles are radians. Shift the apparent centre first, then apply the
// signed angular radius. The mathematical centre crossing remains airless.
export function horizonMargin(world:World,site:Site,target:ReturnType<typeof observe>['sun'],criterion:Horizon){
  if(criterion==='center')return target.altitude
  const bend=world==='Earth'?refraction(site.height,target.altitude):0
  const limb=criterion==='upper'?target.radius:criterion==='lower'?-target.radius:0
  return target.altitude+bend+limb+horizonDip(world,site,target.azimuth)
}

// Search in simulation time, independent of the rendered playback rate.
// When a slope bound is supplied, reduce the step near grazing contacts.
export function crossing(start:number,stop:number,step:number,height:(ms:number)=>number,rate=0) {
  const direction=Math.sign(stop-start)
  let left=start, before=height(left)
  while((stop-left)*direction>0) {
    const interval=rate?Math.min(step,Math.max(step/60,Math.abs(before)/rate)):step
    let right=left+direction*Math.min(Math.ceil(interval),Math.abs(stop-left))
    const after=height(right)
    if((before<0)!==(after<0)){
      while(Math.abs(right-left)>100){
        const mid=Math.round((left+right)/2)
        if((height(mid)<0)===(before<0)) left=mid
        else right=mid
      }
      return {ms:right,rising:(after-before)*direction>0}
    }
    left=right
    before=after
  }
}

type EventResult = {message:string} & ({ms:number;rising:boolean}|{ms?:undefined;rising?:undefined})

export function findEvent(ms:number, direction:1|-1, world:World, site:Site, secondary:boolean, basis:Horizon|boolean, selected=companion(world)):EventResult {
  const criterion=typeof basis==='boolean'?(basis?'upper':'center'):basis
  const hour=3600000
  if(secondary && !hasCompanion(world))return {message:'위성 자료 미지원'}
  // Search at least one local solar day. Mercury can reverse near perihelion.
  const days=secondary && selected==='Deimos'?6:isSatellite(world)?(world==='Nereid'?1:Math.ceil(1.2*bodies[world].period)):
    {Mercury:180,Venus:120,Earth:2,Moon:35,Mars:3,Jupiter:1,Saturn:1,Uranus:2,Neptune:2,Pluto:8}[world]
  const span=days*24*hour
  const end=Math.min(END-1,Math.max(START,ms+direction*span))
  const start=ms+direction*1000
  if((end-start)*direction<=0) return {message:'자료 범위 밖'}
  const height=(t:number)=>{
    const view=observe(snapshot(t),world,site,selected)
    const target=secondary?view.other:view.sun
    return horizonMargin(world,site,target,criterion)
  }
  // Conservative altitude rates in rad/ms, including the diurnal motion.
  const earth=world==='Earth'
  const period=secondary && isSatellite(selected)?bodies[selected].period*24*hour:span
  const cycle=Math.min(period,span)
  const step=Math.min(6*hour,cycle/288)
  const event=crossing(start,end,step,height,Math.PI*12/cycle)
  if(event){
    const labels=secondary?(earth?['월출','월몰']:[bodies[selected].name+' 떠오름',bodies[selected].name+' 저묾']):['일출','일몰']
    return {...event,message:labels[event.rising?0:1]}
  }
  if(Math.abs(end-ms)<span) return {message:'자료 범위 부족 · 1900~2100 UTC'}
  if(world==='Earth' && !secondary && Math.abs(site.lat)>65*rad)
    return {message:height(start)>0?'백야 · 48시간 동안 해가 지지 않습니다.':'극야 · 48시간 동안 해가 뜨지 않습니다.'}
  return {message:(earth?'48시간':days+'일')+' 내 지평선 통과 없음'}
}

// Search disc contacts independently of the display cadence. A conservative
// angular speed bound permits long steps away from conjunction, subsecond
// steps at contact. Only retain events above the local horizon.
export function marsTransit(ms:number,site:Site,id:'Phobos'|'Deimos'){
  const stop=Math.min(END-1,ms+3*86400000)
  function margin(t:number){
    const {sun,other}=observe(snapshot(t),'Mars',site,id)
    return Math.min(sun.altitude,sun.radius+other.radius-sun.vector.angleTo(other.vector))
  }
  let left=ms, a=margin(ms)
  while(left<stop){
    const right=Math.min(stop,left+Math.max(100,Math.min(900000,Math.floor(Math.abs(a)/.0000006))))
    const b=margin(right)
    if(a<0 && b>=0){
      let lo=left,hi=right
      while(hi-lo>50){
        const mid=Math.floor((lo+hi)/2)
        if(margin(mid)<0)lo=mid
        else hi=mid
      }
      return hi
    }
    a=b
    left=right
  }
}
