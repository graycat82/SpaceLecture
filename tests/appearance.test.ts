import { expect, test } from 'vitest'
import { snapshot } from '../src/ephemeris'
import { decode, fragment, lessons, preset } from '../src/lesson'
import { apparentSun, solarMask } from '../src/observation'
import { blockerCenter, candidates } from '../src/occultation'
import { ringDepth } from '../src/lighting'
import { bodies } from '../src/display'

test('old scenes enable detail while explicit detail and exposure survive sharing',()=>{
  const scene=preset('solar',snapshot(lessons.solar.ms))
  scene.fixed=true
  scene.display.detail=false
  expect(decode(fragment(scene))).toEqual(scene)
  const old=JSON.parse(JSON.stringify(scene))
  delete old.display.detail
  expect(decode(fragment(old))?.display.detail).toBe(true)
  old.display.detail=1
  expect(decode(fragment(old))).toBeUndefined()
})

test('the Enceladus shadow can miss Saturn and still cover the A ring',()=>{
  const f=snapshot(Date.UTC(2009,7,9,8))
  const center=f.centers.Saturn
  const sun=apparentSun(f).sub(center)
  const radius=bodies.Saturn.radius
  // Intersect the shadow axis with the equatorial plane in body coordinates.
  const p=blockerCenter(f,'Saturn','Enceladus',center).clone().sub(center)
  const d=p.clone().sub(sun).normalize()
  const inv=f.rotation.Saturn.clone().transpose()
  const t=-p.clone().applyMatrix3(inv).z/d.clone().applyMatrix3(inv).z
  expect(t).toBeGreaterThan(0)
  const hit=p.addScaledVector(d,t)
  expect(hit.dot(sun)).toBeGreaterThan(0)
  expect(ringDepth('Saturn',hit.length()/radius)).toBeGreaterThan(0)
  expect(candidates(f,'Saturn',center,sun,radius)).not.toContain('Enceladus')
  expect(candidates(f,'Saturn',center,sun,2.33*radius)).toContain('Enceladus')
  expect(solarMask(f,'Saturn',hit)).toMatchObject({fraction:1,blockers:['Enceladus']})
})
