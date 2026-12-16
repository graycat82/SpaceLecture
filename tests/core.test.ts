import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'
import { AstroTime, KM_PER_AU, Observer, ObserverVector } from 'astronomy-engine'
import { START, END, SimulationClock, utcTime, wallTime } from '../src/time'
import { positions, snapshot } from '../src/ephemeris'
import { fixed, geodetic, relativeToObserver } from '../src/observer'

test('UTC and KST round trips, leap year, local midnight and boundaries', () => {
  for (const ms of [START, END - 1, Date.UTC(2000, 0, 1, 12), Date.UTC(2000, 1, 29),
    Date.UTC(2024, 11, 31, 15), Date.UTC(2024, 11, 31, 23, 59, 59, 999)]) {
    for (const zone of ['UTC', 'KST'] as const) expect(utcTime(wallTime(ms, zone), zone)).toBe(ms)
  }
  expect(wallTime(Date.UTC(2024, 11, 31, 15), 'KST')).toBe('2025-01-01T00:00:00.000')
  for (const wall of ['1900-02-29T00:00:00.000', wallTime(END, 'UTC'), wallTime(START - 1, 'UTC')])
    expect(() => utcTime(wall, 'UTC')).toThrow()
})

test('clock is independent of frame partitioning and respects limits', () => {
  for (const rate of [0, 1, 3600, -86400, 2629746]) {
    for (const frames of [30, 599, 1440]) {
      const clock = new SimulationClock(0, 100, rate)
      for (let n = 1; n <= frames; n++) clock.at(100 + 10000 * n / frames)
      expect(clock.at(10100)).toBe(10000 * rate)
      clock.setRate(10100, 0)
      expect(clock.at(20000)).toBe(10000 * rate)
    }
  }
  expect(new SimulationClock(START, 0, -1).at(100)).toBe(START)
  expect(new SimulationClock(END - 1, 0).at(100)).toBe(END - 1)
})

test('Earth ellipsoid, inertial and camera-relative round trips within 1 cm', () => {
  for (const ms of [START, Date.UTC(2000, 0, 1, 12), END - 1]) {
    const { centers, rotation } = snapshot(ms)
    for (const matrix of Object.values(rotation)) expect(matrix.determinant()).toBeCloseTo(1, 10)
    for (const phi of [-90, -89.999, 0, 37.5665, 90]) for (const lambda of [-180, 0, 126.978, 180]) {
      const site = { lat: phi * Math.PI / 180, lon: lambda * Math.PI / 180, height: 0.0017 }
      const point = fixed(site)
      expect(fixed(geodetic(point)).distanceTo(point)).toBeLessThan(1e-5)
      const ref = ObserverVector(new Date(ms), new Observer(phi, lambda, 1.7), false)
      const inertial = point.clone().applyMatrix3(rotation.Earth)
      expect(inertial.distanceTo(new Vector3(ref.x, ref.y, ref.z).multiplyScalar(KM_PER_AU))).toBeLessThan(1e-5)
      const local = relativeToObserver(centers.Neptune, centers.Earth, rotation.Earth, site)
      const restored = local.add(point).applyMatrix3(rotation.Earth).add(centers.Earth)
      expect(restored.distanceTo(centers.Neptune)).toBeLessThan(1e-5)
    }
  }
})

// JPL epochs are TDB; TT approximates them at millisecond scale.
// Evaluate relative vectors before angular comparison to avoid SSB direction bias.
type Target = 'Sun' | 'Earth' | 'Moon' | 'Neptune' | 'Io'
function rows(name: Target) {
  const raw = readFileSync(new URL('./fixtures/' + name + '.txt', import.meta.url), 'utf8')
  return raw.split('$$SOE')[1].split('$$EOE')[0].trim().split(/\r?\n/).map(line => {
    const [jd, , x, y, z] = line.split(',')
    return { jd: Number(jd), vector: new Vector3(+x, +y, +z) }
  })
}

test('Horizons geometric vectors: detect frame, center and sign mistakes', () => {
  const earth = rows('Earth')
  expect(earth).toHaveLength(4)
  for (const name of ['Sun', 'Earth', 'Moon', 'Neptune', 'Io'] as const) {
    const samples = rows(name)
    expect(samples).toHaveLength(4)
    for (const [i, { jd, vector }] of samples.entries()) {
      expect(jd).toBe(earth[i].jd)
      const state = positions(AstroTime.FromTerrestrialTime(jd - 2451545))
      const actual = state[name].clone()
      if (name === 'Moon') actual.sub(state.Earth)
      if (name === 'Io') actual.sub(state.Jupiter)
      const km = actual.distanceTo(vector)
      if (name === 'Neptune' || name === 'Sun') {
        actual.sub(state.Earth)
        vector.sub(earth[i].vector)
      }
      const arcsec = actual.angleTo(vector) * 180 * 3600 / Math.PI
      console.log(name, jd, km.toFixed(2), 'km', arcsec.toFixed(3), 'arcsec')
      expect(arcsec).toBeLessThan(name === 'Io' ? 3600 : 60)
      if (name === 'Earth') expect(km).toBeLessThan(4500)
    }
  }
})
