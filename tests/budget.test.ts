import {expect,test} from 'vitest'
import {budget} from '../src/quality'

test('map and optional sky stay within the texture limit and RAM hint',()=>{
  expect(budget(1,16384)).toEqual({low:false,map:4096,sky:8192})
  expect(budget(1.5,4096,8).sky).toBe(4096)
  for(const args of [[.75,8192,8],[1,2048,8],[1.5,8192,4]]){
    expect(budget(args[0],args[1],args[2])).toEqual({low:true,map:2048,sky:2048})
  }
})
