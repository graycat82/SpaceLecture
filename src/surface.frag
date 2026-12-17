varying vec3 offsetEye;
varying vec2 mapUV;
varying vec3 normalEye;
varying vec3 toEye;
uniform sampler2D surface, nightMap, cloudsMap, oceanMap;
uniform vec3 sunlight, localLight, planetAxis, prime;
uniform float wind,discSize,sunBloom;
uniform vec3 viewLocal;
uniform bool detail,vivid;

uniform float exposure, drift;
uniform bool air, clouds, shadow, grid, equator;
uniform int body;

// The UV tangent frame follows the globe's local Y pole. Use the
// intersection with a thin cloud shell for both parallax and cast shadows.
vec2 tangentUV(vec3 d,vec3 east,vec3 north,float cosLat){
  return vec2(dot(d,east)/max(.08,cosLat),2.*dot(d,north))/6.2831853;
}
float shellDistance(float mu){
  // 6 km / 6378 km, rationalised positive root.
  return .001882/(sqrt(mu*mu+.001882)+mu);
}
vec3 earth(vec3 base,float day,float facing,float incidence,float blocked,vec3 n,vec3 v){
  vec2 angle=(mapUV-.5)*vec2(6.2831853,3.14159265);
  float c=cos(angle.y);
  vec3 east=vec3(-sin(angle.x),0.,-cos(angle.x));
  vec3 north=vec3(-sin(angle.y)*cos(angle.x),c,sin(angle.y)*sin(angle.x));
  vec2 uv=mapUV+vec2(drift,0.);
  vec2 offset=tangentUV(localLight,east,north,c)*shellDistance(day);
  vec2 parallax=vec2(0.);
  if(detail && clouds){
    vec3 point=vec3(c*cos(angle.x),sin(angle.y),-c*sin(angle.x));
    parallax=tangentUV(normalize(viewLocal-point),east,north,c)*shellDistance(facing);
  }
  float cloud=clouds?texture2D(cloudsMap,uv+parallax).r:0.;
  float shade=clouds && shadow?texture2D(cloudsMap,uv+offset).r:0.;
  float water=texture2D(oceanMap,mapUV).r;
  float glint=max(dot(reflect(-sunlight,n),v),0.);
  float dusk=smoothstep(-.16,.09,incidence);
  float direct=irradiance*(1.-blocked);
  float fresnel=.055+.82*pow(1.-facing,5.);
  vec3 lit=base*(.008+1.56*pow(day,.79))*(1.-.62*shade);
  lit+=vec3(1.,.91,.79)*water*dusk*fresnel*(3.6*pow(glint,66.)+.48*pow(glint,12.));
  float cover=smoothstep(.018,.96,cloud);
  vec3 color=mix(lit,vec3(.005+1.39*pow(day,.62)),cover)*direct;
  vec3 cities=texture2D(nightMap,mapUV).rgb;
  color+=cities*vec3(1.65,1.19,.78)*(1.-dusk)*(1.-.76*cover);
  if(air){
    float rim=pow(1.-facing,3.);
    float sunset=exp(-abs(incidence+.028)*26.);
    // Long slant paths: a narrow blue fringe over a broader amber terminator.
    if(detail)color+=direct*rim*rim*(vec3(.038,.18,.35)*dusk+vec3(.52,.14,.035)*sunset);
    color+=direct*(vec3(.038,.24,.68)*(rim*1.08+.025)*(.018+.982*dusk)
      +vec3(.52,.122,.024)*sunset*(.022+rim));
  }
  return color;
}

