import { DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import profile from './rings.glsl?raw'
import { bodies, type SceneTarget as Target } from './display'

// Each disc lives in the body's equatorial plane. Explicit ray tests avoid
// relying on a shared depth buffer across differently compressed distances.
export function makeRing(id:Target) {
  const {ring,shader,radius,polar}=bodies[id]
  if(!ring)return
  const material=new ShaderMaterial({
    uniforms:{eye:{value:new Vector3()},sun:{value:new Vector3()},body:{value:shader},
      polar:{value:polar/radius},brightness:{value:1}},
    transparent:true,side:DoubleSide,depthWrite:false,depthTest:false,forceSinglePass:true,
    vertexShader:`
      varying vec3 p;
      void main(){
        p=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:profile+`
      varying vec3 p;
      uniform int body;
      uniform vec3 eye,sun;
      uniform float polar,brightness;
      void main(){
        float r=length(p);
        float tau=ringDepth(body,r);
        if(tau<=0.)discard;
        vec3 stretch=vec3(1.,1.,1./polar);
        vec3 x=p*stretch, v=(eye-p)*stretch;
        float t=clamp(-dot(x,v)/dot(v,v),0.,1.);
        if(length(x+v*t)<1.)discard;
        vec3 l=normalize(sun*stretch);
        float shadow=smoothstep(.99,1.01,length(x+l*max(0.,-dot(l,x))));
        float mu=abs(normalize(eye-p).z);
        float alpha=(1.-exp(-tau/max(mu,.025)))*smoothstep(.001,.06,length(eye-p));
        float diffuse=(.1+.9*sqrt(abs(sun.z)))*(eye.z*sun.z>0.?1.:exp(-tau));
        vec3 tint=body==7?mix(vec3(.47,.38,.31),vec3(1.,.88,.69),min(tau,1.)):vec3(.52,.64,.74);
        vec3 rgb=tint*(.025+1.8*shadow*diffuse)*brightness;
        gl_FragColor=vec4(1.-exp(-rgb),alpha);
        #include <colorspace_fragment>
      }`,
  })
  return new Mesh(new PlaneGeometry(2*ring,2*ring),material)
}
