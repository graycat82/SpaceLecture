import { midnight } from './calendar'
import { contacts,forecast,umbra } from './confidence'
import { bodies, type SceneTarget } from './display'
import type { Entry, Kind, Query, Result } from './events'
import type { Navigation } from './navigation'
import { companionsOf, type Horizon } from './observation'
import { wallTime,type Zone } from './time'

const get=(id:string)=>document.getElementById(id)!
const select=(id:string)=>get(id) as HTMLSelectElement
type Action='calendar'|'compare'|'list'|'transit'|1|-1

export function eventPanel(watched:()=>SceneTarget|undefined,basis:()=>Horizon,zone:()=>Zone,
  seek:(ms:number)=>void,notify:(s:string)=>void){
  const kind=select('phenomenon'),pair=select('pair'),span=select('span'),direction=select('direction')
  const events=get('events'),status=get('search-status')
  const dates=['date-a','date-b'].map(id=>get(id) as HTMLInputElement)
  let comparing=false
  for(const control of [...dates,get('calendar-days')])control.onchange=()=>stop()
  let request=0,key='',options='',worker:Worker|undefined
  function stop(){
    comparing=false
    request++
    worker?.terminate()
    worker=undefined
    status.hidden=true
    key=''
    events.replaceChildren()
    get('passage-preview').hidden=true
  }
  get('abort-search').onclick=()=>{stop();notify('검색을 취소했습니다.')}
  function controls(){
    stop()
    const value=kind.value
    get('window').hidden=value==='rise'
    get('pair-label').hidden=value!=='shadow'&&value!=='mutual'
    get('event-note').textContent=value==='rise'?'':value==='lunar'?'대기 확장을 제외한 지구 본그림자 기준입니다.':
      value==='shadow'?'선택 위성 중심에서 상대 천체가 태양을 가리는 구간입니다.':
      value==='mutual'?'선택 위성과 상대 천체가 관측지 하늘에서 겹치는 구간입니다.':
      '현지 관측점에서 두 원반의 겹침을 계산합니다. 지평선 아래 사건도 포함합니다.'
  }
  for(const control of [kind,pair,span,direction])control.onchange=controls
  const signature=(ms:number,nav:Navigation)=>[comparing?'fixed':ms,nav.anchor,nav.site?.lat,nav.site?.lon,nav.site?.height,
    watched(),basis(),zone(),kind.value,pair.value,direction.value,span.value].join('/')
  function update(ms:number,nav:Navigation){
    if(key&&signature(ms,nav)!==key)stop()
    if(!nav.site||nav.anchor==='Sun')return
    if(!comparing&&get('calendar').hasAttribute('open')){
      // Updating defaults follows the scene year without overwriting manual edits.
      const year=Math.min(2100,new Date(ms).getUTCFullYear())
      if(dates[0].defaultValue!==year+'-06-21'){
        dates[0].defaultValue=year+'-06-21'
        dates[1].defaultValue=year+'-12-21'
      }
    }
    const current=nav.anchor+'/'+watched()
    if(current===options)return
    options=current
    const group=companionsOf(nav.anchor),chosen=watched()??group[0]
    const previous=kind.value
    kind.replaceChildren(new Option('일출·일몰 및 동반 천체 출몰','rise'))
    if(chosen)kind.add(new Option(nav.anchor==='Earth'?'일식':bodies[chosen].name+'의 태양 가림','solar'))
    if(nav.anchor==='Earth'){
      kind.add(new Option('월식 · 본영','lunar'))
      kind.add(new Option('수성 태양면 통과','Mercury'))
      kind.add(new Option('금성 태양면 통과','Venus'))
    }
    if(group.length>1){
      kind.add(new Option(bodies[chosen].name+' · 상호 엄폐','mutual'))
      kind.add(new Option(bodies[chosen].name+' · 그림자 진입·이탈','shadow'))
      pair.replaceChildren(...[nav.anchor,...group.filter(id=>id!==chosen)].map(id=>new Option(bodies[id].name,id)))
      // The parent cannot occult a visible moon from its own surface.
      pair.options[0].disabled=previous==='mutual'
      pair.selectedIndex=1
    }
    kind.value=previous
    if(!kind.value)kind.value='rise'
    controls()
  }
  kind.onchange=()=>{
    if(pair.options.length){
      pair.options[0].disabled=kind.value==='mutual'
      if(pair.selectedIndex===0&&kind.value==='mutual')pair.selectedIndex=1
    }
    controls()
  }

  function schedule(nav:Navigation,ms:number,action:Action,jump:(t:number,id:SceneTarget)=>void,preview?:(entry:Entry)=>void){
    const {site,anchor:world}=nav
    if(!site||world==='Sun')return
    const calendar=action==='calendar'||action==='compare'
    if(action==='compare')stop()
    else seek(ms)
    update(ms,nav)
    comparing=action==='compare'
    let starts:number[]|undefined
    try{
      if(calendar)starts=comparing?[...new Set(dates.map(d=>midnight(d.value,zone())))]:[midnight(wallTime(ms,zone()).slice(0,10),zone())]
    }catch{events.textContent='1900~2100 UTC 범위의 날짜를 선택하세요.';return}
    key=signature(ms,nav)
    const q:Query={preview:!!preview,world,site,ms,watch:watched(),horizon:basis(),second:pair.value as SceneTarget,
      calendar,kind:action==='list'||action==='calendar'?kind.value as Kind:'rise',single:!calendar&&action!=='list',transit:action==='transit',
      sign:typeof action==='number'?action:Number(direction.value)===-1&&kind.value!=='rise'?-1:1,days:comparing?1:calendar?Number(select('calendar-days').value):Number(span.value)}
    const serial=request
    const valid=()=>serial===request&&signature(ms,nav)===key
    status.hidden=false
    status.querySelector('span')!.textContent='검색 중…'
    events.textContent='검색 중…'
    function fail(){
      if(!valid())return
      stop()
      events.textContent='자료 로드 또는 계산 실패 · 다시 검색하세요.'
      notify(events.textContent)
      if(calendar){
        const retry=document.createElement('button')
        retry.textContent='다시 검색'
        retry.onclick=()=>{notify('');get(action+'-run').click()}
        events.append(retry)
      }
    }
    try{
      const sent=performance.now()
      worker=new Worker(new URL('./events.worker.ts',import.meta.url),{type:'module'})
      worker.onerror=worker.onmessageerror=fail
      worker.onmessage=({data})=>{
        if(!valid()||data.request!==request)return
        if(data.error)return fail()
        if(data.progress!==undefined){
          status.querySelector('span')!.textContent='검색 중… '+Math.round(data.progress*100)+'%'
          return
        }
        const result:Result=data.result
        worker?.terminate()
        worker=undefined
        status.hidden=true
        events.replaceChildren()
        if(q.single){
          const entry=result.entries[0]
          if(preview){
            const box=get('passage-preview'),clip=entry?.passage
            box.hidden=false
            get('passage-start').hidden=!clip
            const stamp=(t:number)=>wallTime(t,zone()).slice(0,19).replace('T',' ')
            const criterion={upper:'상단',disc:'중심',lower:'하단',center:'수학적 지평선'}[q.horizon]
            get('passage-details').textContent=clip?
              bodies[entry.id].name+' · '+entry.label+' · '+criterion+' · '+zone()+'\n사건  '+stamp(clip.contact)+
              '\n시작  '+stamp(clip.start)+'\n종료  '+stamp(clip.end)+(clip.limited?'\n자료 경계에서 구간을 줄였습니다.':''):
              (q.sign===1?'다음':'이전')+' · '+result.notes.join(' ')
            get('passage-start').onclick=()=>{if(clip&&valid())preview(entry)}
            box.scrollIntoView({block:'nearest'})
            return
          }
          notify(entry?.label??result.notes.join(' '))
          if(entry)jump(entry.ms,entry.id)
          return
        }
        const start=performance.now()
        events.textContent=zone()+(comparing?' · 같은 지점의 출몰 방향':' · 시각을 선택하면 해당 방향을 봅니다.')
        if(calendar&&q.kind==='rise')events.append('\n방위각은 북쪽 0°에서 동쪽으로 잽니다.')
        if(q.kind!=='rise')events.append('\n'+contacts+(q.kind==='lunar'?' '+umbra:''))
        const lastDay=starts?Math.max(...starts)+q.days*86400000-1:
          q.kind!=='rise'&&q.sign>0?ms+q.days*86400000:ms
        const latest=result.entries.reduce((t,e)=>Math.max(t,e.ms),lastDay)
        if(forecast(latest))events.append('\n'+forecast(latest))
        for(const note of result.notes){
          const p=document.createElement('p')
          p.textContent=note
          events.append(p)
        }
        // A date without crossings is meaningful, especially at polar sites.
        const groups=new Map<string,HTMLElement>()
        if(starts){
          for(const start of starts)for(let i=0;i<q.days;i++){
            const t=start+i*86400000
            if(t>=Date.UTC(2101,0,1))break
            const date=wallTime(t,zone()).slice(0,10)
            const title=document.createElement('h3'),group=document.createElement('div')
            title.textContent=date
            events.append(title,group)
            groups.set(date,group)
          }
        }
        for(const entry of result.entries){
          const button=document.createElement('button')
          const stamp=wallTime(entry.ms,zone()).slice(0,19).replace('T',' ')
          const group=groups.get(stamp.slice(0,10))??events
          if(entry.azimuth!==undefined){
            const line=stamp.slice(11)+' · '+entry.label+' '+entry.azimuth.toFixed(2)+'°'
            if(comparing){group.append(line+'\n');continue}
            button.textContent=line
          }else if(entry.visible===undefined)button.textContent=entry.label+'　'+stamp
          else{
            const date=document.createElement('span')
            date.textContent=stamp+(entry.visible?' · 지평선 위':' · 지평선 아래')
            button.append(entry.label,date)
          }
          button.dataset.ms=String(entry.ms)
          button.dataset.visible=String(entry.visible)
          button.onclick=()=>{if(valid())jump(entry.ms,entry.id)}
          group.append(button)
        }
        for(const group of groups.values())if(!group.hasChildNodes())group.textContent=q.kind==='rise'?'출몰 없음':'접촉·최대 기록 없음'
        if(calendar)events.scrollIntoView({block:'start'})
        events.dataset.timing=JSON.stringify({wait:Math.max(0,start-sent-data.load-data.compute),load:data.load,compute:data.compute,samples:result.samples,render:performance.now()-start})
      }
      worker.postMessage({request:serial,q,dates:starts})
    }catch{fail()}
  }
  return {schedule,update,stop}
}
