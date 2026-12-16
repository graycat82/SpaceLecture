varying vec3 direction;
uniform sampler2D surface, nightMap, oceanMap;
uniform vec3 origin, localLight, anchorMeters;
uniform mat4 inverse;
uniform float metersPerUnit;
uniform bool gas;
uniform float middle, polar, c, exposure, airBlend;
uniform int body;
const float PI=3.14159265;

// Periodic, metre-scale detail in the body-fixed frame, not a terrain survey.
float hash(vec3 p){
  p=fract(mod(p,128.)*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
float detail(vec3 p){
  vec3 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  vec2 u=vec2(0.,1.);
  return mix(mix(mix(hash(i),hash(i+u.yxx),f.x),mix(hash(i+u.xyx),hash(i+u.yyx),f.x),f.y),
             mix(mix(hash(i+u.xxy),hash(i+u.yxy),f.x),mix(hash(i+u.xyy),hash(i+u.yyy),f.x),f.y),f.z);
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
  vec3 base=textureLod(surface,uv,0.).rgb;
  if(body>=400)base=moonColor(body,point,surface);
  float meters=distance*metersPerUnit;
  // Fine local grain helps judge motion when the global map covers a single texel.
  vec3 view=normalize(ray/vec3(1.,middle,polar));
  vec3 pos=anchorMeters+meters*view;
  float grit=detail(pos*2.)-.5;
  float grain=(detail(pos*16.)-.5)*exp(-meters*.04);
  float rocks=detail(pos*.25)-.5;
  vec3 color=base*(.03+1.3*max(0.,sun));
  color*=max(.18,1.+(.85*grain+.65*grit+.6*rocks)*exp(-meters*.002));
  if(body==0){
    color+=textureLod(nightMap,uv,0.).rgb*(1.-smoothstep(-.16,.05,sun));
    float water=textureLod(oceanMap,uv,0.).r;
    float light=smoothstep(-.12,.18,sun);
    float ripple=detail(pos*vec3(1.,1.,8.))-.5;
    float grazing=pow(1.-max(0.,dot(-view,n)),4.);
    float reflection=pow(max(0.,dot(reflect(view,n),localLight)),70.);
    vec3 sea=mix(vec3(.006,.058,.112),vec3(.23,.45,.64),clamp(grazing+.24*ripple+.15*grit,0.,1.))*light;
    sea+=vec3(1.,.52,.14)*reflection*pow(max(0.,.48+ripple+.6*grain),3.)*smoothstep(-.1,.01,sun);
    color=mix(color,sea+vec3(.002,.005,.012),water*exp(-meters*.00015));
    float haze=(1.-exp(-meters/3800.))*airBlend;
    color=mix(color,vec3(.4,.61,.8)*smoothstep(-.16,.2,sun),haze*.87);
  }
  if(gas){
    // Procedural vortices at several scales in the rotating cloud frame.
    vec3 q=p*metersPerUnit/74000.;
    q.z*=2.8;
    q+=1.5*vec3(detail(q*.48),detail(q*.51+12.),detail(q*.44-4.));
    float density=.53*detail(q)+.28*detail(2.17*q)+.13*detail(5.4*q)+.06*detail(14.*q);
    float highlight=smoothstep(.32,.78,density);
    if(body==9)base=mix(vec3(.13,.37,.44),base,.28);
    vec3 upper=mix(base,vec3(.97,.94,.89),.46);
    color=mix(base*.28,upper,highlight)*(.035+1.45*max(0.,sun));
    float fog=1.-exp(-meters/940000.);
    color=mix(color,vec3(.52,.56,.65)*max(.012,sun),airBlend*fog);
    color*=ringTransmission(body,point,normalize(sourcePos-point),vec3(0.,0.,1.));
  }
  if(body==4 || body==606)color=mix(color,vec3(.62,.31,.066)*(.14+max(0.,sun)),airBlend*(1.-exp(-meters/175.)));
  if(body==10 && uv.y<.37 && base.r<.002)color=vec3(.07,.08,.095)*(.5+.5*step(.5,fract((uv.x+uv.y)*90.)));
  color*=irradiance*(1.-.98*blocked);
  color+=base*reflectedLight(point,n);
  if(body==7)color+=base*irradiance*ringBounce(point,n,localLight,vec3(0,0,1),vec3(1,0,0));
  if(body==1)color+=base*lunarLight(blocked,max(0.,sun));
  gl_FragColor=vec4(1.-exp(-color*exposure),1.);
  #include <colorspace_fragment>
}
