import {expect,test} from 'vitest'
import {Vector3} from 'three'
import {snapshot} from '../src/ephemeris'
import {Navigation} from '../src/navigation'
import {command,defaults,dragScale} from '../src/bindings'

const frame=snapshot(Date.UTC(2025,0,1))
const tick=(nav:Navigation,...keys:string[])=>nav.update(frame,.05,new Set(keys))

test('roll preserves sight and moves on the rotated camera axes at quarter turns',()=>{
  const nav=new Navigation(frame,'Earth')
  const start=nav.rotation.clone()
  const forward=new Vector3(0,0,-1).applyQuaternion(start)
  for(let quarter=1;quarter<=4;quarter++){
    for(let i=0;i<40;i++)tick(nav,'KeyQ')
    expect(new Vector3(0,0,-1).applyQuaternion(nav.rotation).distanceTo(forward)).toBeLessThan(1e-9)
    const right=new Vector3(1,0,0).applyAxisAngle(new Vector3(0,0,1),quarter*Math.PI/2).applyQuaternion(start)
    const origin=nav.offset.clone()
    tick(nav,'KeyD')
    expect(nav.offset.clone().sub(origin).normalize().distanceTo(right)).toBeLessThan(1e-9)
    const banked=nav.rotation.clone()
    tick(nav)
    expect(nav.rotation.toArray()).toEqual(banked.toArray())
  }
  expect(nav.rotation.angleTo(start)).toBeLessThan(1e-6)
})

test('orbit bank rates, half-second leveling and release into free movement',()=>{
  for(const [modifier,rate] of [['ShiftLeft',90],['KeyZ',5],['',45]] as const){
    const nav=new Navigation(frame,'Earth')
    nav.orbitMode(frame,true)
    const start=nav.rotation.clone()
    for(let i=0;i<20;i++)tick(nav,'KeyE',modifier)
    expect(nav.rotation.angleTo(start)*180/Math.PI).toBeCloseTo(rate,6)
    nav.level()
    for(let i=0;i<5;i++)tick(nav)
    expect(nav.rotation.angleTo(start)*180/Math.PI).toBeCloseTo(rate/2,6)
    for(let i=0;i<5;i++)tick(nav)
    expect(nav.rotation.angleTo(start)).toBeLessThan(1e-6)
    expect(nav.pivot).toBe(true)
    const origin=nav.offset.clone()
    tick(nav,'Space')
    expect(nav.pivot).toBe(false)
    // Clearance changes the speed each tick. Compare directions independently.
    const up=new Vector3(0,1,0).applyQuaternion(start)
    const raised=nav.offset.clone()
    expect(raised.clone().sub(origin).normalize().distanceTo(up)).toBeLessThan(1e-9)
    tick(nav,'KeyC')
    expect(raised.sub(nav.offset).normalize().distanceTo(up)).toBeLessThan(1e-9)
  }
})

test('a grabbed point follows the mouse in free and orbit views, including after roll',()=>{
  for(const pivot of [false,true]){
    const nav=new Navigation(frame,'Earth')
    nav.orbitMode(frame,pivot)
    for(let i=0;i<20;i++)tick(nav,'KeyE','ShiftLeft')
    const point=nav.offset.clone().multiplyScalar(.2)
    const [dx,dy]=dragScale(defaults,pivot)
    nav.turn(10*dx,10*dy)
    const local=point.sub(nav.offset).applyQuaternion(nav.rotation.clone().invert())
    expect(local.x).toBeGreaterThan(0)
    expect(local.y).toBeLessThan(0)
    expect(dragScale({...defaults,invertX:true},pivot)).toEqual([-dx,dy])
  }
  expect(command('ShiftRight')).toBe('ShiftLeft')
  expect(command('F5')).toBeUndefined()
})
