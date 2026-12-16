import { test, expect } from 'vitest'
import { Body, Illumination, Libration } from 'astronomy-engine'
import { Vector3 } from 'three'
import { snapshot } from '../src/ephemeris'

test('Earth fixed meridian passes through day and night within 24 hours', () => {
  const cosines = []
  for (let hour = 0; hour < 24; hour++) {
    const { centers, rotation } = snapshot(Date.UTC(2025, 0, 1, hour))
    const normal = new Vector3(1,0,0).applyMatrix3(rotation.Earth)
    cosines.push(normal.dot(centers.Sun.sub(centers.Earth).normalize()))
  }
  expect(Math.max(...cosines)).toBeGreaterThan(.9)
  expect(Math.min(...cosines)).toBeLessThan(-.9)
})

test('lunar near side stays Earth-facing with longitudinal and latitudinal libration', () => {
  const latitudes = [], longitudes = [], phases = []
  for (let day = 1; day <= 31; day++) {
    const date = new Date(Date.UTC(2025,0,day))
    const { centers, rotation } = snapshot(+date)
    const earth = centers.Earth.sub(centers.Moon).normalize()
    const sun = centers.Sun.sub(centers.Moon).normalize()
    const phase = (1 + sun.dot(earth)) / 2
    expect(Math.abs(phase - Illumination(Body.Moon,date).phase_fraction)).toBeLessThan(.001)
    phases.push(phase)
    const direction = earth.applyMatrix3(rotation.Moon.transpose())
    const longitude = Math.atan2(direction.y,direction.x)*180/Math.PI
    const latitude = Math.asin(direction.z)*180/Math.PI
    const reference = Libration(date)
    expect(Math.abs(longitude - reference.elon)).toBeLessThan(.1)
    expect(Math.abs(latitude - reference.elat)).toBeLessThan(.1)
    expect(direction.x).toBeGreaterThan(.98)
    longitudes.push(longitude)
    latitudes.push(latitude)
  }
  for (const series of [latitudes,longitudes]) {
    expect(Math.max(...series)).toBeGreaterThan(4)
    expect(Math.min(...series)).toBeLessThan(-4)
  }
  expect(Math.min(...phases)).toBeLessThan(.01)
  expect(Math.max(...phases)).toBeGreaterThan(.99)
})