// Directional albedo contrast suggests shallow relief at grazing incidence.
// It never changes silhouette, collision radius or the eclipse calculation.
vec3 rocky(vec3 base,float day){
  if(!detail)return base;
  vec2 a=(mapUV-.5)*vec2(6.2831853,3.14159265);
  vec3 e=vec3(-sin(a.x),0.,-cos(a.x));
  vec3 n=vec3(-sin(a.y)*cos(a.x),cos(a.y),sin(a.y)*sin(a.x));
  vec2 d=tangentUV(localLight,e,n,cos(a.y))*.008;
  vec3 ramp=texture2D(surface,mapUV-d).rgb-texture2D(surface,mapUV+d).rgb;
  float grazing=(1.-smoothstep(.08,.62,day))*smoothstep(70.,380.,discSize);
  return base*(1.+grazing*clamp(dot(ramp,vec3(1.4)),-.48,.52));
}

vec3 weather(vec3 base,float incidence){
  float lat=mapUV.y-.5;
  if(body==4 && clouds){
    float shear=detail?.006*sin(24.*lat+6.2831853*wind):0.;
    base=texture2D(cloudsMap,mapUV+vec2(wind+shear,0.)).rgb;
    base*=vec3(1.08,1.01,.91);
  }
  if(body==6){
    // Smooth zonal displacement, with a locally coherent vortex at the
    // storm centre in the supplied texture. No accumulated date drift.
    vec2 q=(mapUV-vec2(.368,.386))*vec2(24.,29.);
    float spot=1.-smoothstep(.5,1.2,length(q));
    float jet=.011*sin(41.*mapUV.y)+.005*sin(103.*mapUV.y);
    vec2 uv=mapUV+vec2(jet*sin(6.2831853*wind+8.*lat)*(1.-spot),0.);
    if(detail)uv+=vec2(-q.y,q.x)*spot*.005*sin(12.56637*wind);
    base=texture2D(surface,uv).rgb;
    if(detail){
      base*=vec3(1.)+vec3(.21,-.19,-.29)*spot;
      base*=1.+.035*sin(240.*lat+2.*sin(6.2831853*uv.x));
    }
  }
  if((body==6 || body==7) && detail && clouds){
    // Directional optical depth: sample the upper belts up-sun. Filter
    // fine structure on small discs, keeping the global map underneath.
    float turn=6.2831853*(mapUV.x+wind);
    float belts=body==7?118.:86.;
    vec3 q=vec3(cos(turn)*7.,sin(turn)*7.,lat*belts+sin(5.*turn)*.13);
    float upper=strata(q);
    float shade=strata(q+.34*localLight/max(.34,incidence));
    float amount=smoothstep(52.,300.,discSize)*(body==7?.63:1.);
    base*=1.+amount*(.25*(upper-.5)-.19*(shade-.5));
    base=mix(base,vec3(.98,.91,.8),amount*.23*smoothstep(.57,.89,upper));
  }
  if(body==8 || body==9){
    base=body==8?mix(base,vec3(.39,.72,.76),.42):mix(base,vec3(.105,.33,.48),.47);
    if(detail && clouds){
      float band=sin(83.*lat+sin(mapUV.x*6.2831853)*.6);
      float vapor=strata(vec3(3.*cos(6.2831853*mapUV.x),3.*sin(6.2831853*mapUV.x),lat*63.));
      base+=vec3(.77,.91,1.)*(body==8?.065:.14)*smoothstep(.53,.96,vapor+.09*band);
    }
  }
  if(body==5){
    float frost=smoothstep(.32,.455,abs(lat))*smoothstep(.09,.42,base.b);
    base=mix(base,vec3(.91,.88,.82),.42*frost);
    if(detail && air)base=mix(base,vec3(.68,.29,.115),.075*(1.-frost));
  }
  return base;
}

vec3 photosphere(float facing){
  // Broadband quadratic limb profile, normalised at disc centre.
  float edge=1.-clamp(facing,0.,1.);
  float limb=1.-edge*(.48+.19*edge);
  float intensity=.6+.72*texture2D(surface,mapUV).r;
  if(detail){
    // Solid noise stays attached to the rotating Sun, even at the UV seam.
    float nearMix=smoothstep(110.,620.,discSize);
    if(nearMix>0.){
      vec2 a=(mapUV-.5)*vec2(6.2831853,3.14159265);
      vec3 p=vec3(cos(a.y)*cos(a.x),sin(a.y),cos(a.y)*sin(a.x));
      float cells=strata(p*86.)*.62+strata(p*194.)*.38;
      intensity*=1.+.68*nearMix*(cells-.5);
    }
  }
  return mix(vec3(2.2,.67,.115),vec3(2.65,1.58,.52),facing)*limb*intensity;
}

