import {expect,test} from 'vitest'
import {snapshot} from '../src/ephemeris'
import {coordinates,floorHeight,Navigation,surfacePoint} from '../src/navigation'
import {shift} from '../src/time'
import {findEvent,horizonMargin,observe} from '../src/observation'

const ms=Date.UTC(2025,0,1)
const frame=snapshot(ms)
const none=new Set<string>()

test('crossing both poles and the date line transports heading without a camera flip',()=>{
  for(const [lat,lon,key] of [[Math.PI/2-1e-9,0,'KeyW'],[-Math.PI/2+1e-9,0,'KeyS'],
    [0,Math.PI-1e-9,'KeyD'],[0,-Math.PI+1e-9,'KeyA']] as const){
    const nav=new Navigation(frame,'Earth')
    nav.site={lat,lon,height:.0017}
    nav.update(frame,0,none)
    const q=nav.rotation.clone()
    nav.update(frame,.05,new Set([key]))
    expect(Math.abs(nav.site.lon-lon)).toBeGreaterThan(3)
    expect(nav.site.height).toBe(.0017)
    expect(nav.rotation.angleTo(q)).toBeLessThan(1e-6)
  }
})

test('calendar change and reverse playback preserve the site and the return path',()=>{
  const later=shift(ms,'UTC','month',1)
  const reverse=Array.from({length:9},(_,i)=>snapshot(later-(later-ms)*i/8))
  for(const id of ['Earth','Moon','Mars','Titan','Phobos','Jupiter','Saturn','Uranus','Neptune'] as const){
    const nav=new Navigation(frame,id)
    nav.land(frame,{lat:.47,lon:3.14,height:floorHeight(id)})
    for(let i=0;i<64;i++)nav.update(frame,.08,none)
    expect(nav.site?.height).toBe(floorHeight(id))
    nav.turn(.17,.12)
    nav.update(frame,.05,new Set(['KeyW','KeyE','ShiftLeft']))
    const before=nav.pose()
    for(const f of reverse){
      nav.update(f,.05,none)
      expect(nav.site).toEqual(before.site)
      expect(nav.pose().yaw).toBe(before.yaw)
      expect(nav.pose().pitch).toBe(before.pitch)
      expect(nav.offset.distanceTo(surfacePoint(id,before.site!).applyMatrix3(f.rotation[id]))).toBeLessThan(1e-7)
    }
    expect(nav.pose().rotation).toEqual(before.rotation)
    nav.leave()
    let h=before.site!.height
    for(let i=0;i<51;i++){
      const q=nav.rotation.clone()
      nav.update(frame,.08,none)
      const pos=nav.offset.clone().applyMatrix3(frame.rotation[id].clone().transpose())
      const next=coordinates(id,pos).height
      expect(next).toBeGreaterThanOrEqual(h-1e-6)
      expect(nav.rotation.angleTo(q)).toBeLessThan(.25)
      h=next
    }
    expect(nav.flight).toBeUndefined()
    expect(nav.site).toBeUndefined()
  }
})

// These are the video cue points, not an independent astronomical reference.
test('upper-limb contacts and the Io eclipse bracket the recorded frames',()=>{
  const site={lat:0,lon:0,height:.0017}
  for(const [time,moon,rising] of [[1735711185085,false,true],[1735754856469,false,false],
    [1735716001396,true,true],[1735760805058,true,false]] as const){
    const event=findEvent(time-600000,1,'Earth',site,moon,'upper')
    expect(Math.abs(event.ms!-time)).toBeLessThan(1000)
    expect(event.rising).toBe(rising)
    for(const sign of [-1,1]){
      const data=observe(snapshot(time+sign*360000),'Earth',site)
      const margin=horizonMargin('Earth',site,moon?data.other:data.sun,'upper')
      expect(margin>0).toBe(rising===(sign>0))
    }
  }
  const masks=[1494,1495,1496].map(m=>observe(snapshot(ms+m*60000),'Io',site).mask)
  expect(masks[0].fraction).toBe(0)
  // CSPICE + independent chord integral, then the fixed app-frame regression.
  expect(Math.abs(masks[1].fraction-.235555725)).toBeLessThan(.005)
  expect(masks[1].fraction).toBeCloseTo(.238962,4)
  expect(masks[2]).toMatchObject({fraction:1,blockers:['Jupiter']})
})
