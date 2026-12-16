import {expect,test} from 'vitest'
import {Vector3} from 'three'
import {OrbitPath} from '../src/orbitPath'
import {snapshot} from '../src/ephemeris'
import {bodies,parentOf} from '../src/display'
import {findEvent,observe,rad,refraction,type World} from '../src/observation'
import {surfacePoint} from '../src/navigation'
import {localAxes,type Site} from '../src/observer'
import {START,END} from '../src/time'

const start=Date.UTC(2025,0,1)
const focal=540/Math.tan(19*rad)
const ids=['Earth','Moon','Phobos','Io','Nereid'] as const

// Independent dates use the complete snapshot, not the curve sampler.
// Project onto a 1920x1080 camera looking down the equatorial Z axis.
test('parent-relative orbits stay on the projected track across seeks and reversal',()=>{
  const path=new OrbitPath()
  for(const id of ids){
    const position=(ms:number)=>{
      const f=snapshot(ms)
      return f.centers[id].clone().sub(f.centers[parentOf(id)])
    }
    const distance=position(start).length()*4
    const project=(p:Vector3)=>p.clone().multiplyScalar(focal/(distance-p.z)).setZ(0)
    let worst=0,count=0
    for(const seconds of [0,3599,3601,2629746,3600,-2629746,0]){
      const ms=start+1000*seconds
      const samples=path.samples(id,ms,new Vector3(0,0,-distance),focal)
      const times=[ms]
      for(let i=0;i<53;i++)times.push(Math.round(ms+((i+.5)/53-.5)*bodies[id].period*86400000))
      for(const t of times){
        const p=project(position(t))
        if(Math.abs(p.x)>960||Math.abs(p.y)>540)continue
        const j=samples.findIndex(s=>s.ms>=t)
        const a=project(samples[j-1].point),d=project(samples[j].point).sub(a)
        const u=Math.min(1,Math.max(0,p.clone().sub(a).dot(d)/d.lengthSq()))
        worst=Math.max(worst,p.distanceTo(a.addScaledVector(d,u)))
        count++
      }
    }
    console.log(id,'visible reference samples',count,'max px',worst)
    expect(count).toBeGreaterThan(50)
    expect(worst).toBeLessThan(1)
  }
},20000)

test('orbit sampling tolerates date limits, zoom and a target change',()=>{
  const path=new OrbitPath()
  for(const ms of [START,END-1]){
    for(const id of ids){
      const parent=new Vector3(0,0,-1e9)
      const far=path.samples(id,ms,parent,400)
      const zoom=path.samples(id,ms,parent,16000)
      expect(zoom.length).toBeGreaterThanOrEqual(far.length)
      expect(zoom.every(s=>Number.isFinite(s.point.length()))).toBe(true)
    }
  }
})

// Check a ray against the nearest point on its forward half-line in
// ellipsoid space. This does not call the tangent-angle solver.
function visible(id:World,site:Site,ms:number,limb:number){
  const {sun}=observe(snapshot(ms),id,site)
  const {up}=localAxes(site.lat,site.lon)
  const ray=sun.vector.clone().normalize()
  const bend=id==='Earth'?refraction(site.height,sun.altitude):0
  ray.applyAxisAngle(ray.clone().cross(up).normalize(),bend+limb*sun.radius)
  const body=bodies[id],axes=new Vector3(body.radius,body.middle,body.polar)
  const eye=surfacePoint(id,site).divide(axes)
  ray.divide(axes).normalize()
  return eye.addScaledVector(ray,Math.max(0,-eye.dot(ray))).lengthSq()>1
}

test('limb contacts bracket independent ellipsoid rays within one second',()=>{
  for(const [id,lat,lon,height] of [
    ['Phobos',0,0,.0017],['Deimos',0,0,.0017],['Phobos',30,45,5],
    ['Earth',65,24,1],['Moon',0,45,.0017],['Saturn',-30,-15,50],['Jupiter',40,60,100],
  ] as const){
    const site={lat:lat*rad,lon:lon*rad,height}
    for(const basis of ['upper','disc','lower'] as const){
      const e=findEvent(start,1,id,site,false,basis)
      const limb={upper:1,disc:0,lower:-1}[basis]
      expect(e.ms,id+' '+basis).toBeDefined()
      const t=e.ms!
      expect(visible(id,site,t-500,limb)).toBe(!e.rising)
      expect(visible(id,site,t+500,limb)).toBe(e.rising)
      if(basis==='upper')console.log(id,lat,new Date(t).toISOString())
    }
  }
  for(const lat of [-90,90]){
    const site={lat:lat*rad,lon:0,height:.0017}
    const result=findEvent(start,1,'Earth',site,false,'upper')
    expect(result.message).toContain(lat>0?'극야':'백야')
    expect(visible('Earth',site,start,1)).toBe(lat<0)
  }
},15000)
