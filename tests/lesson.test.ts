import { expect,test } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import { snapshot } from '../src/ephemeris'
import { Navigation } from '../src/navigation'
import { apparentSun, observe, rad, solarMask } from '../src/observation'
import { decode, fragment, lessons, preset, type LessonId } from '../src/lesson'
import { exportRatio } from '../src/export'
import { bodies } from '../src/display'

function scene(id:LessonId){
  const f=snapshot(lessons[id].ms)
  return {f,s:preset(id,f)}
}
test('every lesson round-trips the anchor, local heading, field of view and clock',()=>{
  for(const id of Object.keys(lessons) as LessonId[]){
    const {s,f}=scene(id)
    const restored=decode(fragment(s))!
    expect(restored).toEqual(s)
    const nav=new Navigation(f,'Sun')
    nav.restore(restored.pose)
    nav.update(f,0,new Set())
    expect(nav.offset.distanceTo(new Vector3(...s.pose.offset))).toBeLessThan(1e-7)
    expect(Math.abs(nav.rotation.dot(new Quaternion(...s.pose.rotation)))).toBeCloseTo(1,8)
  }
})
test('invalid version, date, body, quaternion, altitude, boolean and rate are rejected',()=>{
  const {s}=scene('solar')
  for(const patch of [{v:0},{ms:Date.UTC(2101,0)},{fov:4},{pose:{...s.pose,anchor:'constructor'}},
    {pose:{...s.pose,rotation:[0,0,0,0]}},{pose:{...s.pose,site:{...s.pose.site,height:-1}}},
    {display:{...s.display,names:1}},{clock:{...s.clock,rate:'100'}}]){
    expect(decode('#scene='+encodeURIComponent(JSON.stringify({...s,...patch})))).toBeUndefined()
  }
  expect(decode('#scene=%XX')).toBeUndefined()
  expect(decode('#scene='+'0'.repeat(6000))).toBeUndefined()
  const reverse={...s,clock:{...s.clock,rate:-37.5}}
  expect(decode(fragment(reverse))).toEqual(reverse)
})
test('solar and lunar totalities mask the full solar disc',()=>{
  const {f,s}=scene('solar')
  expect(observe(f,'Earth',s.pose.site!).mask.fraction).toBe(1)
  expect(solarMask(scene('lunar').f,'Moon').fraction).toBe(1)
})
test('seasonal subsolar latitudes and polar day/night over 24 hours',()=>{
  for(const [id,expected] of [['spring',0],['summer',23.44],['autumn',0],['winter',-23.44]] as const){
    const {f}=scene(id)
    const sun=apparentSun(f).sub(f.centers.Earth).normalize().applyMatrix3(f.rotation.Earth.clone().transpose())
    expect(Math.abs(Math.asin(sun.z)/rad-expected)).toBeLessThan(.02)
  }
  for(const id of ['midnight','dark'] as const){
    const {s}=scene(id)
    for(let i=0;i<=24;i++){
      const h=observe(snapshot(s.ms+i*3600000),'Earth',s.pose.site!).sun.altitude/rad
      expect(id==='midnight'?h:-h).toBeGreaterThan(10)
    }
  }
})
test('Earth fits the lunar telescope and the Martian Sun sets within four minutes',()=>{
  const {f,s}=scene('earth')
  const {other}=observe(f,'Moon',s.pose.site!)
  expect(other.altitude).toBeGreaterThan(other.radius)
  expect(other.radius/rad).toBeLessThan(s.fov/2)
  expect(other.altitude).toBe(s.pose.pitch)
  const mars=scene('mars')
  const site=mars.s.pose.site!
  expect(observe(mars.f,'Mars',site).sun.altitude).toBeGreaterThan(0)
  expect(observe(snapshot(mars.s.ms+240000),'Mars',site).sun.altitude).toBeLessThan(0)
})
test('a sunward Galilean moon casts its shadow onto the visible face of Jupiter',()=>{
  const {f,s}=scene('jupiter')
  const sun=apparentSun(f).sub(f.centers.Jupiter).normalize()
  const r=bodies.Jupiter.polar
  const visible=(['Io','Europa','Ganymede','Callisto'] as const).filter(key=>{
    const p=f.centers[key].clone().sub(f.centers.Jupiter)
    const tangent=p.clone().projectOnPlane(sun)
    if(p.dot(sun)<0||tangent.length()>=r)return false
    const hit=tangent.addScaledVector(sun,Math.sqrt(r*r-tangent.lengthSq()))
    return hit.dot(new Vector3(...s.pose.offset).sub(hit))>0
  })
  expect(visible.length).toBeGreaterThan(0)
})
test('Saturn observer and Sun are on opposite sides of the ring plane',()=>{
  const {f,s}=scene('saturn')
  const pole=new Vector3(0,0,1).applyMatrix3(f.rotation.Saturn)
  expect(apparentSun(f).sub(f.centers.Saturn).normalize().dot(pole)).toBeGreaterThan(.4)
  expect(new Vector3(...s.pose.offset).normalize().dot(pole)).toBeLessThan(-.2)
})
test('export preserves aspect and respects the device and UHD bounds',()=>{
  expect(exportRatio(1280,720,8192,true,1)).toBe(3)
  expect(exportRatio(1280,720,2048,true,1)).toBe(1.6)
  expect(exportRatio(1080,1920,8192,true,1)).toBe(1.125)
  expect(exportRatio(1280,720,8192,false,2)).toBe(1.5)
})
