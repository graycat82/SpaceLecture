import { expect,test } from 'vitest'
import { calendar,midnight } from '../src/calendar'
import { confidence,forecast } from '../src/confidence'
import { catalog,isSatellite } from '../src/display'
import { AstroTime } from 'astronomy-engine'
import planets from './fixtures/planets.json'
import { positions,snapshot } from '../src/ephemeris'
import { search,type Query } from '../src/events'
import { ratios } from '../src/facts'
import { rad } from '../src/observation'
import { END,START,steps } from '../src/time'
import atlases from '../src/atlases.json'
import scenarios from './fixtures/events.json'
import samples from './fixtures/satellites.json'
import { orbits } from '../src/orbits'
import { Vector3 } from 'three'

const base:Query={world:'Earth',ms:Date.UTC(2024,1,28),kind:'rise',sign:1,days:3,horizon:'center',
  site:{lat:37.5665*rad,lon:126.978*rad,height:.0017}}

test('all sources, masks and parent-relative residuals against the archived vectors',()=>{
  expect(new Set(catalog).size).toBe(32)
  for(const id of catalog){
    const {orbit,map,rotation}=confidence(id)
    console.log(id,orbit,rotation,map)
    expect(orbit).toMatch(/JPL|Astronomy Engine/)
    expect(rotation).toMatch(/PCK|미검증|ITRS/)
    expect(map).toMatch(/미검증/)
    if(id!=='Sun'&&id!=='Moon'&&!isSatellite(id)){
      const rows=planets.filter(row=>row.name===id)
      expect(rows).toHaveLength(5)
      const distances=rows.map(row=>{
        const frame=positions(AstroTime.FromTerrestrialTime(row.tt))
        const center=id==='Pluto'?frame.PlutoBarycenter:frame[id]
        return Math.abs(center.distanceTo(frame.Sun)-Math.hypot(...row.position))
      })
      expect(orbit).toContain('약 '+Math.round(Math.max(...distances))+' km')
    }
    if(isSatellite(id)){
      const atlas=atlases[id]
      expect(map).toContain(atlas.key||'전체 추정')
      expect(map.includes('북쪽 공백')).toBe(atlas.mask)
      const max=Math.max(...samples[id].map(s=>orbits.position(id,s.tt).distanceTo(new Vector3().fromArray(s.p))))
      expect(Number(orbit.split('최대 ')[1].split(' ')[0])).toBeCloseTo(max,6)
    }
  }
  expect(confidence('Nereid').rotation).toContain('추정')
  expect(confidence('Pluto').map).toContain('PIA20658')
  expect(confidence('Earth').rotation).toContain('ITRS')
  expect(confidence('Moon').orbit).toContain('11.32')
})

test('calendar contacts agree with single search and independent phase 17 references',()=>{
  for(const row of scenarios){
    const ms=Date.parse(row.date.includes('T')?row.date+'Z':row.date)
    const q:Query={...base,ms,days:1,kind:row.kind as Query['kind'],world:row.world as Query['world'],
      site:{lat:row.lat*rad,lon:row.lon*rad,height:row.world==='Jupiter'?50:.0017},horizon:'upper',
      watch:row.kind==='mutual'?'Io':row.kind==='shadow'?'Europa':undefined,second:'Ganymede'}
    const expected=search(q).entries,actual=calendar(q).entries
    expect(actual.map(e=>[e.label,e.visible])).toEqual(expected.map(e=>[e.label,e.visible]))
    expect(actual.length).toBe(row.times.length)
    actual.forEach((e,i)=>{
      expect(Math.abs(e.ms-expected[i].ms)).toBeLessThan(100)
      expect(Math.abs(e.ms-ms-row.times[i])).toBeLessThan(row.kind==='Mercury'?90000:60000)
    })
    console.log(row.date,row.kind,actual.map((e,i)=>[e.ms-ms-row.times[i],e.visible]))
    if(row.kind==='Venus'){
      const split=calendar({...q,ms:ms-steps.day/2,days:2}).entries
      expect(split).toHaveLength(3)
      split.forEach((e,i)=>expect(Math.abs(e.ms-actual[i].ms)).toBeLessThan(100))
    }
  }
},60000)

test('civil dates partition leap day and month end, including UTC limits',()=>{
  expect(midnight('2050-01-01','KST')).toBe(Date.UTC(2049,11,31,15))
  expect(forecast(Date.UTC(2050,0,1)-1)).toBe('')
  expect(forecast(Date.UTC(2050,0,1))).toContain('ΔT')
  expect(()=>midnight('2025-02-29','UTC')).toThrow()
  const all=calendar(base).entries
  expect(all).toEqual([0,1,2].flatMap(i=>calendar({...base,ms:base.ms+i*steps.day,days:1}).entries))
  expect(all.filter(e=>e.id==='Sun')).toHaveLength(6)
  for(const ms of [START-9*3600000,END-9*3600000]){
    const result=calendar({...base,ms,days:1})
    expect(result.notes.join()).toContain('UTC')
    expect(result.entries.every(e=>e.ms>=START&&e.ms<END)).toBe(true)
  }
  expect(calendar({...base,kind:'Venus',days:1}).entries).toEqual([])
})

test('physical ratios and geometric sunrise azimuth via spherical triangle at solstice',()=>{
  const f=snapshot(base.ms)
  for(const [id,r] of [['Moon',1737.4],['Jupiter',71492]] as const){
    const pair=ratios(f,'Earth',id)
    expect(pair.size).toBeCloseTo(r/6378.1366,10)
    const v=f.centers[id].clone().sub(f.centers.Earth)
    expect(pair.span).toBeCloseTo(Math.hypot(v.x,v.y,v.z)/12756.2732,8)
    console.log(id,pair)
  }
  for(const month of [5,11]){
    const ms=Date.UTC(2024,month,21)-9*3600000
    const sun=calendar({...base,ms,days:1}).entries.filter(e=>e.id==='Sun')
    expect(sun).toHaveLength(2)
    const az=Math.acos(Math.sin((month===5?1:-1)*23.44*rad)/Math.cos(base.site.lat))/rad
    console.log(month+1,az,sun)
    for(const e of sun)expect(Math.abs(e.azimuth!-(e.label==='일출'?az:360-az))).toBeLessThan(.05)
  }
})
