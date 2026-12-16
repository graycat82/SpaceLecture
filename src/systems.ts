import { Matrix4,Quaternion,Vector3 } from 'three'
import { bodies,catalog,parentOf,type SceneTarget as Target } from './display'
import type { Frame } from './navigation'
import { OrbitPath } from './orbitPath'

export const groups=['one','planets','inner','outer','moons'] as const
export type Group=typeof groups[number]
export type Region=Exclude<Group,'one'>
export type Plane='north'|'south'|'edge'|'equator'|'equatorEdge'
export type Orbiter=Exclude<Target,'Sun'>
const planets:Orbiter[]=['Mercury','Venus','Earth','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto']
export const systemParent=(id:Target)=>parentOf(id)==='Sun'?id:parentOf(id)
export function members(group:Group,selected:Target):Orbiter[]{
  if(group==='one')return selected==='Sun'?[]:[selected]
  if(group==='moons'){
    const parent=systemParent(selected)
    return catalog.filter((id):id is Orbiter=>parent!=='Sun' && parentOf(id)===parent)
  }
  return group==='inner'?planets.slice(0,4):group==='outer'?planets.slice(4):planets
}

// Fit a bounding sphere, including the far side of eccentric orbits, to the
// smaller half-angle. Leave space for the toolbar and time controls.
export function overview(f:Frame,selected:Target,group:Region,plane:Plane,aspect:number){
  const ids=members(group,selected)
  if(!ids.length)return
  const anchor=group==='moons'?systemParent(selected):'Sun'
  let extent=bodies[anchor].radius
  const path=new OrbitPath()
  for(const id of ids){
    extent=Math.max(extent,f.centers[id].distanceTo(f.centers[anchor])+bodies[id].radius)
    for(const s of path.samples(id,f.ms,new Vector3(),0))
      extent=Math.max(extent,s.point.length()+bodies[id].radius)
  }
  const half=Math.atan(Math.tan(19*Math.PI/180)*Math.min(1,aspect)*.66)
  const normal=plane==='equator'||plane==='equatorEdge'
    ? new Vector3(0,0,1).applyMatrix3(f.rotation[anchor])
    : new Vector3(0,-.397777,.917482).normalize()
  const east=new Vector3(1,0,0).projectOnPlane(normal).normalize()
  const north=normal.clone().cross(east)
  const edge=plane==='edge'||plane==='equatorEdge'
  const direction=edge?north.clone().negate():normal.clone().multiplyScalar(plane==='south'?-1:1)
  const offset=direction.multiplyScalar(extent/Math.sin(half))
  const rotation=new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(offset,new Vector3(),edge?normal:north))
  return {anchor,offset,rotation,group}
}
