import {expect,test} from 'vitest'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {AstroTime,Body} from 'astronomy-engine'
import {Vector3} from 'three'
import offsets from './fixtures/pluto-offset.json'
import {attitude,primaryPositions,snapshot} from '../src/ephemeris'
import {bodies,parentOf,satellites} from '../src/display'
import {satelliteRotation} from '../src/orbits'
import models from '../src/satelliteData.json'
import maps from '../src/atlases.json'
import hashes from '../docs/atlas-checksums.json'
import lunar from './fixtures/lunar-axes.json'
import reference from './fixtures/satellites.json'
import features from './fixtures/landmarks.json'

const degrees=180/Math.PI
const moons=['Moon',...satellites] as const
test('all 22 surfaces are classified, with pinned files or explicit fallback',()=>{
  expect(Object.keys(maps).sort()).toEqual([...moons].sort())
  for(const id of moons){
    expect(maps[id].file).toBe(bodies[id].file)
    if(id==='Nereid'||id==='Proteus'){
      expect(maps[id].file).toBe('')
      expect(bodies[id].description).toContain('추정')
      continue
    }
    const data=readFileSync('public/maps/'+maps[id].file)
    const {output,width,height,missing}=hashes.files[id]
    expect(createHash('sha256').update(data).digest('hex')).toBe(output)
    expect(width).toBe(height*2)
    expect(missing>0).toBe(maps[id].mask)
    expect(missing).toBeLessThan(width*height)
    expect(new Set(features[id].map(f=>f[1])).size).toBeGreaterThanOrEqual(2)
  }
})

// Compare both columns separately. A correct pole does not guarantee that
// the texture's zero meridian has the right phase.
test('IAU poles and prime meridians against CSPICE, separate from map error',()=>{
  for(const id of moons){
    if(id==='Nereid')continue
    const rows=id==='Moon'?lunar:reference[id].map(({tt,axes})=>[tt,...axes!.slice(0,3),...axes!.slice(6)])
    const error=[0,0]
    for(const [tt,...axes] of rows){
      const rotation=id==='Moon'?attitude(Body.Moon,AstroTime.FromTerrestrialTime(tt)):satelliteRotation(id,tt)
      for(const i of [0,1]){
        const axis=new Vector3().setFromMatrix3Column(rotation,i*2)
        error[i]=Math.max(error[i],axis.angleTo(new Vector3().fromArray(axes,3*i))*degrees)
      }
    }
    console.log('axes',id,'prime/pole',...error)
    expect(Math.max(...error),id).toBeLessThan(.1)
  }
})

test('parent direction, libration and retrograde motion over 32 phases',()=>{
  const epoch=Date.UTC(2025,0,1)
  for(const id of moons){
    const longitudes=[]
    let peak=0
    for(let k=0;k<32;k++){
      const f=snapshot(epoch+Math.round(bodies[id].period*86400000*k/32))
      const p=f.centers[parentOf(id)].clone().sub(f.centers[id]).applyMatrix3(f.rotation[id].clone().transpose())
      longitudes.push(Math.atan2(p.y,p.x)*degrees)
      peak=Math.max(peak,p.angleTo(new Vector3(1,0,0))*degrees)
      if(id==='Triton'){
        const spin=new Vector3().setFromMatrix3Column(f.rotation.Triton,2).multiplyScalar(Math.sign(models.Triton.w[1]))
        expect(spin.dot(new Vector3().setFromMatrix3Column(f.rotation.Neptune,2))).toBeLessThan(0)
      }
    }
    if(id==='Nereid'){
      expect(bodies[id].description).toContain('기준 경도는 추정')
      expect(peak).toBeGreaterThan(90)
      expect(360*24/models[id].w[1]).toBeCloseTo(11.594,4)
    }else expect(peak,id).toBeLessThan(15)
    if(id==='Moon'){
      expect(Math.min(...longitudes)).toBeLessThan(-4)
      expect(Math.max(...longitudes)).toBeGreaterThan(4)
    }
    console.log('parent',id,peak)
  }
})

// Compare only the Pluto-system offset. Solar-system barycentric position
// errors would otherwise dominate the 2,126 km displacement.
test('Pluto centre versus PLU060 vectors relative to system barycentre',()=>{
  const errors=offsets.map(([jd,...xyz])=>{
    const p=primaryPositions(AstroTime.FromTerrestrialTime(jd-2451545))
    return p.Pluto.sub(p.PlutoBarycenter).distanceTo(new Vector3(...xyz))
  })
  console.log('Pluto offset range km',Math.min(...errors),Math.max(...errors))
  expect(errors.length).toBe(15)
  expect(Math.max(...errors)).toBeLessThan(100)
})
