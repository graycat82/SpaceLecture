import { describe, expect, it } from 'vitest'
import { day, duration, seasonDay, sequence, totals } from '../src/season'
import { wallTime } from '../src/time'
import { rad } from '../src/observation'

describe('서울 계절 설명',()=>{
  const summer=seasonDay('summer'),winter=seasonDay('winter')
  it('uses the KST solstice date and upper limb for both seasons',()=>{
    expect(wallTime(winter.start,'KST')).toBe('2025-12-22T00:00:00.000')
    expect(duration(totals(summer).light)).toBe('14시간 46분')
    expect(duration(totals(winter).light)).toBe('9시간 35분')
    expect(Math.round(summer.peak/rad)).toBe(76)
    expect(Math.round(winter.peak/rad)).toBe(29)
    expect(summer.path[0].az).toBeLessThan(Math.PI/2)
    expect(winter.path[0].az).toBeGreaterThan(Math.PI/2)
  })
  it('reconstructs the counters on backward jumps and both crossings',()=>{
    for(const d of [summer,winter]){
      expect(totals(d,d.set).light).toBe(d.set-d.rise)
      expect(totals(d,d.rise)).toEqual({light:0,dark:d.rise-d.start})
      expect(totals(d,d.start)).toEqual({light:0,dark:0})
      expect(totals(d).light+totals(d).dark).toBe(day)
    }
  })
  it('keeps the two 24-hour scenes at equal speed',()=>{
    const cues=sequence(summer,winter)
    expect(cues.filter(c=>c.kind==='globe').map(c=>[c.seconds,c.to-c.from])).toEqual([[16,day],[16,day]])
    expect(cues.every(c=>c.from<=c.to&&c.seconds>0)).toBe(true)
  })
})
