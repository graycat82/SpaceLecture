import {test,expect} from 'vitest'
import {Vector3} from 'three'
import {KM_PER_AU} from 'astronomy-engine'
import {snapshot} from '../src/ephemeris'
import {bodies,catalog} from '../src/display'
import {bounce,reflectedFlux,reflections,reflector,phaseFactor} from '../src/lighting'
import {observe,rad} from '../src/observation'

const date=Date.UTC(2025,0,1)

// Equal-area integration of cos(incidence) * cos(emission) over a unit
// sphere, independent of the closed-form phase used in the renderer.
test('Lambert phase, energy budget and terminator',()=>{
  for(const angle of [0,.64,Math.PI/2,2.45,Math.PI]){
    let sum=0
    const rows=300,cols=600
    for(let j=0;j<rows;j++){
      const z=(j+.5)/rows
      for(let i=0;i<cols;i++){
        const x=Math.sqrt(1-z*z)*Math.cos((i+.5)*2*Math.PI/cols)
        sum+=z*Math.max(0,z*Math.cos(angle)+x*Math.sin(angle))
      }
    }
    const numerical=3*sum/(rows*cols)
    console.log('phase',angle,numerical,phaseFactor(angle))
    expect(Math.abs(numerical-phaseFactor(angle))).toBeLessThan(.00002)
  }
  expect(phaseFactor(Math.PI)).toBe(0)
  expect(phaseFactor(Math.PI/2)).toBeCloseTo(1/Math.PI,13)
  // Phase integral of a Lambert sphere is 3/2. The integrated reflected
  // energy cannot exceed the input, even for our brightest coefficient.
  let integral=0
  for(let i=0;i<1000;i++){
    const a=Math.PI*(i+.5)/1000
    integral+=2*Math.sin(a)*phaseFactor(a)*Math.PI/1000
  }
  expect(integral).toBeCloseTo(1.5,5)
  expect(.5*integral).toBeLessThan(1)
})

test('hand calculation in W/m², two inverse squares, horizon and total lunar shadow',()=>{
  // Vary the illumination direction without changing the independently
  // known occultation state at the January full Moon.
  const f=snapshot(Date.parse('2025-01-13T22:00Z'))
  const axis=f.centers.Earth.clone().sub(f.centers.Moon)
  const distance=axis.length()
  const n=axis.clone().normalize().negate().applyMatrix3(f.rotation.Earth.clone().transpose())
  const side=new Vector3(0,0,1).cross(n).normalize()
  const cross=new Vector3(0,0,1).cross(axis).normalize()
  const flux=(angle:number,au=1,tilt=0,d=distance-6378)=>{
    const light=axis.clone().normalize().multiplyScalar(Math.cos(angle)).addScaledVector(cross,Math.sin(angle))
    const sun=light.multiplyScalar(au*KM_PER_AU).add(f.centers.Moon)
    const normal=n.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(side,Math.sin(tilt))
    return reflectedFlux(f,'Earth',sun,n.clone().multiplyScalar(distance-d),normal)!
  }
  const full=1361*.12*(1737.4/(distance-6378))**2
  console.log('full, quarter, reverse, distance',flux(0),flux(Math.PI/2),flux(Math.PI),distance)
  expect(flux(0)).toBeCloseTo(full,12)
  expect(flux(Math.PI/2)).toBeCloseTo(full/Math.PI,12)
  expect(flux(Math.PI)).toBeCloseTo(0,12)
  expect(flux(0,2)).toBeCloseTo(full/4,12)
  expect(flux(0,1,0,2*(distance-6378))).toBeCloseTo(full/4,12)
  expect(flux(0,1,Math.PI/3)).toBeCloseTo(full/2,12)
  expect(flux(0,1,Math.PI)).toBe(0)
  const shadow=snapshot(Date.parse('2022-11-08T10:59:09Z'))
  expect(reflections(shadow).get('Earth')!.power).toBe(0)
})

