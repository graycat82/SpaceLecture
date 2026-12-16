import { expect, test } from 'vitest'
import { KM_PER_AU } from 'astronomy-engine'
import { snapshot } from '../src/ephemeris'
import { observe, apparentSun, eclipse, flux, findEvent, rad, overlap } from '../src/observation'
import { directions as independent, forecast } from './fixtures/de440s.json'
import { events, eclipses, north } from './fixtures/de421.json'
import { END, START } from '../src/time'

const site=(lat:number,lon:number)=>({lat:lat*rad,lon:lon*rad,height:.0017})
const hour=3600000
test('incident energy, horizon, containment and concentric discs',()=>{
  expect(flux(KM_PER_AU)).toBe(1361)
  expect(flux(2*KM_PER_AU)).toBe(1361/4)
  expect(overlap(1,.5,0)).toEqual({kind:'금환',fraction:.25})
  expect(overlap(1,1,2).fraction).toBe(0)
  expect(overlap(1,1,1).fraction).toBeCloseTo(.391,3)
  expect(observe(snapshot(Date.UTC(2024,2,20)), 'Earth',site(0,0)).direct).toBe(0)
})

test('seasonal rise/set and polar altitude curves against JPL DE421',()=>{
  const errors:{at:string,error:number}[]=[]
  let maxCurve=0
  for(const entry of events){
    const {lat,lon,date,target,roots,curve}=entry
    const start=Date.parse(date), point=site(lat,lon), moon=target==='moon'
    for(const [i,alt] of curve.entries()) {
      const view=observe(snapshot(start+i*2*hour),'Earth',point)
      maxCurve=Math.max(maxCurve,Math.abs((moon?view.other:view.sun).altitude/rad-alt))
    }
    let t=start
    for(const [seconds,rising] of roots){
      const found=findEvent(t,1,'Earth',point,moon,true)
      expect(found.rising).toBe(rising)
      t=found.ms!
      errors.push({at:new Date(t).toISOString()+target+lat,error:Math.abs((t-start)/1000-Number(seconds))})
    }
    expect(findEvent(t,1,'Earth',point,moon,true).ms??Infinity).toBeGreaterThanOrEqual(start+24*hour)
  }
  errors.sort((a,b)=>a.error-b.error)
  console.log('events',errors.length,errors.reduce((n,e)=>n+e.error,0)/errors.length,
    errors[Math.ceil(.95*errors.length)-1],errors.at(-1),maxCurve)
  expect(errors.at(-1)!.error).toBeLessThan(120)
  expect(maxCurve).toBeLessThan(1/60)
})

test('solar path, inner contacts and maximum obscuration against DE421',()=>{
  const peaks:number[]=[]
  for(const [i,entry] of eclipses.entries()){
    const {lat,lon,time,fraction,contacts}=entry
    const at=Date.parse(time)
    const mask=(t:number)=>observe(snapshot(t),'Earth',site(lat,lon)).mask
    let peak=at-120000
    const edges:number[]=[]
    let inside=false
    for(let t=at-240000;t<=at+240000;t+=1000){
      const m=mask(t)
      if(m.separation<mask(peak).separation) peak=t
      const central=m.kind==='개기'||m.kind==='금환'
      if(central!==inside)edges.push(t)
      inside=central
    }
    peaks.push(peak)
    console.log(time,(peak-at)/1000,mask(peak).kind,mask(peak).fraction-fraction,
      edges.map((t,k)=>(t-Date.parse(contacts[k]))/1000))
    expect.soft(mask(peak).kind).toBe(['개기','개기','부분','개기','부분','금환'][i])
    expect.soft(Math.abs(peak-at)).toBeLessThan(60000)
    expect.soft(Math.abs(mask(peak).fraction-fraction)).toBeLessThan(.01)
    expect.soft(edges.length).toBe(contacts.length)
    for(const [j,edge] of edges.entries())
      expect.soft(Math.abs(edge-Date.parse(contacts[j]))).toBeLessThan(60000)
    if(i===1)expect(observe(snapshot(peak),'Earth',site(lat,lon)).direct).toBe(0)
  }
  expect(peaks[1]).toBeGreaterThan(peaks[0])
})

