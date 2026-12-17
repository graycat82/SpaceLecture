import { conditions,confidence } from './confidence'
import { bodies } from './display'
import type { Lesson } from './lesson'
import { rad } from './observation'
import { wallTime } from './time'
import credits from '../credits.html?raw'
import license from '../public/d3-celestial-LICENSE.txt?raw'

// Retain the viewport aspect ratio. Do not stretch a narrow view to 16:9.
export function exportRatio(w:number,h:number,limit:number,high:boolean,dpr:number){
  const requested=high?Math.min(3840/w,2160/h):Math.min(dpr,1.5)
  return Math.min(requested,limit/w,limit/h)
}

// PNG iTXt stores the complete, offline-readable credits without covering the sky.
function attribution(s:Lesson){
  const doc=new DOMParser().parseFromString(credits,'text/html')
  for(const a of doc.links)a.append(' ('+a.getAttribute('href')+')')
  const text=Array.from(doc.querySelectorAll('p'),p=>p.textContent).join('\n')
  const data=new TextEncoder().encode('iTXtCopyright\0\0\0\0\0'+conditions(s)+'\nUTC '+new Date(s.ms).toISOString()+
    '\n공전·자세 적용 1900~2100 UTC · 검증 표본 차이는 예측 오차 상한이 아닙니다.\n'+
    [s.pose.anchor,s.pose.selected,s.clock.watch].filter((id,i,list)=>list.indexOf(id)===i)
      .map(id=>bodies[id].name+' · '+Object.values(confidence(id)).join(' · ')).join('\n')+'\n'+text+'\n'+license)
  const chunk=new Uint8Array(data.length+8)
  chunk.set(data,4)
  const view=new DataView(chunk.buffer)
  view.setUint32(0,data.length-4)
  let crc=-1
  for(const byte of data){
    crc^=byte
    for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)
  }
  view.setUint32(chunk.length-4,~crc)
  return chunk
}

export async function download(image:HTMLCanvasElement,s:Lesson,details:boolean){
  const {width:w,height:h}=image
  const ctx=image.getContext('2d')!
  const size=Math.max(10,Math.min(w/80,h/40))
  const line=(text:string,y:number,scale=1)=>{
    ctx.font='500 '+size*scale+'px system-ui'
    ctx.fillStyle='white'
    ctx.fillText(text,size,y,w-2*size)
  }
  const time=wallTime(s.ms,s.clock.zone).replace('T',' ')+' '+s.clock.zone
  const {anchor,selected,site,yaw,pitch}=s.pose
  const angle=(n:number)=>(n/rad).toFixed(3)+'°'
  const location=site?bodies[anchor].name+' · 위도 '+angle(site.lat)+'  경도 '+angle(site.lon)+
    '  고도 '+(site.height*1000).toFixed(1)+' m  방위 '+angle((yaw%(2*Math.PI)+2*Math.PI)%(2*Math.PI))+'  고도각 '+angle(pitch)
    :bodies[anchor].name+' 중심 거리 '+Math.hypot(...s.pose.offset).toFixed(1)+' km'
  const bar=size*(details?6.5:2)
  const shade=ctx.createLinearGradient(0,h-bar,0,h)
  shade.addColorStop(0,'#01060d00')
  shade.addColorStop(1,'#01060de6')
  ctx.fillStyle=shade
  ctx.fillRect(0,h-bar,w,bar)
  if(details){
    line(bodies[selected].name+'   /   '+time+'   ·   '+s.fov+'°'+(s.learning?'   ·   학습 모드':''),h-size*3.7,1.3)
    line(location,h-size*2)
  }
  line('SpaceLecture   ·   Maps adapted © Solar System Scope (CC BY 4.0)   ·   NASA / JPL-Caltech / USGS / GSFC · ESA / Gaia · © Olaf Frohn   ·   Credits in PNG',h-size*.55,.78)
  const png=await new Promise<Blob>((resolve,reject)=>image.toBlob(b=>b?resolve(b):reject(),'image/png'))
  const file=new Blob([png.slice(0,-12),attribution(s),png.slice(-12)],{type:'image/png'})
  const a=document.createElement('a')
  a.href=URL.createObjectURL(file)
  const preview=document.querySelector<HTMLImageElement>('#preview')!
  // Touch browsers can also save from the preview if a download is suppressed.
  const supported=typeof a.download==='string'
  if(!supported||matchMedia('(pointer:coarse)').matches){
    if(preview.src)URL.revokeObjectURL(preview.src)
    preview.src=a.href
    preview.hidden=false
    preview.scrollIntoView({block:'nearest'})
  }else setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  if(supported){
    a.download='SpaceLecture-'+selected+'-'+s.ms+'.png'
    a.click()
  }
}
