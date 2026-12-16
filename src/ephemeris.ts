import {
  AstroTime, BaryState, Body, JupiterMoons, KM_PER_AU, Observer, ObserverVector,
  RotationAxis,
} from 'astronomy-engine'
import { Matrix3, Vector3 } from 'three'

const radians = Math.PI / 180
const vector = ({ x, y, z }: { x: number; y: number; z: number }) => new Vector3(x, y, z)
const bary = (body: Body, time: AstroTime) => vector(BaryState(body, time)).multiplyScalar(KM_PER_AU)

// All five geometric positions share the SSB origin and J2000 equatorial axes.
export function positions(time: AstroTime) {
  const Jupiter = bary(Body.Jupiter, time)
  return {
    Sun: bary(Body.Sun, time),
    Earth: bary(Body.Earth, time),
    Moon: bary(Body.Moon, time),
    Neptune: bary(Body.Neptune, time),
    Jupiter,
    Io: vector(JupiterMoons(time).io).multiplyScalar(KM_PER_AU).add(Jupiter),
  }
}

// Columns are the fixed prime meridian, 90° east and north in inertial axes.
export function attitude(body: Body, time: AstroTime) {
  const axis = RotationAxis(body, time)
  const north = vector(axis.north).normalize()
  // Earth includes precession, nutation and sidereal rotation in ObserverVector.
  const prime = body === Body.Earth
    ? vector(ObserverVector(time, new Observer(0, 0, 0), false)).normalize()
    : new Vector3(-Math.sin(axis.ra * 15 * radians), Math.cos(axis.ra * 15 * radians), 0)
        .applyAxisAngle(north, axis.spin * radians)
  const east = north.clone().cross(prime).normalize()
  return new Matrix3().set(
    prime.x, east.x, north.x,
    prime.y, east.y, north.y,
    prime.z, east.z, north.z,
  )
}

export function snapshot(ms: number) {
  const time = new AstroTime(new Date(ms))
  return {
    ms, centers: positions(time),
    rotation: {
      Earth: attitude(Body.Earth, time), Sun: attitude(Body.Sun, time),
      Moon: attitude(Body.Moon, time), Neptune: attitude(Body.Neptune, time),
      Jupiter: attitude(Body.Jupiter, time),
    },
  }
}
