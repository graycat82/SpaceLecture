import { resource } from './resource'
import { AstroTime } from 'astronomy-engine'
import { Matrix3, Vector3 } from 'three'
import { satellites, type Satellite } from './display'
import models from './satelliteData.json'

// Same grid as scripts/satellite_data.py. Overlap covers the longest
// event search (180 days) and half of Nereid's orbit on either side.
const first=-36526, span=1024, padding=190
export const blockIndex=(tt:number)=>Math.max(0,Math.min(71,Math.floor((tt-first)/span)))
const indexAt=(ms:number)=>blockIndex(new AstroTime(new Date(ms)).tt)
const offsets={} as Record<Satellite,number>
let length=0
for(const id of satellites){
  offsets[id]=length
  length+=3*((span+2*padding)*models[id].rate+1)
}

export class OrbitStore {
  private block?:{index:number;data:Float32Array}
  private failed?:{index:number;retryAt:number; result:Promise<void>}
  private request?:ReturnType<OrbitStore['download']>
  private ahead?:ReturnType<OrbitStore['download']>
  private retry=0
  readonly stats={hits:0,promotions:0,discarded:0,requests:0,waitMs:0,networkMs:0}
  get resident(){return {index:this.block?.index,next:this.ahead?.index,
    bytes:(this.block?.data.byteLength??0)+(this.ahead?.data?.byteLength??0),...this.stats}}
  private download(index:number){
    const controller=new AbortController()
    const start=performance.now()
    this.stats.requests++
    const job={index,controller,data:undefined as Float32Array|undefined,result:Promise.resolve()}
    job.result=resource('orbits/'+index+'.bin',controller.signal).then(async response=>{
      if(!response.ok)throw Error('위성 궤도 자료 로드 실패')
      const bytes=await response.arrayBuffer()
      controller.signal.throwIfAborted()
      if(bytes.byteLength!==length*4)throw Error('위성 자료 길이 오류')
      job.data=new Float32Array(bytes)
      this.stats.networkMs+=performance.now()-start
    })
    return job
  }
  private discard(){
    if(!this.ahead)return
    this.stats.discarded++
    this.ahead.controller.abort()
    this.ahead=undefined
  }
  // One adjacent block at most, within four real seconds of a TT boundary.
  anticipate(ms:number,rate:number){
    const index=this.block?.index
    const sign=Math.sign(rate)
    if(index===undefined||!sign||this.request||index+sign<0||index+sign>71)return this.discard()
    const boundary=first+span*(index+(sign>0?1:0))
    const seconds=(boundary-new AstroTime(new Date(ms)).tt)*86400/rate
    if(seconds<0||seconds>4)return this.discard()
    if(this.ahead?.index===index+sign||performance.now()<this.retry)return
    this.discard()
    const job=this.ahead=this.download(index+sign)
    job.result.catch(()=>{
      if(this.ahead!==job)return
      this.ahead=undefined
      this.retry=performance.now()+5000
    })
  }
  constructor(private read?:(i:number)=>Float32Array){}
  private install(index:number,data:Float32Array){
    if(data.length!==length)throw Error('위성 자료 길이 오류')
    this.block={index,data}
  }
  // Keep the live block available for rollback until the destination maps are ready.
  // Explicit scene retries are allowed immediately, unlike the automatic draw loop.
  checkpoint(){
    this.discard()
    const previous=this.block
    this.failed=undefined
    return ()=>{
      this.request?.controller.abort()
      this.request=undefined
      this.block=previous
    }
  }
  // Never commit an obsolete response, even if abort arrives during decoding.
  prepare(ms:number){
    const index=indexAt(ms)
    if(this.request?.index===index)return this.request.result
    this.request?.controller.abort()
    this.request=undefined
    if(this.block?.index===index)return
    if(this.failed?.index===index && performance.now()<this.failed.retryAt)return this.failed.result
    const job=this.ahead?.index===index?this.ahead:undefined
    if(job)this.ahead=undefined
    else this.discard()
    if(job?.data){
      this.stats.hits++
      this.install(index,job.data)
      return
    }
    if(job)this.stats.promotions++
    const pending=job??this.download(index)
    const {controller}=pending
    const start=performance.now()
    const result=pending.result.then(()=>{
        if(!controller.signal.aborted)this.install(index,pending.data!)
      }).catch(error=>{
        if(controller.signal.aborted)return
        this.failed={index,retryAt:performance.now()+5000,result}
        throw error
      })
      .finally(()=>{this.stats.waitMs+=performance.now()-start; if(this.request?.controller===controller)this.request=undefined})
    this.request={...pending,result}
    return result
  }
  position(id:Satellite,tt:number){
    const index=blockIndex(tt)
    if(this.read && this.block?.index!==index)this.install(index,this.read(index))
    if(!this.block)throw Error('위성 자료 대기 중')
    const start=first+span*this.block.index-padding
    const rate=models[id].rate
    const sample=(tt-start)*rate
    const k=Math.floor(sample), t=sample-k
    if(k<6 || k+7>(span+2*padding)*rate)throw Error('위성 자료 범위 밖')
    const offset=offsets[id]+3*k
    const a=interpolate(this.block.data,offset,t)
    if(!t)return a
    return a.lerp(interpolate(this.block.data,offset+3,t-1),t*t*(3-2*t))
  }
}

// Barycentric form of a degree-12 Lagrange polynomial about each knot.
// Blending adjacent windows with zero endpoint slopes preserves C1 continuity.
const weights=[1,-12,66,-220,495,-792,924,-792,495,-220,66,-12,1]
function interpolate(data:Float32Array,index:number,t:number){
  if(t===0)return new Vector3().fromArray(data,index)
  let x=0,y=0,z=0,sum=0
  for(let i=-6;i<=6;i++){
    const f=weights[i+6]/(t-i), j=index+3*i
    x+=data[j]*f
    y+=data[j+1]*f
    z+=data[j+2]*f
    sum+=f
  }
  return new Vector3(x/sum,y/sum,z/sum)
}

export const orbits=new OrbitStore(import.meta.env.SSR ?
  (index)=>{const data=process.getBuiltinModule('fs').readFileSync('public/orbits/'+index+'.bin')
    return new Float32Array(data.buffer,data.byteOffset,data.byteLength/4)} : undefined)

// NAIF text PCK: centuries for pole and periodic arguments, days for W.
const rad=Math.PI/180
const polynomial=([a,b,c]:number[],t:number)=>a+t*(b+c*t)
export function satelliteRotation(id:Satellite,tt:number){
  const model=models[id], T=tt/36525
  let ra=polynomial(model.ra,T), dec=polynomial(model.dec,T), spin=polynomial(model.w,tt)
  for(const [a,b,c,phase,speed,acc=0] of model.terms){
    const angle=(phase+T*(speed+T*acc))*rad
    ra+=a*Math.sin(angle)
    dec+=b*Math.cos(angle)
    spin+=c*Math.sin(angle)
  }
  ra*=rad
  dec*=rad
  const pole=new Vector3(Math.cos(ra)*Math.cos(dec),Math.sin(ra)*Math.cos(dec),Math.sin(dec))
  const prime=new Vector3(-Math.sin(ra),Math.cos(ra),0).applyAxisAngle(pole,spin*rad)
  const east=pole.clone().cross(prime)
  return new Matrix3().set(prime.x,east.x,pole.x,prime.y,east.y,pole.y,prime.z,east.z,pole.z)
}
