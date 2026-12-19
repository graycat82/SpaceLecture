import { sightline } from './apparent'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { bodies,isSatellite, type SceneTarget as Target } from './display'
import type { snapshot } from './ephemeris'
import type { Group,overview } from './systems'
import { fixed, geodetic, localAxes, type Site } from './observer'

export type Frame = ReturnType<typeof snapshot>
// The frame owns immutable body rotations. Centres and scales belong to the displayed eye.
export type DiscView={id:Target;center:Vector3;scale:number;pixels:number}
export const targets = Object.keys(bodies) as Target[]
export const pole = new Vector3(0,0,1)
const up = new Vector3(0,1,0)
const eye = .0017
export const floorHeight=(id:Target)=>bodies[id].giant?50:eye
export const approachRange=(id:Target)=>Math.max(4,bodies[id].ring*3.4)
const clamp = (n: number, min=0, max=1) => Math.max(min, Math.min(n,max))
const ease = (t: number) => clamp(t)**2*(3-2*clamp(t))
const logMix = (a: number,b: number,t: number) => a*(b/a)**t
const radius = (id: Target) => bodies[id].radius

export function surfacePoint(id: Target, site: Site) {
  return fixed(site,radius(id),bodies[id].polar,bodies[id].middle)
}

export function coordinates(id: Target, p: Vector3): Site {
  return geodetic(p,radius(id),bodies[id].polar,bodies[id].middle)
}

export function localSun(frame: Frame, id: Target) {
  return frame.centers.Sun.clone().sub(frame.centers[id]).applyMatrix3(frame.rotation[id].clone().transpose())
}

// Local apparent solar hour angle. Increasing local time follows the body's spin.
export function solarHour(sun: Vector3, lon: number, spin = 1) {
  return ((12 + spin*(lon-Math.atan2(sun.y,sun.x))*12/Math.PI)%24 + 24)%24
}

function look(forward: Vector3, vertical = pole) {
  return new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(),forward,vertical))
}

// Use an arc instead of the chord through a body, including opposite points.
function arc(from: Vector3,to: Vector3,t: number) {
  const q = new Quaternion().setFromUnitVectors(from,to)
  return from.clone().applyQuaternion(new Quaternion().slerp(q,t))
}

function horizon(site: Site, yaw: number, pitch: number) {
  const axes = localAxes(site.lat,site.lon)
  const forward = axes.north.multiplyScalar(Math.cos(yaw)).addScaledVector(axes.east,Math.sin(yaw))
  // The perpendicular remains defined when the camera points exactly straight up.
  const vertical=axes.up.clone().multiplyScalar(Math.cos(pitch)).addScaledVector(forward,-Math.sin(pitch))
  return look(forward.multiplyScalar(Math.cos(pitch)).addScaledVector(axes.up,Math.sin(pitch)),vertical)
}

type Destination=NonNullable<ReturnType<typeof overview>>
type Transfer = {
  overview?:Destination
  type: 'fly' | 'land' | 'return'
  elapsed: number; duration: number; dest: Target
  start: Vector3; rotation: Quaternion; site?: Site
}

export class Navigation {
  // Inertial km relative to anchor. Switching anchors preserves the camera pose.
  anchor: Target = 'Earth'
  selected: Target = 'Earth'
  offset = new Vector3()
  rotation = new Quaternion()
  flight?: Transfer
  site?: Site
  pin?: Site
  group:Group='one'
  pivot=false
  tracking = false
  private earthView = false
  private yaw = 0
  private pitch = 0
  private surfaceTurn?:{id:Target;yaw:number;pitch:number;elapsed:number}
  // Surface tracking owns roll. Manual space banking lives in the pose quaternion.
  private leveling?:{start:Quaternion;goal:Quaternion;elapsed:number}
  bankSpeed=45
  roll = 0
  speed = 1

