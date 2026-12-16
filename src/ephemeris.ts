import {
  AstroTime, BaryState, Body, JupiterMoons, KM_PER_AU, Observer, ObserverVector,
  RotationAxis,
} from 'astronomy-engine'
import { Matrix3, Vector3 } from 'three'

import { bodies, isSatellite, type SceneTarget, satellites, type Satellite, type Target } from './display'
import { orbits, satelliteRotation } from './orbits'

const radians = Math.PI / 180
const vector = ({ x, y, z }: { x: number; y: number; z: number }) => new Vector3(x, y, z)
const bary = (body: Body, time: AstroTime) => vector(BaryState(body, time)).multiplyScalar(KM_PER_AU)

// Preserve the same Pluto–Charon offset in both the full snapshot and the orbit line.
const plutoCenter=(time:AstroTime,center:Vector3)=>
  new Vector3(-2126,0,0).applyMatrix3(attitude(Body.Pluto,time)).add(center)

// One geometric target at emission time. Avoid assembling all 32 bodies per iteration.
export function barycentric(id:SceneTarget,time:AstroTime):Vector3{
  if(isSatellite(id))return orbits.position(id,time.tt).add(bary(Body[bodies[id].parent],time))
  const center=bary(Body[id],time)
  return id==='Pluto'?plutoCenter(time,center):center
}

export function orientation(id:SceneTarget,time:AstroTime){
  return isSatellite(id)?satelliteRotation(id,time.tt):attitude(Body[id],time)
}

// A polyline requires only this body and its parent at each sample.
export function relativePosition(id:Target,time:AstroTime){
  const center=bary(Body[id],time)
  const point=id==='Pluto'?plutoCenter(time,center):center
  return point.sub(bary(id==='Moon'?Body.Earth:Body.Sun,time))
}

// All geometric positions share the SSB origin and J2000 equatorial axes.
export function primaryPositions(time: AstroTime) {
  const Jupiter = bary(Body.Jupiter,time)
  // The Pluto system orbit is a barycentric approximation. The prime meridian
  // faces Charon, so the body is displaced in the opposite direction.
  const PlutoBarycenter=bary(Body.Pluto,time)
  const Pluto=plutoCenter(time,PlutoBarycenter)
  return {
    Sun: bary(Body.Sun, time),
    Earth: bary(Body.Earth, time),
    Moon: bary(Body.Moon, time),
    Neptune: bary(Body.Neptune, time),
    Jupiter,
    Mercury:bary(Body.Mercury,time), Venus:bary(Body.Venus,time), Mars:bary(Body.Mars,time),
    Saturn:bary(Body.Saturn,time), Uranus:bary(Body.Uranus,time), PlutoBarycenter, Pluto,
  }
}

// Retain the independent analytic baseline used for the phase 1 comparison.
// Interactive scenes always use the JPL grid for the four Galilean moons.
export function positions(time: AstroTime) {
  const primary=primaryPositions(time)
  const moons=JupiterMoons(time)
  const satellite=(p:typeof moons.io)=>vector(p).multiplyScalar(KM_PER_AU).add(primary.Jupiter)
  return {...primary,Io:satellite(moons.io),Europa:satellite(moons.europa),
    Ganymede:satellite(moons.ganymede),Callisto:satellite(moons.callisto)}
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
  const centers=primaryPositions(time) as ReturnType<typeof primaryPositions> & Record<Satellite,Vector3>
  const rotations={} as Record<Satellite,Matrix3>
  for(const id of satellites){
    centers[id]=orbits.position(id,time.tt).add(centers[bodies[id].parent])
    rotations[id]=satelliteRotation(id,time.tt)
  }
  return {
    ms, centers,
    rotation: {
      ...rotations,
      Earth: attitude(Body.Earth, time), Sun: attitude(Body.Sun, time),
      Moon: attitude(Body.Moon, time), Neptune: attitude(Body.Neptune, time),
      Jupiter: attitude(Body.Jupiter, time), Mercury:attitude(Body.Mercury,time),
      Venus:attitude(Body.Venus,time), Mars:attitude(Body.Mars,time), Saturn:attitude(Body.Saturn,time),
      Uranus:attitude(Body.Uranus,time), Pluto:attitude(Body.Pluto,time),
    },
  }
}
