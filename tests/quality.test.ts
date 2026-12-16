import { expect,test } from 'vitest'
import { Resolution } from '../src/quality'
import { AstroTime } from 'astronomy-engine'
import { primaryPositions,relativePosition } from '../src/ephemeris'
import { catalog,isSatellite } from '../src/display'

test('orbit samples match the full ephemeris for every primary target',()=>{
  for(const date of ['1900-01-01','2025-03-20','2100-12-31']){
    const time=new AstroTime(new Date(date))
    const state=primaryPositions(time)
    for(const id of catalog){
      if(isSatellite(id)||id==='Sun')continue
      const expected=state[id].clone().sub(id==='Moon'?state.Earth:state.Sun)
      expect(relativePosition(id,time).toArray()).toEqual(expected.toArray())
    }
  }
})

test('adapt only after sustained load and wait for stable recovery',()=>{
  const quality=new Resolution()
  const frames=(count:number,dt:number)=>{
    let result=0
    for(let i=0;i<count;i++)result=quality.sample(dt,1)
    return result
  }
  expect(frames(1,.08)).toBe(1)
  expect(frames(50,.04)).toBe(.75)
  expect(frames(50,.04)).toBe(.6)
  expect(frames(400,1/60)).toBe(.6)
  expect(frames(900,1/60)).toBe(1)
})
test('manual resolution is independent of load and unknown settings are ignored',()=>{
  const quality=new Resolution()
  quality.set('low')
  expect(quality.sample(.016,2)).toBe(.6)
  quality.set('normal')
  expect(quality.sample(.016,2)).toBe(1)
  quality.set('high')
  quality.set('invalid')
  for(let i=0;i<100;i++)expect(quality.sample(.08,2)).toBe(1.5)
})
