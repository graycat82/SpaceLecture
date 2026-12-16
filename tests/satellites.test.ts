import { expect, test, vi } from 'vitest'
import { Matrix3, Vector3 } from 'three'
import { readFileSync } from 'node:fs'
import models from '../src/satelliteData.json'
import samples from './fixtures/satellites.json'
import { bodies, catalog, satellites, parentOf } from '../src/display'
import { snapshot } from '../src/ephemeris'
import { OrbitStore, orbits, satelliteRotation } from '../src/orbits'
import { Navigation, coordinates, floorHeight, surfacePoint } from '../src/navigation'
import { companionsOf, findEvent, marsTransit, observe, solarMask } from '../src/observation'
import { START, END } from '../src/time'

const epoch=Date.UTC(2025,0,1), day=86400000
test('all named moons have exactly one correct parent',()=>{
  expect(new Set(catalog).size).toBe(32)
  expect(catalog.length).toBe(32)
  const groups={
    Earth:'Moon',Mars:'Phobos Deimos',Jupiter:'Io Europa Ganymede Callisto',
    Saturn:'Mimas Enceladus Tethys Dione Rhea Titan Iapetus',
    Uranus:'Miranda Ariel Umbriel Titania Oberon',Neptune:'Triton Nereid Proteus',
    Mercury:'',Venus:'',Pluto:'',
  }
  for(const id of Object.keys(groups) as (keyof typeof groups)[]){
    expect(companionsOf(id).join(' ')).toBe(groups[id])
    for(const moon of companionsOf(id))expect(companionsOf(moon)).toEqual([id])
  }
  for(const t of [START,END-1])expect(snapshot(t).centers.Proteus.length()).toBeGreaterThan(1e9)
})

test('CSPICE native series at endpoints, block transitions, midpoints and peak speed',()=>{
  const maxima=satellites.map(id=>({id,km:0,speed:0,angle:0}))
  for(let i=0;i<16;i++)for(const m of maxima){
    const {id}=m
    const {tt,p,v,axes}=samples[id][i]
    const estimate=orbits.position(id,tt)
    const velocity=orbits.position(id,tt+1/86400).sub(orbits.position(id,tt-1/86400)).multiplyScalar(.5)
    m.km=Math.max(m.km,estimate.distanceTo(new Vector3(...p)))
    m.speed=Math.max(m.speed,velocity.distanceTo(new Vector3(...v)))
    if(axes){
      const rotation=satelliteRotation(id,tt)
      for(let axis=0;axis<3;axis++)m.angle=Math.max(m.angle,new Vector3().setFromMatrix3Column(rotation,axis)
        .angleTo(new Vector3().fromArray(axes,axis*3))*180/Math.PI)
    }
  }
  for(const {id,km,speed,angle} of maxima){
    console.log(id,km.toFixed(6),speed.toExponential(3),angle.toExponential(3))
    expect.soft(km,id).toBeLessThan(.01*bodies[id].polar)
    expect.soft(speed,id).toBeLessThan(.001)
    expect.soft(angle,id).toBeLessThan(.001)
  }
})

test('overlap is identical at all 71 joins, including the derivative stencil',()=>{
  let previous:Buffer|undefined
  for(let i=0;i<72;i++){
    const bytes=readFileSync('public/orbits/'+i+'.bin')
    let offset=0
    for(const id of satellites){
      const rate=models[id].rate
      const size=12*(1404*rate+1)
      if(previous)expect(previous.subarray(offset+12*1024*rate,offset+size)
        .equals(bytes.subarray(offset,offset+12*(380*rate+1))),id+' '+i).toBe(true)
      offset+=size
    }
    expect(offset).toBe(bytes.length)
    previous=bytes
  }
})

