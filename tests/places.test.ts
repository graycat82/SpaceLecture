import {test,expect} from 'vitest'
import {Vector3} from 'three'
import {same} from '../src/placeStore'
import {parsePair,project,unproject,searchPlaces,siteOf,rad,worlds} from '../src/places'
import {surfacePoint} from '../src/navigation'
import {bodies} from '../src/display'
import marks from './fixtures/landmarks.json'
import maps from '../docs/atlas-checksums.json'

test('decimal input has a single coordinate convention per axis',()=>{
  for(const s of ['북위 12.5, 서경 80','12.5°N 80°W','N12.5 / W80','12.5, -80','12.5 -80'])
    expect(parsePair(s),s).toEqual({lat:12.5,lon:-80})
  for(const s of ['',',','1','1,',' ,0','NaN,12','3,181','91,-150','N-1,2','1, -2W','-2S,3','1,서경 -2','30,2EW','1,2,3','1E,2N','1,2x','1 2 3'])
    expect(parsePair(s),s).toBeUndefined()
  expect(parsePair('-90,180')).toEqual({lat:-90,lon:180})
  expect(same({world:'Moon',lat:0,lon:180},{world:'Moon',lat:0,lon:-180})).toBe(true)
  expect(worlds).not.toContain('Sun')
})

// Compare against ellipsoid intersections, not a second application of chart().
test('reference directions and pixel centres across seams and poles',()=>{
  for(const id of ['Earth','Moon','Mars','Titan','Phobos'] as const){
    const width=id==='Earth'?4096:id==='Mars'?2048:maps.files[id].width
    const landmarks=id==='Earth'?[['Seoul',126.978,37.566]] as const:id==='Mars'?[['Bradbury',137.4417,-4.5895]] as const:marks[id]
    const points=landmarks.map(row=>[Number(row[1]),Number(row[2])])
    for(const lon of [-180,-179.95,-31,0,43,179.95,180])for(const lat of [-90,-89.9,-34,0,72,89.9,90])points.push([lon,lat])
    let worst=0,pixel=0
    for(const [lon,lat] of points){
      const x=.5+lon/360,y=.5-lat/180
      const p=unproject(id,x,y)
      const uv=project(id,p)
      worst=Math.max(worst,Math.hypot((uv.x-x)*width,(uv.y-y)*width/2))
      const dir=new Vector3(Math.cos(lat*rad)*Math.cos(lon*rad),Math.cos(lat*rad)*Math.sin(lon*rad),Math.sin(lat*rad))
      if(id!=='Earth')expect(surfacePoint(id,{...p,height:0}).normalize().distanceTo(dir)).toBeLessThan(1e-12)
      else expect(p.lat/rad).toBeCloseTo(lat,10)
      const centre=(u:number,n:number)=>(Math.min(n-1,Math.floor(u*n))+.5)/n
      pixel=Math.max(pixel,Math.hypot((centre(x,width)-uv.x)*width,(centre(y,width/2)-uv.y)*width/2))
    }
    expect(worst).toBeLessThan(1e-8)
    expect(pixel).toBeLessThan(1)
    console.log(id,width,'roundtrip / nearest pixel',worst,pixel)
  }
})

// Independent city centre definitions and mission tables are listed in phase23.md.
test('offline bilingual names and external reference positions',()=>{
  const rows=[
    ['Earth','서울 Seoul',37.5326,127.024612,7],['Earth','제주 city',33+31/60,126+31/60,2],
    ['Earth','NYC',40.73061,-73.935242,7],['Earth','London 영국',51.509865,-.118092,1],
    ['Earth','런던 Ontario',42.983612,-81.249725,2],
    ['Moon','아폴로 11',.67416,23.47314,.001],['Moon','Apollo 12',-3.0128,-23.4219,.001],
    ['Mars','MSL',-4.59,137.44,.5],['Mars','예제로',18.44,77.45,.5],
  ] as const
  for(const [id,q,lat,lon,limit] of rows){
    const places=searchPlaces(id,q)
    expect(places).toHaveLength(1)
    const uv=project(id,siteOf(places[0]))
    const distance=bodies[id].radius*rad*Math.hypot((.5-uv.y)*180-lat,((uv.x-.5)*360-lon)*Math.cos(lat*rad))
    console.log(q,distance,'km')
    expect(distance).toBeLessThan(limit)
  }
  expect(searchPlaces('Earth','런던')).toHaveLength(2)
  expect(searchPlaces('Mars','서울')).toHaveLength(0)
  expect(searchPlaces('Nereid','')).toHaveLength(0)
})
