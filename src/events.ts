import { interval,type Passage } from './passage'
import { apparentCenter } from './apparent'
import { bodies, type SceneTarget } from './display'
import { snapshot } from './ephemeris'
import { marsTransit, companion, directions, findEvent, horizonMargin, type Horizon, type World } from './observation'
import type { Site } from './observer'
import { START, END } from './time'

export type Kind='rise'|'solar'|'lunar'|'Mercury'|'Venus'|'shadow'|'mutual'
export type Query={ms:number;world:World;site:Site;watch?:SceneTarget;second?:SceneTarget;
  horizon:Horizon;kind:Kind;sign:1|-1;days:number;preview?:boolean;single?:boolean;transit?:boolean;calendar?:boolean}
export type Entry={ms:number;id:SceneTarget;label:string;passage?:Passage;visible?:boolean;azimuth?:number}
export type Result={entries:Entry[];notes:string[];samples:number}
const day=86400000

// Mutual occultations use the observer's sky. Shadow contacts use the receiver's
// centre, with local visibility determined separately at each contact.
export function geometry(q:Query,ms:number){
  const {world,site,kind,second}=q
  const f=snapshot(ms),selected=q.watch??companion(world)
  const view=directions(f,world,site,selected)
  const id=kind==='lunar'?'Moon':kind==='mutual'||kind==='shadow'?selected:'Sun'
  const target=id==='Sun'?view.sun:view.other
  const visible=horizonMargin(world,site,target,q.horizon)>=0
  let a=target.vector,ra=target.radius
  let b=view.other.vector,rb=view.other.radius
  if(kind==='shadow'||kind==='lunar'){
    const blocker=kind==='lunar'?'Earth':second!
    const origin=f.centers[id]
    a=apparentCenter(f,id,'Sun').clone().sub(origin)
    b=apparentCenter(f,id,blocker).clone().sub(origin)
    ra=Math.asin(bodies.Sun.radius/a.length())
    rb=Math.asin(bodies[blocker].radius/b.length())
    // External limb of the umbra at the Moon, without atmospheric enlargement.
    if(kind==='lunar'){
      rb-=ra
      ra=Math.asin(bodies.Moon.radius/b.length())
    }
  }else if(kind!=='solar'){
    const other=view.horizontal(kind==='mutual'?second!:kind==='Venus'?'Venus':'Mercury')
    b=other.vector
    rb=other.radius
  }
  const separation=a.angleTo(b)
  const behind=kind!=='mutual'&&kind!=='lunar'&&b.length()>=a.length()
  const gap=behind?Math.PI:separation-ra-rb
  return {gap,separation,ra,rb,id,visible,relative:a.clone().normalize().sub(b.clone().normalize())}
}

function rises(q:Query,progress:(n:number)=>void){
  const result:Result={entries:[],notes:[],samples:0}
  const selected=q.watch??companion(q.world)
  const ids=q.single?[q.watch??'Sun']:['Sun',selected] as SceneTarget[]
  for(const id of ids){
    if(!id){result.notes.push(q.world==='Pluto'?'명왕성 위성 자료 미지원':'위성 없음');break}
    let t=q.ms
    for(let i=0;i<(q.single?1:2);i++){
      const e=findEvent(t,q.sign,q.world,q.site,id!=='Sun',q.horizon,selected,Math.min(END-1,q.ms+189*day))
      if(e.ms===undefined){result.notes.push(bodies[id].name+' · '+e.message);break}
      t=e.ms
      const entry:Entry={ms:t,id,label:e.message}
      if(q.preview)entry.passage=interval(t,q.world,q.site,id,q.horizon)
      result.entries.push(entry)
      progress(result.entries.length/(ids.length*(q.single?1:2)))
    }
  }
  result.entries.sort((a,b)=>a.ms-b.ms)
  return result
}

