import { expect, test } from 'vitest'
import { AstroTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { bodies, catalog } from '../src/display'
import { positions, snapshot } from '../src/ephemeris'
import { bounce, ringBounce, ringLight } from '../src/lighting'
import { apparentSun, observe, solarMask, type World } from '../src/observation'
import { blockerCenter, candidates, discUnion, eclipse, maskLabel, overlap } from '../src/occultation'
import masks from './fixtures/masks.json'

// Independent midpoint quadrature over vertical chords. The shared GPU
// fixtures use 200,000 strips; repeat here on a different sampling grid.
function integrate(discs:number[][],n=50001){
  let sum=0
  for(let i=0;i<n;i++){
    const x=(2*i+1)/n-1,h=Math.sqrt(1-x*x)
    const slices=[]
    for(const [cx,cy,r] of discs){
      const d=Math.sqrt(r*r-(x-cx)**2)
      if(d>0)slices.push([Math.max(-h,cy-d),Math.min(h,cy+d)])
    }
    let end=-h
    for(const [a,b] of slices.sort((a,b)=>a[0]-b[0])){
      sum+=Math.max(0,b-Math.max(end,a))
      end=Math.max(end,b)
    }
  }
  return sum*2/(n*Math.PI)
}
test('disc boundaries agree with independent area integration',()=>{
  for(const {discs,area} of masks){
    const fraction=discUnion(discs.map(([x,y,r])=>({x,y,r})))
    expect(Math.abs(fraction-area)).toBeLessThan(1e-7)
    expect(Math.abs(fraction-integrate(discs))).toBeLessThan(1e-6)
    expect(fraction).toBeGreaterThanOrEqual(0)
    expect(fraction).toBeLessThanOrEqual(1)
    if(discs.length===1){
      const [[x,y,r]]=discs
      expect(fraction).toBeCloseTo(overlap(1,r,Math.hypot(x,y)).fraction,10)
    }
  }
})

// Bisect external contacts. Minimise separation even across a totality plateau.
function contacts(t:number,fn:(ms:number)=>{fraction:number;separation:number}){
  function edge(side:number){
    let a=t,b=t+side*5*3600000
    for(let i=0;i<26;i++){const c=(a+b)/2;if(fn(c).fraction>0)a=c;else b=c}
    return Math.round(a)
  }
  const left=edge(-1),right=edge(1)
  let a=left,b=right
  for(let i=0;i<35;i++){
    const d=(b-a)/3
    if(fn(a+d).separation<fn(b-d).separation)b-=d
    else a+=d
  }
  return [left,Math.round((a+b)/2),right]
}

test('geocentric inner planet transits and negative controls',()=>{
  for(const [id,start,mid,end] of [
    ['Mercury','2019-11-11T12:35Z','2019-11-11T15:20Z','2019-11-11T18:04Z'],
    ['Venus','2012-06-05T22:09:38Z','2012-06-06T01:29:36Z','2012-06-06T04:49:35Z']
  ] as const){
    const fn=(n:number)=>solarMask(snapshot(n),'Earth')
    const t=Date.parse(mid),mask=fn(t)
    // A flight from Earth keeps its anchor until the very last frame.
    const f=snapshot(t)
    expect(blockerCenter(f,'Earth',id,f.centers[id])).toBe(f.centers[id])
    expect(mask.kind).toBe('태양면 통과')
    expect(mask.blockers).toEqual([id])
    if(id==='Mercury')expect(maskLabel(mask)).toContain('0.002638%')
    const times=contacts(t,fn)
    console.log(id,times.map(n=>new Date(n).toISOString()))
    for(const [i,value] of [start,mid,end].entries())
      expect(Math.abs(times[i]-Date.parse(value))).toBeLessThan(id==='Mercury'?90000:60000)
    for(const side of [-1,1])expect(fn(t+side*18000000).fraction).toBe(0)
  }
})
test('Europa eclipsed by Ganymede against independent analytical moon positions',()=>{
  const t=Date.parse('2021-04-22T12:43Z')
  const fn=(n:number)=>solarMask(snapshot(n),'Europa')
  const reference=contacts(t,n=>{
    const p=positions(new AstroTime(new Date(n)))
    const s=p.Sun.sub(p.Europa),b=p.Ganymede.sub(p.Europa)
    const separation=s.angleTo(b)
    const limit=Math.asin(bodies.Sun.radius/s.length())+Math.asin(bodies.Ganymede.radius/b.length())
    return {fraction:Number(separation<limit),separation}
  })
  const times=contacts(t,fn)
  console.log('Europa',times,reference)
  expect(fn(t)).toMatchObject({fraction:1,blockers:['Ganymede']})
  times.forEach((n,i)=>expect(Math.abs(n-reference[i])).toBeLessThan(60000))
  for(const side of [-1,1])expect(fn(t+side*3600000).fraction).toBe(0)
})

test('ring shadow, gaps, grazing and illuminated face',()=>{
  const sat=observe(snapshot(Date.UTC(2017,5,15,12)),'Saturn',{lat:-Math.PI/6,lon:-15.411*Math.PI/180,height:50})
  // Independently intersect the polar section of the reference ellipsoid.
  const a=60268,b=54364,lat=-Math.PI/6,lon=-15.411*Math.PI/180
  const scale=a*a/Math.hypot(a*Math.cos(lat),b*Math.sin(lat))
  const rho=(scale+50)*Math.cos(lat),z=(scale*b*b/(a*a)+50)*Math.sin(lat)
  const v=sat.sun.vector
  const crossing=Math.hypot(rho*Math.cos(lon)-z*v.x/v.z,rho*Math.sin(lon)-z*v.y/v.z)
  expect(sat.ringRadius).toBeCloseTo(crossing/a,9)
  expect(sat.ringRadius).toBeCloseTo(1.716,3)
  expect(sat.direct/sat.transmission).toBeCloseTo(7.37963,4)
  // DE440s/IAU Saturn from apparent_samples.py. Fine bands amplify direction differences.
  expect(Math.abs(sat.transmission-.10546658)).toBeLessThan(.0005)
  expect(Math.abs(sat.direct-.77834294)).toBeLessThan(.004)
  expect(sat.transmission).toBeCloseTo(.105087,5)
  expect(sat.direct).toBeCloseTo(.775501,5)
  const light=(r:number,z=1)=>ringLight('Saturn',new Vector3(0,0,-60268),new Vector3(r,0,z).multiplyScalar(1e8)).transmission
  expect(light(1.99)).toBeGreaterThan(light(1.8))
  expect(light(2.4)).toBe(1)
  expect(light(1.8,-1)).toBe(1)
  expect(light(1.8,0)).toBe(1)
  const n=new Vector3(.96,0,.28)
  expect(ringBounce(n,n,n)).toBeGreaterThan(0)
  expect(ringBounce(n,n,n.clone().negate())).toBe(0)
})

test('moonlight at night vanishes during total lunar eclipse',()=>{
  for(const date of ['2025-01-13T22:00Z','2022-11-08T10:59:09Z']){
    const f=snapshot(Date.parse(date))
    const v=f.centers.Moon.clone().sub(f.centers.Earth).applyMatrix3(f.rotation.Earth.clone().transpose()).normalize()
    const o=observe(f,'Earth',{height:.0017,lat:Math.asin(v.z),lon:Math.atan2(v.y,v.x)})
    expect(o.direct).toBe(0)
    if(date.startsWith('2025'))expect(o.reflected).toBeCloseTo(.003595,6)
    else expect(o.reflected).toBe(0)
  }
  const f=snapshot(Date.UTC(2025,2,29,11))
  for(const id of ['Moon','Io'] as const)expect(bounce(f,id,apparentSun(f))!.power).toBeGreaterThan(0)
})

test('whole-body cones include every sampled off-centre shadow',()=>{
  let checked=0,selected=0,hits=0,limb=0
  for(const utc of ['2024-04-08T18:40Z','2025-01-01T05:00Z','2019-11-11T15:20Z','2021-04-22T12:43Z','2022-11-08T10:59Z']){
    const frame=snapshot(Date.parse(utc))
    for(const id of catalog){
      if(id==='Sun')continue
      const world:World=id,centre=frame.centers[id],sun=apparentSun(frame)
      const group=candidates(frame,world,centre,sun.clone().sub(centre),bodies[id].radius)
      selected+=group.length
      const central=solarMask(frame,world)
      // A narrow shadow can pass between all 64 grid points. Intersect
      // Io's shadow axis with Jupiter's bounding sphere on the sunward side.
      if(id==='Jupiter'&&utc==='2025-01-01T05:00Z'){
        const q=frame.centers.Io.clone().sub(centre)
        const axis=sun.clone().sub(frame.centers.Io).normalize()
        const foot=q.addScaledVector(axis,-q.dot(axis))
        foot.addScaledVector(axis,Math.sqrt(bodies[id].radius**2-foot.lengthSq()))
        expect(central.fraction).toBe(0)
        expect(solarMask(frame,id,foot).blockers).toContain('Io')
        expect(group).toContain('Io')
        limb++
      }
      for(let k=0;k<64;k++){
        const lat=Math.asin((k+.5)/32-1),lon=k*2.39996323
        const offset=new Vector3(Math.cos(lat)*Math.cos(lon),Math.cos(lat)*Math.sin(lon),Math.sin(lat)).multiplyScalar(bodies[id].radius)
        const eye=centre.clone().add(offset),ray=sun.clone().sub(eye)
        for(const other of catalog){
          if(other==='Sun'||other===id)continue
          checked++
          const b=blockerCenter(frame,id,other).clone().sub(eye)
          if(!eclipse(ray,b,bodies[other].radius).fraction)continue
          hits++
          if(!central.blockers.includes(other))limb++
          expect(group).toContain(other)
        }
        const o=observe(frame,id,{lat,lon,height:.05})
        if(!(o.transmission>=0&&o.transmission<=1&&o.direct>=0&&o.direct<=o.normal&&o.mask.fraction>=0&&o.mask.fraction<=1))
          throw Error(id+' invalid flux')
      }
    }
  }
  console.log({checked,selected,hits,limb})
  expect(limb).toBeGreaterThan(0)
  expect(catalog.length-2).toBe(30)
})
