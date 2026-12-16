import { bodies,catalog,parentOf,isSatellite,type SceneTarget as Target } from './display'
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
  const rows=catalog.map(id=>{
    const row=document.createElement('div')
    const body=bodies[id]
    const type=id==='Sun'?'항성':parentOf(id)!=='Sun'?bodies[parentOf(id)].name+' 위성':id==='Pluto'?'왜행성':'행성'
    const primary=document.createElement('button')
    primary.dataset.body=id
    if(isSatellite(id))row.classList.add('satellite')
    primary.textContent=body.name+' · '+id
    const note=document.createElement('span')
    note.textContent=type
    const metric=document.createElement('span')
    primary.append(note,metric)
    primary.onclick=()=>action(id,'fly')
    row.append(primary)
    for(const [kind,label] of [['focus','초점 F'],['fly','이동 G'],['track','추적']] as const){
      const button=document.createElement('button')
      button.dataset.action=kind
      button.textContent=label
      button.onclick=()=>action(id,kind)
      row.append(button)
    }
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
  const input=document.querySelector<HTMLInputElement>('input[type=search]')!
  input.oninput=()=>{
    for(const item of rows)item.row.hidden=!item.query.includes(input.value.trim().toLowerCase())
    results.parentElement!.scrollTop=0
  }
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing)rows.find(item=>!item.row.hidden)?.row.querySelector('button')?.click()
  }
  return (frame:Frame,nav:Navigation,markers:Marker[])=>{
    if(!results.parentElement!.hidden){
      for(const {id,metric} of rows){
        const distance=nav.center(frame,id).length()
        const range=distance>1e6?(distance/1e6).toFixed(2)+'백만':Math.round(distance).toLocaleString('ko-KR')
        metric.textContent=range+' km · '+angularSize(diameter(bodies[id].radius,distance))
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
