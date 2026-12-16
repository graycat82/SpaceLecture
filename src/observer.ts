import { Matrix3, Vector3 } from 'three'

// Match Astronomy Engine ObserverVector's reference ellipsoid (km).
export const a = 6378.1366
export const b = a * 0.996647180302104
export type Site = { lat: number; lon: number; height: number }

// Geodetic latitude, east-positive longitude (radians), height in km.
export function localAxes(lat: number, lon: number) {
  const up = new Vector3(Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat))
  const east = new Vector3(-Math.sin(lon), Math.cos(lon), 0)
  return { up, east, north: up.clone().cross(east) }
}

export function fixed({ lat, lon, height }: Site, equator=a, polar=b) {
  const e2=1-(polar/equator)**2
  const n = equator / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
  return localAxes(lat, lon).up.multiply(new Vector3(n + height, n + height, n * (1 - e2) + height))
}

// Project height along the ellipsoid normal to avoid division by cos(lat) at poles.
export function geodetic({ x, y, z }: Vector3, equator=a, polar=b): Site {
  const e2=1-(polar/equator)**2
  const p = Math.hypot(x, y)
  let lat = Math.atan2(z, p * (1 - e2))
  for (let i = 0; i < 8; i++) {
    const n = equator / Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
    lat = Math.atan2(z + e2 * n * Math.sin(lat), p)
  }
  const height = p * Math.cos(lat) + z * Math.sin(lat) - equator * Math.sqrt(1 - e2 * Math.sin(lat) ** 2)
  return { lat, lon: Math.atan2(y, x), height }
}

// Subtract in double precision before uploading any positions to the GPU.
export function relativeToObserver(center: Vector3, earth: Vector3, rotation: Matrix3, site: Site) {
  return center.clone().sub(earth).applyMatrix3(rotation.clone().transpose()).sub(fixed(site))
}
