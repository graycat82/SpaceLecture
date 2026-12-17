import { confidence } from './confidence'
import { Vector3 } from 'three'
import { bodies, catalog, isSatellite, parentOf, type SceneTarget } from './display'
import models from './satelliteData.json'
import { snapshot } from './ephemeris'
import type { Frame } from './navigation'
import { START, END } from './time'

// Individual body GM (km³/s²), NAIF gm_de440.tpc. Never substitute a system GM.
const gm={
  Sun:132712440041.27942,
  Mercury:22031.868551400003,
  Venus:324858.592,
  Earth:398600.43550702266,
  Moon:4902.80011845755,
  Mars:42828.37362069909,
  Jupiter:126686531.9003704,
  Saturn:37931206.23436167,
  Uranus:5793951.256527211,
  Neptune:6835103.145462294,
  Pluto:869.6138177608748,
  Umbriel:85.09338094489388,
  Callisto:7179.283402579837,
  Proteus:2.583422379120727,
  Miranda:4.3195168992321,
  Oberon:205.3234302535623,
  Ganymede:9887.832752719638,
  Ariel:83.46344431770477,
  Titan:8978.137095521046,
  Phobos:0.0007087546066894452,
  Iapetus:120.5151060137642,
  Nereid:undefined,
  Rhea:153.9417519146563,
  Europa:3202.712099607295,
  Deimos:0.00009615569648120313,
  Titania:226.9437003741248,
  Enceladus:7.210366688598896,
  Io:5959.915466180539,
  Dione:73.11607172482067,
  Tethys:41.21352885489587,
  Triton:1428.495462910464,
  Mimas:2.503488768152587,
}
const spin={Sun:25.38,Mercury:58.6462,Venus:-243.018,Earth:.99726968,Moon:27.322,
  Mars:1.02595676,Jupiter:.41354,Saturn:.44401,Uranus:-.71833,Neptune:.67125,Pluto:-6.3872}
export const lightSeconds=(km:number)=>km/299792.458
export function physical(id:SceneTarget){
  const {radius:a,middle:b,polar:c}=bodies[id],mu=gm[id]
  const mass=mu && mu*1e9/6.67430e-11
  const density=mass && mass/(4*Math.PI*a*b*c/3*1e12)
  const gravity=mu && 1000*mu/(a*a)
  const rotation=isSatellite(id)?360/models[id].w[1]:spin[id]
  const year=bodies[parentOf(id)==='Sun'?id:parentOf(id)].period
  const day=year?1/Math.abs(1/rotation-1/year):undefined
  return {mass,density,gravity,rotation,day}
}

// Differentiate in the chosen frame, including the motion of its origin.
// Solar apsides are osculating two-body estimates, not future event predictions.
export function dynamics(f:Frame,id:SceneTarget){
  const before=snapshot(Math.max(START,f.ms-10000)),after=snapshot(Math.min(END-1,f.ms+10000))
  const position=(t:Frame,origin:SceneTarget)=>t.centers[id].clone().sub(t.centers[origin])
  const velocity=(origin:SceneTarget)=>position(after,origin).sub(position(before,origin)).multiplyScalar(1000/(after.ms-before.ms))
  const parent=parentOf(id),v=velocity(parent),solar=velocity('Sun'),p=position(f,'Sun')
  // Astronomy Engine uses the angular-momentum pole for Pluto (positive IAU W).
  const axis=new Vector3(0,0,Math.sign(id==='Pluto'?1:physical(id).rotation)).applyMatrix3(f.rotation[id])
  const tilt=axis.angleTo(position(f,parent).cross(v))*180/Math.PI
  const distance=p.length()
  if(id==='Sun')return {p:f.centers.Sun,solar:0,speed:0}
  const mu=gm.Sun+(gm[id]??0)
  const a=1/(2/distance-solar.lengthSq()/mu)
  const e=solar.clone().cross(p.clone().cross(solar)).divideScalar(mu).sub(p.clone().normalize()).length()
  return {p,solar:solar.length(),speed:v.length(),tilt,distance,light:lightSeconds(distance),
    near:a*(1-e),far:a*(1+e)}
}

