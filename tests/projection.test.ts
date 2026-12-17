import {expect,test} from 'vitest'
import {Vector3} from 'three'
import {snapshot} from '../src/ephemeris'
import {apparentCenter,sightline} from '../src/apparent'
import {Navigation,targets,surfacePoint,coordinates} from '../src/navigation'
import {directions,rad} from '../src/observation'
import {bodies} from '../src/display'

const frame=snapshot(Date.UTC(2025,0,1))
const empty=new Set<string>()
const forward=(nav:Navigation)=>new Vector3(0,0,-1).applyQuaternion(nav.rotation)

test('each unobstructed local centre selects its body, including poles and longitude seam',()=>{
  expect(targets).toHaveLength(32)
  for(const id of targets){
    const nav=new Navigation(frame,id)
    for(const [lat,lon] of [[0,0],[89.999,36],[-89.999,-71],[20,179.999],[-30,-179.999]]){
      // Independent radial (not geodetic) line through the ellipsoid centre.
      const a=lon*rad,b=lat*rad
      const ray=new Vector3(Math.cos(a)*Math.cos(b),Math.sin(a)*Math.cos(b),Math.sin(b))
      nav.offset.copy(ray).applyMatrix3(frame.rotation[id]).multiplyScalar(4*bodies[id].radius)
      const incoming=nav.offset.clone().normalize().negate()
      expect(nav.pick(frame,incoming),id).toBe(id)
      if(id==='Sun'){expect(nav.pin).toBeUndefined();continue}
      const p=surfacePoint(id,{...nav.pin!,height:0}).normalize()
      expect(p.distanceTo(ray),id).toBeLessThan(1e-8)
    }
  }
})

test('apparent centres select the facing point and do not move the camera on rebase',()=>{
  const results=[]
  for(const id of ['Mercury','Venus','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'] as const){
    const nav=new Navigation(frame,'Earth')
    const eye=frame.centers.Earth.clone().add(nav.offset)
    const ray=apparentCenter(frame,'Earth',id,eye).clone().sub(eye).normalize()
    const physical=nav.center(frame,id)
    nav.focus(frame,id,true)
    expect(forward(nav).distanceTo(ray)).toBeLessThan(1e-10)
    expect(nav.center(frame,id)).toEqual(physical)
    expect(nav.pick(frame,ray)).toBe(id)
    const normal=surfacePoint(id,{...nav.pin!,height:0}).applyMatrix3(frame.rotation[id]).normalize()
    const error=normal.add(ray).length()
    expect(error).toBeLessThan(1e-7)
    expect(frame.centers[id].clone().add(nav.offset).distanceTo(eye)).toBeLessThan(.00001)
    results.push([id,error])
  }
  console.log('centre chord errors',results)
})

test('limb, miss, depth ordering, unresolved selection and inverse teaching scale',()=>{
  const ray=new Vector3(0,0,-1)
  const nav=new Navigation(frame,'Earth')
  const r=bodies.Moon.radius
  const moon={id:'Moon' as const,center:ray.clone().multiplyScalar(6*r),scale:2,pixels:30}
  const earth={id:'Earth' as const,center:ray.clone().multiplyScalar(30*r),scale:1,pixels:20}
  for(const discs of [[earth,moon],[moon,earth]])expect(nav.pick(frame,ray,discs)).toBe('Moon')
  const limb=(k:number)=>new Vector3(k/3,0,-Math.sqrt(1-(k/3)**2))
  expect(nav.pick(frame,limb(.999),[moon])).toBe('Moon')
  const p=surfacePoint('Moon',{...nav.pin!,height:0}).applyMatrix3(frame.rotation.Moon)
  expect(p.multiplyScalar(2).add(moon.center).normalize().distanceTo(limb(.999))).toBeLessThan(1e-9)
  expect(nav.pick(frame,limb(1.001),[moon])).toBeUndefined()
  expect(nav.pick(frame,ray,[{...moon,pixels:.99}])).toBe('Moon')
  expect(nav.pin).toBeUndefined()
})

test('ground tracking agrees with local horizon observations including refraction and zenith',()=>{
  const nav=new Navigation(frame,'Earth')
  const f=snapshot(Date.UTC(2025,0,1,5,29))
  nav.site={lat:13.97907*rad,lon:-160.88316*rad,height:.0017}
  nav.update(f,0,empty)
  nav.focus(f,'Moon',true)
  for(const air of [false,true]){
    nav.update(f,0,empty,true,undefined,air)
    const m=directions(f,'Earth',nav.site,'Moon').other
    const expected=m.altitude+(air?34/60*rad*Math.exp(-.0017/8):0)
    console.log('moon tracking altitude',air,nav.pose().pitch/rad)
    expect(nav.pose().pitch).toBeCloseTo(expected,10)
  }
  const sun=apparentCenter(f,'Earth','Sun').clone().sub(f.centers.Earth).applyMatrix3(f.rotation.Earth.clone().transpose())
  const sub=coordinates('Earth',sun)
  nav.site={...sub,height:.0017}
  nav.update(f,0,empty)
  nav.focus(f,'Sun',true,false)
  expect(nav.pose().pitch/rad).toBeGreaterThan(89.99)
  expect(forward(nav).distanceTo(sightline(f,'Earth',nav.offset,'Sun',nav.site,false).normalize())).toBeLessThan(1e-8)

  // Crossing straight overhead must not flip the camera up axis by half a turn.
  const start=snapshot(f.ms-30000)
  nav.update(start,0,empty,true)
  let peak=0
  for(let seconds=-29;seconds<=30;seconds++){
    const at=snapshot(f.ms+seconds*1000)
    const before=nav.rotation.clone()
    nav.update(at,1/60,empty)
    peak=Math.max(peak,before.angleTo(nav.rotation))
    expect(forward(nav).distanceTo(sightline(at,'Earth',nav.offset,'Sun',nav.site).normalize())).toBeLessThan(1e-8)
  }
  console.log('zenith max step degrees',peak/rad)
  expect(peak).toBeLessThan(2*rad)
})

test('apparent blend is continuous across both distance boundaries',()=>{
  for(const d of [500000,1000000]){
    const rays=[-1,0,1].map(delta=>sightline(frame,'Earth',new Vector3(d+delta,0,0),'Venus').normalize())
    for(const v of rays)expect(v.distanceTo(rays[1])).toBeLessThan(1e-7)
  }
})
