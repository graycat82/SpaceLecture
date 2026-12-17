import {expect,test} from 'vitest'
import {snapshot} from '../src/ephemeris'
import {Navigation,coordinates,floorHeight,targets} from '../src/navigation'
import {OrbitStore} from '../src/orbits'
import {readFileSync} from 'node:fs'
import {START} from '../src/time'

const ms=Date.UTC(2025,0,1)
const frame=snapshot(ms)
const site={lat:.45,lon:-1,height:floorHeight('Earth')}
const idle=new Set<string>()

// Test the real interpolation and collision guard with a stationary ephemeris.
// Measure the transition itself separately from the intentional movement step.
for(const mode of ['fly','land','return'] as const){
  test(mode+' cancellation never teleports or traps the camera',()=>{
    for(const fraction of [0,.5,.999]){
      const nav=new Navigation(frame,'Earth')
      let minimum=Infinity
      function advance(seconds:number){
        const count=Math.ceil(seconds*30)
        for(let i=0;i<count;i++){
          nav.update(frame,seconds/count,idle)
          for(const id of targets){
            const relative=nav.center(frame,id).negate().applyMatrix3(frame.rotation[id].clone().transpose())
            const h=coordinates(id,relative).height
            minimum=Math.min(minimum,h)
            if(h<floorHeight(id)-1e-5)throw Error(id+' clearance '+h)
          }
        }
      }
      if(mode==='fly')nav.fly(frame,'Mars')
      else{
        nav.land(frame,site)
        if(mode==='return'){advance(5.1);nav.leave()}
      }
      advance(nav.flight!.duration*fraction)
      const eye=nav.offset.clone(),q=nav.rotation.clone()
      nav.cancel()
      advance(.1)
      const shift=eye.distanceTo(nav.offset),angle=q.angleTo(nav.rotation)
      expect(nav.flight).toBeUndefined()
      expect(shift).toBeLessThan(1e-5)
      expect(angle).toBeLessThan(1e-6)
      if(mode==='fly'){
        nav.fly(frame,'Mars')
        advance(4.6)
        expect(nav.anchor).toBe('Mars')
      }
      nav.land(frame,site)
      advance(5.1)
      expect(nav.site).toBeDefined()
      nav.leave()
      advance(4.1)
      expect(nav.flight).toBeUndefined()
      expect(nav.site).toBeUndefined()
      console.log(mode,fraction,{shiftKm:shift,angleRad:angle,minMeters:minimum*1000})
    }
  })
}

test('rollback restores the original interpolation grid after a different date was installed',()=>{
  const store=new OrbitStore(i=>new Float32Array(readFileSync('public/orbits/'+i+'.bin').buffer))
  store.position('Io',9131.5)
  const rollback=store.checkpoint()
  store.position('Io',-36524)
  expect(store.prepare(START)).toBeUndefined()
  rollback()
  expect(store.prepare(ms)).toBeUndefined()
})

test('precision key slows manual travel while cancelling automatic flight',()=>{
  function travel(keys:string[]){
    const nav=new Navigation(frame,'Earth')
    nav.fly(frame,'Moon')
    const eye=nav.offset.clone()
    nav.update(frame,.01,new Set(keys))
    expect(nav.flight).toBeUndefined()
    return eye.distanceTo(nav.offset)
  }
  expect(travel(['KeyZ','KeyW'])/travel(['KeyW'])).toBeCloseTo(.1,8)
})
