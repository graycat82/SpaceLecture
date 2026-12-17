import { bodies,isSatellite,type SceneTarget } from './display'
import atlases from './atlases.json'
import type { Lesson } from './lesson'
import { wallTime } from './time'

// Phase 12, parent-relative interpolation residuals. These are not sky errors.
const grids={
  Phobos:['MAR099',.000702],Deimos:['MAR099',.001002],
  Io:['JUP365',.015597],Europa:['JUP365',.029729],Ganymede:['JUP365',.081276],Callisto:['JUP365',.204439],
  Mimas:['SAT441',.009035],Enceladus:['SAT441',.008716],Tethys:['SAT441',.011278],Dione:['SAT441',.012951],
  Rhea:['SAT441',.017772],Titan:['SAT441',.051883],Iapetus:['SAT441',.496938],
  Miranda:['URA182',.004616],Ariel:['URA182',.008476],Umbriel:['URA182',.011895],
  Titania:['URA182',.017899],Oberon:['URA182',.030679],
  Triton:['NEP098',.017668],Nereid:['NEP105/098',.238114],Proteus:['NEP098',.004313],
}
// Phase 5, five heliocentric distance samples per body.
const residual={Mercury:2667,Venus:899,Earth:2066,Mars:3077,Jupiter:15504,Saturn:33457,Uranus:70015,Neptune:154675,Pluto:142674}
export function confidence(id:SceneTarget){
  const ae='Astronomy Engine 2.1.19'
  const orbit=isSatellite(id)?'JPL '+grids[id][0]+' · 모행성 상대 보간 16점 최대 '+grids[id][1]+' km':
    ae+(id==='Sun'?' · 질량 중심 기준, 개별 오차 미검증':id==='Moon'?' · 지구 상대 4점 최대 11.32 km':
    ' · DE440s 태양 거리 5점 최대 약 '+residual[id]+' km'+
    (['Jupiter','Saturn','Uranus','Neptune','Pluto'].includes(id)?' (계 질량 중심)':'')+
    (id==='Pluto'?' · 본체 −2126 km 보정, PLU060 대비 15점 최대 56.76 km':''))
  const rotation=id==='Nereid'?'K2 11.594시간 · 축·경도 추정, 미검증':
    isSatellite(id)||id==='Moon'?(id==='Moon'?ae+' 칭동':'NAIF 자전 모델')+
    ' · PCK00011 구현 대조 (달 포함 21개 전체) 본초자오선 ≤0.00000121°, 극 ≤0.00000086°':
    ae+(id==='Earth'?' · 세차·장동, UTC≈UT1 · Skyfield ITRS 극/본초자오선 최대 약 0.000012°/0.000011°':
      id==='Sun'?' · IAU 근사, 개별 자세 오차 미검증':' · IAU 근사, PCK11 극과 본초자오선 5점 차이 각각 0.000002° 미만')
  const atlas=isSatellite(id)?atlases[id]:undefined
  const map=id==='Pluto'?'NASA PIA20658 · 추정 색, 남쪽 공백 빗금':
    !atlas?'Solar System Scope · '+bodies[id].file+' · 조명 근사':
    !atlas.file?'SpaceLecture · 전역 지도 없음, 전체 추정 무늬':
    (atlas.key.startsWith('PIA')?'NASA ':'JPL ')+atlas.key+' · 색·정렬 근사'+(atlas.mask?' · 북쪽 공백 추정 무늬':'')
  return {orbit,rotation,map:map+' · 고정 자료, 연대별 변화 제외, 위치 오차 미검증'}
}

export const forecast=(ms:number)=>ms>=Date.UTC(2050,0,1)?'2050년부터 ΔT 예측에 따라 달 방향이 1′ 이상 달라질 수 있습니다.':''
export const contacts='원반 접촉은 지형을 제외한 추정값입니다.'
export const umbra='월식은 본영만 계산하며 대기 확장을 제외합니다.'
export const fixedStars='고정 항성 · 고유운동·시차·광행차 미반영'

// Derive notes on restore so existing v1 scenes need no new fields.
export function conditions(s:Lesson){
  const {anchor,site}=s.pose
  const place=site?[site.lat,site.lon].map(a=>(a*180/Math.PI).toFixed(3)+'°').join(', ')+' '+(site.height*1000).toFixed(1)+' m':'우주'
  const criterion=s.clock.horizon??(s.clock.upper?'upper':'center')
  const horizon={upper:'상단',center:'수학적 지평선',disc:'중심',lower:'하단'}[criterion]
  return [wallTime(s.ms,s.clock.zone).slice(0,19).replace('T',' '),s.clock.zone,bodies[anchor].name,place,
    site?'관측 '+bodies[s.clock.watch].name:'선택 '+bodies[s.pose.selected].name,site?horizon:'',forecast(s.ms),contacts,
    anchor==='Earth'||anchor==='Moon'?umbra:'',s.display.stars||s.display.constellations?fixedStars:''].filter(Boolean).join(' · ')
}