test('each primary evaluated once, missing data distinct from zero, sibling occultation',()=>{
  const f=snapshot(date),field=reflections(f)
  expect(field.sources).toBe(0)
  const sources={Phobos:'Mars',Titan:'Saturn',Ariel:'Uranus',Triton:'Neptune',Io:'Jupiter',Moon:'Earth',Earth:'Moon'}
  for(const [id,source] of Object.entries(sources))expect(reflector(id as keyof typeof sources)).toBe(source)
  for(const id of catalog){
    const a=field.get(id)
    if(!a)continue
    expect(a.power).toBeGreaterThanOrEqual(0)
    expect(a).toBe(bounce(f,id,f.centers.Sun))
    expect(1.5*a.power/a.position.lengthSq()).toBeLessThanOrEqual((KM_PER_AU/f.centers.Sun.distanceTo(f.centers[reflector(id)!]))**2)
  }
  expect(field.pairs).toBe(23)
  expect(field.sources).toBe(7)
  expect(observe(f,'Mercury',{lat:0,lon:0,height:.0017}).reflected).toBeUndefined()
  // Place Phobos in front of Mars as seen from Deimos, then behind Mars.
  const sun=f.centers.Sun.clone().sub(f.centers.Mars).normalize()
  const pole=sun.clone().cross(new Vector3(0,0,1)).normalize()
  const pair=(offset:number)=>{
    const centers={...f.centers,Deimos:f.centers.Mars.clone().addScaledVector(pole,24000),
      Phobos:f.centers.Mars.clone().addScaledVector(pole,offset)}
    return reflections({...f,centers}).get('Deimos')!.power
  }
  const ratio=Math.asin(bodies.Phobos.radius/14000)/Math.asin(bodies.Mars.radius/24000)
  expect(pair(10000)/pair(-10000)).toBeCloseTo(1-ratio*ratio,10)
})

test('independent direct flux and masks at observed events',()=>{
  for(const [id,ms,lat,lon,height] of [
    ['Earth',Date.UTC(2024,3,8,18,40,1),31.72,-97.37,.0017],
    ['Moon',Date.UTC(2022,10,8,10,59,9),0,0,.0017],
    ['Io',date+1496*60000,0,0,.0017],
    ['Mars',date+270*60000,-17.15343905212623,158.05771068209214,.0017],
    ['Saturn',Date.UTC(2017,5,15,12),-30,-15.411,50],
    ['Triton',date,0,0,.0017]
  ] as const){
    const f=snapshot(ms),site={lat:lat*rad,lon:lon*rad,height}
    const a=observe(f,id,site)
    // Phase 17: inverse square uses geometric distance, while incidence
    // uses the apparent direction. Reconstruct the ellipsoid independently.
    const {radius,middle,polar}=bodies[id]
    const normal=new Vector3(Math.cos(site.lat)*Math.cos(site.lon),Math.cos(site.lat)*Math.sin(site.lon),Math.sin(site.lat))
    const axes=new Vector3(radius,middle,polar)
    const offset=normal.clone().multiply(axes).multiply(axes)
      .divideScalar(normal.clone().multiply(axes).length()).addScaledVector(normal,height)
    const distance=f.centers.Sun.clone().sub(f.centers[id]).sub(offset.applyMatrix3(f.rotation[id])).length()
    const expected=1361*(KM_PER_AU/distance)**2*Math.max(0,normal.dot(a.sun.vector)/a.sun.vector.length())*(1-a.mask.fraction)*a.transmission
    console.log(id,a.mask.fraction,a.transmission,a.direct,a.reflected,a.other.altitude/rad)
    expect(a.direct).toBeCloseTo(expected,9)
    if(id==='Earth'||id==='Moon'||id==='Io')expect(a.mask.fraction).toBe(1)
    if(id==='Mars')expect(a.mask.fraction).toBeCloseTo(.445911,5)
    if(id==='Saturn')expect(a.transmission).toBeCloseTo(.105087,5)
    if(id==='Triton'){
      expect(a.other.altitude).toBeGreaterThan(0)
      expect(a.reflected).toBeGreaterThan(0)
    }
  }
})
