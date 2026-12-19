import { AstroTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { displayAltitude } from './apparent'
import { relativePosition, snapshot } from './ephemeris'
import { lessons } from './lesson'
import type { Frame } from './navigation'
import { directions, findEvent } from './observation'
import { searchPlaces, siteOf } from './places'
import { steps, utcTime, wallTime } from './time'

export const seoul=siteOf(searchPlaces('Earth','서울')[0])
export const day=steps.day
export const yellow='#ffda68', blue='#69bfff'

// The local date of the December solstice can differ from its UTC date.
export function solarPosition(frame:Frame){
  const sun=directions(frame,'Earth',seoul,'Moon').sun
  return {az:sun.azimuth,alt:displayAltitude('Earth',seoul,true,sun.altitude)}
}
export function seasonDay(id:'summer'|'winter'){
  const date=wallTime(lessons[id].ms,'KST').slice(0,10)
  const start=utcTime(date+'T00:00:00.000','KST')
  const next=(ms:number)=>findEvent(ms,1,'Earth',seoul,false,'upper')
  const sunrise=next(start)
  if(!sunrise.ms||!sunrise.rising)throw Error('서울 일출을 찾지 못했습니다.')
  const sunset=next(sunrise.ms)
  if(!sunset.ms||sunset.rising||sunset.ms>=start+day)throw Error('서울 일몰을 찾지 못했습니다.')
  const rise=sunrise.ms,set=sunset.ms
  // Sample only the visible arc. Live playback always uses the actual frame.
  const path=Array.from({length:97},(_,i)=>solarPosition(snapshot(Math.round(rise+(set-rise)*i/96))))
  return {id,start,rise,set,path,peak:Math.max(...path.map(p=>p.alt)),
    name:id==='summer'?'하지':'동지',color:id==='summer'?yellow:blue}
}
export type SeasonDay=ReturnType<typeof seasonDay>

// Rebuild the counters after a seek instead of accumulating elapsed frames.
export function totals(d:SeasonDay,ms=d.start+day){
  const elapsed=Math.max(0,Math.min(day,ms-d.start))
  const light=Math.max(0,Math.min(ms,d.set)-d.rise)
  return {light,dark:elapsed-light}
}
export function duration(ms:number){
  const m=Math.round(ms/steps.minute)
  return Math.floor(m/60)+'시간 '+m%60+'분'
}

// Keep the ecliptic normal and viewing direction fixed at both solstices.
export function orbitModel(){
  const position=(ms:number)=>relativePosition('Earth',new AstroTime(new Date(ms)))
  const summer=position(lessons.summer.ms),winter=position(lessons.winter.ms)
  const normal=new Vector3().crossVectors(summer,position(lessons.autumn.ms)).normalize()
  const eye=new Vector3().crossVectors(winter,normal).normalize()
  const path=Array.from({length:181},(_,i)=>position(lessons.spring.ms+365.256*day*i/180))
  return {summer,winter,normal,eye,path}
}

export function sequence(s:SeasonDay,w:SeasonDay){
  const orbit=(title:string,seconds:number,from:number,to:number,caption:string)=>
    ({kind:'orbit' as const,title,seconds,from,to,caption})
  const globe=(d:SeasonDay)=>({kind:'globe' as const,d,title:d.name+' · 서울의 하루',seconds:16,
    from:d.start,to:d.start+day,caption:d===s?'서울이 노란 길을 지나는 동안은 낮이에요. 여름에는 이 길이 더 길어요.':
      '겨울에는 서울이 파란 길을 더 오래 지나서 밤이 길어요.'})
  const sky=(d:SeasonDay)=>({kind:'sky' as const,d,title:d.name+' · 서울의 하늘',seconds:18,
    from:d.rise,to:d.set,caption:d===s?'지구가 동쪽으로 돌아서 해가 서쪽으로 움직이는 것처럼 보여요.':
      '겨울 해는 남동쪽에서 떠서 낮은 길을 따라 남서쪽으로 져요.'})
  const a=lessons.spring.ms,b=lessons.summer.ms,c=lessons.winter.ms
  return [
    {kind:'intro' as const,d:s,title:'대한민국 · 서울',seconds:6,from:b,to:b,caption:'왜 우리나라는 여름에 낮이 길고 겨울에 밤이 길까요?'},
    orbit('지구의 공전',9,a,b,'지구는 일 년에 한 바퀴씩 태양 주위를 돌아요. 지금은 봄에서 여름으로 가고 있어요.'),
    orbit('자전축의 기울기',9,b,b,'지구의 자전축은 공전면에 수직인 점선에서 약 23.5° 기울어져 있어요.'),
    orbit('여름의 햇빛',7,b,b,'여름에는 우리나라가 있는 북반구가 태양 쪽으로 기울어요.'),
    globe(s),sky(s),
    orbit('약 6개월의 공전',14,b,c,'지구가 태양 반대편으로 가도 자전축은 거의 같은 방향을 가리켜요.'),
    orbit('겨울의 햇빛',8,c,c,'겨울에는 북반구가 태양 반대쪽으로 기울어요. 남반구는 여름이에요.'),
    globe(w),sky(w),
    {kind:'compare' as const,d:w,title:'두 계절의 하늘',seconds:11,from:c,to:c,caption:'여름 해는 더 높이 올라가고, 지평선 위에 더 오래 머물러요.'},
    {kind:'result' as const,d:s,title:'낮과 밤의 길이',seconds:12,from:b,to:b,caption:'지구가 기울어진 채 공전해서 낮의 길이가 달라져요. 태양과의 거리 때문이 아니에요.'},
  ]
}
export type Cue=ReturnType<typeof sequence>[number]
