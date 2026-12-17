varying vec3 direction;
uniform sampler2D surface, nightMap, oceanMap, cloudsMap;
uniform vec3 origin, localLight, anchorMeters;
uniform mat4 inverse;
uniform float metersPerUnit;
uniform bool gas, detail, clouds, shadow;
uniform vec3 layers;
uniform float coverage, wave, drift;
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
  // Filter each scale by the projected footprint in metres. A small moon
  // still uses metre-sized stones, not a fixed fraction of its radius.
  float resolved=1.-smoothstep(.055,.4,footprint);
  float gravel=(grain3(pos*2.)-.5)*resolved;
  float sand=(grain3(pos*16.)-.5)*(1.-smoothstep(.018,.08,footprint));
  float dust=body==5 || body==606 ? 1. : 0.;
  float contrast=.72*patchiness+.56*gravel+.8*sand*exp(-meters*.06);
  float strataTint=sin(pos.z*PI*2.+12.*patchiness+gravel);
  contrast+=dust*.14*strataTint*exp(-meters*.026);
  if(ice>0.){
    // Narrow fractures inside a broader, pale ice field. Fade the lines
    // explicitly before neighbouring pixels skip over a whole crack.
    float seam=abs(grain3(pos*.25+patchiness)-.5+.12*gravel+.035*sand);
    float crack=(1.-smoothstep(.001,.014,seam))*(1.-smoothstep(.02,.24,footprint));
    contrast=mix(contrast,.54*patchiness+.24*gravel+.19*sand-.45*crack,ice);
  }
  if(body==1 || body==3 || body==5 || body==401 || body==402){
    // Sparse dark stones with bright sun-facing facets and shallow bowls.
    vec3 warp=vec3(patchiness,grain3(pos/8.)-.5,grain3(pos/4.)-.5);
    vec3 cell=fract(pos*2.+warp*6.+.5)-.5;
    float r=length(cell)*3.7;
    float facet=dot(cell,localLight-n*dot(localLight,n));
    float stone=(1.-smoothstep(.42,.96,r))*smoothstep(-.16,.19,patchiness+gravel);
    contrast+=stone*(4.*facet-.53)*exp(-meters*.039)*resolved;
    // Jitter the centre and radius independently in each four-metre cell.
    // Keep the rim inside the cell so the silhouette never clips at a seam.
    vec3 field=pos*.25+warp*.31+.5;
    vec3 index=floor(field);
    vec3 centre=vec3(hash(index),hash(index+19.),hash(index-7.))-.5;
    vec3 q=fract(field)-.5-centre*.23;
    float rim=length(q)*(3.5+hash(index+4.)*2.)+.12*gravel;
    float bowl=smoothstep(.72,1.,rim)-smoothstep(1.,1.18,rim);
    // Opposite illumination on the inner wall and rim at grazing incidence.
    float slope=dot(q,localLight-n*dot(localLight,n));
    float strength=body==5?.68:1.25;
    float inside=1.-smoothstep(.7,1.,rim);
    float shading=bowl*(.39-1.55*slope)-inside*(.32-2.45*slope);
    contrast+=strength*shading*smoothstep(.24,.5,hash(index+33.))
      *exp(-meters*.006)*(1.-smoothstep(.15,.95,footprint));
  }
  return max(.15,1.+contrast*exp(-meters*.003)*(1.-smoothstep(2.,16.,footprint)));
}

// Intersect the sun ray with the same 6 km cloud shell used on the globe.
// A Cartesian intersection also works at the poles and across longitude ±180°.
float cloudShade(vec3 p,float sun,vec2 dx,vec2 dy){
  if(!clouds || !shadow || sun<=0.)return 1.;
  vec3 l=normalize(localLight*vec3(1.,middle,polar));
  float mu=max(0.,dot(p,l));
  vec3 hit=normalize(p+l*.001882/(sqrt(mu*mu+.001882)+mu));
  vec2 uv=.5+vec2(atan(hit.y,hit.x)*.5,asin(clamp(hit.z,-1.,1.)))/PI;
  float cover=textureGrad(cloudsMap,uv+vec2(drift,0.),dx,dy).r;
  return 1.-.62*cover*smoothstep(0.,.075,sun);
}

