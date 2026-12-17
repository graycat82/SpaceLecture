import { displayAltitude } from './apparent'
import type { SceneTarget } from './display'
import { snapshot } from './ephemeris'
import type { Frame } from './navigation'
import { directions,horizonDip,horizonMargin,rad,type World,type Horizon } from './observation'
import type { Site } from './observer'
import { START,END } from './time'

export type Passage={start:number;contact:number;end:number;limited:boolean}
export type Framing='wide'|'zoom'|'auto'

function target(frame:Frame,world:World,site:Site,id:SceneTarget){
  const view=directions(frame,world,site,id)
  return id==='Sun'?view.sun:view.other
}

// The orbit grid has 190 days of padding. Leave room beyond a 180-day search.
export function interval(contact:number,world:World,site:Site,id:SceneTarget,basis:Horizon):Passage{
  const disc=target(snapshot(contact),world,site,id)
  const margin=(ms:number)=>horizonMargin(world,site,target(snapshot(ms),world,site,id),basis)
  const a=Math.max(START,contact-30000),b=Math.min(END-1,contact+30000)
  const slope=Math.abs(margin(b)-margin(a))/(b-a)
  const earth=world==='Earth'
  const cap=earth?900000:172800000
  const wing=Math.round(Math.min(cap,Math.max(earth?300000:15000,4*disc.radius/Math.max(slope,1e-15))))
  const start=Math.max(START,contact-wing),end=Math.min(END-1,contact+wing)
  return {start,contact,end,limited:start!==contact-wing||end!==contact+wing}
}

// Track the midpoint between the displayed centre and the geometric skyline.
// Widen even the telescope to accommodate large nearby discs on narrow screens.
export function composition(frame:Frame,world:World,site:Site,id:SceneTarget,air:boolean,mode:Framing,aspect:number){
  const disc=target(frame,world,site,id)
  const altitude=displayAltitude(world,site,air,disc.altitude)
  const horizon=-horizonDip(world,site,disc.azimuth)
  const room=(Math.abs(altitude-horizon)+2.5*disc.radius/Math.min(1,aspect))/rad
  const base=mode==='wide'?38:mode==='zoom'?3:Math.max(1.5,9*disc.radius/rad)
  return {azimuth:disc.azimuth,pitch:(altitude+horizon)/2,fov:Math.min(100,Math.max(base,room))}
}

// Sample absolute offsets and always land exactly on the contact and end frames.
export class PassagePlayer {
  elapsed=0
  paused=false
  repeat=false
  constructor(readonly range:Passage){}
  get ms(){
    const {start,contact,end}=this.range
    const x=(this.elapsed-8000)/8000
    return contact+Math.round((x<0?contact-start:end-contact)*x*(.2+.8*x*x))
  }
  advance(delta:number){
    if(this.paused)return
    if(this.elapsed===16000){
      if(this.repeat)this.elapsed=0
      else this.paused=true
      return
    }
    this.elapsed=Math.min(this.elapsed<8000?8000:16000,this.elapsed+delta)
  }
}
