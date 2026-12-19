import { expect, test } from 'vitest'
import { Vector3 } from 'three'
import { snapshot } from '../src/ephemeris'
import { Navigation, solarHour, surfacePoint, targets, type Frame } from '../src/navigation'
import { bodies } from '../src/display'
import { b } from '../src/observer'
import { END, START, SimulationClock, shift } from '../src/time'
import { crossing, solarCrossing } from '../src/timeline'

const epoch=Date.UTC(2025,0,1)
const initial=snapshot(epoch)
const none=new Set<string>()

test('ten seconds at each signed rate; month ends, leap day and UTC/KST boundaries',()=>{
  for (const speed of [1,3600,86400,2629746,31556952,.5]) for (const sign of [-1,1]){
    const clock=new SimulationClock(epoch,0,sign*speed)
    expect(clock.at(10000)).toBe(epoch+10000*sign*speed)
  }
  expect(shift(Date.UTC(2024,0,31),'UTC','month',1)).toBe(Date.UTC(2024,1,29))
  expect(shift(Date.UTC(2024,1,29),'UTC','year',1)).toBe(Date.UTC(2025,1,28))
  expect(shift(Date.UTC(2023,11,31,15),'KST','month',-1)).toBe(Date.UTC(2023,10,30,15))
  expect(shift(START,'KST','day',-1)).toBe(START)
  expect(shift(END-1,'UTC','second',1)).toBe(END-1)
})

test('local noon and frame-independent geometric horizon crossings in both directions',()=>{
  const sun=new Vector3(1,0,0)
  expect(solarHour(sun,0)).toBe(12)
  expect(solarHour(sun,Math.PI/2)).toBe(18)
  expect(solarHour(sun,Math.PI/2,-1)).toBe(6)
  // Both ends of the skipped interval are positive.
  const height=(t:number)=>Math.cos(t*2*Math.PI/86400000)
  expect(crossing(0,86400000,600000,height)?.ms).toBeCloseTo(21600000,-3)
  expect(crossing(86400000,0,600000,height)?.ms).toBeCloseTo(64800000,-3)
  for (const id of ['Earth','Moon'] as const) {
    const site={lat:0,lon:0,height:.0017}
    const next=solarCrossing(epoch,1,id,site)!
    const previous=solarCrossing(next.ms+60000,-1,id,site)!
    expect(Math.abs(next.ms-previous.ms)).toBeLessThan(1000)
    expect(next.rising).toBe(previous.rising)
  }
})

function outside(nav: Navigation,frame: Frame) {
  for(const id of targets) {
    const p=nav.center(frame,id).applyMatrix3(frame.rotation[id].clone().transpose())
    const r=bodies[id].radius
    expect(p.divide(new Vector3(r,r,id==='Earth'?b:r)).length()).toBeGreaterThan(1)
  }
  expect(nav.rotation.length()).toBeCloseTo(1,7)
}

test('select visible ellipsoid, reject space and cancel without displacement',()=>{
  const nav=new Navigation(initial,'Earth')
  expect(nav.pick(initial,nav.offset.clone().normalize())).toBeUndefined()
  expect(nav.pick(initial,nav.offset.clone().normalize().negate())).toBe('Earth')
  expect(nav.pin).toBeDefined()
  nav.fly(initial,'Moon')
  nav.update(initial,.5,none)
  const position=nav.offset.clone(), rotation=nav.rotation.clone()
  nav.cancel()
  nav.update(initial,.02,none)
  expect(nav.offset.distanceTo(position)).toBeLessThan(1e-7)
  expect(nav.rotation.angleTo(rotation)).toBeLessThan(1e-6)
})

