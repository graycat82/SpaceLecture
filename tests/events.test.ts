import {test,expect} from 'vitest'
import { AstroTime } from 'astronomy-engine'
import {search,type Query} from '../src/events'
import {directions,findEvent,horizonMargin,rad} from '../src/observation'
import {START,END} from '../src/time'
import {snapshot} from '../src/ephemeris'
import scenarios from './fixtures/events.json'

const site={lat:0,lon:0,height:.0017}
const ms=Date.UTC(2025,0,1)
const base:Query={ms,world:'Earth',site,sign:1,days:1,kind:'solar',horizon:'upper'}
test('dense independent contacts, closest centres and reversed interval',()=>{
  const errors:{label:string;at:string;delta:number}[]=[]
  for(const {date,world,lat,lon,kind,times} of scenarios){
    const start=Date.parse(date.includes('T')?date+'Z':date)
    const q:Query={...base,ms:start,world:world as Query['world'],kind:kind as Query['kind'],
      site:{lat:lat*rad,lon:lon*rad,height:world==='Jupiter'?50:.0017},
      watch:kind==='mutual'?'Io':kind==='shadow'?'Europa':undefined,second:'Ganymede'}
    const {entries}=search(q)
    expect(entries.length,date+' '+lat).toBe(times.length)
    const reversed=search({...q,ms:start+86400000,sign:-1})
    expect(reversed.entries.reverse()).toEqual(entries)
    if(world==='Earth'&&kind==='solar'&&times.length){
      const type=lat===37.9967?'금환':lat===31.72||lat===32.29?'개기':'부분'
      expect(entries[1].label).toContain(type)
    }
    const offset=entries.map((entry,i)=>{
      const delta=(entry.ms-start-times[i])/1000
      errors.push({label:entry.label,at:new Date(entry.ms).toISOString(),delta:Math.abs(delta)})
      return delta
    })
    console.log('CONTACT',date,kind,lat,offset.join(' '))
    // Phase 11's Mercury reference has a separate 90 s target.
    for(const dt of offset)expect.soft(Math.abs(dt),kind).toBeLessThan(kind==='Mercury'?90:kind==='solar'&&world==='Mars'?1:60)
  }
  errors.sort((a,b)=>a.delta-b.delta)
  console.log('CONTACT stats',errors.length,errors.reduce((sum,r)=>sum+r.delta,0)/errors.length,
    errors[Math.ceil(errors.length*.95)-1],errors.at(-1))
},30000)

test('71 overlapping grid seams, both search directions and UTC limits',()=>{
  for(let i=1;i<=71;i++){
    const boundary=AstroTime.FromTerrestrialTime(-36526+i*1024).date.getTime()
    const q:Query={...base,world:'Mars',watch:'Phobos',days:120/86400,ms:boundary-60000}
    const a=search(q),b=search({...q,ms:boundary+60000,sign:-1})
    expect(a.samples).toBeGreaterThan(1)
    expect(a.entries).toEqual(b.entries.reverse())
  }
  for(const t of [START,END-1])for(const sign of [1,-1] as const){
    const r=search({...base,ms:t,sign,days:60/86400})
    expect(r.notes.includes('자료 범위 경계에서 검색 종료')).toBe((t===START)===(sign===-1))
  }
  const ongoing=search({...base,ms:Date.UTC(2024,3,8,18,39),days:1/1440,site:{...site,lat:31.72*rad,lon:-97.37*rad}})
  expect(ongoing.notes.join(' ')).toMatch(/시작 접촉.*종료 접촉/)
},30000)

test('near polar grazing, compare dense altitude signs with the adaptive search',()=>{
  const noon=Date.UTC(2025,11,21,12)
  for(const lat of [67.42,67.46]){
    const p={...site,lat:lat*rad}
    const margin=(t:number)=>horizonMargin('Earth',p,directions(snapshot(t),'Earth',p,'Moon').sun,'upper')
    const start=noon-3600000,end=noon+3600000
    const dense:number[]=[]
    let last=margin(start)
    for(let t=start+5000;t<=end;t+=5000){
      const y=margin(t)
      if((y<0)!==(last<0))dense.push(t-5000*y/(y-last))
      last=y
    }
    expect(dense.length).toBe(lat===67.42?2:0)
    let time=start
    for(const t of dense){
      time=findEvent(time,1,'Earth',p,false,'upper','Moon',end).ms!
      expect(Math.abs(time-t)).toBeLessThan(1000)
    }
    expect(findEvent(time,1,'Earth',p,false,'upper','Moon',end).ms).toBeUndefined()
  }
},15000)
