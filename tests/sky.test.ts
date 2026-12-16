import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { coordinateText, direction, equatorial, intensity, tint, skyGain } from '../src/celestial'
import labels from '../src/constellations.json'
import { snapshot } from '../src/ephemeris'
import { Navigation } from '../src/navigation'
import { localAxes } from '../src/observer'
import epochs from './fixtures/sky-epochs.json'
import samples from './fixtures/sky.json'

const stars:number[][]=JSON.parse(readFileSync('public/stars.json','utf8'))
const star=(hip:number)=>{
  const [,ra,dec]=stars.find(row=>row[0]===hip)!
  return direction(ra,dec)
}
const references={Polaris:star(11767),Sirius:star(32349),GalacticCentre:direction(266.404995,-28.936174)}
const rad=Math.PI/180

test('catalogue integrity, blue and red extremes and magnitude contrast',()=>{
  expect(stars.length).toBe(5044)
  expect(new Set(stars.map(row=>row[0])).size).toBe(stars.length)
  expect(new Set(labels.map(item=>item.id)).size).toBe(88)
  expect(labels.every(item=>item.name.endsWith('자리'))).toBe(true)
  for(const [,ra,dec,mag,bv] of stars){
    expect(Math.abs(ra)<=180 && Math.abs(dec)<=90 && mag<=6).toBe(true)
    expect(tint(bv).toArray().every(Number.isFinite)).toBe(true)
  }
  expect(intensity(-1.44)).toBeGreaterThan(intensity(1.97))
  expect(tint(-.3).z).toBeGreaterThan(tint(-.3).x)
  expect(tint(1.7).x).toBeGreaterThan(tint(1.7).z)
})

test('J2000 cardinal axes, RA wrap and pole orientation',()=>{
  expect(direction(0,0).x).toBe(1)
  expect(direction(90,0).y).toBe(1)
  expect(direction(0,90).z).toBe(1)
  expect(coordinateText(direction(359.999,0))).toContain('00ʰ 00ᵐ')
  for(const ra of [0,.00001,90,179.99999,180,180.00001,359.99999]){
    for(const dec of [-89.99,0,89.99]){
      const result=equatorial(direction(ra,dec))
      expect(result.ra).toBeCloseTo(ra,8)
      expect(result.dec).toBeCloseTo(dec,8)
    }
  }
  expect(references.Polaris.z).toBeGreaterThan(.9999)
  expect(references.Sirius.z).toBeLessThan(0)
})

// No atmospheric refraction or annual aberration in the fixed sky. Compare
// local coordinates and then steer the actual surface camera to the sample.
test('Skyfield and CSPICE local alt/az and surface camera agree in both hemispheres, Moon and Mars',()=>{
  const errors={Earth:[0,0,0],Mars:[0,0,0],Moon:[0,0,0]}
  for(const row of samples){
    const id=row.body as keyof typeof errors
    const f=snapshot(Date.UTC(2025,0,1,row.hour))
    const site={lat:row.lat*rad,lon:row.lon*rad,height:.0017}
    const {up,north,east}=localAxes(site.lat,site.lon)
    const point=references[row.name as keyof typeof references]
    const fixed=point.clone().applyMatrix3(f.rotation[id].clone().transpose())
    const alt=Math.asin(up.dot(fixed))/rad
    const az=Math.atan2(east.dot(fixed),north.dot(fixed))/rad
    const nav=new Navigation(f,id)
    nav.site=site
    nav.face(row.azimuth*rad,row.altitude*rad)
    nav.update(f,0,new Set())
    const view=new Vector3(0,0,-1).applyQuaternion(nav.rotation)
    const residual=[Math.abs(alt-row.altitude),Math.abs((az-row.azimuth+540)%360-180),view.angleTo(point)/rad]
    errors[id]=errors[id].map((v,i)=>Math.max(v,residual[i]))
  }
  console.log('sky max altitude, azimuth and view error (degrees)',errors)
  for(const maxima of Object.values(errors))expect(Math.max(...maxima)).toBeLessThan(.1)
})

test('free flight translation preserves direction and a fixed horizon turns exactly once',()=>{
  const frame=snapshot(Date.UTC(2025,0,1))
  const nav=new Navigation(frame,'Earth')
  const before=nav.rotation.clone()
  const eye=nav.offset.clone()
  nav.update(frame,.06,new Set(['KeyW','KeyA']))
  expect(nav.offset.distanceTo(eye)).toBeGreaterThan(1)
  expect(nav.rotation.angleTo(before)).toBeLessThan(1e-6)
  nav.site={lat:.6,lon:.03,height:.0017}
  nav.face(Math.PI/2,0)
  nav.update(frame,0,new Set())
  const first=new Vector3(0,0,-1).applyQuaternion(nav.rotation)
  nav.update(snapshot(frame.ms+21600000),0,new Set())
  const later=new Vector3(0,0,-1).applyQuaternion(nav.rotation)
  expect(first.angleTo(later)/rad).toBeCloseTo(90.246,2)
})

// Compare all-sky angular differences, avoiding wrap and azimuth singularities.
test('full-range J2000 sky residuals at matched UT1 and TT',()=>{
  const observations=[]
  for(const sample of epochs){
    const frame=snapshot(Date.parse(sample.utc))
    for(const id of ['Earth','Moon','Mars'] as const){
      const inverse=frame.rotation[id].clone().transpose()
      for(const [name,v] of Object.entries(references)){
        const expected=new Vector3(...sample[id].map(row=>v.dot(new Vector3(...row))))
        const error=v.clone().applyMatrix3(inverse).angleTo(expected)/rad
        observations.push({utc:sample.utc,id,name,error})
      }
    }
  }
  observations.sort((a,b)=>a.error-b.error)
  const max=observations.at(-1)!
  const mean=observations.reduce((s,p)=>s+p.error,0)/observations.length
  console.log('matched epochs',observations.length,mean,observations[Math.ceil(.95*observations.length)-1].error,max)
  expect(max.error).toBeLessThan(.1)
})

test('moonlight, twilight, opacity and eclipses change visual adaptation only where air is present',()=>{
  const night=skyGain(-1,1,1,0,false)
  expect(skyGain(-1,1,1,1,false)).toBeLessThan(night)
  const twilight=skyGain(-.1,1,1,0,false)
  expect(twilight).toBeLessThan(night)
  expect(twilight).toBeGreaterThan(skyGain(.2,1,1,0,false))
  expect(skyGain(.2,0,1,0,false)).toBe(night)
  expect(skyGain(-1,1,1,0,true)).toBe(0)
  expect(skyGain(1,1,0,1,false)).toBe(night)
})