test('moving targets and course changes retain clearance under reverse and accelerated time',()=>{
  const nav=new Navigation(initial,'Earth')
  nav.fly(initial,'Moon')
  let ms=epoch
  for(let i=0;i<750;i++) {
    ms+=i<120?-60000:i<200?1440000:60000
    const frame=snapshot(ms)
    if(i===100)nav.fly(frame,'Sun')
    if(i===230)nav.fly(frame,'Moon')
    const rotation=nav.rotation.clone()
    nav.update(frame,1/60,none)
    outside(nav,frame)
    expect(rotation.angleTo(nav.rotation)).toBeLessThan(.4)
  }
  expect(nav.anchor).toBe('Moon')
  expect(nav.flight).toBeUndefined()
  expect(nav.offset.length()).toBeCloseTo(4*bodies.Moon.radius,5)
})

for (const id of ['Earth','Moon'] as const) {
  test(id+' landing, time change, walking, height and return at geographic boundaries',()=>{
    for(const [lat,lon] of [[0,0],[90,0],[-89.999,179.999],[0,-179.999],[0,180]]){
      const nav=new Navigation(initial,id)
      const site={lat:lat*Math.PI/180,lon:lon*Math.PI/180,height:.0017}
      nav.land(initial,site)
      for(let i=0;i<110;i++) {
        nav.update(initial,.05,none)
        outside(nav,initial)
      }
      expect(nav.site).toEqual(site)
      const next=snapshot(shift(epoch,'UTC','month',1))
      nav.update(next,.01,none)
      const position=nav.offset.clone().applyMatrix3(next.rotation[id].clone().transpose())
      expect(position.distanceTo(surfacePoint(id,site))).toBeLessThan(1e-5)
      const heading=nav.rotation.clone()
      nav.update(next,.1,new Set(['KeyW']))
      expect(nav.site?.height).toBe(site.height)
      expect(nav.offset.distanceTo(surfacePoint(id,site).applyMatrix3(next.rotation[id]))).toBeGreaterThan(.0001)
      expect(nav.rotation.angleTo(heading)).toBeLessThan(.01)
      nav.update(next,.1,new Set(['Space']))
      expect(nav.site!.height).toBeGreaterThan(site.height)
      nav.leave()
      for(let i=0;i<90;i++){
        nav.update(next,.05,none)
        outside(nav,next)
      }
      expect(nav.site).toBeUndefined()
      expect(nav.offset.length()).toBeGreaterThan(3.9*bodies[id].radius)
    }
  })
}

test('monthly and yearly approach never flips at a moving antipode',()=>{
  for(const rate of [86400,2629746,-2629746,31556952]){
    let max=0
    for(let day=1;day<=30;day+=3){
      const start=Date.UTC(2025,0,day)
      const frame=snapshot(start)
      const nav=new Navigation(frame,'Earth')
      nav.fly(frame,'Moon')
      for(let i=1;i<280;i++){
        const rotation=nav.rotation.clone()
        const next=snapshot(start+i*rate*1000/60)
        nav.update(next,1/60,none)
        max=Math.max(max,rotation.angleTo(nav.rotation))
        outside(nav,next)
      }
    }
    console.log(rate,'max angular step (degrees)',max*180/Math.PI)
    expect(max).toBeLessThan(.22)
  }
},15000)

test('free flight speed modifiers, local up/down, precision and collision limits',()=>{
  function travel(modifier:string){
    const nav=new Navigation(initial,'Earth')
    const start=nav.offset.clone()
    nav.update(initial,.02,new Set(['KeyD',modifier]))
    return nav.offset.distanceTo(start)
  }
  const normal=travel('')
  expect(travel('ShiftLeft')/normal).toBeCloseTo(8)
  expect(travel('ControlLeft')/normal).toBeCloseTo(.1)
  const nav=new Navigation(initial,'Moon')
  const start=nav.offset.clone()
  nav.update(initial,.01,new Set(['KeyE']))
  nav.update(initial,.01,new Set(['KeyQ']))
  expect(nav.offset.distanceTo(start)).toBeLessThan(.001)
  nav.speed=1000
  nav.update(initial,.08,new Set(['KeyW','ShiftLeft']))
  outside(nav,initial)
  expect(nav.offset.length()).toBeCloseTo(bodies.Moon.radius+.0017,5)
})