test('total lunar eclipse and lunar sky stability',()=>{
  const at=Date.parse('2022-11-08T10:59:09Z')
  let peak=0, min=Infinity
  for(let t=at-300000;t<=at+300000;t+=1000){
    const frame=snapshot(t)
    const {Earth,Moon}=frame.centers
    const Sun=apparentSun(frame)
    const mask=eclipse(Sun.sub(Moon),Earth.sub(Moon),6378)
    if(mask.separation<min){min=mask.separation;peak=t}
    if(t===at) expect(mask.fraction).toBe(1)
  }
  console.log('lunar peak seconds',(peak-at)/1000)
  expect(Math.abs(peak-at)).toBeLessThan(60000)
  for(let i=0;i<30;i++) expect(observe(snapshot(at+i*24*hour),'Moon',site(0,0)).other.altitude/rad).toBeGreaterThan(78)
})

test('north limit along 98.022 W and apparent directions over the supported interval',()=>{
  const frames=Array.from({length:241},(_,i)=>snapshot(Date.UTC(2024,3,8,18,38,i)))
  let lo=32.29,hi=32.49
  for(let i=0;i<16;i++){
    const mid=(lo+hi)/2
    if(frames.some(f=>observe(f,'Earth',site(mid,-98.022)).mask.kind==='개기'))lo=mid
    else hi=mid
  }
  const km=((lo+hi)/2-north)*111
  console.log('north limit latitude, delta km',(lo+hi)/2,km)
  expect(Math.abs(km)).toBeLessThan(10)
  // Separate the effect of different future clock predictions from the
  // positional error. Compare identical TT-UT1 conventions after 2050.
  const directions=[...independent.filter(([time])=>String(time)<'2050'),...forecast]
  function residual([time,id,alt,az]:(string|number)[]){
    const view=observe(snapshot(Date.parse(String(time))),'Earth',site(37.5665,126.978))
    const body=id==='sun'?view.sun:view.other
    const a=Number(alt)*rad
    const cos=Math.cos(body.altitude)*Math.cos(a)*Math.cos(body.azimuth-Number(az)*rad)
    const arcsec=Math.acos(Math.min(1,cos+Math.sin(body.altitude)*Math.sin(a)))*3600/rad
    return {time,id,arcsec}
  }
  const samples=directions.map(residual).sort((a,b)=>a.arcsec-b.arcsec)
  console.log('independent Delta T maximum',independent.map(residual).sort((a,b)=>b.arcsec-a.arcsec)[0])
  console.log('directions',samples.length,samples.reduce((s,e)=>s+e.arcsec,0)/samples.length,
    samples[Math.ceil(.95*samples.length)-1],samples.at(-1))
  expect(samples.at(-1)!.arcsec).toBeLessThan(60)
})

test('backward crossing, polar states, stationary Earth and data limits',()=>{
  const t=Date.UTC(2024,5,21)
  const event=findEvent(t,-1,'Earth',site(0,0),false,false)
  expect(event.rising).toBe(false)
  expect(event.ms).toBeLessThan(t)
  expect(findEvent(t,1,'Earth',site(80,0),false,true).message).toContain('백야')
  expect(findEvent(Date.UTC(2024,11,21),1,'Earth',site(80,0),false,true).message).toContain('극야')
  expect(findEvent(t,1,'Moon',site(0,0),true,true).message).toContain('35일')
  expect(findEvent(END-1,1,'Earth',site(0,0),false,true).message).toContain('자료')
  expect(findEvent(START,-1,'Earth',site(0,0),false,true).message).toContain('자료')
})