let last=''
export function showFacts(f:Frame,id:SceneTarget){
  const panel=document.querySelector<HTMLDetailsElement>('#facts')!
  if(!panel.open||panel.parentElement!.hidden)return
  const key=id+Math.floor(f.ms/1000)
  if(last===key)return
  last=key
  const sun=id==='Sun',parent=parentOf(id),moon=parent!=='Sun'
  const {mass,density,gravity,rotation,day}=physical(id)
  const d=dynamics(f,id)
  const rows:string[]=[]
  const group=(text:string)=>rows.push('<h3>'+text+'</h3>')
  const line=(k:string,v:string)=>rows.push('<div>'+k+'<b>'+v+'</b></div>')
  const km=(n:number)=>Math.round(n).toLocaleString('ko-KR')+' km'
  const missing='GM 자료 없음'
  group('물성 · DE440 및 모형 반경')
  line('질량',mass?mass.toExponential(4)+' kg':missing)
  line('평균 밀도',density?density.toPrecision(4)+' g/cm³':missing)
  line('적도 중력',gravity?gravity.toPrecision(4)+' m/s²':missing)
  rows.push('<p>타원체 부피 · 중력은 장반경 기준, 원심력 제외</p>')
  group('주기 · 지구일 기준')
  line('항성 자전',rotation.toPrecision(6)+'일'+(rotation<0?' · 역행':''))
  line('공전',sun?'태양 중심계 원점':bodies[id].period+'일 · '+bodies[parent].name)
  line('평균 태양일',day?day.toPrecision(5)+'일':'광원 자체')
  line('축 기울기',d.tilt===undefined?'태양 공전면 없음':d.tilt.toFixed(2)+'° · '+bodies[parent].name+' 상대 궤도')
  rows.push('<p>JPL · IAU 평균 자전과 공전 주기. 위성의 태양일은 모행성의 연주기 사용. 기울기는 현재 상대 궤도 법선과 자전 방향 사이의 각입니다.</p>')
  group('현재 운동 · 기하 중심')
  if(moon)line(bodies[parent].name+' 상대',d.speed.toFixed(3)+' km/s')
  if(!sun){
    line('태양 상대',d.solar.toFixed(3)+' km/s')
    line('태양 거리',km(d.distance!))
    line('광행 시간',d.light!.toFixed(2)+'초')
    if(moon)rows.push('<p>모행성에 종속되어 독립 근·원일점 생략</p>')
    else{
      line('근일점',km(d.near!))
      line('원일점',km(d.far!))
      rows.push('<p>현재 위치·속도의 순간 타원 근사 · 섭동에 따라 변동</p>')
    }
  }else rows.push('<p>태양은 기준점이므로 태양 상대 운동·광행 시간 제외</p>')
  group((sun?'태양계 질량 중심':'태양 중심')+' · J2000 적도')
  d.p.toArray().forEach((n,i)=>line('XYZ'[i],km(n)))
  group('자료와 한계')
  const {orbit,rotation:attitude,map}=confidence(id)
  rows.push('<p>공전·자세 적용 범위 1900~2100 UTC. 표본 차이는 예측 오차의 상한이 아닙니다.</p>',
    '<p>공전 · '+orbit+'</p><p>자세 · '+attitude+'</p><p>지도 · '+map+'</p>',
    '<a href="credits.html" target="_blank" rel="noopener">원본과 이용 조건 ↗</a>')
  panel.querySelector('div')!.innerHTML=rows.join('')
}

// Read only physical coordinates. Comparing never changes camera, scale or playback.
export function ratios(frame:Frame,a:SceneTarget,b:SceneTarget){
  const first=2*bodies[a].radius,second=2*bodies[b].radius
  const distance=frame.centers[a].distanceTo(frame.centers[b])
  return {first,second,distance,size:second/first,span:distance/first}
}

export function showComparison(frame:Frame){
  const panel=document.querySelector<HTMLDetailsElement>('#compare')!
  if(!panel.open||panel.parentElement!.hidden)return
  const [a,b]=panel.querySelectorAll('select')
  if(!a.options.length){
    for(const select of [a,b])for(const id of catalog)select.add(new Option(bodies[id].name,id))
    a.value='Earth'
    b.value='Moon'
  }
  const {first,second,distance,size,span}=ratios(frame,a.value as SceneTarget,b.value as SceneTarget)
  const km=(n:number)=>n.toLocaleString('ko-KR')+' km'
  const text=['기준 지름 '+km(first)+' (1배)',
    '비교 지름 '+km(second)+' ('+Number(size.toPrecision(5))+'배)',
    '중심 거리 약 '+km(Math.round(distance))+' (기준 지름 '+span.toLocaleString('ko-KR',{maximumSignificantDigits:5})+'배)',
  ].join('\n')
  const out=panel.querySelector('p')!
  if(out.textContent!==text)out.textContent=text
}
