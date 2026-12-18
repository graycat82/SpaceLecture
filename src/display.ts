import atlases from './atlases.json'
import models from './satelliteData.json'

// Equatorial/polar radii in km, sidereal orbital periods in days.
// The numeric shader ID is explicit so menu order cannot change materials.
function body(shader:number,name:string,radius:number,period:number,file:string,description:string,
  polar=radius,giant=false,ring=0,middle=radius){
  return {shader,name,radius,period,file,description,polar,giant,ring,middle}
}
const primary = {
  Earth:body(0,'지구',6378.1366,365.256,'4k_earth_daymap.webp','구름과 대기는 시각적 근사입니다.',6378.1366*.996647180302104),
  Moon:body(1,'달',1737.4,27.322,atlases.Moon.file,'Solar System Scope · 위상은 현재 관측 방향의 조명 비율입니다.'),
  Sun:body(2,'태양',695700,0,'2k_sun.jpg','광구 무늬와 코로나는 근사 표현입니다. 외부 관측만 가능합니다.'),
  Mercury:body(3,'수성',2439.7,87.969,'2k_mercury.jpg','두 번 공전하는 동안 세 번 자전합니다. 근일점 부근에서 태양이 잠시 역행합니다.'),
  Venus:body(4,'금성',6051.8,224.701,'2k_venus_surface.jpg','역행 자전합니다. 구름은 약 4일 주기로 모사하며 구름을 끄면 레이더 지도가 보입니다.'),
  Mars:body(5,'화성',3396.19,686.98,'2k_mars.jpg','극관은 지도 기준입니다. 먼지와 푸른 황혼은 근사 표현입니다.',3376.2),
  Jupiter:body(6,'목성',71492,4332.59,'2k_jupiter.jpg','대적점과 위도별 바람은 추정 표현입니다. 갈릴레이 위성 그림자는 근사 위치입니다.',66854,true),
  Saturn:body(7,'토성',60268,10759.22,'2k_saturn.jpg','고리의 간극과 투과율은 주요 띠를 기준으로 근사합니다.',54364,true,2.33),
  Uranus:body(8,'천왕성',25559,30688.5,'2k_uranus.jpg','기울어진 자전축을 중심으로 역행합니다. 가는 고리의 밝기는 강조했습니다.',24973,true,2.05),
  Neptune:body(9,'해왕성',24764,60182,'2k_neptune.jpg','관측에 가까운 옅은 청록색으로 보정했습니다. 희미한 고리의 밝기는 강조했습니다.',24341,true,2.6),
  Pluto:body(10,'명왕성',1188.3,90560,'PIA20658.jpg','왜행성 · 명왕성계 질량 중심에서 본체 위치를 근사합니다. 빗금은 미관측 영역, 색은 추정입니다.'),
}
// Targets natively supported by Astronomy Engine.
export type Target = keyof typeof primary
export type Satellite = keyof typeof models
export const satellites=Object.keys(models) as Satellite[]
function moon(id:Satellite,name:string,period:number,parent:Target){
  const {code,radii:[a,b,c]}=models[id]
  const spin=id==='Nereid'?'자전축과 기준 경도는 추정입니다.':'동주기 자전 모델입니다.'
  const {key,file,mask}=atlases[id]
  const credit=key.startsWith('PIA')?'NASA '+key:'JPL '+key
  const info=file?' '+credit+' · 색·정렬은 근사입니다.'+
    (mask?' 북쪽 자료 공백은 추정 무늬입니다.':''):' 전역 지도 미확보 · 표면 전체가 추정 무늬입니다.'
  return {...body(code,name,a,period,file,primary[parent].name+' 위성 · '+spin+info,c,false,0,b),parent}
}
export const bodies={...primary,
  Phobos:moon('Phobos','포보스',0.31891,'Mars'),
  Deimos:moon('Deimos','데이모스',1.2624,'Mars'),
  Io:moon('Io','이오',1.769,'Jupiter'),
  Europa:moon('Europa','유로파',3.551,'Jupiter'),
  Ganymede:moon('Ganymede','가니메데',7.155,'Jupiter'),
  Callisto:moon('Callisto','칼리스토',16.689,'Jupiter'),
  Mimas:moon('Mimas','미마스',0.9424,'Saturn'),
  Enceladus:moon('Enceladus','엔셀라두스',1.3702,'Saturn'),
  Tethys:moon('Tethys','테티스',1.888,'Saturn'),
  Dione:moon('Dione','디오네',2.737,'Saturn'),
  Rhea:moon('Rhea','레아',4.518,'Saturn'),
  Titan:moon('Titan','타이탄',15.945,'Saturn'),
  Iapetus:moon('Iapetus','이아페투스',79.32,'Saturn'),
  Miranda:moon('Miranda','미란다',1.4135,'Uranus'),
  Ariel:moon('Ariel','아리엘',2.52,'Uranus'),
  Umbriel:moon('Umbriel','움브리엘',4.144,'Uranus'),
  Titania:moon('Titania','티타니아',8.706,'Uranus'),
  Oberon:moon('Oberon','오베론',13.463,'Uranus'),
  Triton:moon('Triton','트리톤',5.877,'Neptune'),
  Nereid:moon('Nereid','네레이드',360.136,'Neptune'),
  Proteus:moon('Proteus','프로테우스',1.1223,'Neptune'),
}
export type SceneTarget=keyof typeof bodies
export const isSatellite=(id:SceneTarget):id is Satellite=>Object.hasOwn(models,id)
export const spinSign=(id:SceneTarget)=>isSatellite(id)?Math.sign(models[id].w[1]):id==='Venus'||id==='Uranus'?-1:1
export const parentOf=(id:SceneTarget)=>id==='Moon'?'Earth':isSatellite(id)?bodies[id].parent:'Sun'
const order:Target[]=['Sun','Mercury','Venus','Earth','Moon','Mars','Jupiter','Saturn','Uranus','Neptune','Pluto']
export const catalog=order.flatMap<SceneTarget>(id=>[id,...satellites.filter(m=>parentOf(m)===id)])
export const guides={compass:'동서남북',ticks:'방위·고도 눈금',horizonLine:'지평선',sunPath:'태양 경로',moonPath:'동반 천체 경로',bearings:'착륙 시 천체 방향'}
export const options = {
  names: '천체 이름', numbers: '관측 수치', orbit: '공전 궤도', axis: '자전축',
  equator: '적도', grid: '경위선', ecliptic: '황도면', coordinates:'천구 좌표',
  air:'대기', shadow:'구름 그림자', effects:'현상 연출', clouds:'구름', detail:'세부 음영',
  stars:'항성', vivid:'감상용 색 강조', galaxy:'은하수', ultra:'은하수 8K',
  figures:'별자리 선', constellations:'별자리 이름', ...guides,
}
export type Option = keyof typeof options
export type Settings = Record<Option, boolean>
export const keys = Object.keys(options) as Option[]
export const storageKey = 'spacelecture.display.v1'

// Only restore known switches. Hiding the entire interface is session-only.
export function settings(restore=true): Settings {
  const defaults: Settings = {
    compass:false,ticks:false,horizonLine:false,sunPath:false,moonPath:false,bearings:false,
    names: true, numbers: true, orbit: false, axis: false, equator: false,
    grid: false, ecliptic: false, stars: true, galaxy: false, figures: false,
    air: true, detail:true, clouds: true, shadow: true,
    constellations:false, coordinates:false, ultra:false, vivid:false, effects:false,
  }
  if(!restore)return defaults
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    for (const k of keys) if (typeof data?.[k] === 'boolean') defaults[k] = data[k]
  } catch { /* Storage may be disabled or corrupt. */ }
  return defaults
}

export function persist(values: Settings) {
  try { localStorage.setItem(storageKey, JSON.stringify(values)) }
  catch { /* Keep in-memory controls available in private browsing. */ }
}
