import { bodies } from './display'
import { snapshot } from './ephemeris'
import { search,type Query,type Result } from './events'
import { companion,directions,findEvent,rad } from './observation'
import { END,START,steps,wallTime,type Zone } from './time'

const day=steps.day
export function midnight(date:string,zone:Zone){
  const ms=Date.parse(date+'T00:00:00'+(zone==='UTC'?'Z':'+09:00'))
  if(!Number.isFinite(ms)||ms>=END||ms+day<=START||wallTime(ms,zone).slice(0,10)!==date)
    throw RangeError('1900~2100 UTC 범위의 날짜를 선택하세요.')
  return ms
}

// Civil dates own [midnight, next midnight). Include the preceding millisecond
// for sign changes but never read outside the supported ephemeris.
export function calendar(q:Query,progress:(n:number)=>void=()=>{}):Result{
  const start=Math.max(q.ms,START),end=Math.min(q.ms+q.days*day,END)
  const result:Result={entries:[],notes:[],samples:0}
  if(q.kind!=='rise'){
    const from=Math.max(START,start-1)
    Object.assign(result,search({...q,calendar:true,sign:1,ms:from,days:(end-1-from)/day},progress))
    result.entries=result.entries.filter(e=>e.ms>=start&&e.ms<end)
  }else{
    const selected=q.watch??companion(q.world)
    const targets=selected?['Sun',selected] as const:['Sun'] as const
    for(let i=0;i<q.days;i++){
      const left=Math.max(START,q.ms+i*day-1),right=Math.min(end-1,q.ms+(i+1)*day-1)
      if(left>=right)break
      for(const id of targets){
        let cursor=left
        while(cursor<right){
          const event=findEvent(cursor,1,q.world,q.site,id!=='Sun',q.horizon,selected,right,0)
          if(event.ms===undefined)break
          cursor=event.ms
          const view=directions(snapshot(cursor),q.world,q.site,selected)
          const azimuth=(id==='Sun'?view.sun:view.other).azimuth/rad
          result.entries.push({ms:cursor,id,label:event.message,azimuth})
        }
      }
      progress((i+1)/q.days)
    }
    result.entries.sort((a,b)=>a.ms-b.ms)
    if(!selected)result.notes.push(bodies[q.world].name+' · 동반 천체 자료 없음')
    if(!result.entries.length)result.notes.push('기간 내 출몰 없음')
  }
  if(start!==q.ms||end!==q.ms+q.days*day)result.notes.push('1900~2100 UTC 범위만 표시')
  return result
}
