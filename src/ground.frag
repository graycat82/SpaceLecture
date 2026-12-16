varying vec3 direction;
uniform sampler2D surface, nightMap, oceanMap;
uniform vec3 origin, localLight, anchorMeters;
uniform mat4 inverse;
uniform float metersPerUnit;
uniform bool gas, detail, clouds;
uniform vec3 layers;
uniform float coverage, wave;
uniform float middle, polar, c, exposure, airBlend;
uniform int body;
const float PI=3.14159265;

// Periodic, metre-scale detail in the body-fixed frame, not a terrain survey.
float hash(vec3 p){
  p=fract(mod(p,128.)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
float grain3(vec3 p){
  vec3 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 u=vec2(0.,1.);
  return mix(mix(mix(hash(i),hash(i+u.yxx),f.x),mix(hash(i+u.xyx),hash(i+u.yyx),f.x),f.y),
             mix(mix(hash(i+u.xxy),hash(i+u.yxy),f.x),mix(hash(i+u.xyy),hash(i+u.yyy),f.x),f.y),f.z);
}

// Shading only. The wrapped origin and all noise periods divide 8192 m.
// Use a second, larger cell scale to break up repeated fine motifs.
float landPattern(vec3 pos,float meters,vec3 n,float ice,float footprint){
  float patchiness=grain3(pos/32.)-.5;
  float gravel=grain3(pos*2.)-.5;
  float sand=(grain3(pos*16.)-.5)*(1.-smoothstep(.018,.08,footprint));
  float dust=body==5 || body==606 ? 1. : 0.;
  float contrast=.72*patchiness+.56*gravel+.8*sand*exp(-meters*.06);
  float strataTint=sin(pos.z*PI*2.+12.*patchiness+gravel);
  contrast+=dust*.14*strataTint*exp(-meters*.026);
  contrast=mix(contrast,patchiness*.54+.22*gravel-.32*exp(-abs(gravel+.24*sand)*31.),ice);
  if(body==1 || body==5){
    // Sparse dark stones with bright sun-facing facets and shallow bowls.
    vec3 warp=vec3(patchiness,grain3(pos/8.)-.5,grain3(pos/4.)-.5);
    vec3 cell=fract(pos*2.+warp*6.+.5)-.5;
    float r=length(cell)*3.7;
    float facet=dot(cell,localLight-n*dot(localLight,n));
    float stone=(1.-smoothstep(.42,.96,r))*smoothstep(-.16,.19,patchiness+gravel);
    contrast+=stone*(4.*facet-.53)*exp(-meters*.039);
    // Jitter the centre and radius independently in each four-metre cell.
    // Keep the rim inside the cell so the silhouette never clips at a seam.
    vec3 field=pos*.25+warp*.31+.5;
    vec3 index=floor(field);
    vec3 centre=vec3(hash(index),hash(index+19.),hash(index-7.))-.5;
    vec3 q=fract(field)-.5-centre*.23;
    float rim=length(q)*(3.5+hash(index+4.)*2.)+.12*gravel;
    float bowl=smoothstep(.72,1.,rim)-smoothstep(1.,1.18,rim);
    float slope=dot(q,localLight-n*dot(localLight,n));
    contrast+=(bowl*(.38+slope)-(.25+slope)*(1.-smoothstep(.7,1.,rim)))
      *smoothstep(.33,.55,hash(index+33.))*exp(-meters*.009);
  }
  return max(.19,1.+contrast*exp(-meters*.003));
}

// Two travelling wave trains perturb the reflected ray, never the horizon.
vec3 ocean(vec3 pos,vec3 n,vec3 view,float sun,float meters,float footprint){
  vec3 a=vec3(1.,2.,1.),b=vec3(-3.,1.,2.);
  vec3 swell=vec3(cos(wave),sin(wave),cos(2.*wave));
  float ripple=grain3(pos*.5+swell)-.5;
  float chop=grain3(pos*2.-swell)-.5;
  float fade=1.-smoothstep(.1,.65,footprint);
  vec3 slope=a*.026*cos(dot(pos,a)*PI*.25+wave*3.+5.*ripple)
            +b*.018*cos(dot(pos,b)*PI*.5-wave*5.+6.*ripple+chop);
  if(detail)slope+=vec3(chop,ripple,grain3(pos*4.+swell)-.5)*.32*fade;
  vec3 normal=normalize(n+slope*(1.-smoothstep(.45,2.,footprint)));
  float grazing=pow(1.-clamp(dot(-view,normal),0.,1.),4.);
  float glint=pow(max(0.,dot(reflect(view,normal),localLight)),110.);
  vec3 sea=mix(vec3(.006,.058,.112),vec3(.31,.54,.76),grazing);
  return sea*smoothstep(-.12,.18,sun)+vec3(1.,.61,.26)*glint*smoothstep(-.06,.03,sun);
}

// Project through a second deck below the reference cloud ellipsoid.
// Distinct UTC phases and view-dependent parallax reveal the lower deck.
vec3 cloudDeck(vec3 base,vec3 p,vec3 view,vec3 n){
  if(body==9)base=mix(vec3(.13,.37,.44),base,.28);
  if(!clouds)return base;
  vec3 q=p*metersPerUnit/74000.;
  q.z*=2.8;
  vec3 drift=vec3(sin(layers.x),cos(layers.x),sin(layers.z));
  float vortex=grain3(q*.5+drift);
  q+=vec3(vortex,1.-vortex,.7*vortex);
  float upper=grain3(q+drift*.4);
  if(detail){
    vec3 below=q+view*.23/max(.13,-dot(n,view));
    below+=vec3(cos(layers.y),sin(layers.y),cos(layers.z));
    float lower=grain3(below*2.)*.7+grain3(below*6.)*.3;
    // Shade the lower deck with the displaced upper layer on the lit side.
    vec3 lightward=below+.22*localLight/max(.24,dot(n,localLight));
    float shade=grain3(lightward+drift*.4);
    lower*=1.-.54*smoothstep(.4,.74,shade);
    base*=.32+.95*lower;
    upper+=.32*(grain3(q*5.+drift*2.)-.5)+.14*(grain3(q*16.+drift)-.5);
    upper+=.06*(grain3(q*48.+drift)-.5);
  }
  return mix(base,mix(base,vec3(.97,.94,.89),.57),smoothstep(.29,.74,upper));
}

// Ray vs. scaled ellipsoid. The conjugate root avoids subtracting two
// almost equal numbers at eye height. Sky pixels keep the distant scene.
void main(){
  vec3 ray=mat3(inverse)*normalize(direction);
  ray.y*=middle;
  ray.z*=polar;
  float b=dot(origin,ray);
  float discriminant=b*b-c*dot(ray,ray);
  if(b>=0. || discriminant<0.) discard;
  float distance=c/(sqrt(discriminant)-b);
  vec3 p=origin+ray*distance;
  vec3 n=normalize(p*vec3(1.,middle,polar));
  vec2 uv=vec2(.5+atan(p.y,p.x)/(2.*PI),.5+asin(clamp(p.z,-1.,1.))/PI);
  float sun=dot(n,localLight);
  vec3 point=p/vec3(1.,middle,polar);
  float blocked=obscuration(point);
  // Wrap longitude derivatives across the date line for stable mip levels.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);
  dy.x-=floor(dy.x+.5);
  vec3 base=textureGrad(surface,uv,dx,dy).rgb;
  if(body>=400)base=moonColor(body,point,surface);
  float meters=distance*metersPerUnit;
  // Fine local grain helps judge motion when the global map covers a single texel.
  vec3 view=normalize(ray/vec3(1.,middle,polar));
  vec3 pos=anchorMeters+meters*view;
  float footprint=max(length(dFdx(pos)),length(dFdy(pos)));
  float day=max(0.,sun);
  float light=.03+1.3*day;
  vec3 color=base*light;
  if(gas){
    color=cloudDeck(base,p,view,n)*light;
    float fog=1.-exp(-meters/940000.);
    color=mix(color,vec3(.52,.56,.65)*max(.012,sun),airBlend*fog);
    color*=ringTransmission(body,point,normalize(sourcePos-point),vec3(0.,0.,1.));
  }else if(detail && meters<2600.){
    bool frozen=body==502 || (body>=601 && body<=605) || body==801;
    float ice=frozen?1.:body==0||body==5?smoothstep(.91,.99,abs(n.z))*smoothstep(.17,.6,base.b):0.;
    color*=landPattern(pos,meters,n,ice,footprint);
  }
  if(body==0){
    float water=textureGrad(oceanMap,uv,dx,dy).r*exp(-meters*.00015);
    if(water>.001)color=mix(color,ocean(pos,n,view,sun,meters,footprint)+vec3(.002,.005,.012),water);
    color+=textureGrad(nightMap,uv,dx,dy).rgb*(1.-smoothstep(-.16,.05,sun));
    float haze=(1.-exp(-meters/3800.))*airBlend;
    color=mix(color,vec3(.4,.61,.8)*smoothstep(-.16,.2,sun),haze*.87);
  }
  // Optical path is in metres. Airless bodies get no distance wash.
  if(body==4 || body==606 || body==5){
    float path=body==4?155.:body==606?540.:11500.;
    vec3 scatter=body==4?vec3(.83,.49,.17):body==606?vec3(.69,.31,.067):vec3(.59,.29,.14);
    color=mix(color,scatter*(.08+day),airBlend*(1.-exp(-meters/path)));
  }
  if(body==10 && uv.y<.37 && base.r<.002)color=vec3(.07,.08,.095)*(.5+.5*step(.5,fract((uv.x+uv.y)*90.)));
  color*=irradiance*(1.-.98*blocked);
  color+=base*reflectedLight(point,n);
  if(body==7)color+=base*irradiance*ringBounce(point,n,localLight,vec3(0,0,1),vec3(1,0,0));
  if(body==1)color+=base*lunarLight(blocked,max(0.,sun));
  gl_FragColor=vec4(1.-exp(-color*exposure),coverage);
  #include <colorspace_fragment>
}
