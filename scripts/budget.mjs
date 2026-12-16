import { readFileSync } from 'node:fs'
import { Vector3 } from 'three'

// Candidate spacings (hours) are for sizing, not an accuracy guarantee.
const spacing = {
  Moon: 12, Phobos: 0.125, Deimos: 0.5,
  Io: 1, Europa: 2, Ganymede: 4, Callisto: 8,
  Mimas: 0.5, Enceladus: 0.5, Tethys: 1, Dione: 1, Rhea: 2, Titan: 6, Iapetus: 24,
  Miranda: 0.5, Ariel: 1, Umbriel: 2, Titania: 4, Oberon: 6,
  Triton: 2, Nereid: 12, Proteus: 0.5, Pluto: 6,
}
const hours = (Date.UTC(2101, 0, 1) - Date.UTC(1900, 0, 1)) / 3600000
let total = 0
for (const [name, step] of Object.entries(spacing)) {
  const bytes = (Math.ceil(hours / step) + 1) * 3 * Float32Array.BYTES_PER_ELEMENT
  total += bytes
  console.log(name, step, (bytes / 1e6).toFixed(2), 'MB')
}
console.log(hours, 'hours, total', total / 1e6, 'MB')

// Four-point cubic interpolation at withheld midpoints of a measured Io arc.
const raw = readFileSync(new URL('../tests/fixtures/IoDense.txt', import.meta.url), 'utf8')
const points = raw.split('$$SOE')[1].split('$$EOE')[0].trim().split(/\r?\n/).map(line => {
  const [, , x, y, z] = line.split(',')
  return new Vector3(+x, +y, +z)
})
if (points.length !== 97) throw new Error('Expected 48 hours at 30-minute intervals')
for (const step of [1, 2, 4]) {
  const stride = step * 2
  const errors = []
  for (let i = stride; i + 2 * stride < points.length; i += stride) {
    const estimate = new Vector3()
    for (const [j, weight] of [-1, 9, 9, -1].entries()) {
      const p = points[i + (j - 1) * stride]
      const stored = new Vector3(Math.fround(p.x), Math.fround(p.y), Math.fround(p.z))
      estimate.addScaledVector(stored, weight / 16)
    }
    errors.push(estimate.distanceTo(points[i + step]))
  }
  console.log(step, 'h:', errors.length, 'midpoints, maximum', Math.max(...errors), 'km')
}
