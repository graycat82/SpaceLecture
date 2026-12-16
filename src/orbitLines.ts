import {BufferAttribute,BufferGeometry,Line,LineBasicMaterial,Scene,Vector3} from 'three'
import {parentOf} from './display'
import type {Frame,Navigation} from './navigation'
import type {Orbiter} from './systems'
import {OrbitPath} from './orbitPath'

// One independent time grid per visible orbit. Retire its GPU allocation
// when leaving the group; no hidden historical buffers accumulate.
export function orbitLines(scene:Scene){
  const lines=new Map<Orbiter,{path:OrbitPath;line:Line<BufferGeometry,LineBasicMaterial>}>()
  const vertex=new Vector3()
  return (ids:Orbiter[],frame:Frame,nav:Navigation,focal:number)=>{
    for(const [id,{line}] of lines){
      if(ids.includes(id))continue
      scene.remove(line)
      line.geometry.dispose()
      line.material.dispose()
      lines.delete(id)
    }
    let bytes=0,vertices=0
    for(const id of ids){
      let entry=lines.get(id)
      if(!entry){
        const line=new Line(new BufferGeometry(),new LineBasicMaterial({
          transparent:true,depthTest:false,depthWrite:false,
        }))
        // Sky first, then guides, then the solid discs and rings.
        line.renderOrder=-.5
        line.frustumCulled=false
        scene.add(line)
        entry={path:new OrbitPath(),line}
        lines.set(id,entry)
      }
      const {line,path}=entry
      line.material.color.setHex(id===nav.selected?0x87dfff:0x84aaca)
      line.material.opacity=ids.length===1?.84:id===nav.selected?.93:.48
      const parent=nav.center(frame,parentOf(id))
      const samples=path.samples(id,frame.ms,parent,focal)
      let attr=line.geometry.getAttribute('position')
      if(!attr || attr.count<samples.length){
        line.geometry.dispose()
        line.geometry=new BufferGeometry()
        attr=new BufferAttribute(new Float32Array(3*2**Math.ceil(Math.log2(samples.length))),3)
        line.geometry.setAttribute('position',attr)
      }
      // Accumulate parent-relative km in double precision before upload.
      for(const [i,sample] of samples.entries()){
        vertex.addVectors(parent,sample.point).setLength(4)
        attr.setXYZ(i,vertex.x,vertex.y,vertex.z)
      }
      attr.needsUpdate=true
      line.geometry.setDrawRange(0,samples.length)
      bytes+=attr.array.byteLength
      vertices+=samples.length
    }
    return {ids,bytes,vertices}
  }
}
