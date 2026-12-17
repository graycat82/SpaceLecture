// Budget the map and sky separately. deviceMemory is a coarse RAM hint, not VRAM.
export function budget(ratio:number,limit:number,memory?:number){
  const low=ratio<=.75||limit<4096||(memory!==undefined&&memory<=4)
  const map=Math.min(limit,low?2048:4096)
  return {low,map,sky:low?map:Math.min(limit,8192)}
}

// Only rendering cost is adaptive. Physics, the clock and the projection stay fixed.
export const modes=['auto','low','normal','high'] as const
type Quality=typeof modes[number]
const scales=[.6,.75,1,1.25,1.5]
export class Resolution {
  mode:Quality='auto'
  private level:number
  constructor(private readonly mobile=false){
    this.level=mobile?1:4
  }
  private elapsed=0
  private frames=0
  private fast=0
  set(value:string){
    if(!modes.includes(value as Quality))return
    this.mode=value as Quality
    this.level=this.mobile?1:4
    this.fast=this.frames=this.elapsed=0
  }
  sample(seconds:number,dpr:number){
    if(this.mode==='low')return .6
    if(this.mode==='normal')return 1
    const cap=Math.min(dpr,1.5)
    if(this.mode==='high')return cap
    // Hysteresis over whole windows avoids reacting to an isolated map decode.
    if(seconds>0){
      this.elapsed+=seconds
      this.frames++
      // At 60 Hz, adding 120 frame periods can fall a few ulps short of 2 s.
      if(this.elapsed>=2-1e-10){
        const fps=this.frames/this.elapsed
        this.fast=fps>56?this.fast+1:0
        if(fps<42){
          while(this.level>0&&scales[this.level-1]>=cap)this.level--
          this.level=Math.max(0,this.level-1)
        }else if(this.fast>=5){
          this.level=Math.min(this.mobile?2:4,this.level+1)
          this.fast=0
        }
        this.frames=this.elapsed=0
      }
    }
    return Math.min(cap,scales[this.level])
  }
}
