import { bodies, parentOf, type SceneTarget, type Settings } from './display'
import { companionsOf, horizonDip, rad } from './observation'
import type { Frame, Navigation } from './navigation'

type Box=Pick<DOMRect,'left'|'right'|'top'|'bottom'>

// Keep individual targets tappable even when several moons share a bearing.
function place(x:number,y:number,w:number,h:number,occupied:Box[]){
  const fit=(n:number,size:number,max:number)=>Math.max(8,Math.min(n-size/2,max-size-8))
  const left=fit(x,w,innerWidth),top=fit(y,h,innerHeight)
  const free=(l:number,t:number)=>occupied.every(r=>
    l+w+4<=r.left||l>=r.right+4||t+h+4<=r.top||t>=r.bottom+4)
  let best=Infinity,bx=left,by=top
  if(!free(left,top)){
    // A nearest free rectangle touches an obstacle or retains the desired coordinate.
    const xs=[left],ys=[top]
    for(const r of occupied){
      xs.push(r.left-w-4,r.right+4)
      ys.push(r.top-h-4,r.bottom+4)
    }
    for(const t of ys)for(const l of xs){
      if(l<8||t<8||l+w>innerWidth-8||t+h>innerHeight-8)continue
      const distance=(left-l)**2+(top-t)**2
      if(distance<best&&free(l,t)){best=distance;bx=l;by=t}
    }
  }
  occupied.push({left:bx,top:by,right:bx+w,bottom:by+h})
  return [bx,by]
}

export function createBearings(aim:(id:SceneTarget)=>void){
  const root=document.getElementById('bearings')!
  const toggle=document.getElementById('bearing-switch')!
  const list=document.getElementById('bearing-list')!
  const setting=document.getElementById('toggle-bearings')!
  toggle.onclick=()=>setting.click()
  let world:SceneTarget|undefined
  let markers:ReturnType<typeof marker>[]=[]
  function marker(id:SceneTarget){
    const button=document.createElement('button')
    button.dataset.bearing=id
    const ring=document.createElement('i')
    const arrow=document.createElement('b')
    const label=document.createElement('span')
    button.append(arrow,label)
    button.onclick=()=>aim(id)
    ring.onclick=()=>button.click()
    list.append(ring,button)
    return {id,button,ring,arrow,label}
  }
  return (frame:Frame,nav:Navigation,values:Settings,field:number,visible:boolean)=>{
    const {anchor,site}=nav
    root.hidden=!visible||!site||!!nav.flight||parentOf(anchor)!=='Sun'||anchor==='Sun'
    if(root.hidden||!site||anchor==='Sun')return
    toggle.setAttribute('aria-pressed',String(values.bearings))
    list.hidden=!values.bearings
    if(list.hidden||!root.getClientRects().length)return
    if(world!==anchor){
      world=anchor
      list.replaceChildren()
      markers=(['Sun',...companionsOf(world)] as SceneTarget[]).map(marker)
    }
    const {yaw,pitch}=nav.pose()
    const cx=innerWidth/2,cy=innerHeight/2,focal=cy/Math.tan(field*rad/2)
    const c=Math.cos(nav.roll),s=Math.sin(nav.roll)
    // Camera-plane components retain a useful direction even behind the eye.
    const points=markers.map(m=>{
      const a=nav.surfaceAngles(frame,m.id,values.air)
      const below=a.pitch+horizonDip(anchor,site,a.yaw)<0
      const delta=a.yaw-yaw,forward=Math.cos(delta)*Math.cos(a.pitch)
      const side=Math.sin(delta)*Math.cos(a.pitch)
      const down=forward*Math.sin(pitch)-Math.sin(a.pitch)*Math.cos(pitch)
      const depth=forward*Math.cos(pitch)+Math.sin(a.pitch)*Math.sin(pitch)
      const dx=c*side-s*down,dy=s*side+c*down
      const angle=Math.hypot(dx,dy)<1e-10?0:Math.atan2(dy,dx)
      const scale=depth>0?focal/depth:Infinity
      const inside=Math.abs(dx*scale)<cx-12&&Math.abs(dy*scale)<cy-12
      const text=bodies[m.id].name+(below?' · 지평선 아래':'')
      if(m.label.textContent!==text){
        m.label.textContent=text
        m.button.setAttribute('aria-label',text+' 바라보기')
      }
      m.arrow.hidden=inside
      m.ring.hidden=!inside
      m.arrow.style.transform='rotate('+angle+'rad)'
      const reach=Math.min(cx/Math.abs(Math.cos(angle)),cy/Math.abs(Math.sin(angle)))
      return {...m,inside,x:inside?cx+dx*scale:cx+Math.cos(angle)*reach,
        y:inside?cy+dy*scale:cy+Math.sin(angle)*reach}
    })
    const occupied:Box[]=Array.from(document.querySelectorAll(
      'header,#selection,#bearing-switch,#clock,#solar,#stick,#adjust,#lift,#fast,#locations button,#hint'
    ),e=>e.getBoundingClientRect()).filter(r=>r.width&&r.height)
    for(const {inside,x,y} of points)if(inside)
      occupied.push({left:x-12,right:x+12,top:y-12,bottom:y+12})
    const sizes=points.map(p=>p.button.getBoundingClientRect())
    points.forEach(({ring,button,x,y,inside},i)=>{
      const {width,height}=sizes[i]
      if(inside)ring.style.transform='translate('+x+'px,'+y+'px)'
      const [l,t]=place(inside?x+width/2+18:x,y,width,height,occupied)
      button.style.transform='translate('+l+'px,'+t+'px)'
    })
  }
}