// Two travelling wave trains perturb the reflected ray, never the horizon.
vec3 ocean(vec3 pos,vec3 n,vec3 view,float sun,float footprint){
  vec3 a=vec3(1.,2.,1.),b=vec3(-3.,1.,2.);
  vec3 swell=vec3(cos(wave),sin(wave),cos(2.*wave));
  float fade=1.-smoothstep(.08,.62,footprint);
  vec3 normal=n;
  if(detail && fade>0.){
    float ripple=grain3(pos*.5+swell)-.5;
    float chop=grain3(pos*2.-swell)-.5;
    vec3 slope=a*.026*cos(dot(pos,a)*PI*.25+wave*3.+5.*ripple)
              +b*.018*cos(dot(pos,b)*PI*.5-wave*5.+6.*ripple+chop);
    slope+=vec3(chop,ripple,grain3(pos*4.+swell)-.5)*.28;
    normal=normalize(n+(slope-n*dot(slope,n))*fade);
  }
  // Broaden unresolved highlights rather than cutting off the sea at altitude.
  float fresnel=.022+.978*pow(1.-clamp(dot(-view,normal),0.,1.),5.);
  float alignment=clamp(dot(reflect(view,normal),localLight),0.,1.);
  float glint=pow(alignment,mix(23.,115.,fade))*(.36+.64*fade);
  float dusk=exp(-abs(sun)*11.);
  vec3 sky=mix(vec3(.29,.53,.83),vec3(.9,.36,.15),dusk);
  vec3 sea=mix(vec3(.006,.058,.112),sky,fresnel);
  return sea*smoothstep(-.115,.2,sun)+mix(vec3(1.,.93,.78),vec3(1.,.44,.14),dusk)
    *glint*(.34+2.*fresnel)*smoothstep(-.012,.075,sun);
}