void main(){
  vec3 n = normalize(normalEye), v = normalize(toEye);
  float facing = max(dot(n,v),0.);
  float incidence = dot(n,sunlight);
  float day = max(incidence,0.);
  vec3 base = texture2D(surface,mapUV).rgb;
  if(body>=400){
    // Offset is already scaled by all three axes. Recover the fixed radial
    // direction rather than the parametric UV of the unscaled sphere.
    vec3 point=vec3(dot(offsetEye,prime),dot(offsetEye,cross(planetAxis,prime)),dot(offsetEye,planetAxis));
    base=moonColor(body,point,surface);
  }
  float blocked=body==2?0.:obscuration(offsetEye);
  vec3 color;
  if(body==0){
    color=earth(base,day,facing,incidence,blocked,n,v);
  }else if(body==1){
    // A lunar regolith approximation preserves the bright limb at full phase.
    color=rocky(base,day)*(.003+irradiance*(1.-blocked)*(1.7*day/(day+facing+.06)+.65*day)
      +lunarLight(blocked,day));
  }else if(body>=3){
    if(body==3)base=rocky(base,day);
    if(body>=4 && body<=9)base=weather(base,incidence);
    if(body==10){
      // The unobserved southern cap is black in New Horizons PIA20658.
      if(mapUV.y<.37 && base.r<.002)base=vec3(.07,.085,.1)*(.6+.4*step(.5,fract((mapUV.x+mapUV.y)*90.)));
      else base*=vec3(1.35,1.02,.76);
    }
    float trans=ringTransmission(body,offsetEye,normalize(sourcePos-offsetEye),planetAxis);
    color=base*(.012+1.68*pow(day,.73)*trans*(1.-blocked));
    if(body==606 && air){
      color=mix(color,vec3(.82,.43,.13)*(.013+day*1.4)*(1.-blocked),.9);
      color+=vec3(.26,.42,.53)*pow(1.-facing,5.)*smoothstep(-.18,.25,incidence);
    }
    if(air && body>=4 && body<=9){
      vec3 haze=body==5?vec3(.52,.17,.05):body>=8?vec3(.21,.54,.72):vec3(.66,.54,.35);
      float rim=pow(max(0.,1.-facing),3.);
      if(detail)rim*=.86+.68*rim;
      color+=haze*rim*smoothstep(-.12,.32,incidence)*.43*trans*(1.-blocked);
    }
    color*=irradiance;
  }else{
    color=photosphere(facing)+vec3(4.,4.,3.7)*sunBloom;
  }
  if(body!=2){
    float indirect=reflectedLight(offsetEye,n);
    if(body==7)indirect+=ringBounce(offsetEye,n,sunlight,planetAxis,prime)*irradiance;
    color+=base*indirect;
  }
  if(vivid)color=max(vec3(0.),mix(vec3(dot(color,vec3(.2126,.7152,.0722))),color,1.18));
  color = 1. - exp(-color*exposure);
  // UV seam is at the boundary of the indexed mesh, not inside a triangle.
  vec2 cell = mapUV * vec2(24.,12.);
  vec2 line = abs(fract(cell+.5)-.5) / max(fwidth(cell),vec2(.00001));
  if(grid) color = mix(color,vec3(.35,.7,.96),.38*(1.-smoothstep(.2,1.,min(line.x,line.y))));
  if(equator) color = mix(color,vec3(1.,.58,.18),1.-smoothstep(.4,1.3,abs(mapUV.y-.5)/max(fwidth(mapUV.y),.000001)));
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}
