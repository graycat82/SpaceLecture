import { AstroTime } from 'astronomy-engine'
import { Vector3 } from 'three'
import { bodies, isSatellite, type SceneTarget } from './display'
import { relativePosition } from './ephemeris'
import { orbits } from './orbits'

type Target = Exclude<SceneTarget,'Sun'>
type Sample = {ms:number; point:Vector3}

// Keep one parent-relative arc, sampled on a stable time grid. The half-step
// drift of the window is < 3 days even for Nereid (190 days of block padding).
export class OrbitPath {
  private target?:Target
  private epoch=0
  private cache=new Map<number,Sample>()

  samples(id:Target,ms:number,parent:Vector3,focalPixels:number){
    const step=bodies[id].period*86400000/64
    if(this.target!==id || Math.abs(ms-this.epoch)>step/2){
      this.target=id
      this.epoch=Math.round(ms/step)*step
      this.cache.clear()
    }
    const at=(index:number)=>{
      let sample=this.cache.get(index)
      if(!sample){
        // The display arc can extend past the UI date limits. Use only the
        // padded JPL grid for satellites and the analytic model for primaries.
        const time=Math.round(this.epoch+index*step)
        const t=new AstroTime(new Date(time))
        const point=isSatellite(id)?orbits.position(id,t.tt):relativePosition(id,t)
        sample={ms:time,point}
        this.cache.set(index,sample)
      }
      return sample
    }

    // Bound the angular chord error by its sagitta and closest approach to
    // the eye. Reevaluate on zoom or movement without resampling the orbit.
    const result=[at(-32)]
    const chord=new Vector3(),eye=new Vector3(),mid=new Vector3()
    function append(i:number,j:number,depth:number){
      const a=at(i).point, b=at(j).point, k=(i+j)/2
      chord.subVectors(b,a)
      eye.copy(parent).add(a)
      const t=Math.min(1,Math.max(0,-eye.dot(chord)/(chord.lengthSq()||1)))
      const distance=eye.addScaledVector(chord,t).length()
      const error=mid.lerpVectors(a,b,.5).distanceTo(at(k).point)
      if(depth<16 && error*focalPixels>distance*.25){
        append(i,k,depth+1)
        append(k,j,depth+1)
      }else result.push(at(j))
    }
    for(let i=-32;i<32;i++)append(i,i+1,0)
    return result
  }
}