// Project through a second deck below the reference cloud ellipsoid.
// Distinct UTC phases and view-dependent parallax reveal the lower deck.
vec3 cloudDeck(vec3 base,vec3 p,vec3 view,vec3 n){
  // Preserve the muted cyan of Uranus and the darker belts on Neptune.
  float strength=body==8?.33:body==9?.77:body==7?.79:1.;
  if(body==8)base=mix(base,vec3(.35,.67,.73),.48);
  if(body==9)base=mix(base,vec3(.096,.265,.47),.48);
  if(!clouds)return base;
  // Evaluate both layers in body coordinates. The spacing is illustrative.
  // Tangential flow reverses in adjacent belts. All phases wrap with UTC.
  float saturn=body==7?1.:0.;
  float cell=mix(74000.,98000.,saturn);
  vec3 scale=vec3(1.,1.,mix(2.8,4.2,saturn))*metersPerUnit/cell;
  float phase=layers.x+.18*sin(p.z*21.+layers.z);
  vec3 east=vec3(-p.y,p.x,0.);
  float belt=sin(p.z*mix(97.,136.,saturn));
  vec3 flow=vec3(sin(phase),cos(phase),sin(layers.z))+.83*belt*east*sin(layers.x);
  vec3 q=p*scale;
  float vortex=grain3(q*.5+flow);
  q+=vec3(vortex,1.-vortex,.7*vortex);
  float upper=grain3(q+flow*.4);
  if(detail){
    // Stable near root of the inner ellipsoid. Rays missing it fade into
    // the upper haze instead of snapping to a fixed grazing-angle offset.
    vec3 ray=view*vec3(1.,middle,polar);
    float depth=mix(16000.,24000.,saturn)/metersPerUnit;
    float shell=depth*(2.-depth);
    float facing=max(0.,-dot(p,ray));
    float disc=facing*facing-shell*dot(ray,ray);
    float path=shell/max(.001,facing+sqrt(max(0.,disc)));
    vec3 lowerPoint=q+ray*path*scale;
    vec3 below=lowerPoint+vec3(cos(layers.y),sin(layers.y),cos(layers.z))
      -.61*belt*east*cos(layers.y);
    float lower=grain3(below*2.)*.7+grain3(below*6.)*.3;
    // Shade the lower deck with the displaced upper layer on the lit side.
    vec3 lightward=lowerPoint+depth*scale*localLight/max(.24,dot(n,localLight));
    float shade=grain3(lightward+flow*.4);
    lower*=1.-.54*smoothstep(.4,.74,shade);
    float visible=smoothstep(0.,.006,disc);
    base*=mix(1.,.42+1.14*lower,strength*visible);
    float span=path*metersPerUnit;
    upper+=.32*(grain3(q*5.+flow*2.)-.5)+.14*(grain3(q*16.+flow)-.5);
    upper+=.06*(grain3(q*48.+flow)-.5)*(1.-smoothstep(45000.,180000.,span));
  }
  vec3 white=body>=8?vec3(.74,.89,.99):vec3(.97,.94,.89);
  return mix(base,white,.52*strength*smoothstep(.29,.74,upper));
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
  }else if(detail && meters<2600. && footprint<16.){
    bool frozen=body==502 || (body>=601 && body<=605) || body==801;
    float ice=frozen?1.:body==0||body==5?smoothstep(.91,.99,abs(n.z))*smoothstep(.17,.6,base.b):0.;
    float pattern=landPattern(pos,meters,n,ice,footprint);
    color*=pattern;
    if(ice>0.){
      float sparkle=pow(clamp(dot(reflect(view,n),localLight),0.,1.),34.);
      color+=vec3(.58,.77,1.)*ice*day*sparkle*pattern*exp(-meters*.004)
        *(1.-smoothstep(.25,3.,footprint));
    }
  }
  if(body==0){
    // The map mask stays continuous through the coast. Only the waves and
    // fine land grain disappear in the distance, not the night light map.
    float water=textureGrad(oceanMap,uv,dx,dy).r;
    float dusk=exp(-abs(sun)*14.);
    color*=mix(vec3(1.),vec3(1.23,.86,.66),dusk);
    if(water>.001){
      vec3 sea=ocean(pos,n,view,sun,footprint)+vec3(.002,.005,.012);
      color=mix(color,sea,water*(1.-smoothstep(18000.,145000.,meters)));
    }
    color*=cloudShade(p,sun,dx,dy);
    // A city texel spans kilometres. At eye level use it as reflected
    // illumination, then blend back to the light map in the orbital view.
    vec3 city=textureGrad(nightMap,uv,dx,dy).rgb*(1.-smoothstep(-.16,.05,sun));
    vec3 ambient=(.008+3.*color)*(1.-.85*water);
    color+=city*mix(ambient,vec3(1.65,1.19,.78),smoothstep(800.,65000.,meters));
    float haze=(1.-exp(-meters/6400.))*airBlend;
    vec3 horizon=mix(vec3(.48,.62,.79),vec3(.76,.31,.12),dusk);
    color=mix(color,horizon*smoothstep(-.14,.24,sun),haze*.84);
  }
  // Optical path is in metres. Airless bodies get no distance wash.
  if(body==4 || body==606 || body==5){
    float path=body==4?155.:body==606?540.:11500.;
    vec3 scatter=body==4?vec3(.83,.49,.17):body==606?vec3(.69,.31,.067):vec3(.59,.29,.14);
    float diffuse=.08+day;
    if(body==4){
      // Dense cloud cover softens direct contrast even at walking distance.
      diffuse=.115+.78*smoothstep(-.15,.44,sun);
      color=mix(color,scatter*diffuse,.39*airBlend);
    }else if(body==5){
      float forward=pow(clamp(dot(view,localLight),0.,1.),48.);
      scatter=mix(scatter,vec3(.21,.43,.77),forward*exp(-abs(sun)*8.));
      diffuse+=.12*exp(-abs(sun)*12.);
    }
    color=mix(color,scatter*diffuse,airBlend*(1.-exp(-meters/path)));
  }
  if(body==10 && uv.y<.37 && base.r<.002)color=vec3(.07,.08,.095)*(.5+.5*step(.5,fract((uv.x+uv.y)*90.)));
  color*=irradiance*(1.-.98*blocked);
  color+=base*reflectedLight(point,n);
  if(body==7)color+=base*irradiance*ringBounce(point,n,localLight,vec3(0,0,1),vec3(1,0,0));
  if(body==1)color+=base*lunarLight(blocked,max(0.,sun));
  gl_FragColor=vec4(1.-exp(-color*exposure),coverage);
  #include <colorspace_fragment>
}
