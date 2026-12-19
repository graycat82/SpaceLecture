import { Vector3 } from 'three'
import { project } from './guide'
import { pole, surfacePoint, type Frame, type Navigation } from './navigation'
import { directions, horizonMargin, rad } from './observation'
import { localAxes } from './observer'
import { blue, day, duration, orbitModel, seoul, solarPosition, totals, yellow, type Cue, type SeasonDay } from './season'
import { steps, wallTime } from './time'

type Point=[number,number]
const clock=(ms:number)=>wallTime(ms,'KST').slice(11,16)
const eventTime=(ms:number)=>clock(ms+steps.minute/2)
const line=(p:Point[],color:string,width=2,dash=false)=>
  `<polyline points="${p.join(' ')}" stroke="${color}" stroke-width="${width}" ${dash?'stroke-dasharray="4 6" opacity=".68"':''}/>`
const dot=([x,y]:Point,r:number,color:string)=>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" stroke="white"/>`
const label=(x:number,y:number,value:string,color='white',anchor='middle')=>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}">${value}</text>`
const card=(x:number,y:number,w:number,h:number)=>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="13" fill="#071423" opacity=".91" stroke="#45637b"/>`

// Points stay in camera-relative km until perspective projection, as in scene.draw.
export function overlay(svg:SVGSVGElement,nav:Navigation,f:Frame,cue:Cue,days:SeasonDay[],
  orbit:ReturnType<typeof orbitModel>,bottom:number){
  const w=svg.clientWidth,h=svg.clientHeight,x=w/2,y=h/2
  const focal=y/Math.tan(19*rad),inv=nav.rotation.clone().invert()
  const screen=(p:Vector3):Point=>{
    const v=p.clone().sub(nav.offset).applyQuaternion(inv)
    return [x-v.x*focal/v.z,y+v.y*focal/v.z]
  }
  const earth=f.centers.Earth.clone().sub(f.centers.Sun)
  const north=pole.clone().applyMatrix3(f.rotation.Earth)
  const [s,t]=days
  const short=h<550
  const side=short&&w>=510&&(cue.kind==='sky'||cue.kind==='globe')
  const width=side?Math.min(340,x-(cue.kind==='sky'?45:105)):Math.min(w-24,520)
  const left=side?w-width-10:x-width/2
  let out=''
  // The small map uses the same inertial basis and samples as the orbit view.
  function map(){
    const r=Math.min(46,w*.1),cx=w-r-18,cy=69+r*.6
    const right=orbit.eye.clone().cross(orbit.normal).negate()
    const point=(p:Vector3):Point=>[cx+r*right.dot(p)/orbit.winter.length(),cy+r*.52*orbit.eye.dot(p)/orbit.winter.length()]
    return card(cx-r-10,cy-r*.6-8,2*r+20,r*1.2+16)+line(orbit.path.map(point),'#88abce',1)
      +dot([cx,cy],5,yellow)+dot(point(earth),4,blue)
  }
  // Back-facing segments stay visible as dashes. Use the same upper-limb
  // criterion as the counters, with the solar vector translated along the parallel.
  function parallel(){
    const view=directions(f,'Earth',seoul,'Moon')
    const source=view.sun.vector.clone().add(view.origin)
    const at=(lon:number)=>{
      const site={...seoul,lon},p=surfacePoint('Earth',site)
      const {up,east,north}=localAxes(site.lat,lon)
      const v=source.clone().sub(p),altitude=Math.asin(v.dot(up)/v.length())
      const azimuth=Math.atan2(v.dot(east),v.dot(north))
      const light=horizonMargin('Earth',site,{...view.sun,altitude,azimuth},'upper')>=0
      p.applyMatrix3(f.rotation.Earth)
      const front=up.applyMatrix3(f.rotation.Earth).dot(nav.offset.clone().sub(p))>=0
      return {p:screen(p),front,light}
    }
    const first=at(seoul.lon)
    let last=first,points=[last.p]
    for(let i=1;i<=240;i++){
      const next=at(seoul.lon+2*Math.PI*i/240)
      points.push(next.p)
      if(next.front!==last.front||next.light!==last.light||i===240){
        out+=line(points,last.light?yellow:blue,last.front?4:2,!last.front)
        points=[next.p]
      }
      last=next
    }
    const [a,b]=first.p
    out+=dot(first.p,6,first.front?'#ff384e':'#ac314b')+label(a,b-13,first.front?'서울':'서울 · 뒤쪽')
  }
  // A panorama keeps east and west in view while the real surface camera follows the Sun.
  function panorama(large:boolean){
    const height=large?Math.min(290,bottom-116):Math.min(115,h*.19)
    const base=large?(bottom+55+height)/2-5:bottom-26
    const cx=left+width/2
    const point=({az,alt}:{az:number;alt:number}):Point=>
      [cx+(az/rad-180)*(width-36)/270,base-height*alt/(90*rad)]
    out+=card(left,base-height-14,width,height+40)
    out+=line([[left+10,base],[left+width-10,base]],'#abc7dd',1)
    for(const [i,name] of ['북동','동','남동','남','남서','서','북서'].entries())
      out+=label(point({az:(45+i*45)*rad,alt:0})[0],base+17,name)
    for(const d of days){
      out+=line(d.path.map(point),d.color,3)
      const peak=point(d.path.reduce((a,b)=>a.alt>b.alt?a:b))
      out+=label(cx,peak[1]-6,d.name+' '+Math.round(d.peak/rad)+'°',d.color)
    }
    if(!large)out+=dot(point(solarPosition(f)),5,yellow)
  }
  function bar(d:SeasonDay,ms:number,top:number){
    const {light,dark}=totals(d,ms)
    const mid=left+14+(width-28)*light/day
    const format=(ms:number)=>width<265?duration(ms).replace('시간 ',':').replace('분','').replace(/:(\d)$/,':0$1'):duration(ms)
    out+=label(left+14,top,(width<265?'':d.name+'   ')+'낮 '+format(light),yellow,'start')
      +label(left+width-14,top,'밤 '+format(dark),blue,'end')
      +line([[left+14,top+15],[left+width-14,top+15]],'#374759',8)
      +line([[left+14,top+15],[mid,top+15]],yellow,8)
      +line([[mid,top+15],[mid+(width-28)*dark/day,top+15]],blue,8)
  }
  if(cue.kind==='orbit'){
    const point=(p:Vector3)=>screen(p.clone().sub(earth))
    const center=point(new Vector3()),pos=point(earth)
    out+=line(orbit.path.map(point),'#a5cbec',2)
    // Tangent arrow follows increasing dates. Sunlight travels from Sun to Earth.
    function arrow(a:Point,b:Point,color:string){
      const angle=Math.atan2(b[1]-a[1],b[0]-a[0])
      const end=(u:number):Point=>[b[0]-10*Math.cos(angle+u),b[1]-10*Math.sin(angle+u)]
      return line([a,b],color)+line([end(-.5),b,end(.5)],color)
    }
    out+=arrow(point(orbit.path[21]),point(orbit.path[24]),'white')
    const moving=cue.from!==cue.to
    out+=dot(center,short?8:12,yellow)
    if(!moving)out+=label(x,y+34,'태양')
    const toward=(k:number):Point=>[x+(pos[0]-x)*k,y+(pos[1]-y)*k]
    const distance=Math.hypot(pos[0]-x,pos[1]-y)
    const r=Math.min(31,w*.053,h*.046)
    if(distance>r+32)out+=arrow(toward(15/distance),toward(1-(r+6)/distance),yellow)
    const axis=([a,b]:Point,v:Vector3,k:number):Point=>{
      const dir=v.clone().applyQuaternion(inv)
      return [a+dir.x*r*k,b-dir.y*r*k]
    }
    for(const [p,name] of [[orbit.summer,'하지'],[orbit.winter,'동지']] as const){
      const q=point(p)
      out+=dot(q,r,'#1c3855')+line([axis(q,north,-1.5),axis(q,north,1.5)],'#adddf8',2,true)
        +label(q[0],q[1]+r+25,name)
    }
    // Shade the sunward hemisphere of the enlarged symbol. The projected
    // terminator is an ellipse whose width depends on the observer angle.
    const [a,b]=pos
    const angle=Math.atan2(y-b,x-a)/rad
    const phase=earth.clone().normalize().dot(nav.offset.clone().normalize())
    out+=dot(pos,r,'#142f51')
      +`<path transform="translate(${a} ${b}) rotate(${angle})" fill="#65cef5"
        d="M0 ${-r} A${r} ${r} 0 0 1 0 ${r} A${Math.abs(phase)*r} ${r} 0 0 ${phase<0?1:0} 0 ${-r}"/>`
      +line([axis(pos,orbit.normal,-1.6),axis(pos,orbit.normal,1.6)],'white',2,true)
      +line([axis(pos,north,-1.6),axis(pos,north,1.6)],'#83fff1',3)
    if(!moving)out+=label(pos[0],pos[1]-r-27,'북극','#83fff1')
    if(short)out+=label(w-14,72,'자전축 약 23.5° · 크기 확대','white','end')
    else out+=label(x,bottom-8,'자전축 약 23.5°  ·  천체 크기 확대  ·  점선은 비교용')
  }else if(cue.kind==='sky'){
    const {yaw,pitch}=nav.pose()
    // Split traces outside the forward hemisphere to avoid connecting across the sky.
    for(const d of days){
      let points:Point[]=[]
      for(const {az,alt} of d.path){
        const p=project(az,alt,yaw,pitch,focal)
        if(p)points.push([x+p[0],y+p[1]])
        else if(points.length){out+=line(points,d.color,2,true);points=[]}
      }
      out+=line(points,d.color,2,true)
    }
    out+=label(x,y-20,'해의 고도 '+Math.round(solarPosition(f).alt/rad)+'°')
    panorama(false)
  }else if(cue.kind==='compare'){
    out+=card(0,0,w,h)
    panorama(true)
  }else if(cue.kind==='result'){
    const top=(bottom+52)/2-(short?76:104)
    out+=card(left,top,width,short?152:208)
    bar(s,s.start+day,top+24)
    bar(t,t.start+day,top+76)
    const diff=duration(totals(s).light-totals(t).light)
    if(short)out+=label(x,top+131,'여름 낮이 '+diff+' 더 길어요.',yellow)
    else out+=label(x,top+152,'서울의 여름 낮은 겨울보다')+label(x,top+180,diff+' 더 길어요.',yellow)
  }else{
    parallel()
    out+=map()
    if(cue.kind==='globe'){
      const top=side?bottom-72:bottom-60
      out+=card(left,top,width,58)
      bar(cue.d,f.ms,top+23)
    }
  }
  const end=cue.kind==='globe'&&f.ms===cue.to
  const stamp=wallTime(end?cue.from:f.ms,'KST')
  if(cue.kind!=='compare'&&cue.kind!=='result')
    out+=label(16,short?70:84,stamp.slice(0,10)+'   '+(end?'24:00':clock(f.ms))+' KST','white','start')
  if(cue.kind==='sky'||cue.kind==='globe')
    out+=label(16,short?90:106,'일출 '+eventTime(cue.d.rise)+'  ·  일몰 '+eventTime(cue.d.set),'#e8f5ff','start')
  svg.innerHTML=out
}
