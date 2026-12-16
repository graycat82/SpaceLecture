import { expect, test } from 'vitest'
import { accepts, END, SimulationClock, START } from '../src/time'
import { decode, fragment, preset } from '../src/lesson'
import { bodies, catalog } from '../src/display'
import { snapshot } from '../src/ephemeris'
import { dynamics, physical, lightSeconds } from '../src/facts'
import { project } from '../src/guide'
import { directions, findEvent, horizonMargin, rad } from '../src/observation'

const ms=Date.UTC(2025,0,1),frame=snapshot(ms)
test('signed stops before global clamp and repeated modular wrap',()=>{
  for(const sign of [-1,1]){
    const at=ms+sign*500
    const clock=new SimulationClock(ms,0,sign*31556952,{kind:'stop',at})
    expect(clock.at(1e8)).toBe(at)
    clock.setRate(200,0)
    expect(clock.at(1e10)).toBe(at)
    const rule={kind:'loop' as const,start:ms-500,end:ms+500}
    const loop=new SimulationClock(ms,0,sign,rule)
    expect(loop.at(7500)).toBe(ms-sign*500)
    expect(loop.at(12345678)).toBe(ms-sign*322)
    expect(accepts(rule,ms+501,sign)).toBe(false)
    expect(accepts({kind:'stop',at},ms,-sign)).toBe(false)
  }
  expect(accepts({kind:'stop',at:END},START,1)).toBe(false)
})
test('v1 defaults, strict rule bounds and round trip',()=>{
  const s=preset('solar',frame)
  s.clock.rule={kind:'loop',start:ms,end:ms+1000}
  s.clock.keep=true
  expect(decode(fragment(s))).toEqual(s)
  s.clock.rule.end=ms
  expect(decode(fragment(s))).toBeUndefined()
  delete s.clock.rule
  delete s.clock.keep
  Reflect.deleteProperty(s.display,'ticks')
  expect(decode(fragment(s))!.display.ticks).toBe(false)
})
test('JPL physical samples, light time and relative frames',()=>{
  const earth=physical('Earth')
  expect(earth.mass!/1e24).toBeCloseTo(5.97217,3)
  expect(earth.density).toBeCloseTo(5.5134,2)
  expect(earth.gravity).toBeCloseTo(9.80,2)
  expect(physical('Mercury').gravity).toBeCloseTo(3.70,2)
  expect(physical('Jupiter').gravity).toBeCloseTo(24.79,2)
  expect(physical('Nereid').mass).toBeUndefined()
  expect(lightSeconds(149597870.7)).toBeCloseTo(499.004783836,8)
  expect(physical('Venus').day).toBeCloseTo(116.75,1)
  for(const id of ['Venus','Uranus','Pluto','Triton'] as const)expect(physical(id).rotation).toBeLessThan(0)
  const moon=dynamics(frame,'Moon')
  expect(moon.speed).toBeGreaterThan(.9)
  expect(moon.speed).toBeLessThan(1.2)
  expect(moon.solar).toBeGreaterThan(28)
  const e=dynamics(frame,'Earth')
  expect(e.tilt).toBeCloseTo(23.44,0)
  expect(e.near!/149597870.7).toBeCloseTo(.9833,2)
  expect(e.far!/149597870.7).toBeCloseTo(1.0167,2)
  for(const id of catalog){
    const d=dynamics(frame,id)
    expect(Number.isFinite(d.speed+physical(id).rotation)).toBe(true)
    if(id!=='Sun')expect(d.distance!).toBeGreaterThan(bodies.Sun.radius)
  }
})
test('topocentric horizon contacts and perspective in six observing locations',()=>{
  for(const [world,lat,lon,other] of [['Earth',37.5665,126.978,'Moon'],['Earth',0,0,'Moon'],
    ['Earth',89,0,'Moon'],['Moon',0,0,'Earth'],['Mars',0,0,'Phobos'],['Jupiter',0,0,'Europa']] as const){
    const site={lat:lat*rad,lon:lon*rad,height:world==='Jupiter'?50:.0017}
    for(const secondary of [false,true]){
      const e=findEvent(ms,1,world,site,secondary,'upper',other)
      if(e.ms===undefined){
        expect(world==='Moon'&&secondary||lat===89).toBe(true)
        continue
      }
      const view=directions(snapshot(e.ms),world,site,other)
      const p=secondary?view.other:view.sun
      expect(Math.abs(horizonMargin(world,site,p,'upper'))).toBeLessThan(.001)
      const [x,y]=project(p.azimuth,p.altitude,p.azimuth,p.altitude,1000)!
      expect(Math.hypot(x,y)).toBeLessThan(1e-8)
    }
  }
  expect(project(Math.PI/4,0,0,0,100)![0]).toBeCloseTo(100)
  expect(project(0,Math.PI/4,0,0,100)![1]).toBeCloseTo(-100)
},20000)
