import { test, expect } from 'vitest'
import { Vector3 } from 'three'
import { snapshot } from '../src/ephemeris'

// Check rotation direction and magnitude independently of the observer model.
test('one eastward sidereal rotation per day, no duplicate spin', () => {
  const epoch = Date.UTC(2000, 0, 1, 12)
  const one = snapshot(epoch)
  const two = snapshot(epoch + 6 * 3600_000)
  const meridian = new Vector3(1, 0, 0).applyMatrix3(one.rotation.Earth)
  const later = new Vector3(1, 0, 0).applyMatrix3(two.rotation.Earth)
  expect(meridian.angleTo(later) * 180 / Math.PI).toBeCloseTo(90.2464, 2)
  expect(meridian.clone().cross(later).z).toBeGreaterThan(0.999)
  for (const key of ['Sun', 'Moon', 'Neptune'] as const) {
    const axis = new Vector3(0, 0, 1).applyMatrix3(one.rotation[key])
    const early = new Vector3(1, 0, 0).applyMatrix3(one.rotation[key])
    const late = new Vector3(1, 0, 0).applyMatrix3(two.rotation[key])
    expect(early.dot(axis)).toBeCloseTo(0, 10)
    expect(early.cross(late).dot(axis)).toBeGreaterThan(0)
  }
})

// Jupiter turns more than 180° in six hours. Resolve the sign before summing.
test('Jupiter rotates eastward in each of six hourly intervals', () => {
  const epoch = Date.UTC(2000, 0, 1, 12)
  let previous = snapshot(epoch).rotation.Jupiter
  let totalDegrees = 0
  for (let hour = 1; hour <= 6; hour++) {
    const current = snapshot(epoch + hour * 3600_000).rotation.Jupiter
    const axis = new Vector3(0, 0, 1).applyMatrix3(previous)
    const early = new Vector3(1, 0, 0).applyMatrix3(previous)
    const late = new Vector3(1, 0, 0).applyMatrix3(current)
    expect(early.dot(axis)).toBeCloseTo(0, 10)
    const sine = early.clone().cross(late).dot(axis)
    expect(sine).toBeGreaterThan(0)
    totalDegrees += Math.atan2(sine, early.dot(late)) * 180 / Math.PI
    previous = current
  }
  expect(totalDegrees).toBeCloseTo(217.634, 3)
})
