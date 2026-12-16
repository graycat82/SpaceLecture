export const START = Date.UTC(1900, 0, 1)
export const END = Date.UTC(2101, 0, 1)
export type Zone = 'KST' | 'UTC'
export const steps = {year:0,month:0,day:86400000,hour:3600000,minute:60000,second:1000}

// Calendar months are independent of the continuous mean-month playback rate.
export function shift(ms: number, zone: Zone, field: keyof typeof steps, amount: number) {
  let next=ms+steps[field]*amount
  if(field==='year'||field==='month') {
    const date=new Date(ms+offset(zone))
    const day=date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth()+(field==='year'?12:1)*amount)
    const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0))
    date.setUTCDate(Math.min(day,end.getUTCDate()))
    next=date.getTime()-offset(zone)
  }
  return Math.min(END-1,Math.max(START,next))
}

function offset(zone: Zone) {
  return zone === 'KST' ? 9 * 3600000 : 0
}

// Fixed display offset. Never parse wall time in the host's time zone.
export function wallTime(ms: number, zone: Zone) {
  return new Date(ms + offset(zone)).toISOString().slice(0, -1)
}

export function utcTime(wall: string, zone: Zone) {
  const ms = Date.parse(wall + 'Z') - offset(zone)
  if (!Number.isFinite(ms) || wallTime(ms, zone) !== wall || ms < START || ms >= END)
    throw new RangeError('지원하지 않는 날짜입니다.')
  return ms
}

export type Rule={kind:'stop';at:number}|{kind:'loop';start:number;end:number}
export function accepts(rule:Rule,ms:number,rate:number){
  const valid=(t:number)=>Number.isInteger(t)&&t>=START&&t<END
  if(rule.kind==='stop')return valid(rule.at)&&(rule.at-ms)*rate>=0
  return rule.kind==='loop'&&valid(rule.start)&&valid(rule.end)&&rule.start<rule.end&&ms>=rule.start&&ms<=rule.end
}

// Measure from an anchor, avoiding incremental rounding at fractional frame rates.
export class SimulationClock {
  constructor(private epoch: number, private anchor: number, private rate = 1, readonly rule?:Rule) {
    if (!Number.isFinite(epoch + anchor + rate) || epoch < START || epoch >= END)
      throw new RangeError('시각 범위를 확인하세요.')
  }

  at(now: number) {
    const ms = Math.round(this.epoch + Math.max(0, now - this.anchor) * this.rate)
    const r=this.rule
    if(r?.kind==='stop' && (ms-r.at)*this.rate>=0 && this.rate!==0)return r.at
    // Keep the overshoot, even after several complete cycles in either direction.
    if(r?.kind==='loop' && this.rate!==0 && (this.rate>0?ms>=r.end:ms<=r.start)){
      const width=r.end-r.start
      return this.rate>0?r.start+(ms-r.start)%width:r.end-(r.end-ms)%width
    }
    return Math.min(END - 1, Math.max(START, ms))
  }

  setRate(now: number, rate: number) {
    if (!Number.isFinite(rate)) throw new RangeError('잘못된 배속')
    this.epoch = this.at(now)
    this.anchor = now
    this.rate = rate
  }
}