test('rapid seeks cancel old requests and reject late data',async()=>{
  const store=new OrbitStore()
  const pending:{signal:AbortSignal; resolve:(response:Response)=>void}[]=[]
  vi.stubGlobal('fetch',(_:string,{signal}:{signal:AbortSignal})=>new Promise<Response>(resolve=>pending.push({signal,resolve})))
  try{
    const a=store.prepare(START), b=store.prepare(epoch)
    expect(store.prepare(epoch+day)).toBe(b)
    expect(pending[0].signal.aborted).toBe(true)
    pending[1].resolve(new Response(new Uint8Array(readFileSync('public/orbits/44.bin'))))
    await b
    pending[0].resolve(new Response(new Uint8Array(4)))
    await a
    expect(store.prepare(epoch)).toBeUndefined()
    expect(pending).toHaveLength(2)
  }finally{vi.unstubAllGlobals()}
})

test('pick, land, walk through both poles, change epoch and return for every moon and cloud layer',()=>{
  const f=snapshot(epoch), later=snapshot(epoch+3000*day)
  for(const id of catalog.filter(id=>parentOf(id)!=='Sun'||bodies[id].giant)){
    for(const lat of [Math.PI/2-1e-8,-Math.PI/2+1e-8]){
      const nav=new Navigation(f,id)
      expect(nav.pick(f,nav.offset.clone().normalize().negate())).toBe(id)
      nav.land(f,{lat,lon:.42,height:floorHeight(id)})
      for(let i=0;i<65;i++)nav.update(f,.08,new Set())
      expect(nav.site).toBeDefined()
      nav.turn(.01,.02)
      nav.update(later,.02,new Set(),true)
      for(let i=0;i<20;i++){
        const prev=nav.rotation.clone()
        nav.update(later,.08,new Set([lat>0?'KeyW':'KeyS','KeyQ']))
        const pos=nav.offset.clone().applyMatrix3(later.rotation[id].clone().transpose())
        expect(coordinates(id,pos).height).toBeCloseTo(floorHeight(id),7)
        expect(prev.angleTo(nav.rotation)).toBeLessThan(.01)
      }
      nav.leave()
      for(let i=0;i<52;i++)nav.update(later,.08,new Set())
      expect(nav.site).toBeUndefined()
      expect(nav.offset.length()).toBeGreaterThan(3.9*bodies[id].polar)
    }
  }
})

test('opposite rise directions, consecutive crossings and short Phobos transit',()=>{
  const site={lat:0,lon:0,height:.0017}
  for(const id of ['Phobos','Deimos'] as const){
    let start=epoch
    const events=[]
    for(let i=0;i<4;i++){
      const event=findEvent(start,1,'Mars',site,true,false,id)
      expect(event.ms).toBeGreaterThan(start)
      if(event.rising){
        const az=observe(snapshot(event.ms!),'Mars',site,id).other.azimuth
        expect(az>Math.PI).toBe(id==='Phobos')
      }
      if(i)expect(event.rising).not.toBe(events[i-1])
      events.push(event.rising)
      start=event.ms!
    }
    console.log(id,'4 crossings in hours',(start-epoch)/3600000)
  }
  // Construct a daylight site along the shadow axis without using the solver.
  for(let i=0;i<500;i++){
    const ms=epoch+i*600000
    const f=snapshot(ms)
    const inv=f.rotation.Mars.clone().transpose()
    const axis=f.centers.Sun.clone().sub(f.centers.Phobos).normalize().applyMatrix3(inv)
    const p=f.centers.Phobos.clone().sub(f.centers.Mars).applyMatrix3(inv)
    if(p.dot(axis)<0)continue
    const foot=p.clone().addScaledVector(axis,-p.dot(axis))
    if(foot.length()>2900)continue
    const point=coordinates('Mars',foot.addScaledVector(axis,Math.sqrt(bodies.Mars.radius**2-foot.lengthSq())))
    point.height=.0017
    const mask=(t:number)=>observe(snapshot(t),'Mars',point,'Phobos').mask.fraction
    if(!mask(ms))continue
    const contact=marsTransit(ms-3600000,point,'Phobos')!
    expect(contact).toBeGreaterThan(ms-60000)
    expect(mask(contact-100)).toBe(0)
    expect(mask(contact+100)).toBeGreaterThan(0)
    expect(mask(ms+60000)).toBe(0)
    console.log('transit',point.lat*180/Math.PI,point.lon*180/Math.PI,new Date(contact).toISOString(),mask(ms))
    return
  }
  throw Error('No test transit found')
})

