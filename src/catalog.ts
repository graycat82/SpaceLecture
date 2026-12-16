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
    label.onclick=()=>action(id,'focus')
    label.title=body.name+' 초점 맞춤'
    layer.append(label)
    return {id,row,metric,label,query:(body.name+id+type).toLowerCase()}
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
    markers.reverse().sort((a,b)=>Number(b.id===nav.selected)-Number(a.id===nav.selected))
    for(const m of markers){
      if(m.y<95 || m.y>innerHeight-95 || m.x<40 || m.x>innerWidth-40)continue
      if(taken.some(p=>Math.abs(p.x-m.x)<105 && Math.abs(p.y-m.y)<34))continue
      taken.push(m)
    }
    for(const {id,label} of rows){
      const m=taken.find(p=>p.id===id)
      label.hidden=!m
      if(!m)continue
      label.style.left=m.x+'px'
      label.style.top=m.y+'px'
      label.textContent=bodies[id].name+(m.scale>1.01?' ×'+Math.round(m.scale):'')
    }
  }
}
