import {Vector3} from 'three'
import {KM_PER_AU} from 'astronomy-engine'
import {bodies,catalog,parentOf,type SceneTarget} from './display'
import type {Frame} from './navigation'
import {apparentCenter} from './apparent'
import {discUnion,maskAt,type Disc} from './occultation'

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

// Full-phase coefficients. Legacy effective values and NASA geometric
// albedos, their limitations and the supported directions are in phase25.md.
const albedo={Earth:.3,Moon:.12,Mars:.170,Jupiter:.5,Saturn:.499,Uranus:.488,Neptune:.442}
type Source=keyof typeof albedo
export function reflector(id:SceneTarget):Source|undefined{
  if(id==='Earth')return 'Moon'
  const primary=parentOf(id)
  if(Object.hasOwn(albedo,primary))return primary as Source
}

// The second light path only traverses the local system. Build its candidate
// lists once, then clip nearer sibling silhouettes against the parent's disc.
const children=new Map<SceneTarget,SceneTarget[]>()
for(const id of catalog){
  const source=reflector(id)
  if(!source)continue
  if(!children.has(source))children.set(source,[])
  children.get(source)!.push(id)
}
function clearPath(frame:Frame,id:SceneTarget,source:Source,ray:Vector3){
  const family=children.get(source)!
  if(family.length===1)return 1
  const range=ray.length(),angular=Math.asin(bodies[source].radius/range)
  const axis=ray.clone().normalize(),b=new Vector3()
  const east=new Vector3(0,0,1)
  if(Math.abs(axis.z)>.99)east.set(1,0,0)
  east.cross(axis).normalize()
  const north=axis.clone().cross(east)
  const discs:Disc[]=[]
  for(const other of family){
    if(other===id)continue
    b.subVectors(frame.centers[other],frame.centers[id])
    const d=b.length()
    if(d>=range||b.dot(axis)<=0)continue
    const r=Math.asin(bodies[other].radius/d)
    const separation=axis.angleTo(b)
    if(separation>=angular+r)continue
    const a=Math.atan2(b.dot(north),b.dot(east))
    discs.push({x:Math.cos(a)*separation/angular,y:Math.sin(a)*separation/angular,r:r/angular})
  }
  return discs.length?1-discUnion(discs):1
}

// Analytic Lambert sphere phase. Incidence on the reflector is integrated
// here. The receiving surface cosine and inverse square are applied later.
export function phaseFactor(angle:number){
  if(angle>=Math.PI)return 0
  return Math.max(0,Math.min(1,(Math.sin(angle)+(Math.PI-angle)*Math.cos(angle))/Math.PI))
}
type Bounce={position:Vector3;power:number}
const cache=new WeakMap<Frame,ReturnType<typeof field>>()
function field(frame:Frame,sun:Vector3){
  const illumination=new Map<Source,{light:Vector3;power:number}>()
  const receivers=new Map<SceneTarget,Bounce>()
  function get(id:SceneTarget){
    const source=reflector(id)
    if(!source)return
    const saved=receivers.get(id)
    if(saved)return saved
    const centre=frame.centers[source]
    let incident=illumination.get(source)
    if(!incident){
      const light=sun.clone().sub(centre)
      const visible=1-maskAt(frame,source,centre,apparentCenter(frame,source,'Sun').clone().sub(centre)).fraction
      incident={light,power:flux(light.length())/1361*visible*albedo[source]}
      illumination.set(source,incident)
    }
    const ray=centre.clone().sub(frame.centers[id])
    const phase=phaseFactor(incident.light.angleTo(ray.clone().negate()))
    const power=incident.power*phase*clearPath(frame,id,source,ray)*(bodies[source].radius/bodies[id].radius)**2
    const value={position:ray.divideScalar(bodies[id].radius),power}
    receivers.set(id,value)
    return value
  }
  return {get,get sources(){return illumination.size},get pairs(){return receivers.size}}
}

// Snapshots are immutable. Ground, globe and readings reuse the same result
// even while a paused camera moves. Custom Sun vectors bypass the cache.
export function reflections(frame:Frame){
  let result=cache.get(frame)
  if(!result){
    result=field(frame,frame.centers.Sun)
    cache.set(frame,result)
  }
  return result
}
export function bounce(frame:Frame,id:SceneTarget,sun:Vector3){
  return (sun===frame.centers.Sun?reflections(frame):field(frame,sun)).get(id)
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
    const d=source.position.clone().applyMatrix3(frame.rotation[id].clone().transpose()).sub(p)
    return 1361*source.power*Math.max(0,normal.dot(d))/d.length()**3
  }
  if(id==='Saturn'){
    const light=sun.clone().sub(frame.centers[id]).applyMatrix3(frame.rotation[id].clone().transpose())
    return flux(light.length())*ringBounce(p,normal,light)
  }
  return undefined
}
