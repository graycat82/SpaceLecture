import {Body,GeoVector,KM_PER_AU} from 'astronomy-engine'
import {Vector3} from 'three'
import {bodies,catalog,parentOf,type SceneTarget} from './display'
import type {Frame} from './navigation'

const clamp=(x:number)=>Math.max(-1,Math.min(1,x))

// Intersect apparent discs in the tangent plane. All arguments use the same units.
export function overlap(s:number,r:number,d:number){
  if(d>=s+r)return {kind:'없음',fraction:0}
  if(d<=Math.abs(s-r))return r>=s?{kind:'개기',fraction:1}:{kind:'금환',fraction:(r/s)**2}
  const x=(d*d+s*s-r*r)/(2*d)
  const area=s*s*Math.acos(clamp(x/s))+r*r*Math.acos(clamp((d-x)/r))-d*Math.sqrt(Math.max(0,s*s-x*x))
  return {kind:'부분',fraction:Math.max(0,Math.min(1,area/(Math.PI*s*s)))}
}

export function eclipse(sun:Vector3,blocker:Vector3,radius:number){
  const solar=Math.asin(clamp(bodies.Sun.radius/sun.length()))
  const other=Math.asin(clamp(radius/blocker.length()))
  const separation=sun.angleTo(blocker)
  const result=blocker.length()<sun.length()?overlap(solar,other,separation):{kind:'없음',fraction:0}
  return {...result,solar,other,separation}
}

export type Disc={x:number;y:number;r:number}
const tau=2*Math.PI

// Green's theorem over exposed boundary arcs, in units of solar radius.
// Keep solar arcs inside any mask and mask arcs inside the Sun but not another mask.
export function discUnion(discs:Disc[]){
  const circles=[{x:0,y:0,r:1},...discs.filter(({x,y,r})=>r>0&&Math.hypot(x,y)<1+r)]
  if(circles.some((c,i)=>i&&c.r>=1+Math.hypot(c.x,c.y)))return 1
  let area=0
  for(const [i,a] of circles.entries()){
    const cuts=[0,tau]
    for(const b of circles){
      const x=b.x-a.x,y=b.y-a.y,d=Math.hypot(x,y)
      if(d>=a.r+b.r||d<=Math.abs(a.r-b.r))continue
      const angle=Math.atan2(y,x)
      const delta=Math.acos(clamp((d*d+a.r*a.r-b.r*b.r)/(2*d*a.r)))
      cuts.push((angle-delta+tau)%tau,(angle+delta+tau)%tau)
    }
    cuts.sort((a,b)=>a-b)
    for(let k=1;k<cuts.length;k++){
      const l=cuts[k-1],h=cuts[k],mid=(l+h)/2
      const x=a.x+a.r*Math.cos(mid),y=a.y+a.r*Math.sin(mid)
      if(i && x*x+y*y>1)continue
      const covered=circles.some((b,j)=>{
        if(j===0||j===i)return false
        if(a.x===b.x&&a.y===b.y&&a.r===b.r)return j<i
        const d=Math.hypot(a.x-b.x,a.y-b.y)
        if(d<=Math.abs(a.r-b.r))return a.r<b.r
        if(d>=a.r+b.r)return false
        return (x-b.x)**2+(y-b.y)**2<b.r*b.r
      })
      if(covered!==(i===0))continue
      area+=a.r*(a.r*(h-l)+a.x*(Math.sin(h)-Math.sin(l))-a.y*(Math.cos(h)-Math.cos(l)))
    }
  }
  return Math.max(0,Math.min(1,area/tau))
}

// Earth observers see the inner planets at their light-time corrected positions.
// Cache only the last frame, keeping the dynamical centres and flight paths intact.
const apparent=new WeakMap<Frame,Partial<Record<'Mercury'|'Venus',Vector3>>>()
export function blockerCenter(frame:Frame,world:SceneTarget,id:SceneTarget,eye=frame.centers[world]){
  if(world!=='Earth'||(id!=='Mercury'&&id!=='Venus'))return frame.centers[id]
  // The camera retains its departure anchor until arrival. Fade geocentric
  // corrections outside lunar orbit so a flight ends at the dynamical centre.
  const distance=eye.distanceTo(frame.centers.Earth)
  if(distance>=1e6)return frame.centers[id]
  let pair=apparent.get(frame)
  if(!pair)apparent.set(frame,pair={})
  if(!pair[id]){
    const v=GeoVector(Body[id],new Date(frame.ms),true)
    pair[id]=new Vector3(v.x,v.y,v.z).multiplyScalar(KM_PER_AU).add(frame.centers.Earth)
  }
  const position=pair[id]!
  return distance<=5e5?position:position.clone().lerp(frame.centers[id],distance/5e5-1)
}

// Inflate both cones by the receiver radius for whole-body rendering. A
// grazing shadow can miss the centre even when it crosses the visible limb.
export function candidates(frame:Frame,world:SceneTarget,eye:Vector3,sun:Vector3,extent=0){
  const distance=sun.length()
  const solar=Math.asin(clamp((bodies.Sun.radius+extent)/distance))
  const result:SceneTarget[]=[]
  const b=new Vector3()
  for(const id of catalog){
    if(id==='Sun'||id===world)continue
    b.subVectors(blockerCenter(frame,world,id,eye),eye)
    const d=b.length()
    if(d>=distance+2*extent)continue
    const bound=solar+Math.asin(clamp((bodies[id].radius+extent)/d))
    if(sun.dot(b)>=Math.cos(bound)*distance*d)result.push(id)
  }
  return result
}

// Use the angular distance as radial coordinate to preserve single-disc contacts.
export function maskAt(frame:Frame,world:SceneTarget,eye:Vector3,sun:Vector3){
  const ids=candidates(frame,world,eye,sun)
  const axis=sun.clone().normalize()
  const east=new Vector3(0,0,1)
  if(Math.abs(axis.z)>.99)east.set(1,0,0)
  east.cross(axis).normalize()
  const north=axis.clone().cross(east)
  const discs:Disc[]=[]
  const blockers:SceneTarget[]=[]
  let nearest={kind:'없음',fraction:0,solar:Math.asin(clamp(bodies.Sun.radius/sun.length())),other:0,separation:Math.PI}
  for(const id of ids){
    const b=blockerCenter(frame,world,id,eye).clone().sub(eye)
    const e=eclipse(sun,b,bodies[id].radius)
    if(!e.fraction)continue
    if(e.separation<nearest.separation)nearest=e
    const angle=Math.atan2(b.dot(north),b.dot(east))
    const d=e.separation/e.solar
    discs.push({x:d*Math.cos(angle),y:d*Math.sin(angle),r:e.other/e.solar})
    blockers.push(id)
  }
  const fraction=discs.length>1?discUnion(discs):nearest.fraction
  let kind=nearest.kind
  if(fraction>=1-1e-12)kind='개기'
  else if(blockers.length>1)kind='복합 부분식'
  else if(blockers.length && parentOf(blockers[0])==='Sun' && parentOf(world)!==blockers[0])
    kind='태양면 통과'
  return {...nearest,kind,fraction,blockers}
}

export function maskLabel(mask:ReturnType<typeof maskAt>){
  const percent=100*mask.fraction
  const digits=percent>0&&percent<.1?percent.toPrecision(4):percent.toFixed(3)
  const names=mask.blockers.map(id=>bodies[id].name).join('·')
  return (names?names+' ':'')+mask.kind+' · '+digits+'%'
}
