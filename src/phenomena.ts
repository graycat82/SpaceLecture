import {
  AdditiveBlending, BufferGeometry, Float32BufferAttribute, Points,
  ShaderMaterial, Vector3, type Mesh, type Scene,
} from 'three'
import { bodies, type SceneTarget } from './display'
import particles from './phenomena.vert?raw'

// A single optional layer follows the selected globe. These illustrations
// use a presentation clock, never the ephemeris or a historical event feed.
export function phenomena(scene:Scene){
  const count=18000
  const uniforms={body:{value:0},eye:{value:new Vector3()},sun:{value:new Vector3()},
    seconds:{value:0},size:{value:1}}
  let cloud:Points|undefined
  return (id:SceneTarget,mesh:Mesh,light:Vector3,pixels:number,enabled:boolean,dt:number)=>{
    if(cloud)cloud.visible=false
    if(!enabled || !mesh.visible || pixels<36 || !['Sun','Earth','Io','Enceladus'].includes(id))return
    if(!cloud){
      // The shader generates deterministic trajectories from vertex indices.
      const geometry=new BufferGeometry()
      geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(count*3),3))
      const material=new ShaderMaterial({
        uniforms,vertexShader:particles,transparent:true,blending:AdditiveBlending,
        depthTest:false,depthWrite:false,
        fragmentShader:`
          varying vec4 emission;
          void main(){
            vec2 p=gl_PointCoord*2.-1.;
            gl_FragColor=vec4(emission.rgb,emission.a*exp(-4.*dot(p,p)));
          }`,
      })
      cloud=new Points(geometry,material)
      cloud.frustumCulled=false
      scene.add(cloud)
    }
    cloud.visible=true
    cloud.position.copy(mesh.position)
    cloud.quaternion.copy(mesh.quaternion)
    cloud.scale.copy(mesh.scale)
    cloud.renderOrder=mesh.renderOrder+.25
    uniforms.seconds.value=(uniforms.seconds.value+dt)%3600
    uniforms.body.value=bodies[id].shader
    uniforms.sun.value.copy(light)
    uniforms.size.value=Math.min(14,Math.max(1.8,pixels*.013))
    uniforms.eye.value.copy(mesh.position).negate().applyQuaternion(mesh.quaternion.clone().invert()).divide(mesh.scale)
  }
}
