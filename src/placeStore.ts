import { bodies } from './display'
import type { Place } from './places'

export const storageKey='spacelecture.places.v1'
export type List='recent'|'favorites'
export function same(a:Place,b:Place){
  return a.world===b.world&&Math.abs(a.lat-b.lat)<1e-7&&Math.min(Math.abs(a.lon-b.lon),360-Math.abs(a.lon-b.lon))<1e-7
}
// Never reset malformed data or touch the separate v1 lesson collection.
export function locations(){
  const data:Record<List,Place[]>=JSON.parse(localStorage.getItem(storageKey)??'{"recent":[],"favorites":[]}')
  for(const list of [data.recent,data.favorites]){
    if(!Array.isArray(list)||list.some(p=>!p||typeof p.world!=='string'||String(p.world)==='Sun'||!Object.hasOwn(bodies,p.world)||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||
      Math.abs(p.lat)>90||Math.abs(p.lon)>180||p.name!==undefined&&typeof p.name!=='string'))throw Error()
  }
  return data
}
export function savePlace(key:List,p:Place,remove=false){
  const data=locations()
  data[key]=data[key].filter(q=>!same(p,q))
  if(!remove)data[key].unshift(p)
  data.recent=data.recent.slice(0,10)
  localStorage.setItem(storageKey,JSON.stringify(data))
}
