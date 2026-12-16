import {expect,test} from 'vitest'
import {Rotation_ECL_EQJ} from 'astronomy-engine'
import {Line,Scene,Vector3} from 'three'
import {snapshot} from '../src/ephemeris'
import {Navigation} from '../src/navigation'
import {members,overview,systemParent} from '../src/systems'
import {orbitLines} from '../src/orbitLines'
import {parentOf} from '../src/display'
import {fragment,decode,preset} from '../src/lesson'

const ms=Date.UTC(2025,0,1),f=snapshot(ms)
const planets=members('planets','Sun')
const focal=540/Math.tan(19*Math.PI/180)
const none=new Set<string>()

test('frame each family in portrait and landscape, with consistent reference planes',()=>{
  expect(planets).toEqual(['Mercury','Venus','Earth','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto'])
  expect([...members('inner','Earth'),...members('outer','Earth')]).toEqual(planets)
  expect(members('moons','Sun')).toEqual([])
  // Phase 6 includes Earth's Moon in the 22 satellites. Check membership
  // independently of catalogue order and the runtime parent lookup.
  const families:Record<string,string[]>={
    Earth:['Moon'],Mars:['Phobos','Deimos'],
    Jupiter:['Io','Europa','Ganymede','Callisto'],
    Saturn:['Mimas','Enceladus','Tethys','Dione','Rhea','Titan','Iapetus'],
    Uranus:['Miranda','Ariel','Umbriel','Titania','Oberon'],
    Neptune:['Triton','Nereid','Proteus'],
  }
  for(const parent of planets){
    const moons=members('moons',parent)
    expect(moons.sort()).toEqual((families[parent]??[]).sort())
    for(const moon of moons)expect(systemParent(moon)).toBe(parent)
  }
  for(const parent of ['Sun',...planets] as const){
    const group=parent==='Sun'?'planets':'moons'
    for(const aspect of [16/9,9/16]){
      const goal=overview(f,parent,group,parent==='Sun'?'north':'equator',aspect)
      if(!goal){expect(members(group,parent)).toHaveLength(0);continue}
      for(const id of members(group,parent)){
        const p=f.centers[id].clone().sub(f.centers[parent]).sub(goal.offset)
          .applyQuaternion(goal.rotation.clone().invert())
        expect(Math.abs(p.x*focal/p.z)).toBeLessThan(540*aspect)
        expect(Math.abs(p.y*focal/p.z)).toBeLessThan(540)
      }
    }
  }
})

test('projected motion mirrors below the ecliptic and Triton orbits retrograde',()=>{
  const next=snapshot(ms+3600000)
  for(const id of ['Earth','Triton'] as const){
    const parent=parentOf(id)
    const a=f.centers[id].clone().sub(f.centers[parent])
    const b=next.centers[id].clone().sub(next.centers[parent])
    const momentum=a.cross(b).normalize()
    // Triton's orbital pole is tilted relative to Neptune's spin axis.
    // Use the reference plane for the camera and angular momentum for motion.
    const normal=id==='Earth'?new Vector3().fromArray(Rotation_ECL_EQJ().rot[2])
      :new Vector3(0,0,1).applyMatrix3(f.rotation.Neptune)
    for(const plane of (id==='Earth'?['north','south','edge'] as const:['equator','equatorEdge'] as const)){
      const goal=overview(f,parent,id==='Earth'?'planets':'moons',plane,1)!
      const eye=goal.offset.clone().normalize()
      const cameraBack=new Vector3(0,0,1).applyQuaternion(goal.rotation)
      expect(cameraBack.distanceTo(eye)).toBeLessThan(1e-9)
      if(plane==='edge'||plane==='equatorEdge'){
        expect(Math.abs(normal.dot(eye))).toBeLessThan(1e-6)
        expect(new Vector3(0,1,0).applyQuaternion(goal.rotation).dot(normal)).toBeCloseTo(1,9)
      }else{
        expect(normal.dot(eye)).toBeCloseTo(plane==='south'?-1:1,9)
        expect(Math.sign(momentum.dot(eye))).toEqual(plane==='north'?1:-1)
      }
    }
  }
})

test('orbit and free flight hand off the same camera; saved poses validate exploration fields',()=>{
  const nav=new Navigation(f,'Earth')
  nav.turn(.3,-.1)
  const q=nav.rotation.clone(),eye=nav.offset.clone()
  nav.orbitMode(f,true)
  expect(nav.rotation.angleTo(q)).toBeLessThan(1e-6)
  expect(nav.offset.distanceTo(eye)).toBeLessThan(1e-6)
  const target=()=>nav.center(f,'Earth').applyQuaternion(nav.rotation.clone().invert()).normalize()
  const before=target()
  nav.turn(.8,.2)
  nav.zoom(.8)
  expect(target().distanceTo(before)).toBeLessThan(1e-9)
  expect(nav.offset.length()).toBeCloseTo(eye.length()*.8,6)
  const s=preset('spring',f)
  s.pose=nav.pose()
  expect(decode(fragment(s))?.pose).toEqual(s.pose)
  const legacy=JSON.parse(JSON.stringify(s))
  delete legacy.pose.group
  delete legacy.pose.pivot
  expect(decode(fragment(legacy))?.pose.group).toBe('one')
  legacy.pose.group='unknown'
  expect(decode(fragment(legacy))).toBeUndefined()
  const turned=nav.pose()
  nav.orbitMode(f,false)
  expect(nav.pose()).toEqual({...turned,pivot:false})
  nav.show(f,overview(f,'Earth','inner','north',1)!)
  nav.update(f,1,none)
  nav.update(f,.05,new Set(['KeyD']))
  expect(nav.flight).toBeUndefined()
  expect(nav.pivot).toBe(false)
})

// Project the actual float buffers against the current snapshot through
// seeks, reversed monthly steps and the crossing of a JPL block boundary.
test('simultaneous path buffers follow all primaries and moons within one pixel',()=>{
  const scene=new Scene(),draw=orbitLines(scene)
  let worst=0,count=0
  for(const parent of ['Sun',...planets] as const){
    const ids=members(parent==='Sun'?'planets':'moons',parent)
    if(!ids.length)continue
    const nav=new Navigation(f,parent,0)
    const d=Math.max(...ids.map(id=>f.centers[id].distanceTo(f.centers[parent])))*5
    nav.offset.set(0,0,d)
    const project=(p:Vector3)=>p.multiplyScalar(-focal/p.z).setZ(0)
    for(const delta of [0,3599,3601,2629746,-2629746,1200*86400,0]){
      const frame=snapshot(ms+delta*1000)
      const report=draw(ids,frame,nav,focal)
      expect(scene.children).toHaveLength(ids.length)
      expect(report.bytes).toBeGreaterThan(0)
      for(const [i,id] of ids.entries()){
        const p=project(nav.center(frame,id))
        const g=(scene.children[i] as Line).geometry
        const attr=g.getAttribute('position')
        let min=Infinity
        for(let j=1;j<g.drawRange.count;j++){
          const a=project(new Vector3().fromBufferAttribute(attr,j-1))
          const b=project(new Vector3().fromBufferAttribute(attr,j)).sub(a)
          const t=Math.max(0,Math.min(1,p.clone().sub(a).dot(b)/b.lengthSq()))
          min=Math.min(min,p.distanceTo(a.addScaledVector(b,t)))
        }
        expect(min,id).toBeLessThan(1)
        worst=Math.max(min,worst)
        count++
      }
    }
  }
  draw([],f,new Navigation(f,'Earth'),focal)
  expect(scene.children).toHaveLength(0)
  console.log('simultaneous buffers',count,worst)
},30000)
