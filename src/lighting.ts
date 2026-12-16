import {Vector3} from 'three'
import {KM_PER_AU} from 'astronomy-engine'
import {bodies,parentOf,type SceneTarget} from './display'
import type {Frame} from './navigation'
import {apparentCenter} from './apparent'
import {maskAt} from './occultation'

export const flux=(km:number)=>1361*(KM_PER_AU/km)**2

// CPU counterpart of rings.glsl. The integration tests compare the actual shader.
export function ringDepth(id:SceneTarget,r:number){
  const band=(d:number,a:number,b:number)=>{
    const t=Math.max(0,Math.min(1,(d-a)/(b-a)))
    return 1-t*t*(3-2*t)
  }
  if(id==='Saturn'&&r>=1.23&&r<=2.33){
    const bands=.87+.09*Math.sin(r*186)+.045*Math.sin(436*r)+.035*Math.cos(720*r)
    if(r<1.53)return .16*bands
    if(r<1.95)return (1.35+.4*Math.cos(21*r))*bands
    if(r<2.025)return .042*bands
    if(r<2.27)return Math.abs(r-2.215)<.004?.06:.63*bands
    return Math.abs(r-2.326)<.003?.24:0
  }
  if(id==='Uranus')return .38*band(Math.min(...[1.75,1.79,1.89,2].map(x=>Math.abs(x-r))),.002,.008)
  if(id==='Neptune')return .105*band(Math.min(Math.abs(r-2.15),Math.abs(r-2.54)),.003,.014)
  return 0
}

// A thin screen with one optical depth over the residual solar disc.
// Apply it only to the flux left after opaque masks, never add shadow fractions.
export function ringLight(id:SceneTarget,origin:Vector3,sun:Vector3){
  const slope=sun.z/sun.length()
  const t=-origin.z/sun.z
  if(!bodies[id].ring||Math.abs(slope)<.0001||t<=0||t>=1)return {radius:0,transmission:1}
  const radius=origin.clone().addScaledVector(sun,t).length()/bodies[id].radius
  return {radius,transmission:Math.exp(-ringDepth(id,radius)/Math.abs(slope))}
}

// Illustrative effective reflectances for a single diffuse bounce. Phase and
// illumination are evaluated at the reflector centre; receiver distance and
// incidence are evaluated at each surface point. Power is relative to 1 AU.
export function reflector(id:SceneTarget){
  return id==='Earth'?'Moon':id==='Moon'?'Earth':parentOf(id)==='Jupiter'?'Jupiter':undefined
}
export function bounce(frame:Frame,id:SceneTarget,sun:Vector3){
  const source=reflector(id)
  if(!source)return
  const centre=frame.centers[source]
  const light=sun.clone().sub(centre)
  const position=centre.clone().sub(frame.centers[id]).divideScalar(bodies[id].radius)
  const phase=light.angleTo(position.clone().negate())
  const lambert=(Math.sin(phase)+(Math.PI-phase)*Math.cos(phase))/Math.PI
  const albedo={Earth:.3,Moon:.12,Jupiter:.5}[source]
  const visible=1-maskAt(frame,source,centre,apparentCenter(frame,source,'Sun').clone().sub(centre)).fraction
  const power=flux(light.length())/1361*visible*albedo*lambert*(bodies[source].radius/bodies[id].radius)**2
  return {position,power}
}

// Quadrature over a representative Saturn ring at 1.8 radii, total effective
// area 2π R². Only lit patches facing the receiver contribute. The sphere
// clips the planet's own shadow. Same quadrature in rings.glsl.
export function ringBounce(p:Vector3,n:Vector3,sun:Vector3){
  if(p.z*sun.z<=0)return 0
  let sum=0
  const light=sun.clone().normalize()
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6
    const q=new Vector3(1.8*Math.cos(a),1.8*Math.sin(a),0)
    if(q.clone().addScaledVector(light,Math.max(0,-q.dot(light))).lengthSq()<1)continue
    const d=q.sub(p)
    sum+=Math.max(0,n.dot(d))*Math.abs(p.z)/d.lengthSq()**2
  }
  return sum*.4*Math.abs(light.z)*2/12
}

export function reflectedFlux(frame:Frame,id:SceneTarget,sun:Vector3,origin:Vector3,normal:Vector3){
  const p=origin.clone().divideScalar(bodies[id].radius)
  const source=bounce(frame,id,sun)
  if(source){
    const d=source.position.applyMatrix3(frame.rotation[id].clone().transpose()).sub(p)
    return 1361*source.power*Math.max(0,normal.dot(d))/d.length()**3
  }
  if(id==='Saturn'){
    const light=sun.clone().sub(frame.centers[id]).applyMatrix3(frame.rotation[id].clone().transpose())
    return flux(light.length())*ringBounce(p,normal,light)
  }
  return 0
}
