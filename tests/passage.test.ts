import { test,expect } from 'vitest'
import { search,type Query } from '../src/events'
import { snapshot } from '../src/ephemeris'
import { directions,horizonDip,rad,refraction,type Horizon } from '../src/observation'
import { composition,interval,PassagePlayer } from '../src/passage'
import { START,END } from '../src/time'

const day=86400000,epoch=Date.UTC(2025,0,1)
const point=(lat:number,lon:number)=>({lat:lat*rad,lon:lon*rad,height:.0017})
const base:Query={ms:epoch,world:'Earth',site:point(37.5665,126.978),kind:'rise',sign:1,days:2,single:true,horizon:'upper'}
const run=(q:Query)=>search({...q,preview:true}).entries[0]

// Independently integrate the visible circular segment above a local tangent.
// The mathematical crossing deliberately excludes dip and refraction.
for(const site of [base.site,point(13.97907,-160.88316)]){
  test('disc sequence and contact at latitude '+site.lat/rad,()=>{
    for(const watch of ['Sun','Moon'] as const)for(const horizon of ['upper','disc','lower','center'] as Horizon[]){
      let ms=epoch
      const types=new Set<string>()
      for(let i=0;i<2;i++){
        const query={...base,site,ms,watch,horizon}
        const e=run(query),clip=e.passage!
        expect(e.ms).toBe(search(query).entries[0].ms)
        types.add(e.label)
        const sign=e.label.endsWith('출')?1:-1
        const samples=[]
        for(const offset of [-10000,-1000,0,1000,10000]){
          const f=snapshot(e.ms+offset)
          const v=directions(f,'Earth',site,watch)
          const d=watch==='Moon'?v.other:v.sun
          const h=d.altitude+(horizon==='center'?0:refraction(site.height,d.altitude)+horizonDip('Earth',site,d.azimuth))
          const x=h/d.radius
          const y=Math.max(-1,Math.min(1,x))
          const visible=(Math.acos(-y)+y*Math.sqrt(1-y*y))/Math.PI
          samples.push({x,visible})
          for(const mode of ['wide','zoom','auto'] as const){
            const c=composition(f,'Earth',site,watch,true,mode,.46)
            expect(Math.abs(c.pitch+horizonDip('Earth',site,d.azimuth))+d.radius).toBeLessThan(c.fov*rad/2)
          }
        }
        const limb=horizon==='upper'?-1:horizon==='lower'?1:0
        expect((samples[1].x-limb)*sign).toBeLessThan(0)
        expect((samples[3].x-limb)*sign).toBeGreaterThan(0)
        expect(samples[2].visible).toBeCloseTo((limb+1)/2,2)
        expect((samples[4].visible-samples[0].visible)*sign).toBeGreaterThan(0)
        expect(clip.contact-clip.start).toBeGreaterThanOrEqual(300000)
        expect(clip.end-clip.contact).toBeLessThanOrEqual(900000)
        console.log(e.label,horizon,new Date(e.ms).toISOString(),samples.map(s=>s.visible.toFixed(4)).join('/'))
        ms=e.ms
      }
      expect(types.size).toBe(2)
    }
  })
}

test('Mars moons, slow solar crossings, polar days, grid boundaries and retrograde motion',()=>{
  for(const [world,watch] of [['Mars','Phobos'],['Mars','Deimos'],['Moon','Sun'],['Venus','Sun']] as const){
    const e=run({...base,world,watch,site:point(0,0)})
    const p=e.passage!
    expect(p.start).toBeLessThan(e.ms)
    expect(p.end).toBeGreaterThan(e.ms)
    expect(p.end-p.start).toBeLessThanOrEqual(4*day)
    console.log(world,watch,e.label,new Date(e.ms).toISOString(),p.end-e.ms)
  }
  const peri=Date.UTC(2000,0,1,12)-42.712*day
  const f=snapshot(peri)
  const sun=f.centers.Sun.clone().sub(f.centers.Mercury).applyMatrix3(f.rotation.Mercury.clone().transpose())
  const site={lat:0,lon:Math.atan2(sun.y,sun.x)-Math.PI/2,height:.0017}
  const labels=[]
  let ms=peri-12*day
  for(let i=0;i<3;i++){
    const e=run({...base,ms,site,world:'Mercury',horizon:'center'})
    labels.push(e.label)
    expect(e.passage!.end-e.ms).toBeLessThanOrEqual(2*day)
    ms=e.ms
  }
  expect(labels).toEqual(['일출','일몰','일출'])
  for(const month of [5,11]){
    const result=search({...base,ms:Date.UTC(2025,month,21),site:point(85,0),preview:true})
    expect(result.entries).toHaveLength(0)
    expect(result.notes.join()).toContain(month===5?'백야':'극야')
  }
  for(const edge of [START,END-1]){
    const p=interval(edge,'Earth',base.site,'Sun','upper')
    expect(p.limited).toBe(true)
    expect(p.start>=START&&p.end<END).toBe(true)
    expect(run({...base,ms:edge,sign:edge===START?-1:1})).toBeUndefined()
  }
})

test('ten exact loops retain contact, pause and endpoints at irregular frame gaps',()=>{
  const p=new PassagePlayer({start:epoch-317123,contact:epoch,end:epoch+317123,limited:false})
  p.repeat=true
  for(let i=0;i<10;i++){
    expect(p.ms).toBe(p.range.start)
    p.advance(9300)
    expect(p.ms).toBe(epoch)
    p.paused=true
    p.advance(day)
    expect(p.ms).toBe(epoch)
    p.paused=false
    p.advance(10500)
    expect(p.ms).toBe(p.range.end)
    p.advance(17)
  }
})