  // Store space poses relative to the anchor, surface headings relative to north.
  pose(){
    return {anchor:this.anchor,selected:this.selected,offset:this.offset.toArray(),
      group:this.group,pivot:this.pivot,
      rotation:this.rotation.toArray(),site:this.site?{...this.site}:null,
      yaw:this.yaw,pitch:this.pitch,tracking:this.tracking,earthView:this.earthView,speed:this.speed}
  }

  restore(p:ReturnType<Navigation['pose']>){
    this.cancel()
    this.pin=undefined
    this.anchor=p.anchor
    this.selected=p.selected
    this.offset.fromArray(p.offset)
    this.rotation.fromArray(p.rotation).normalize()
    this.site=p.site?{...p.site}:undefined
    this.yaw=p.yaw
    this.pitch=p.pitch
    this.tracking=p.tracking
    this.earthView=p.earthView
    this.speed=p.speed
    this.group=p.group
    this.pivot=p.pivot
  }

  constructor(frame: Frame, id: Target, angle?: number, range=approachRange(id)) {
    this.anchor = this.selected = id
    this.earthView = id === 'Moon' && angle === undefined
    const source = id === 'Sun' || this.earthView ? 'Earth' : 'Sun'
    const dir = frame.centers[source].clone().sub(frame.centers[id]).normalize()
    if (angle !== undefined) dir.applyAxisAngle(dir.clone().cross(pole).normalize(),angle)
    else if (id === 'Earth') {
      const lon = Math.atan2(dir.y,dir.x)+1.26
      dir.set(Math.cos(lon)*Math.cos(.24),Math.sin(lon)*Math.cos(.24),Math.sin(.24))
    }
    this.offset.copy(dir).multiplyScalar(range*radius(id))
    this.rotation.copy(look(dir.negate()))
  }

  // Vector from camera to a body, before any GPU scaling.
  center(f: Frame,id: Target) {
    return f.centers[id].clone().sub(f.centers[this.anchor]).sub(this.offset)
  }

  private rebase(f: Frame,id: Target) {
    this.offset.copy(this.center(f,id)).negate()
    this.anchor = id
  }

  cancel() {
    this.leveling=undefined
    this.surfaceTurn=undefined
    this.roll=0
    this.flight = undefined
    this.pivot=false
    this.tracking = this.earthView = false
  }

  // Aim in the local horizon frame after a time change.
  face(azimuth:number,altitude:number){
    if(!this.site)return
    this.cancel()
    this.yaw=azimuth
    this.pitch=clamp(altitude,-Math.PI/2,Math.PI/2)
  }

  // A one-shot surface turn keeps the selection and follows moving targets only during easing.
  turnTo(id:Target){
    if(!this.site||this.flight)return
    this.cancel()
    this.surfaceTurn={id,yaw:this.yaw,pitch:this.pitch,elapsed:0}
  }

  // Use the same refracted sightline for focus, direction labels and the final heading.
  surfaceAngles(f:Frame,id:Target,air:boolean){
    const local=sightline(f,this.anchor,this.offset,id,this.site,air)
      .applyMatrix3(f.rotation[this.anchor].clone().transpose())
    const axes=localAxes(this.site!.lat,this.site!.lon)
    const east=local.dot(axes.east),north=local.dot(axes.north)
    const horizontal=Math.hypot(east,north)
    return {yaw:horizontal>local.length()*1e-12?Math.atan2(east,north):this.yaw,
      pitch:Math.atan2(local.dot(axes.up),horizontal)}
  }

  focus(f: Frame,id: Target,track: boolean,air=true) {
    if (this.site) {
      const angles=this.surfaceAngles(f,id,air)
      this.yaw=angles.yaw
      this.pitch=angles.pitch
      this.rotation.setFromRotationMatrix(new Matrix4().setFromMatrix3(f.rotation[this.anchor]))
        .multiply(horizon(this.site,this.yaw,this.pitch))
    }else this.rotation.copy(look(sightline(f,this.anchor,this.offset,id)))
    this.cancel()
    this.selected=id
    this.tracking=track
  }