test('orbital directions, eccentricity, parent visibility and eclipse entry',()=>{
  const f=snapshot(epoch), g=snapshot(epoch+60000)
  const axis=new Vector3(0,0,1)
  for(const id of [...companionsOf('Uranus'),'Triton'] as const){
    const parent=parentOf(id)
    const normal=f.centers[id].clone().sub(f.centers[parent]).cross(g.centers[id].clone().sub(g.centers[parent])).normalize()
    const pole=axis.clone().applyMatrix3(f.rotation[parent])
    expect(normal.dot(pole)).toBeLessThan(-.85)
  }
  const ranges=Array.from({length:365},(_,i)=>orbits.position('Nereid',9100+i).length())
  expect(Math.max(...ranges)/Math.min(...ranges)).toBeGreaterThan(6)
  for(const id of ['Moon','Io','Europa','Ganymede','Callisto'] as const){
    const site={lat:0,lon:0,height:.0017}
    expect(observe(f,id,site).other.altitude).toBeGreaterThan(1)
    expect(observe(f,id,{...site,lon:Math.PI}).other.altitude).toBeLessThan(-1)
  }
  const shadows=Array.from({length:100},(_,i)=>solarMask(snapshot(epoch+1200000*i),'Io').fraction)
  expect(Math.max(...shadows)).toBe(1)
  expect(Math.min(...shadows)).toBe(0)
})

test('planetocentric and surface directions relative to native series',()=>{
  let angle=0, topocentric=0, distance=0
  for(let i=0;i<16;i++)for(const id of satellites){
    const {tt,p,axes}=samples[id][i]
    const reference=new Vector3(...p)
    const computed=orbits.position(id,tt)
    angle=Math.max(angle,reference.angleTo(computed))
    distance=Math.max(distance,Math.abs(reference.length()-computed.length()))
    const site=surfacePoint(id,{lat:.57,lon:-1.05,height:.0017})
    const rotation=satelliteRotation(id,tt)
    // Nereid has no independent orientation, so isolate position error there.
    const basis=axes?new Matrix3().fromArray(axes):rotation.clone()
    const actual=computed.negate().applyMatrix3(rotation.transpose()).sub(site)
    const expected=reference.negate().applyMatrix3(basis.transpose()).sub(site)
    topocentric=Math.max(topocentric,actual.angleTo(expected))
  }
  console.log('distance km / planet and surface arcsec',distance,angle*206265,topocentric*206265)
  expect(distance).toBeLessThan(1)
  expect(Math.max(angle,topocentric)*206265).toBeLessThan(1)
})

test('Uranian polar illumination reverses between seasons and Saturn rings change aspect',()=>{
  const axes=(ms:number)=>{
    const {centers,rotation}=snapshot(ms)
    const direction=centers.Sun.clone().sub(centers.Miranda).normalize()
    return direction.dot(new Vector3(0,0,1).applyMatrix3(rotation.Miranda))
  }
  expect(axes(Date.UTC(1986,0,1))*axes(Date.UTC(2028,0,1))).toBeLessThan(-.85)
  const aspect=(ms:number)=>{
    const {centers,rotation}=snapshot(ms)
    const line=centers.Iapetus.clone().sub(centers.Saturn).normalize()
    return line.dot(new Vector3(0,0,1).applyMatrix3(rotation.Saturn))
  }
  const angles=Array.from({length:80},(_,i)=>aspect(epoch+i*day))
  expect(Math.min(...angles)).toBeLessThan(-.15)
  expect(Math.max(...angles)).toBeGreaterThan(.15)
})
