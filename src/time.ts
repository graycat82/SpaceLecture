export const START = Date.UTC(1900, 0, 1)
export const END = Date.UTC(2101, 0, 1)
type Zone = 'KST' | 'UTC'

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

// Measure from an anchor, avoiding incremental rounding at fractional frame rates.
export class SimulationClock {
  constructor(private epoch: number, private anchor: number, private rate = 1) {
    if (!Number.isFinite(epoch + anchor + rate) || epoch < START || epoch >= END)
      throw new RangeError('시각 범위를 확인하세요.')
  }

  at(now: number) {
    const ms = Math.round(this.epoch + (now - this.anchor) * this.rate)
    return Math.min(END - 1, Math.max(START, ms))
  }

  setRate(now: number, rate: number) {
    if (!Number.isFinite(rate)) throw new RangeError('잘못된 배속')
    this.epoch = this.at(now)
    this.anchor = now
    this.rate = rate
  }
}