export function search(q:Query,progress:(n:number)=>void=()=>{}):Result{
  if(q.transit&&q.world==='Mars'&&(q.watch==='Phobos'||q.watch==='Deimos')){
    const ms=marsTransit(q.ms,q.site,q.watch)
    return {entries:ms===undefined?[]:[{ms,id:'Sun',label:'태양면 통과 시작'}],notes:ms===undefined?['3일 내 보이는 통과 없음']:[],samples:0}
  }
  if(q.kind==='rise')return rises(q,progress)
  const result:Result={entries:[],notes:[],samples:0}
  const end=Math.min(END-1,Math.max(START,q.ms+q.sign*q.days*day))
  const lo=Math.min(q.ms,end),hi=Math.max(q.ms,end)
  const selected=q.watch??companion(q.world)
  const name=q.kind==='solar'?(q.world==='Earth'?'일식':bodies[selected].name+' 태양 가림'):
    q.kind==='lunar'?'월식':q.kind==='shadow'?bodies[selected].name+' 그림자':
    q.kind==='mutual'?'상호 엄폐':bodies[q.kind].name+' 태양면 통과'
  const sample=(t:number)=>{
    result.samples++
    return {t,...geometry(q,t)}
  }
  type Point=ReturnType<typeof sample>
  // Bracket contacts in chronological order even when requesting the previous event.
  function root(a:Point,b:Point){
    while(b.t-a.t>1){
      const m=sample(Math.floor((a.t+b.t)/2))
      if((m.gap<=0)===(a.gap<=0))a=m
      else b=m
    }
    return a.gap<=0?a:b
  }
  function minimum(left:number,right:number){
    while(right-left>50){
      const step=Math.floor((right-left)/3)
      if(sample(left+step).separation<sample(right-step).separation)right-=step
      else left+=step
    }
    return sample(Math.round((left+right)/2))
  }
  let inside:Point|undefined,best:Point|undefined
  function add(p:Point,label:string){
    result.entries.push({ms:p.t,id:p.id,label:name+' · '+label,visible:p.visible})
  }
  function finish(exit?:Point){
    if(!best)return
    const start=inside?.t??lo,stop=exit?.t??hi
    if(inside)add(inside,q.kind==='shadow'?'진입':'접촉')
    else result.notes.push('시작 접촉은 검색 구간 밖')
    const peak=minimum(start,stop)
    if(peak.t>start+50&&peak.t<stop-50){
      const total=peak.separation<=Math.abs(peak.ra-peak.rb)
      const type=q.kind==='solar'||q.kind==='lunar'?total?(peak.rb>=peak.ra?'개기':'금환'):'부분':''
      add(peak,type?'최대 '+type:'최대')
    }else result.notes.push('최대는 검색 경계 또는 구간 밖')
    if(exit)add(exit,q.kind==='shadow'?'이탈':'종료')
    else result.notes.push('종료 접촉은 검색 구간 밖')
    inside=best=undefined
  }
  // Limit the coarse step by the shorter orbital period. Refine near contacts
  // using measured relative angular speed, including local diurnal parallax.
  const period=Math.min(...[selected,q.second].map(id=>id?bodies[id].period:Infinity))
  const cap=Math.min(1800000,Math.floor(period*day/48))
  let a=sample(lo),prior:Point|undefined
  if(a.gap<=0)best=a
  let reported=0
  // Carry the bracket and open occultation across calendar days. Never insert
  // a synthetic contact or restart the minimum search at civil midnight.
  function scan(until:number){
    while(a.t<until){
      const speed=prior?a.relative.distanceTo(prior.relative)/(a.t-prior.t):1e-6
      const step=Math.max(500,Math.min(cap,Math.floor((Math.abs(a.gap)+.1*(a.ra+a.rb))*.55/Math.max(speed,1e-10))))
      const b=sample(Math.min(hi,a.t+step))
      if(a.gap>0&&b.gap<=0){inside=root(a,b);best=b}
      else if(a.gap<=0&&b.gap>0)finish(root(a,b))
      else if(prior&&prior.gap>0&&b.gap>0&&a.gap>0&&a.gap<prior.gap&&a.gap<=b.gap&&a.gap<.02){
        // A grazing pair may lie entirely between two positive samples.
        const m=minimum(prior.t,b.t)
        if(m.gap<0){inside=root(prior,m);best=m;finish(root(m,b))}
      }
      prior=a
      a=b
      const fraction=(a.t-lo)/(hi-lo)
      if(fraction-reported>.02){progress(fraction);reported=fraction}
    }
  }
  if(q.calendar){
    for(let t=lo;t<hi;t+=day)scan(Math.min(t+day,hi))
  }else scan(hi)
  if(best)finish()
  if(!result.entries.length)result.notes.push('검색 구간 내 사건 없음')
  if(Math.abs(end-q.ms)<q.days*day)result.notes.push('자료 범위 경계에서 검색 종료')
  if(q.sign<0)result.entries.reverse()
  return result
}
