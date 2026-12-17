import { bodies } from './display'
import { decode, fragment, lessons, type Lesson, type LessonId } from './lesson'
import { download } from './export'
import { wallTime } from './time'

const storage='spacelecture.bookmarks.v1'
type Bookmark={name:string;hash:string;solar?:string}
const get=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T

export function library(current:()=>Lesson|undefined,open:(source:Lesson|LessonId)=>Promise<boolean>,
  partial:(s:Lesson,pose:boolean)=>void, capture:(high:boolean)=>HTMLCanvasElement,notify:(message:string)=>void,cancelLoad:()=>void){
  const menu=get<HTMLSelectElement>('lesson')
  const ids=Object.keys(lessons) as LessonId[]
  for(const id of ids)menu.add(new Option(lessons[id].title,id))
  const choice=()=>menu.value as LessonId
  function explain(){
    const item=lessons[choice()]
    get('lesson-meta').textContent=wallTime(item.ms,'UTC').slice(0,19).replace('T',' ')+' UTC  ·  권장 ×'+item.rate
    get('lesson-note').textContent=item.note
    get<HTMLAnchorElement>('lesson-source').href=item.source
  }
  menu.onchange=explain
  explain()
  get('open-lesson').onclick=()=>open(choice())

  // A tour displays each still for 10 s after loading. Any manual input stops it.
  const stop=get('stop-tour')
  let timer=0,visitId=0
  function halt(){
    visitId++
    if(!stop.hidden)cancelLoad()
    stop.hidden=true
    clearTimeout(timer)
  }
  stop.onclick=halt
  window.addEventListener('pointerdown',e=>{if(e.target!==stop)halt()},true)
  window.addEventListener('keydown',halt,true)
  window.addEventListener('wheel',halt,true)
  window.addEventListener('hashchange',halt)
  document.addEventListener('visibilitychange',halt)
  get('tour').onclick=async function visit(){
    const id=++visitId
    stop.hidden=false
    const ready=await open(choice())
    if(id!==visitId)return
    if(!ready)return halt()
    if(!stop.hidden)timer=window.setTimeout(()=>{
      menu.selectedIndex=(menu.selectedIndex+1)%ids.length
      explain()
      void visit()
    },10000)
  }

  // Never overwrite an unreadable collection or show a successful write on quota errors.
  const list=get('bookmarks')
  function read():Bookmark[]{
    const items:Bookmark[]=JSON.parse(localStorage.getItem(storage)??'[]')
    if(!Array.isArray(items)||!items.every(i=>typeof i?.name==='string'&&typeof i.hash==='string'))throw Error()
    return items
  }
  let last=-Infinity
  function edit(change?:(items:Bookmark[])=>void){
    try{
      const items=read()
      if(change){
        change(items)
        localStorage.setItem(storage,JSON.stringify(items))
      }
      last=-Infinity
      list.replaceChildren()
      for(const item of items){
        const row=document.createElement('div')
        row.className='row'
        const link=document.createElement('button'),remove=document.createElement('button')
        link.textContent=link.title=item.name
        link.onclick=()=>{
          const scene=decode(item.hash)
          if(scene)void open(scene)
          else notify('지원하지 않는 북마크입니다.')
        }
        remove.textContent='삭제'
        remove.onclick=()=>edit(entries=>{
          const index=entries.findIndex(i=>i.hash===item.hash&&i.name===item.name)
          if(index!==-1)entries.splice(index,1)
        })
        const saved=decode(item.hash)
        if(saved){
          const when=document.createElement('div')
          when.className='saved'
          when.dataset.ms=String(saved.ms)
          when.textContent=['UTC','KST'].map(z=>z+' '+wallTime(saved.ms,z as 'UTC'|'KST').slice(0,19).replace('T',' ')).join('\n')+
            (saved.pose.site?'\n'+(item.solar||'현지 태양시 미기록'):'')
          when.append(document.createElement('span'))
          const date=document.createElement('button'),place=document.createElement('button')
          date.textContent='날짜만'
          place.textContent='위치만'
          date.onclick=()=>partial(saved,false)
          place.onclick=()=>partial(saved,true)
          row.append(link,when,date,place)
        }else row.append(link)
        row.append(remove)
        list.append(row)
      }
      return true
    }catch{list.textContent='북마크 저장소를 사용할 수 없습니다. 링크를 복사해 보관하세요.';return false}
  }
  edit()
  window.addEventListener('storage',e=>{if(e.key===storage)edit()})
  get('save').onclick=()=>{
    const s=current()
    if(!s)return
    const input=get<HTMLInputElement>('label')
    const name=input.value.trim()||bodies[s.pose.selected].name+' · '+wallTime(s.ms,'UTC').slice(0,19).replace('T',' ')+' UTC'
    if(edit(items=>items.unshift({name,hash:fragment(s),solar:s.pose.site?get('solar').textContent??undefined:undefined}))){
      input.value=''
      list.scrollTop=0
      notify('이 브라우저에 북마크를 저장했습니다.')
    }
  }
  const send=get('send-link')
  send.hidden=!navigator.share
  send.onclick=async()=>{
    const s=current()
    if(!s)return
    try{await navigator.share({title:'SpaceLecture',url:location.origin+location.pathname+fragment(s)})}
    catch(error){if(!(error instanceof DOMException&&error.name==='AbortError'))get('share').click()}
  }
  get('share').onclick=async()=>{
    const s=current()
    if(!s)return
    const link=get<HTMLInputElement>('link')
    link.value=location.origin+location.pathname+fragment(s)
    link.hidden=false
    link.select()
    try{
      await navigator.clipboard.writeText(link.value)
      notify('링크를 복사했습니다. 저장한 시각에서 일시정지 상태로 열립니다.')
    }catch{notify('선택된 링크를 직접 복사하세요.')}
  }
  get('png').onclick=async()=>{
    const s=current()
    if(!s)return
    try{
      const image=capture(get<HTMLInputElement>('large').checked)
      await download(image,s,get<HTMLInputElement>('annotate').checked)
      notify('PNG 저장 · '+image.width+' × '+image.height)
    }catch{notify('이미지 저장 실패 · 해상도 또는 지도 로딩 상태를 확인하세요.')}
  }
  return (ms:number)=>{
    if(get('library').hidden||last===Math.floor(ms/1000))return
    last=Math.floor(ms/1000)
    for(const line of list.querySelectorAll<HTMLElement>('.saved')){
      const seconds=Math.round((Number(line.dataset.ms)-ms)/1000)
      line.querySelector('span')!.textContent='저장 − 현재  '+(seconds>0?'+':'')+seconds.toLocaleString('ko-KR')+'초'
    }
  }
}
