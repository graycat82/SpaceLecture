import { expect,test } from 'vitest'
import { readFileSync } from 'node:fs'
import { orbits } from '../src/orbits'
import { Vector3 } from 'three'
import { AstroTime } from 'astronomy-engine'
import { snapshot } from '../src/ephemeris'
import { apparentCenter } from '../src/apparent'
import { directions,rad } from '../src/observation'
import { surfacePoint } from '../src/navigation'
import type { SceneTarget } from '../src/display'
import monthly from './fixtures/forecast.json'
import reference from './fixtures/apparent.json'
import { directions as independent,forecast } from './fixtures/de440s.json'

type ErrorRow={utc:string;id:string;value:number}
function stats(label:string,rows:ErrorRow[]){
  rows.sort((a,b)=>a.value-b.value)
  const avg=rows.reduce((n,r)=>n+r.value,0)/rows.length
  const p95=rows[Math.ceil(.95*rows.length)-1].value,worst=rows.at(-1)!
  console.log('STAT',label,rows.length,...[avg,p95,worst.value].map(n=>+n.toFixed(6)),worst.id,worst.utc)
  return worst.value
}
test('independent DE440s and native satellite records at common TT, reception CN+S',()=>{
  const groups:Record<string,ErrorRow[]>={}
  for(const {utc,tt,rays} of reference){
    const f=snapshot(Date.parse(utc))
    expect(new AstroTime(new Date(utc)).tt).toBeCloseTo(tt,9)
    for(const row of rays){
      const [world,id,center,ground]=row as [SceneTarget,SceneTarget,number[],number[]?]
      for(const raw of [center,ground]){
        if(!raw)continue
        const eye=f.centers[world].clone()
        if(raw===ground)eye.add(surfacePoint(world,{lat:0,lon:0,height:world==='Mars'?.0017:50}).applyMatrix3(f.rotation[world]))
        const v=apparentCenter(f,world,id,eye).clone().sub(eye),expected=new Vector3(...raw)
        const angle=Math.atan2(v.clone().cross(expected).length(),v.dot(expected))/rad*3600
        const label=raw===ground?'surface':world==='Earth'?'Earth':world
        for(const [unit,value] of [['arcsec',angle],['vector',v.distanceTo(expected)],['range',Math.abs(v.length()-expected.length())]] as const){
          const key=label+'-'+unit
          ;(groups[key]??=[]).push({utc,id,value})
        }
      }
    }
  }
  for(const [name,rows] of Object.entries(groups)){
    const max=stats(name,rows)
    if(name.endsWith('arcsec'))expect.soft(max,name).toBeLessThan(60)
  }
  console.log('TDB-TT bound',Math.max(...reference.map(s=>Math.abs(s.tdbMinusTT))))
})
test('isolate long-term clock prediction from Seoul lunar model error',()=>{
  for(const [name,data] of [['independent',independent],['matched',forecast],
    ['monthly',monthly.map(([day,alt,az])=>[day+'T00:00:00Z','moon',alt,az])]] as const){
    const rows:ErrorRow[]=[]
    for(const [time,id,alt,az] of data){
      if(id!=='moon'||String(time)<'2050')continue
      const utc=String(time),f=snapshot(Date.parse(utc))
      const m=directions(f,'Earth',{lat:37.5665*rad,lon:126.978*rad,height:.0017},'Moon').other
      const value=2*Math.asin(Math.hypot(Math.sin((m.altitude-Number(alt)*rad)/2),
        Math.sqrt(Math.cos(m.altitude)*Math.cos(Number(alt)*rad))*Math.sin((m.azimuth-Number(az)*rad)/2)))/rad*3600
      rows.push({utc,id,value})
    }
    if(name==='monthly'){
      const above=rows.filter(r=>r.value>60)
      console.log('above 60',above.length,above[0],above.at(-1))
      expect(above.length).toBeGreaterThan(0)
    }else console.log('forecast',name,rows.map(r=>r.utc.slice(0,10)+' '+r.value.toFixed(3)).join(', '))
    const max=stats(name,rows)
    if(name==='matched')expect(max).toBeLessThan(60)
  }
})

test('Io application grid versus archived Horizons vectors and fixed-star omissions',()=>{
  const raw=readFileSync(new URL('./fixtures/Io.txt',import.meta.url),'utf8')
  const rows:ErrorRow[]=[],ranges:ErrorRow[]=[]
  for(const line of raw.split('$$SOE')[1].split('$$EOE')[0].trim().split(/\r?\n/)){
    const [jd,,x,y,z]=line.split(',')
    const tt=Number(jd)-2451545
    const p=orbits.position('Io',tt),v=new Vector3(+x,+y,+z)
    const utc=AstroTime.FromTerrestrialTime(tt).date.toISOString()
    rows.push({utc,id:'Io',value:Math.atan2(p.clone().cross(v).length(),p.dot(v))/rad*3600})
    ranges.push({utc,id:'Io',value:p.distanceTo(v)})
  }
  expect(rows).toHaveLength(4)
  expect(stats('Horizons-Io-arcsec',rows)).toBeLessThan(1)
  expect(stats('Horizons-Io-vector',ranges)).toBeLessThan(18)
  // SIMBAD / Hipparcos Sirius at J2000. Propagate in the tangent plane.
  const ra=101.2871553*rad,dec=-16.7161159*rad
  const star=new Vector3(Math.cos(ra)*Math.cos(dec),Math.sin(ra)*Math.cos(dec),Math.sin(dec))
  const east=new Vector3(-Math.sin(ra),Math.cos(ra),0),north=star.clone().cross(east)
  const motion=east.multiplyScalar(-546.01).addScaledVector(north,-1223.07)
  expect(motion.length()/10).toBeCloseTo(134,0)
  for(const id of ['Earth','Neptune'] as const){
    const shifts=Array.from({length:12},(_,i)=>{
      const t=Date.UTC(2026,i,1)
      const p=snapshot(t).centers[id]
      const v=snapshot(t+10000).centers[id].sub(snapshot(t-10000).centers[id]).divideScalar(20)
      return [p.projectOnPlane(star).length()/149597870.7*.37921,
        v.projectOnPlane(star).length()/299792.458/rad*3600]
    })
    console.log('Sirius',id,'2026 maximum parallax and aberration',...[0,1].map(i=>Math.max(...shifts.map(s=>s[i]))))
  }
})
