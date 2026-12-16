import { findEvent } from '../src/observation'
import { expect,test } from 'vitest'
import { AstroTime,Body } from 'astronomy-engine'
import { Vector3 } from 'three'
import samples from './fixtures/planets.json'
import { positions,attitude,snapshot } from '../src/ephemeris'
import { bodies,type Target } from '../src/display'
import { Navigation,coordinates,surfacePoint,targets } from '../src/navigation'

// DE440s positions use TDB approximated by TT. Earth orientation uses UT1.
test('planet distances and IAU orientation at extrema and independent epochs',()=>{
  for(const name of new Set(samples.map(row=>row.name))){
    const id=name as Target
    const errors=samples.filter(row=>row.name===id).map(row=>{
      const time=AstroTime.FromTerrestrialTime(row.tt)
      const p=positions(time)
      const actual=(id==='Pluto'?p.PlutoBarycenter:p[id]).sub(p.Sun)
      const ref=new Vector3().fromArray(row.position)
      const orientation=row.ut===null?time:new AstroTime(row.ut)
      const matrix=attitude(Body[id],orientation)
      const angle=(axis:number,expected:number[])=>new Vector3().setFromMatrix3Column(matrix,axis)
        .angleTo(new Vector3().fromArray(expected))*180/Math.PI
      const later=attitude(Body[id],AstroTime.FromTerrestrialTime(orientation.tt+1/24))
      const x=new Vector3().setFromMatrix3Column(matrix,0)
      const y=new Vector3().setFromMatrix3Column(later,0)
      const spin=x.cross(y).dot(new Vector3().setFromMatrix3Column(matrix,2))
      expect(Math.sign(spin)).toBe(['Venus','Uranus'].includes(name)?-1:1)
      return [Math.abs(actual.length()-ref.length()),actual.angleTo(ref)*206264.806,angle(2,row.pole),angle(0,row.prime)]
    })
    const max=errors[0].map((_,i)=>Math.max(...errors.map(e=>e[i])))
    console.log(name,'km, arcsec, pole/prime deg',max.map(x=>+x.toFixed(6)))
    expect.soft(max[0]).toBeLessThan(200000)
    expect.soft(max[1]).toBeLessThan(60)
    expect.soft(Math.max(max[2],max[3])).toBeLessThan(.1)
  }
})

test('planet ellipsoid round trip and cloud deck clearance',()=>{
  const frame=snapshot(Date.UTC(2024,3,8))
  for(const id of targets){
    const site={lat:.82,lon:-1.1,height:3}
    expect(coordinates(id,surfacePoint(id,site)).height).toBeCloseTo(3,6)
    const nav=new Navigation(frame,id)
    nav.land(frame,site)
    for(let i=0;i<80;i++)nav.update(frame,.08,new Set(['KeyQ'].filter(()=>!!nav.site)))
    if(id==='Sun')expect(nav.site).toBeUndefined()
    else expect(nav.site?.height).toBe(bodies[id].giant?50:.0017)
  }
})

test('Mercury 3:2 resonance and two sunrises around the 1999 perihelion',()=>{
  const day=86400000
  const peri=Date.UTC(2000,0,1,12)-42.712*day
  const a=snapshot(peri)
  const b=snapshot(peri+2*bodies.Mercury.period*day)
  const prime=new Vector3(1,0,0)
  expect(prime.clone().applyMatrix3(a.rotation.Mercury)
    .angleTo(prime.clone().applyMatrix3(b.rotation.Mercury))).toBeLessThan(.001)
  const local=a.centers.Sun.clone().sub(a.centers.Mercury).applyMatrix3(a.rotation.Mercury.clone().transpose())
  const site={lat:0,lon:Math.atan2(local.y,local.x)-Math.PI/2,height:.0017}
  const events=[]
  let ms=peri-12*day
  for(let i=0;i<3;i++){
    const event=findEvent(ms,1,'Mercury',site,false,false)
    ms=event.ms!
    events.push(event.rising)
  }
  console.log('Mercury sunrise longitude',site.lon*180/Math.PI,'last day',(ms-peri)/day)
  expect(events).toEqual([true,false,true])
  expect(ms).toBeLessThan(peri+12*day)
})


test('geocentric directions against DE440s with a shared reference epoch',()=>{
  const errors=samples.map(row=>{
    const time=AstroTime.FromTerrestrialTime(row.tt)
    const p=positions(time)
    const id=row.name as Target
    const target=id==='Pluto'?p.PlutoBarycenter:p[id]
    const helio=target.clone().sub(p.Sun)
    const ref=new Vector3().fromArray(row.position)
    const km=Math.abs(helio.length()-ref.length())
    const earth=new Vector3().fromArray(row.earth)
    const direction=id==='Earth'?p.Sun.sub(p.Earth):target.sub(p.Earth)
    const expected=id==='Earth'?earth.negate():ref.sub(earth)
    const arcsec=direction.angleTo(expected)*206264.806
    return {id,time:time.date.toISOString(),arcsec,km}
  })
  for(const unit of ['arcsec','km'] as const){
    const sorted=errors.sort((a,b)=>a[unit]-b[unit])
    console.log(unit,sorted.reduce((sum,e)=>sum+e[unit],0)/sorted.length,
      sorted[Math.ceil(.95*sorted.length)-1][unit],sorted.at(-1))
  }
  expect(Math.max(...errors.map(e=>e.arcsec))).toBeLessThan(60)
})
