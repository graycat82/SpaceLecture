// Stable command IDs are the factory layout. Only physical codes are rebound.
export const groups=[
  ['이동과 회전','KeyW','KeyA','KeyS','KeyD','Space','KeyC','KeyQ','KeyE','KeyX','ShiftLeft','KeyZ'],
  ['천체 탐색','KeyF','KeyG','KeyJ','KeyR','KeyI'],
  ['시간 제어','KeyK','KeyT','KeyP'],
  ['화면 표시','KeyM','KeyH','KeyL','KeyO']
]
export const labels:Record<string,string>={
  KeyW:'전진',KeyA:'왼쪽',KeyS:'후진',KeyD:'오른쪽',Space:'상승',KeyC:'하강',
  KeyQ:'왼쪽 기울이기',KeyE:'오른쪽 기울이기',KeyX:'수평 복원',ShiftLeft:'가속',KeyZ:'정밀 이동',
  KeyF:'초점',KeyG:'접근',KeyJ:'착륙',KeyR:'우주 복귀',KeyI:'천체 정보',
  KeyK:'재생 / 정지',KeyT:'시간 탐색',KeyP:'출몰 감상',
  KeyM:'최소 표시',KeyH:'화면 숨김',KeyL:'천체 이름',KeyO:'궤도선'
}
export const displayKey=(code:string)=>code.replace(/^(Key|Digit)/,'').replace('ShiftLeft','Shift')
export const physical=(code:string)=>code==='ShiftRight'?'ShiftLeft':code
export const allowed=(code:string)=>/^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft)$/.test(code)
const storage='spacelecture.controls.v1'
export const defaults={
  keys:Object.fromEntries(Object.keys(labels).map(id=>[id,id])) as Record<string,string>,
  sensitivity:100,wheel:100,bank:45,invertX:false,invertY:false,reverse:false
}
export type Preferences=typeof defaults
export function command(code:string,p=active){
  return Object.keys(labels).find(id=>p.keys[id]===physical(code))
}

// Reject incomplete or conflicting maps as a unit.
function load():Preferences{
  try{
    const p=JSON.parse(localStorage.getItem(storage)??'null')
    const codes=Object.keys(labels).map(id=>p.keys[id])
    if(codes.every(c=>typeof c==='string'&&allowed(c))&&new Set(codes).size===codes.length
      &&[p.sensitivity,p.wheel].every(n=>Number.isInteger(n)&&n>=25&&n<=200)
      &&Number.isInteger(p.bank)&&p.bank>=10&&p.bank<=120
      &&[p.invertX,p.invertY,p.reverse].every(v=>typeof v==='boolean'))return p
  }catch{/* Storage can be disabled. */}
  return structuredClone(defaults)
}
let active=load()
export const preferences=()=>active
export function save(p:Preferences){
  active=structuredClone(p)
  try{localStorage.setItem(storage,JSON.stringify(active));return true}
  catch{return false}
}
export function dragScale(p:Preferences,pivot=false){
  const s=.004*p.sensitivity/100*(pivot?1:-1)
  return [p.invertX?-s:s,p.invertY?-s:s]
}
