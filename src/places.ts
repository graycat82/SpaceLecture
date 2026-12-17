import { bodies,catalog,isSatellite,type SceneTarget } from './display'
import { floorHeight } from './navigation'
import type { Site } from './observer'

export type World=Exclude<SceneTarget,'Sun'>
export type Place={world:World;lat:number;lon:number;name?:string}
export const worlds=catalog.filter((id):id is World=>id!=='Sun')
export const rad=Math.PI/180

// Map sheets are already cropped and centred at 0° east. On a triaxial
// ellipsoid the radius is proportional to the normal scaled by squared axes.
// Preserve the user's meridian even at a pole or the antimeridian.
export function chart(world:World,lat:number,lon:number,inverse=false){
  if(!isSatellite(world)&&world!=='Mars')return {lat,lon}
  const {radius:a,middle:b,polar:c}=bodies[world]
  const power=inverse?-2:2
  const x=Math.cos(lat)*Math.cos(lon)*a**power,y=Math.cos(lat)*Math.sin(lon)*b**power
  const z=Math.sin(lat)*c**power
  return {lat:Math.atan2(z,Math.hypot(x,y)),lon:Math.atan2(y,x)}
}
export function project(world:World,p:Pick<Site,'lat'|'lon'>){
  const d=chart(world,p.lat,p.lon)
  return {x:.5+d.lon/(2*Math.PI),y:.5-d.lat/Math.PI}
}
export function unproject(world:World,x:number,y:number){
  return chart(world,(.5-y)*Math.PI,(x-.5)*2*Math.PI,true)
}
export const siteOf=(p:Place):Site=>({lat:p.lat*rad,lon:p.lon*rad,height:floorHeight(p.world)})

// Decimal pairs use a sign OR a hemisphere. Reject ambiguous double signs.
export function parsePair(value:string){
  const match=/^\s*((?:북위|남위|[NS])?\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*°?\s*[NS]?)\s*(?:[,，/]|\s)\s*((?:동경|서경|[EW])?\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*°?\s*[EW]?)\s*$/i.exec(value)
  if(!match)return
  function part(s:string){
    const tags=s.toUpperCase().match(/북위|남위|동경|서경|[NSEW]/g)??[]
    if(tags.length>1||tags.length&&/[+-]/.test(s))return NaN
    const n=Number(s.replace(/북위|남위|동경|서경|[NSEW°\s]/gi,''))
    return ['S','W','남위','서경'].includes(tags[0]??'')?-n:n
  }
  const lat=part(match[1]),lon=part(match[2])
  if(Math.abs(lat)<=90&&Math.abs(lon)<=180)return {lat,lon}
}

// GeoNames CC BY 4.0 and NASA mission coordinates. See docs/phase23.md.
// Mars mission positions are planetocentric and converted only once here.
type Entry=[World,string,string,number,number]
const index:Entry[]=[
  ['Earth','서울 · 대한민국','Seoul Korea 서울시',37.566,126.978],
  ['Earth','제주 · 대한민국','Jeju City Jeju-si 제주시 Korea',33.50972,126.52194],
  ['Earth','뉴욕 · 미국','New York City NYC USA 뉴욕시',40.7142691,-74.0059729],
  ['Earth','런던 · 영국','London England UK',51.508529,-.125742],
  ['Earth','런던 · 캐나다','London Ontario Canada 온타리오',42.98339,-81.23304],
  ['Moon','아폴로 11호','Apollo 11 Eagle 이글 고요의 바다',.67416,23.47314],
  ['Moon','아폴로 12호','Apollo 12 Intrepid 인트레피드',-3.0128,-23.4219],
  ['Mars','큐리오시티','Curiosity MSL Bradbury 브래드버리 게일',-4.5895,137.4417],
  ['Mars','퍼서비어런스','Perseverance Mars 2020 Jezero 예제로',18.4445,77.451],
]
const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·-]/g,'')
export function searchPlaces(world:World,query:string){
  const terms=query.trim().split(/\s+/).map(normalize)
  return index.filter(([id,name,aliases])=>id===world&&terms.every(t=>normalize(name+aliases+id+bodies[id].name).includes(t)))
    .map(([world,name,,a,b])=>{
      const p=chart(world,a*rad,b*rad,true)
      return {world,name,lat:p.lat/rad,lon:p.lon/rad}
    })
}
