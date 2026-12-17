import { bodies,catalog,parentOf,isSatellite,type SceneTarget as Target } from './display'
import {companionsOf} from './observation'
import type { Frame,Navigation } from './navigation'

export type Action='fly'|'focus'|'track'
type Marker={id:Target;x:number;y:number;scale:number}
export const diameter=(radius:number,distance:number)=>2*Math.asin(Math.min(1,radius/distance))*180/Math.PI
export function angularSize(degrees:number){
  return degrees>=1?degrees.toFixed(2)+'°':(degrees*3600).toFixed(2)+'″'
}

// The menu and on-sky labels share one set of actions. Physical measurements
// always come from the camera-relative ephemeris, even in teaching mode.
export function createCatalog(action:(id:Target,kind:Action)=>void){
  const results=document.getElementById('results')!
  const layer=document.getElementById('locations')!
  const collection=document.querySelector<HTMLSelectElement>('#collection')!
  const input=document.querySelector<HTMLInputElement>('#search input')!
  // Keep visits independent of both saved places and v1 scene links.
  const key='spacelecture.bodies.v1'
  const favorites=new Set<Target>()
  let recent:Target[]=[]
  try{
    const data=JSON.parse(localStorage.getItem(key)??'{}')
    if(Array.isArray(data.favorites))for(const id of catalog)if(data.favorites.includes(id))favorites.add(id)
    if(Array.isArray(data.recent))recent=data.recent.filter((id:Target)=>catalog.includes(id))
  }catch{/* private browsing */}
  function save(){
    try{localStorage.setItem(key,JSON.stringify({favorites:[...favorites],recent}))}catch{/* session only */}
  }
  // Avoid requesting full surface maps just to browse the catalog.
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting||!(target instanceof HTMLImageElement))continue
      target.src=target.dataset.src!
      observer.unobserve(target)
    }
  },{root:results.parentElement})
  const rows=catalog.map(id=>{
    const row=document.createElement('div')
    const body=bodies[id]
    const type=id==='Sun'?'항성':parentOf(id)!=='Sun'?bodies[parentOf(id)].name+' 위성':id==='Pluto'?'왜행성':'행성'
    const primary=document.createElement('button')
    primary.dataset.body=id
    if(id!=='Sun')row.dataset.parent=parentOf(id)
    row.setAttribute('role','group')
    row.setAttribute('aria-label',type+' '+body.name)
    if(parentOf(id)!=='Sun')row.classList.add('satellite')
    const thumb=document.createElement('i')
    if(body.file){
      const image=new Image()
      image.alt=''
      image.dataset.src=import.meta.env.BASE_URL+'thumbs/'+body.file+'.webp'
      image.onerror=()=>image.remove()
      thumb.append(image)
      observer.observe(image)
    }
    primary.textContent=body.name+' · '+id
    const note=document.createElement('span')
    note.textContent=type
    const metric=document.createElement('span')
    primary.prepend(thumb)
    primary.append(note,metric)
    primary.onclick=()=>action(id,'fly')
    const star=document.createElement('button')
    star.setAttribute('aria-label',body.name+' 즐겨찾기')
    function mark(){
      star.textContent=favorites.has(id)?'★':'☆'
      star.setAttribute('aria-pressed',String(favorites.has(id)))
    }
    mark()
    star.onclick=()=>{
      if(favorites.has(id))favorites.delete(id)
      else favorites.add(id)
      save()
      mark()
      if(collection.value==='favorites'){filter();collection.focus()}
    }
    row.append(primary,star)
    for(const [kind,label] of [['focus','초점 F'],['fly','이동 G'],['track','추적']] as const){
      const button=document.createElement('button')
      button.dataset.action=kind
      button.textContent=label
      button.setAttribute('aria-label',body.name+' '+label)
      button.onclick=()=>action(id,kind)
      row.append(button)
    }
    const more=document.createElement('details')
    const summary=document.createElement('summary')
    summary.textContent='관측 조건'
    summary.setAttribute('aria-label',body.name+' 관측 조건')
    // Use the same set of supported targets as the surface time panel.
    const landing=body.giant?'구름층 위 관측 · 고정 지면 없음':'지표 착륙'
    const watch=['Sun' as Target,...companionsOf(id)].map(target=>bodies[target].name).join('·')
    more.append(summary,id==='Sun'?'태양 중심계 기준 · 외부 관측만 가능':
      bodies[parentOf(id)].name+' 공전 '+body.period+'일 · '+landing+(!body.file?' · 표면 전체 추정':'')+
      '. 착륙 후 '+watch+' 출몰을 검색할 수 있습니다. 지점과 날짜에 따라 출몰이 없을 수 있습니다.')
    row.append(more)
    results.append(row)
    const label=document.createElement('button')
    label.hidden=true
    label.dataset.marker=id
    const leader=document.createElement('i')
    leader.hidden=true
    layer.append(leader)
    label.onclick=()=>action(id,'focus')
    label.title=body.name+' 초점 맞춤'
    layer.append(label)
    return {id,row,metric,label,leader,query:(body.name+id+type).toLowerCase()}
  })
  function filter(){
    const list=collection.value,term=input.value.trim().toLowerCase()
    for(const item of rows){
      item.row.hidden=!item.query.includes(term)||(list==='recent'&&!recent.includes(item.id))||
        (list==='favorites'&&!favorites.has(item.id))
    }
    document.getElementById('empty-results')!.hidden=rows.some(item=>!item.row.hidden)
    results.parentElement!.scrollTop=0
  }
  function order(){
    const ids=collection.value==='recent'?[...new Set([...recent,...catalog])]:catalog
    for(const id of ids)results.append(rows.find(item=>item.id===id)!.row)
    filter()
  }
  collection.onchange=order
  input.oninput=filter
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing)results.querySelector<HTMLButtonElement>(':scope > div:not([hidden]) > [data-body]')?.click()
  }
  let visited:Target|undefined
  return (frame:Frame,nav:Navigation,markers:Marker[])=>{
    if(!nav.flight&&visited!==nav.anchor){
      visited=nav.anchor
      recent=[visited,...recent.filter(id=>id!==visited)].slice(0,10)
      save()
      if(collection.value==='recent')order()
    }
    if(!results.parentElement!.hidden){
      for(const {id,metric} of rows){
        const distance=nav.center(frame,id).length()
        const range=distance>1e6?(distance/1e6).toFixed(2)+'백만':Math.round(distance).toLocaleString('ko-KR')
        const text=range+' km · '+angularSize(diameter(bodies[id].radius,distance))
        if(metric.textContent!==text)metric.textContent=text
      }
    }
    // Prefer the selected target, then nearer bodies at overlapping positions.
    const taken:Marker[]=[]
    const map=nav.pivot && nav.group!=='one'
    const panel=document.querySelector('section:not([hidden])')?.getBoundingClientRect()
    markers.reverse().sort((a,b)=>Number(b.id===nav.selected)-Number(a.id===nav.selected))
    for(const m of markers){
      if(m.y<0 || m.y>innerHeight || m.x<0 || m.x>innerWidth)continue
      // Reserve the toolbar, clock, selection card and open panel. Try the
      // outward side first so neighbouring planets can share a small sky area.
      const sign=m.x>=innerWidth/2?1:-1
      const shifts=map?[0,-1,1,-2,2,-3,3,-4,4]:[0]
      placement:for(const row of shifts){
        for(const col of map?[sign,-sign,2*sign,-2*sign]:[0]){
          const x=m.x+col*78,y=m.y+row*34
          if(y<105||y>innerHeight-105||x<72||x>innerWidth-72)continue
          if(x<Math.min(innerWidth*.42,400)+120 && y>innerHeight-305)continue
          if(panel && x>panel.left-70 && y<panel.bottom+17)continue
          if(taken.some(p=>Math.abs(p.x-x)<140 && Math.abs(p.y-y)<32))continue
          taken.push({...m,x,y})
          break placement
        }
      }
    }
    for(const {id,label,leader} of rows){
      const m=taken.find(p=>p.id===id)
      leader.hidden=!m||!map
      label.hidden=!m
      if(!m)continue
      if(map){
        const point=markers.find(p=>p.id===id)!
        const dx=m.x-point.x,dy=m.y-point.y
        leader.style.left=point.x+'px'
        leader.style.top=point.y+'px'
        leader.style.width=(Math.hypot(dx,dy)-14)+'px'
        leader.style.transform='rotate('+Math.atan2(dy,dx)+'rad)'
      }
      label.style.left=m.x+'px'
      label.style.top=m.y+'px'
      label.textContent=bodies[id].name+(m.scale>1.01?' ×'+Math.round(m.scale):'')
    }
  }
}
