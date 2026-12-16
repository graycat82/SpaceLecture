import { KM_PER_AU, GeoVector, Body } from 'astronomy-engine'
import { Vector3 } from 'three'
import { bodies, type Target } from './display'
import { snapshot } from './ephemeris'
import { surfacePoint, type Frame } from './navigation'
import { localAxes, type Site } from './observer'
import { END, START } from './time'

export type World = 'Earth'|'Moon'
export const rad = Math.PI/180
export const companion = (world:World) => world==='Earth'?'Moon':'Earth'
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

// Topocentric airless directions in a body-fixed east/north/up basis.
export function observe(frame:Frame,world:World,site:Site) {
  const axes=localAxes(site.lat,site.lon)
  const origin=surfacePoint(world,site)
  const inv=frame.rotation[world].clone().transpose()
  function horizontal(id:Target) {
    const vector=(id==='Sun'?apparentSun(frame):frame.centers[id].clone()).sub(frame.centers[world]).applyMatrix3(inv).sub(origin)
    const altitude=Math.asin(clamp(vector.dot(axes.up)/vector.length()))
    const azimuth=(Math.atan2(vector.dot(axes.east),vector.dot(axes.north))+2*Math.PI)%(2*Math.PI)
    return {vector,altitude,azimuth,radius:Math.asin(bodies[id].radius/vector.length())}
  }
  const sun=horizontal('Sun'), other=horizontal(companion(world))
  const mask=eclipse(sun.vector,other.vector,bodies[companion(world)].radius)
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

export function correction(world:World,height:number,limb:number) {
  const r=bodies[world].radius
  const dip=Math.acos(r/(r+Math.max(0,height)))
  return dip+limb+(world==='Earth'?refraction(height):0)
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

export function findEvent(ms:number, direction:1|-1, world:World, site:Site, secondary:boolean, upper:boolean):EventResult {
  const hour=3600000
  const span=(world==='Earth'?48:840)*hour
  const end=Math.min(END-1,Math.max(START,ms+direction*span))
  const start=ms+direction*1000
  if((end-start)*direction<=0) return {message:'자료 범위 밖'}
  const height=(t:number)=>{
    const view=observe(snapshot(t),world,site)
    const target=secondary?view.other:view.sun
    return target.altitude+(upper?correction(world,site.height,target.radius):0)
  }
  // Conservative altitude rates in rad/ms, including the diurnal motion.
  const earth=world==='Earth'
  const event=crossing(start,end,earth?hour/6:hour*2,height,(earth?17:.8)*rad/hour)
  if(event){
    const labels=secondary?(earth?['월출','월몰']:['지구가 뜨는 시각','지구가 지는 시각']):['일출','일몰']
    return {...event,message:labels[event.rising?0:1]}
  }
  if(Math.abs(end-ms)<span) return {message:'자료 범위 부족 · 1900~2100 UTC'}
  if(world==='Earth' && !secondary && Math.abs(site.lat)>65*rad)
    return {message:height(start)>0?'백야 · 48시간 동안 해가 지지 않습니다.':'극야 · 48시간 동안 해가 뜨지 않습니다.'}
  return {message:(world==='Earth'?'48시간':'35일')+' 내 지평선 통과 없음'}
}
