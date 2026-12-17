import atlases from './atlases.json'
import { bodies,isSatellite } from './display'
import type { Navigation } from './navigation'
import { locations,savePlace,type List } from './placeStore'
import { parsePair,project,rad,searchPlaces,siteOf,unproject,worlds,
  type Place,type World } from './places'

const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T
const pair=(p:Place)=>[p.lat,p.lon].map(n=>n.toFixed(8).replace(/\.?0+$/,'')).join(', ')
const label=(p:Place)=>bodies[p.world].name+' · '+(p.name??pair(p))

// Only a confirmed destination reaches navigation. Preview edits never seek the clock.
export function placePanel(nav:Navigation,go:(p:Place)=>void,close:()=>void){
  const select=get<HTMLSelectElement>('map-world'),query=get<HTMLInputElement>('map-query')
  const map=get('chart'),pairInput=get<HTMLInputElement>('map-pair')
  const pin=get('map-pin'),here=get('map-here'),current=get('map-current')
  const preview=get('map-preview'),message=get('map-message')
  const star=get<HTMLButtonElement>('map-star'),confirm=get<HTMLButtonElement>('map-go')
  const list=get('map-list').querySelector('div')!
  const results=get('map-results')
  for(const id of worlds)select.add(new Option(bodies[id].name,id))
  let world:World='Earth',choice:Place|undefined
  let favorites:Place[]=[]
  function position(marker:HTMLElement,p:Place){
    const {x,y}=project(world,siteOf(p))
    marker.style.left=x*100+'%'
    marker.style.top=y*100+'%'
  }
  function chosen(p:Place|undefined,editing=false){
    choice=p
    message.textContent=''
    star.disabled=confirm.disabled=pin.hidden=!p
    pairInput.setAttribute('aria-invalid',String(!p))
    if(!p){preview.textContent='위도 ±90°, 경도 ±180° 안에서 입력하세요. 방향과 부호는 하나만 사용하세요.';return}
    if(!editing)pairInput.value=pair(p)
    position(pin,p)
    preview.textContent=(p.name?p.name+' · ':'')+pair(p)+' · '+(bodies[world].giant?'구름층 위 50 km':'지표 위 1.7 m')
    map.setAttribute('aria-label','북쪽이 위인 지도 · '+pair(p)+' · 방향키 1°, Shift 조합 0.1°')
  }
  function filter(){
    const rows=searchPlaces(world,query.value)
    results.replaceChildren()
    for(const place of rows){
      const button=document.createElement('button')
      button.textContent=place.name
      button.onclick=()=>chosen(place)
      results.append(button)
    }
    if(!rows.length)results.textContent=query.value.trim()?'검색 결과 없음':'등록 지명 없음 · 지도를 선택하세요.'
  }
  query.oninput=filter
  query.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter')results.querySelector('button')?.click()}
  function present(){
    return nav.anchor===world&&nav.site?{world,lat:nav.site.lat/rad,lon:nav.site.lon/rad}:undefined
  }
  function update(){
    if(get('places').hidden)return
    const p=present()
    here.hidden=current.hidden=!p
    if(!p)return
    const {yaw}=nav.pose()
    position(here,p)
    here.style.transform='translate(-50%,-50%) rotate('+yaw+'rad)'
    const text='현재 '+pair(p)+' · 방위 '+((yaw/rad%360+360)%360).toFixed(1)+'°'
    if(current.textContent!==text)current.textContent=text
  }
  current.onclick=()=>chosen(present())

  // Transparent atlas gaps reveal stripes. Never present gas bands as landmarks.
  function change(id:World,p?:Place){
    world=id
    select.value=id
    query.value=''
    filter()
    const b=bodies[id],note=get('map-source')
    const img=new Image()
    img.alt=''
    img.draggable=false
    img.hidden=true
    map.querySelector('img')!.replaceWith(img)
    const masked=isSatellite(id)&&atlases[id].mask
    note.textContent=b.giant?'구름층 기준 격자 · 고정 지형 없음':!b.file?'전역 자료 없음 · 전체 추정 격자':
      (isSatellite(id)||id==='Mars'||id==='Moon'?'중심 위도':'지리 위도')+' · 중앙 0° · 오른쪽 동경'+
      (masked?' · 빗금은 자료 공백':id==='Pluto'?' · 남부 자료 공백': ' · 지형 정렬 근사')
    if(b.file&&!b.giant){
      const description=note.textContent
      note.textContent='지도 준비 중…'
      img.onload=()=>{if(img.isConnected){img.hidden=false;note.textContent=description}}
      img.onerror=()=>{if(img.isConnected)note.textContent='지도 로드 실패 · 좌표 격자만 표시합니다.'}
      img.src=import.meta.env.BASE_URL+'maps/'+b.file
    }
    update()
    chosen(p??present()??{world,lat:0,lon:0})
  }
  select.onchange=()=>change(select.value as World)
  map.onclick=e=>{
    const box=map.getBoundingClientRect()
    const unit=(n:number)=>Math.max(0,Math.min(1,n))
    const p=unproject(world,unit((e.clientX-box.left)/box.width),unit((e.clientY-box.top)/box.height))
    chosen({world,lat:p.lat/rad,lon:p.lon/rad})
  }
  map.onkeydown=e=>{
    if(!e.key.startsWith('Arrow')||e.ctrlKey||e.metaKey||e.altKey)return
    e.preventDefault()
    const step=e.shiftKey ? .1 : 1
    let {lat,lon}=choice??{lat:0,lon:0}
    lat+=step*(Number(e.key==='ArrowUp')-Number(e.key==='ArrowDown'))
    lon+=step*(Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft'))
    chosen({world,lat:Math.max(-90,Math.min(90,lat)),lon:lon>180?lon-360:lon< -180?lon+360:lon})
  }
  pairInput.oninput=()=>{
    const p=parsePair(pairInput.value)
    chosen(p?{world,...p}:undefined,true)
  }
  get('map-copy').onclick=async()=>{
    if(!choice)return
    pairInput.value=pair(choice)
    pairInput.select()
    try{await navigator.clipboard.writeText(pairInput.value);message.textContent='좌표를 복사했습니다.'}
    catch{message.textContent='선택된 좌표를 직접 복사하세요.'}
  }
  function refresh(){
    list.replaceChildren()
    const data=locations()
    favorites=data.favorites
    for(const key of ['favorites','recent'] as const){
      const title=document.createElement('h3')
      title.textContent=(key==='favorites'?'즐겨찾기':'최근 위치')+' · '+data[key].length
      list.append(title)
      for(const p of data[key]){
        const row=document.createElement('div'),pick=document.createElement('button'),remove=document.createElement('button')
        row.className='row'
        pick.textContent=label(p)
        pick.onclick=()=>{change(p.world,p);map.scrollIntoView({block:'center'})}
        remove.textContent='삭제'
        remove.onclick=()=>save(key,p,true)
        row.append(pick,remove)
        list.append(row)
      }
    }
  }
  function save(key:List,p:Place,remove=false){
    try{
      savePlace(key,p,remove)
      refresh()
      message.textContent=remove?'삭제했습니다.':'즐겨찾기 '+favorites.length+'개'
    }catch{message.textContent='위치 저장 실패 · 기존 기록을 유지합니다.'}
  }
  star.onclick=()=>{if(choice)save('favorites',choice)}
  confirm.onclick=()=>{if(choice)go(choice)}
  get('map-cancel').onclick=close
  return {update,show(){
    const id=nav.site?nav.anchor:nav.selected
    change(id==='Sun'?'Earth':id,nav.pin&&nav.anchor===id&&id!=='Sun'?
      {world:id,lat:nav.pin.lat/rad,lon:nav.pin.lon/rad}:undefined)
    get<HTMLDetailsElement>('map-list').open=false
    try{refresh()}catch{message.textContent='저장된 위치를 읽지 못했습니다. 지도 이동은 가능합니다.'}
    get('places').scrollTop=0
  }}
}
