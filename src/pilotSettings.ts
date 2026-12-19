import {allowed,command,defaults,displayKey,dragScale,groups,labels,physical,preferences,save} from './bindings'
import type {Navigation} from './navigation'
import './pilotSettings.css'

const modes=['자유 비행','천체 중심 보기','지표면 관측']
const descriptions=[
  '화면을 기준으로 이동합니다. 기울인 자세는 수평을 복원할 때까지 유지됩니다.',
  '천체를 중심으로 회전합니다. 이동키를 누르면 자유 비행으로 전환됩니다.',
  '지평선을 유지합니다. 상승과 하강은 관측 고도를 조절하며 기울이기는 사용할 수 없습니다.'
]
const get=(id:string)=>document.getElementById(id)!
export function pilotSettings(nav:Navigation,reset:()=>void,notify:(s:string)=>void){
  const dialog=get('pilot-settings') as HTMLDialogElement
  const quick=get('shortcuts')
  const mode=()=>nav.site?2:nav.pivot?1:0
  let dirty=false
  let draft=structuredClone(preferences()),capture='',pending='',tab=0,view=0
  const key=(id:string)=>displayKey(draft.keys[id])
  const row=(ids:string[])=>ids.map(id=>`<kbd data-action="${id}">${key(id)}<small>${labels[id]}</small></kbd>`).join('')
  dialog.innerHTML=`
    <div class="pilot-bar"><h2>조작 안내 및 설정</h2><button id="pilot-close" aria-label="닫기">✕</button></div>
    <div class="pilot-tabs"><button>조작 안내</button><button class="desktop">키 설정</button><button class="desktop">마우스 설정</button></div>
    <div id="pilot-body"></div>
    <div class="pilot-bar" id="pilot-footer"><button id="pilot-reset">기본값 복원</button>
      <button id="pilot-cancel">취소</button><button id="pilot-apply">적용</button></div>`
  const body=get('pilot-body')
  const tabs=dialog.querySelectorAll('.pilot-tabs button')
  function guide(){
    body.innerHTML=`<div class="pilot-modes">${modes.map((name,i)=>`<button aria-pressed="${view===i}">${name}</button>`).join('')}</div>
      <p>${descriptions[view]}</p>
      <div class="desktop">
        <div class="key-grid">
          <div>${row(['KeyQ','KeyW','KeyE'])}</div>
          <div>${row(['KeyA','KeyS','KeyD'])}</div>
          <div>${row(['KeyZ','KeyX','KeyC'])}</div>
          <div>${row(['ShiftLeft','Space'])}</div>
        </div>
        <div class="pilot-mouse"><svg viewBox="0 0 32 46" aria-hidden="true"><rect x="2" y="2" width="28" height="42" rx="14"/><path d="M2 20H30M16 2V20"/><rect x="14" y="8" width="4" height="8" rx="2" fill="currentColor"/></svg>
          <div>클릭 · 천체 선택　 두 번 클릭 · 착륙<br>드래그 ${draft.invertX?'←':'→'} ${draft.invertY?'↑':'↓'} · ${view===1?'중심 회전':'시선 변경'}　 휠 · ${view===1?'관측 거리':'이동 속도'}</div></div>
        ${groups.slice(1).map(([name,...ids])=>`<h3>${name}</h3><div class="pilot-list">${row(ids)}</div>`).join('')}
        <p>F1 조작 설정　 ? 간편 안내　 Esc 닫기 / 취소</p>
      </div>
      <div class="touch"><h3>터치 조작</h3><p>한 번 탭해 지점을 선택하고 착륙 버튼을 누르세요.</p>
      <p>${view===1?'한 손가락으로 회전하고 두 손가락을 벌리거나 모아 거리를 조절하세요.':'한 손가락으로 시선을 돌리고 스틱으로 이동하세요. ↑ ↓ 버튼으로 높이를, ± 버튼으로 속도를 조절하세요.'}</p></div>`
    body.querySelectorAll<HTMLButtonElement>('.pilot-modes button').forEach((b,i)=>b.onclick=()=>{
      view=i;guide();body.querySelectorAll<HTMLButtonElement>('.pilot-modes button')[i].focus()
    })
    if(view===2)for(const id of ['KeyQ','KeyE','KeyX'])body.querySelector('[data-action='+id+']')?.setAttribute('aria-disabled','true')
  }

  // Resolve collisions in the draft only. A cancelled exchange changes neither key.
  function assign(code:string){
    const other=command(code,draft)
    if(other&&other!==capture&&pending!==code){
      pending=code
      get('pilot-message').textContent=displayKey(code)+' · '+labels[other]+'에 사용 중입니다. 키를 교환할까요?'
      get('pilot-swap').hidden=false
      get('pilot-swap').focus()
      return
    }
    if(other)draft.keys[other]=draft.keys[capture]
    dirty=true
    draft.keys[capture]=code
    const id=capture
    capture=pending=''
    bindings()
    get('bind-'+id).focus()
  }
  function bindings(){
    body.innerHTML=`<div class="pilot-prompt"><span id="pilot-message" role="status">키를 선택하고 영문자, 숫자, Shift 또는 Space를 누르세요.</span>
      <button hidden id="pilot-swap">키 교환</button><button hidden id="pilot-stop">취소</button></div>
      ${groups.map(([name,...ids])=>`<h3>${name}</h3>${ids.map(id=>`<div class="pilot-binding">${labels[id]}
        <button id="bind-${id}" aria-label="${labels[id]} 키 ${key(id)}">${key(id)}</button>
        <button id="restore-${id}" aria-label="${labels[id]} 기본값 복원">↺</button></div>`).join('')}`).join('')}`
    get('pilot-stop').onclick=()=>render()
    get('pilot-swap').onclick=()=>assign(pending)
    for(const id of Object.keys(labels)){
      get('bind-'+id).onclick=()=>{
        capture=id;pending=''
        get('pilot-swap').hidden=true
        get('pilot-stop').hidden=false
        get('pilot-message').textContent=labels[id]+' · 새 키를 누르세요 (Esc 취소)'
      }
      get('restore-'+id).onclick=()=>{get('bind-'+id).click();assign(id)}
    }
  }

  // Isolated globe preview uses the same gain and reversal as the canvas.
  function mouse(){
    body.innerHTML=`<div id="practice"><div></div>드래그와 휠을 시험하세요</div>`
    for(const [id,name,max,unit] of [['sensitivity','마우스 감도',200,'%'],['wheel','휠 감도',200,'%'],['bank','기본 회전 속도',120,'°/초']] as const){
      const label=document.createElement('label')
      label.innerHTML=name+`<input type="range" min="${id==='bank'?10:25}" max="${max}" value="${draft[id]}"><output></output>`
      body.append(label)
      const input=label.querySelector('input')!
      const update=()=>{
        draft[id]=input.valueAsNumber
        label.querySelector('output')!.textContent=input.value+unit
      }
      input.oninput=()=>{dirty=true;update()}
      update()
    }
    for(const [id,name] of [['invertX','좌우 방향 반전'],['invertY','상하 방향 반전'],['reverse','휠 방향 반전']] as const){
      const label=document.createElement('label')
      label.innerHTML=`<input type="checkbox"> ${name}`
      const input=label.querySelector('input')!
      input.checked=draft[id]
      input.onchange=()=>{dirty=true;draft[id]=input.checked}
      body.append(label)
    }
    const box=get('practice'),globe=box.querySelector('div')!
    let x=0,y=0,size=1
    const draw=()=>globe.style.transform=`translate(${x}px,${y}px) scale(${size})`
    box.onpointerdown=e=>box.setPointerCapture(e.pointerId)
    box.onpointermove=e=>{
      if(!box.hasPointerCapture(e.pointerId))return
      const [sx,sy]=dragScale(draft)
      const limit=box.clientWidth/2-60
      x=Math.max(-limit,Math.min(limit,x-e.movementX*sx*250))
      y=Math.max(-35,Math.min(35,y-e.movementY*sy*250))
      draw()
    }
    box.onwheel=e=>{
      e.preventDefault()
      size=Math.max(.5,Math.min(1.5,size*2**(Math.sign(e.deltaY)*(draft.reverse?1:-1)*draft.wheel/400)))
      draw()
    }
  }
  function render(){
    capture=pending=''
    tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===tab)))
    get('pilot-footer').hidden=tab===0&&!dirty
    const show=[guide,bindings,mouse][tab]
    show()
    body.scrollTop=0
  }
  tabs.forEach((b,i)=>b.addEventListener('click',()=>{tab=i;render()}))
  function open(){
    reset()
    draft=structuredClone(preferences())
    dirty=false
    view=mode();tab=0;render();dialog.showModal()
  }
  get('bindings').onclick=get('gesture-help').onclick=open
  get('pilot-close').onclick=get('pilot-cancel').onclick=()=>dialog.close()
  get('pilot-reset').onclick=()=>{dirty=true;draft=structuredClone(defaults);render()}
  get('pilot-apply').onclick=()=>{
    const stored=save(draft)
    sync();dialog.close()
    if(!stored)notify('저장 공간을 사용할 수 없어 이번 실행에만 적용했습니다.')
  }
  // Close events are asynchronous. Clearing held keys there would discard the
  // first movement pressed immediately after Escape. Opening already reset them.
  dialog.onkeydown=e=>{
    if(e.key==='F1'){e.preventDefault();dialog.close();return}
    if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
    if(capture){
      if(pending&&e.code==='Space')return
      if(e.key==='Tab'||e.key==='Enter')return
      e.preventDefault()
      if(e.key==='Escape'){render();return}
      if(pending||e.repeat)return
      const code=physical(e.code)
      if(allowed(code))assign(code)
      else get('pilot-message').textContent='영문자, 숫자, Shift, Space만 지정할 수 있습니다.'
    }else if(tab===0&&!(e.code==='Space'&&e.target instanceof HTMLButtonElement)){
      const id=command(e.code,draft)
      if(id){
        e.preventDefault()
        body.querySelector('[data-action='+id+']')?.classList.add('pressed')
      }
    }
  }
  dialog.onkeyup=e=>body.querySelector('[data-action='+command(e.code,draft)+']')?.classList.remove('pressed')

  // Keep all visible shortcuts in sync, including first-run help and tooltips.
  let last=-1
  function refresh(){
    if(quick.hidden||last===mode())return
    last=mode()
    const k=(id:string)=>displayKey(preferences().keys[id])
    quick.textContent=[modes[last],['KeyW','KeyA','KeyS','KeyD'].map(k).join(' ')+' 이동',
      k('Space')+'/'+k('KeyC')+(last===2?' 고도':' 상하'),last===2?'':k('KeyQ')+'/'+k('KeyE')+' 회전　'+k('KeyX')+' 수평',
      k('ShiftLeft')+' 가속　'+k('KeyZ')+' 정밀',last===1?'휠 거리':'휠 속도',k('KeyK')+' 재생/정지','F1 조작　? 닫기'].filter(Boolean).join('　')
  }
  function sync(){
    nav.bankSpeed=draft.bank
    document.querySelectorAll<HTMLElement>('[data-shortcut]').forEach(e=>e.textContent=key(e.dataset.shortcut!))
    for(const [id,action] of [['minimal','KeyM'],['hide','KeyH'],['jump-events','KeyP']]){
      get(id).setAttribute('aria-keyshortcuts',key(action))
      get(id).title=labels[action]+' ('+key(action)+')'
    }
    last=-1;refresh()
  }
  sync()
  return {dialog,open,refresh,toggle(){quick.hidden=!quick.hidden;last=-1;refresh()}}
}