  // Change reference frame without changing the eye or viewing direction.
  orbitMode(f:Frame,enabled:boolean){
    if(this.site)return
    this.cancel()
    this.pin=undefined
    if(enabled)this.rebase(f,this.selected)
    this.pivot=enabled
  }

  zoom(scale:number){
    if(!this.pivot)return
    const id=this.anchor
    this.offset.setLength(clamp(this.offset.length()*scale,radius(id)+floorHeight(id),1e13))
  }

  show(f:Frame,goal:Destination){
    this.cancel()
    this.pin=this.site=undefined
    this.rebase(f,goal.anchor)
    this.selected=goal.anchor
    this.group=goal.group
    this.flight={type:'fly',dest:this.anchor,elapsed:0,duration:3.5,overview:goal,
      start:this.offset.clone(),rotation:this.rotation.clone()}
  }

  fly(f: Frame,id: Target,site?:Site) {
    this.cancel()
    this.selected = id
    this.pin = undefined
    this.site = undefined
    this.flight = { type:'fly',dest:id,site,elapsed:0,duration:id==='Sun'||this.anchor==='Sun'?7:4.5,
      start:this.offset.clone(),rotation:this.rotation.clone() }
  }

  // Intersect the reference ellipsoid analytically rather than picking mesh facets.
  pick(f: Frame,ray: Vector3,discs?:readonly DiscView[]) {
    if (this.flight || this.site) return
    const views=discs??targets.map(id=>({id,center:sightline(f,this.anchor,this.offset,id),scale:1,pixels:Infinity}))
    let nearest=Infinity
    let hit: {id: Target; site?: Site} | undefined
    for(const {id,center,scale,pixels} of views){
      const inverse=f.rotation[id].clone().transpose()
      const axes=new Vector3(radius(id),bodies[id].middle,bodies[id].polar)
      const origin=center.clone().negate().applyMatrix3(inverse).divide(axes).divideScalar(scale)
      const step=ray.clone().applyMatrix3(inverse).divide(axes).divideScalar(scale)
      // Closest approach in unit-sphere space avoids subtracting astronomical squared distances.
      const along=-origin.dot(step)/step.lengthSq()
      if(along<=0)continue
      const closest=origin.addScaledVector(step,along)
      const chord=1-closest.lengthSq()
      if(chord<0)continue
      const half=Math.sqrt(chord/step.lengthSq())
      const distance=along-half
      if(distance<0||distance>=nearest)continue
      nearest=distance
      const point=closest.addScaledVector(step,-half).multiply(axes)
      hit={id,site:pixels<1||id==='Sun'?undefined:coordinates(id,point)}
    }
    this.pin=undefined
    if(hit){
      this.cancel()
      this.selected=hit.id
      if(hit.site){
        this.rebase(f,hit.id)
        this.pin={...hit.site,height:floorHeight(hit.id)}
      }
    }
    return hit?.id
  }

  land(f: Frame,site=this.pin) {
    if (!site || this.anchor==='Sun' || this.site || this.flight) return
    this.cancel()
    this.selected=this.anchor
    const inv = f.rotation[this.anchor].clone().transpose()
    const q = new Quaternion().setFromRotationMatrix(new Matrix4().setFromMatrix3(inv))
    this.flight = {type:'land',elapsed:0,duration:5,dest:this.anchor,site:{...site,height:floorHeight(this.anchor)},
      start:this.offset.clone().applyMatrix3(inv),rotation:q.multiply(this.rotation)}
    this.pin=undefined
    this.yaw=0
    this.pitch=bodies[this.anchor].giant?-.14:0
  }

  leave() {
    if (!this.site) return
    this.cancel()
    this.selected=this.anchor
    this.flight={type:'return',elapsed:0,duration:4,dest:this.anchor,site:this.site,
      start:surfacePoint(this.anchor,this.site),rotation:horizon(this.site,this.yaw,this.pitch)}
    this.site=undefined
  }

