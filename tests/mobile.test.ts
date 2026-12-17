import {expect,test} from 'vitest'
import {Resolution,budget} from '../src/quality'

test('touch auto starts small, raises only to native CSS resolution and responds to a slow window',()=>{
  const q=new Resolution(true)
  expect(q.sample(0,3)).toBe(.75)
  expect(budget(q.sample(0,3),8192).map).toBe(2048)
  for(let i=0;i<2400;i++)q.sample(1/60,3)
  expect(q.sample(0,3)).toBe(1)
  for(let i=0;i<42;i++)q.sample(.05,3)
  expect(q.sample(0,3)).toBe(.75)
  q.set('high')
  expect(q.sample(0,3)).toBe(1.5)
  q.set('auto')
  expect(q.sample(0,3)).toBe(.75)
})
