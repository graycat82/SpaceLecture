import { localAxes, type Site } from './observer'
import { AstroTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { bodies, type SceneTarget } from './display'
import { barycentric, orientation } from './ephemeris'
import type { Frame } from './navigation'

const c=299792.458
const cache=new WeakMap<Frame,Map<string,ReturnType<typeof observer>>>()

// The fixed site moves with the rotating body. Camera input is not a physical velocity.
function observer(frame:Frame,world:SceneTarget,eye:Vector3){
  const time=new AstroTime(new Date(frame.ms))
  const offset=eye.clone().sub(frame.centers[world])
  const local=offset.clone().applyMatrix3(frame.rotation[world].clone().transpose())
  function position(t:AstroTime){
    const p=barycentric(world,t)
    if(offset.length()<=bodies[world].radius+101)p.add(local.clone().applyMatrix3(orientation(world,t)))
    return p
  }
  const beta=position(time.AddDays(1/86400)).sub(position(time.AddDays(-1/86400))).divideScalar(2*c)
  const centers=new Map<SceneTarget,Vector3>()
  const origin=eye.clone()
  // Converged reception light time and stellar aberration (no gravitational deflection).
  function center(id:SceneTarget){
    const hit=centers.get(id)
    if(hit)return hit
    let ray=frame.centers[id].clone().sub(origin)
    let delay=ray.length()/c
    for(let n=0;n<4;n++){
      ray=barycentric(id,time.AddDays(-delay/86400)).sub(origin)
      const next=ray.length()/c
      if(Math.abs(next-delay)<1e-7)break
      delay=next
    }
    const range=ray.length()
    const transverse=beta.clone().projectOnPlane(ray)
    ray.multiplyScalar(Math.sqrt(1-transverse.lengthSq())).addScaledVector(transverse,range).add(origin)
    centers.set(id,ray)
    return ray
  }
  return {origin,center}
}

// Leave free-flight endpoints at their dynamical centres. Surface observers get
// the full correction, including parallax through subtraction of their own eye.
export function apparentCenter(frame:Frame,world:SceneTarget,id:SceneTarget,eye=frame.centers[world]){
  const raw=frame.centers[id]
  const distance=eye.distanceTo(frame.centers[world])
  const limit=Math.max(500000,2*bodies[world].radius)
  if(id===world||eye.distanceTo(raw)<=bodies[id].radius||distance>=2*limit)return raw
  let group=cache.get(frame)
  if(!group)cache.set(frame,group=new Map())
  // Keep centre and surface queries separate during whole-disc shadow checks.
  const key=distance===0?world:world+'@'
  let view=group.get(key)
  if(!view?.origin.equals(eye))group.set(key,view=observer(frame,world,eye))
  const corrected=view.center(id)
  return distance<=limit?corrected:corrected.clone().lerp(raw,distance/limit-1)
}

// Standard horizon refraction. Event criteria choose independently of the visual switch.
export function refraction(height:number,elevation=0){
  return 34/60*(Math.PI/180)*Math.exp(-height/8-Math.max(0,elevation)*16)
}

export function displayAltitude(world:SceneTarget,site:Site,air:boolean,altitude:number){
  return altitude+(world==='Earth'&&air?refraction(site.height,altitude):0)
}

// Camera-relative apparent vector. Keep the anchor offset precise at metre heights.
// Only visual directions bend, never the vectors used for light or collision tests.
export function sightline(frame:Frame,world:SceneTarget,offset:Vector3,id:SceneTarget,
  site?:Site,air=true,eye=frame.centers[world].clone().add(offset)){
  if(id===world)return offset.clone().negate()
  const v=apparentCenter(frame,world,id,eye).clone().sub(frame.centers[world]).sub(offset)
  if(site&&world==='Earth'&&air){
    const up=localAxes(site.lat,site.lon).up.applyMatrix3(frame.rotation[world])
    const axis=v.clone().cross(up)
    const altitude=Math.atan2(up.dot(v),axis.length())
    if(axis.lengthSq()>0)v.applyAxisAngle(axis.normalize(),displayAltitude(world,site,air,altitude)-altitude)
  }
  return v
}