  // Align the projected ecliptic pole with screen up without changing sight.
  level(){
    if(this.site)return
    const vertical=pole.clone().applyQuaternion(this.rotation.clone().invert())
    if(Math.hypot(vertical.x,vertical.y)<1e-8)return
    if(!this.pivot)this.cancel()
    const goal=this.rotation.clone().multiply(new Quaternion().setFromAxisAngle(pole,-Math.atan2(vertical.x,vertical.y)))
    this.leveling={start:this.rotation.clone(),goal,elapsed:0}
  }

  turn(dx: number,dy: number) {
    this.leveling=undefined
    if(this.pivot){
      // Rotate both the eye and its basis; even an off-axis target stays put.
      const q=new Quaternion().setFromAxisAngle(up,-dx)
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-dy))
      const world=this.rotation.clone().multiply(q).multiply(this.rotation.clone().invert())
      this.offset.applyQuaternion(world)
      this.rotation.multiply(q).normalize()
      return
    }
    this.cancel()
    if (this.site) {
      this.yaw += dx
      this.pitch=clamp(this.pitch-dy,-1.55,1.55)
    } else {
      this.rotation.multiply(new Quaternion().setFromAxisAngle(up,-dx))
        .multiply(new Quaternion().setFromAxisAngle(new Vector3(1,0,0),-dy)).normalize()
    }
  }

  // Parallel transport the heading with the observer when crossing either pole.
  private walk(dx: number,dy: number,dz: number) {
    const site=this.site!
    site.height=clamp(site.height+dy,floorHeight(this.anchor),100)
    if (!dx && !dz) return
    const axes=localAxes(site.lat,site.lon)
    const forward=axes.north.clone().multiplyScalar(Math.cos(this.yaw)).addScaledVector(axes.east,Math.sin(this.yaw))
    const right=forward.clone().cross(axes.up)
    const next=coordinates(this.anchor,surfacePoint(this.anchor,site).addScaledVector(right,dx).addScaledVector(forward,dz))
    const basis=localAxes(next.lat,next.lon)
    forward.applyQuaternion(new Quaternion().setFromUnitVectors(axes.up,basis.up))
    this.yaw=Math.atan2(forward.dot(basis.east),forward.dot(basis.north))
    site.lat=next.lat
    site.lon=next.lon
  }

  private approach(f: Frame,flight: Transfer,t: number,dt: number) {
    const id=flight.dest
    const start=flight.start
    const from=start.clone().normalize()
    const delta=f.centers[id].clone().sub(f.centers[this.anchor])
    const dir=delta.clone().normalize()
    const end=id==='Moon' ? f.centers.Earth.clone().sub(f.centers.Moon).normalize()
      : isSatellite(id) ? f.centers.Sun.clone().sub(f.centers[id]).normalize()
      : id===this.anchor ? from : dir.clone().negate()
    if (id===this.anchor) {
      this.offset.copy(arc(from,end,ease(t))).multiplyScalar(logMix(start.length(),radius(id)*approachRange(id),ease(t)))
    } else {
      // Departure arc, accelerated cruise above the orbital plane, arrival arc.
      const side=dir.clone().addScaledVector(pole,.65).normalize()
      const entry=dir.clone().negate().addScaledVector(pole,.65).normalize()
      const d0=radius(this.anchor)*4, d1=radius(id)*approachRange(id)
      if(t<.25) {
        const s=ease(t*4)
        this.offset.copy(arc(from,side,s)).multiplyScalar(logMix(start.length(),d0,s))
      } else if(t<.8) {
        const s=ease((t-.25)/.55)
        const fraction=s**3/(s**3+(1-s)**3)
        this.offset.copy(side).multiplyScalar(d0).lerp(delta.clone().addScaledVector(entry,d1),fraction)
        this.offset.addScaledVector(pole,.12*delta.length()*Math.sin(Math.PI*fraction))
      } else {
        const local=arc(entry,end,ease((t-.8)*5)).multiplyScalar(d1)
        this.offset.copy(delta).add(local)
      }
    }
    // Rotate from the last pose. Interpolating repeatedly from the departure
    // pose would switch hemispheres when a fast target crosses the antipode.
    this.follow(f,id,dt,ease(t*5))
    if(t===1) {
      this.rebase(f,id)
      this.tracking=true
      this.earthView=id==='Moon'
    }
  }

  private follow(f: Frame,id:Target,dt:number,acceleration=1) {
    const goal=look(sightline(f,this.anchor,this.offset,id))
    const maxTurn=dt*(4+8*ease(acceleration))
    this.rotation.rotateTowards(goal,Math.min(.21,maxTurn)*acceleration)
  }

  private vertical(f: Frame, flight: Transfer,t: number) {
    const dest=flight.site!
    const down=flight.type==='land'
    const start=coordinates(this.anchor,flight.start)
    const axis=localAxes(dest.lat,dest.lon).up
    const direction=arc(localAxes(start.lat,start.lon).up,axis,ease(t*2))
    const height=logMix(Math.max(eye,start.height),down?floorHeight(this.anchor):(approachRange(this.anchor)-1)*radius(this.anchor),ease(t))
    const point=surfacePoint(this.anchor,{lat:Math.asin(clamp(direction.z,-1,1)),
      lon:Math.atan2(direction.y,direction.x),height})
    this.offset.copy(point).applyMatrix3(f.rotation[this.anchor])
    const nadir=look(axis.negate(),localAxes(dest.lat,dest.lon).north)
    const local=flight.rotation.clone().slerp(nadir,ease(t*2))
    if (down) local.slerp(horizon(dest,0,this.pitch),ease((t-.42)/.58))
    this.rotation.setFromRotationMatrix(new Matrix4().setFromMatrix3(f.rotation[this.anchor])).multiply(local)
    if (down && t===1) this.site=dest
  }

  // Resolve penetration against all bodies in camera-relative coordinates.
  private protect(f: Frame) {
    for (const id of targets) {
      const p=this.center(f,id).negate()
      if(p.length()>radius(id)+floorHeight(id)) continue
      if(!p.lengthSq()) p.copy(pole)
      p.applyMatrix3(f.rotation[id].clone().transpose())
      const r=radius(id), polar=bodies[id].polar
      const min=1/p.clone().normalize().divide(new Vector3(r,bodies[id].middle,polar)).length()+floorHeight(id)
      if(p.length()<min) {
        const correction=p.clone().setLength(min).sub(p).applyMatrix3(f.rotation[id])
        this.offset.add(correction)
      }
    }
  }

  velocity(f: Frame) {
    if(this.site) return (bodies[this.anchor].giant?2:.002*clamp(radius(this.anchor)/400,.2,1))*this.speed
    return Math.max(.002,Math.min(...targets.map(id=>{
      const p=this.center(f,id).applyMatrix3(f.rotation[id].clone().transpose())
      return coordinates(id,p).height
    }))*.65)*this.speed
  }

  update(f: Frame,dt: number,keys: Set<string>,seek=false,stick?:{x:number;y:number;lift:number},air=true) {
    const input=(a:string,b:string)=>Number(keys.has(a))-Number(keys.has(b))
    const bank=input('KeyQ','KeyE')
    if(bank&&!this.site){
      if(!this.pivot)this.cancel()
      this.leveling=undefined
      const rate=keys.has('KeyZ')?5:keys.has('ShiftLeft')?this.bankSpeed*2:this.bankSpeed
      this.rotation.multiply(new Quaternion().setFromAxisAngle(pole,bank*dt*rate*Math.PI/180)).normalize()
    }else if(this.leveling){
      const level=this.leveling
      const t=Math.min(1,(level.elapsed+=dt)/.5)
      this.rotation.slerpQuaternions(level.start,level.goal,ease(t))
      if(t===1)this.leveling=undefined
    }
    const direction=new Vector3(input('KeyD','KeyA'),input('Space','KeyC'),input('KeyW','KeyS'))
    if(stick){
      direction.x+=stick.x
      direction.y+=stick.lift
      direction.z-=stick.y
    }
    if (direction.lengthSq()) {
      this.cancel()
      const fast=keys.has('ShiftLeft')||keys.has('ShiftRight')
      const slow=keys.has('KeyZ')||keys.has('ControlLeft')||keys.has('ControlRight')
      const step=dt*this.velocity(f)*(slow ? .1 : fast ? 8 : 1)
      direction.clampLength(0,1).multiplyScalar(step)
      if(this.site) this.walk(direction.x,direction.y,direction.z)
      else {
        direction.z*=-1
        direction.applyQuaternion(this.rotation)
        // Bound each step by actual clearance so high multipliers cannot tunnel.
        for(const id of targets) {
          const p=this.center(f,id).negate().applyMatrix3(f.rotation[id].clone().transpose())
          const height=coordinates(id,p).height
          if(direction.dot(p.applyMatrix3(f.rotation[id]))<0)
            direction.clampLength(0,Math.max(0,height-floorHeight(id)))
        }
        this.offset.add(direction)
      }
    }
    if(this.flight) {
      const flight=this.flight
      const t=Math.min(1,(flight.elapsed+=dt)/flight.duration)
      if(flight.overview){
        const goal=flight.overview,s=ease(t)
        const direction=arc(flight.start.clone().normalize(),goal.offset.clone().normalize(),s)
        this.offset.copy(direction).multiplyScalar(logMix(flight.start.length(),goal.offset.length(),s))
        this.rotation.slerpQuaternions(flight.rotation,goal.rotation,s)
        if(t===1)this.pivot=true
      }else if(flight.type==='fly') this.approach(f,flight,t,dt)
      else this.vertical(f,flight,t)
      if(t===1){
        this.flight=undefined
        // The landing belongs to this flight. Cancelling it also drops the destination.
        if(flight.type==='fly'&&flight.site)this.land(f,flight.site)
      }
    } else if(this.site) {
      this.offset.copy(surfacePoint(this.anchor,this.site)).applyMatrix3(f.rotation[this.anchor])
      if(this.surfaceTurn){
        const turn=this.surfaceTurn
        const target=this.surfaceAngles(f,turn.id,air)
        const delta=target.yaw-turn.yaw
        const t=ease((turn.elapsed+=dt)/.45)
        this.yaw=turn.yaw+Math.atan2(Math.sin(delta),Math.cos(delta))*t
        this.pitch=turn.pitch+(target.pitch-turn.pitch)*t
        if(t===1)this.surfaceTurn=undefined
      }
      if(this.tracking){
        // Azimuth flips by half a turn at zenith. Transport the previous right
        // axis across the pole, then level gradually without moving the target.
        const stabilize=!seek&&(Math.abs(this.pitch)>1.53||this.roll!==0)
        const right=stabilize?new Vector3(1,0,0).applyQuaternion(this.rotation):undefined
        this.focus(f,this.selected,true,air)
        if(right){
          right.applyQuaternion(this.rotation.clone().invert())
          const angle=Math.atan2(right.y,right.x)
          this.roll=Math.sign(angle)*Math.max(0,Math.abs(angle)-dt*1.5)
          this.rotation.multiply(new Quaternion().setFromAxisAngle(pole,this.roll))
        }
      }else this.rotation.setFromRotationMatrix(new Matrix4().setFromMatrix3(f.rotation[this.anchor]))
        .multiply(horizon(this.site,this.yaw,this.pitch))
    } else {
      if(this.earthView) this.offset.copy(f.centers.Earth).sub(f.centers.Moon).setLength(4*radius('Moon'))
      if(this.earthView || this.tracking) {
        // A manual calendar edit replaces the whole observation synchronously.
        if(seek) this.rotation.copy(look(sightline(f,this.anchor,this.offset,this.selected)))
        else this.follow(f,this.selected,dt)
      }
    }
    if(!this.site) this.protect(f)
  }
}
