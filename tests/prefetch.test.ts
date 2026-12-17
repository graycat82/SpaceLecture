import {readFileSync} from 'node:fs'
import {AstroTime} from 'astronomy-engine'
import {afterEach,expect,it,vi} from 'vitest'
import {resource} from '../src/resource'
import {OrbitStore} from '../src/orbits'
import {Resolution} from '../src/quality'

vi.mock('../src/resource',()=>({resource:vi.fn()}))
afterEach(()=>{
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
const edge=AstroTime.FromTerrestrialTime(-36526+36*1024).date.getTime()
const ms=edge-86400000
const speed=86400
const response=(path:string)=>new Response(readFileSync('public/'+path))

it('promotes the pending block once and drops speculative bytes on reversal or seek',async()=>{
  const store=new OrbitStore()
  const fetch=vi.mocked(resource).mockImplementation(async path=>response(path))
  await store.prepare(ms)
  store.anticipate(ms,1)
  expect(fetch).toHaveBeenCalledTimes(1)
  store.anticipate(ms,speed)
  store.anticipate(ms,speed)
  const signal=fetch.mock.calls[1][1]
  store.anticipate(ms,-speed)
  expect(signal?.aborted).toBe(true)
  expect(store.resident.next).toBeUndefined()
  store.anticipate(ms,speed)
  const request=store.prepare(edge+1000)
  expect(store.prepare(edge+2000)).toBe(request)
  await request
  expect(store.resident).toMatchObject({index:36,requests:3,discarded:1,promotions:1})
  store.anticipate(edge+1000,-speed)
  await store.prepare(Date.UTC(1900,0,1))
  expect(store.resident).toMatchObject({index:0,discarded:2})
})

it('does not apply speculative failure backoff to the live request',async()=>{
  const store=new OrbitStore()
  const fetch=vi.mocked(resource).mockImplementation(async path=>response(path))
  await store.prepare(ms)
  fetch.mockRejectedValueOnce(Error('offline'))
  store.anticipate(ms,speed)
  await vi.waitFor(()=>expect(store.resident.next).toBeUndefined())
  store.anticipate(ms,speed)
  expect(fetch).toHaveBeenCalledTimes(2)
  await store.prepare(edge+1000)
  expect(store.resident.index).toBe(36)
})

it('keeps manual quality through repeated pressure and recovers in sustained steps',()=>{
  const network={onLine:false}
  vi.stubGlobal('navigator',network)
  const quality=new Resolution()
  quality.set('high')
  quality.constrain()
  function render(seconds:number){
    for(let i=0;i<seconds*60;i++)quality.sample(1/60,2)
    return quality.sample(0,2)
  }
  expect(render(50)).toBe(.6)
  network.onLine=true
  expect(render(11)).toBe(.75)
  quality.constrain()
  expect(render(9)).toBe(.6)
  quality.sample(.08,2)
  expect(render(9)).toBe(.6)
  expect(render(12)).toBe(1)
  expect(render(21)).toBe(1.5)
  expect(quality.mode).toBe('high')
  quality.constrain()
  quality.choose('normal')
  expect(render(0)).toBe(1)
  expect(quality.recovering).toBe(false)
})
