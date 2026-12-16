import assert from 'node:assert/strict'
import {checkSystems} from './systemBrowser.mjs'

await checkSystems(async({page,click,key,panel,read,shot,open,show})=>{
  // Every system at the same epoch and observer pose, before and after
  // teaching enlargement. Compare physical catalogue readings byte for byte.
  for(const [id,expected] of Object.entries({Earth:1,Mars:2,Jupiter:4,Saturn:7,Uranus:5,Neptune:3})){
    await open(id)
    await show('moons','equator')
    const original=await read()
    const markers=()=>page.locator('#locations button:visible').evaluateAll(nodes=>nodes.map(n=>n.dataset.marker))
    const physical=await markers()
    assert.equal(original.tracks.ids.length,expected)
    const info=async()=>{
      await panel('info')
      const value=await page.innerText('#info dl')
      await key('Escape')
      return value
    }
    const before=await info()
    await click('#study')
    await page.waitForTimeout(950)
    const enlarged=await read()
    assert.deepEqual(enlarged.pose,original.pose)
    assert.deepEqual(enlarged.tracks,original.tracks)
    assert.equal(await info(),before)
    await page.waitForTimeout(100)
    const teaching=await markers()
    console.log(id,physical.join(','),teaching.join(','))
    for(const moon of original.tracks.ids){
      assert.ok(physical.includes(moon),moon)
      assert.ok(teaching.includes(moon),moon)
    }
    await click('#study')
  }
  await show('moons','equatorEdge')
  await shot('equator-edge')
  // Verify that switching modes does not snap the camera to the target.
  const camera=async id=>{
    const old=(await read()).pose
    await panel('explore')
    await click('#'+id)
    await page.waitForTimeout(120)
    const now=(await read()).pose
    assert.deepEqual(old.rotation,now.rotation)
    assert.deepEqual(old.offset,now.offset)
    return now
  }
  const free=await camera('free')
  await page.mouse.move(960,510)
  await page.mouse.wheel(0,-200)
  await page.waitForTimeout(150)
  const pivot=await camera('pivot')
  assert.notEqual(free.speed,pivot.speed)
  await page.mouse.wheel(0,-200)
  await page.mouse.down()
  await page.mouse.move(1100,580,{steps:8})
  await page.mouse.up()
  const result=(await read()).pose
  assert.ok(Math.hypot(...result.offset)<Math.hypot(...pivot.offset))
  assert.notDeepEqual(result.rotation,pivot.rotation)
  assert.equal(result.speed,pivot.speed)
  await show('planets','edge')
  await shot('edge')
})
