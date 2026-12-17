import { DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector3 } from 'three'
import shadowCode from './shadow.glsl?raw'
import profile from './rings.glsl?raw'
import { bodies, type SceneTarget as Target } from './display'

// Each disc lives in the body's equatorial plane. Explicit ray tests avoid
// relying on a shared depth buffer across differently compressed distances.
export function makeRing(id:Target,light:Record<string,{value:unknown}>) {
  const {ring,shader,radius,polar}=bodies[id]
  if(!ring)return
  const material=new ShaderMaterial({
    uniforms:{eye:{value:new Vector3()},sun:{value:new Vector3()},body:{value:shader},
      detail:{value:false},vivid:{value:false},
      ...light,
      polar:{value:polar/radius},brightness:{value:1}},
    transparent:true,side:DoubleSide,depthWrite:false,depthTest:false,forceSinglePass:true,
    vertexShader:`
      varying vec3 p;
      void main(){
        p=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:profile+shadowCode+`
      varying vec3 p;
      uniform int body;
      uniform bool vivid,detail;
      uniform vec3 eye,sun;
      uniform float polar,brightness;
      void main(){
        float r=length(p);
        // Filter the displayed optical depth over the projected pixel.
        // Keep the physical profile used by surface observations unchanged.
        float footprint=min(fwidth(r),.04);
        float tau=ringDepth(body,r);
        if(detail){
          float dr=footprint*.37;
          tau=.5*tau+.25*(ringDepth(body,r-dr)+ringDepth(body,r+dr));
        }
        if(tau<=0.)discard;
        vec3 stretch=vec3(1.,1.,1./polar);
        vec3 x=p*stretch, v=(eye-p)*stretch;
        float t=clamp(-dot(x,v)/dot(v,v),0.,1.);
        if(length(x+v*t)<1.)discard;
        vec3 l=normalize(sun*stretch);
        float shadow=smoothstep(.99,1.01,length(x+l*max(0.,-dot(l,x))));
        shadow*=1.-obscuration(p);
        vec3 towardEye=normalize(eye-p);
        float mu=abs(towardEye.z);
        float alpha=(1.-exp(-tau/max(mu,.025)))*smoothstep(.001,.06,length(eye-p));
        float diffuse=(.1+.9*sqrt(abs(sun.z)))*(eye.z*sun.z>0.?1.:exp(-tau));
        vec3 tint=body==7?mix(vec3(.47,.38,.31),vec3(1.,.88,.69),min(tau,1.)):vec3(.52,.64,.74);
        float light=1.8*diffuse;
        if(detail){
          float forward=pow(max(0.,-dot(towardEye,sun)),12.);
          light+=forward*(.25+.92*exp(-tau*2.));
          float resolved=1.-smoothstep(.001,.006,footprint);
          light*=1.+resolved*(.09*sin(1480.*r)+.065*sin(923.*r));
          if(body==7){
            // Broad forward scattering and subtle opposition brightening.
            // Only modulate colour, never optical depth or transmission.
            float phase=clamp(dot(towardEye,sun),-1.,1.);
            float band=sin(574.*r+.32*sin(87.*r));
            tint*=1.+vec3(.07,.053,.036)*resolved*band;
            light+=.28*pow(max(0.,-phase),4.)*exp(-tau)+.22*diffuse*pow(max(0.,phase),36.);
          }else light*=vivid?3.:1.65;
        }
        if(vivid)tint*=body==7?vec3(1.1,1.,.92):vec3(.87,1.06,1.24);
        vec3 rgb=tint*(.025+shadow*light)*brightness;
        gl_FragColor=vec4(1.-exp(-rgb),alpha);
        #include <colorspace_fragment>
      }`,
  })
  return new Mesh(new PlaneGeometry(2*ring,2*ring),material)
}
