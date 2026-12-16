varying vec3 offsetEye;
varying vec2 mapUV;
varying vec3 normalEye;
varying vec3 toEye;
uniform sampler2D surface, nightMap, cloudsMap, oceanMap;
uniform vec3 sunlight, localLight;
uniform float exposure, drift;
uniform bool air, clouds, shadow, grid, equator;
uniform int body;

void main(){
  vec3 n = normalize(normalEye), v = normalize(toEye);
  float facing = max(dot(n,v),0.);
  float incidence = dot(n,sunlight);
  float day = max(incidence,0.);
  vec3 base = texture2D(surface,mapUV).rgb;
  float blocked=body==2?0.:obscuration(offsetEye);
  vec3 color;
  if(body==0){
    // Approximate light transport at orbital distances, including the twilight band.
    vec2 cloudUV = mapUV + vec2(drift,0.);
    float cloud = clouds ? texture2D(cloudsMap,cloudUV).r : 0.;
    // Approximate the displacement of the cloud layer toward the local Sun.
    vec2 angle = (mapUV-.5)*vec2(6.2831853,3.14159265);
    vec3 east = vec3(-sin(angle.x),0.,-cos(angle.x));
    vec3 north = vec3(-sin(angle.y)*cos(angle.x),cos(angle.y),sin(angle.y)*sin(angle.x));
    vec2 offset = vec2(dot(localLight,east)/max(.2,cos(angle.y)),2.*dot(localLight,north));
    offset *= .00032/max(.18,day);
    float shade = clouds && shadow ? texture2D(cloudsMap,cloudUV+offset).r : 0.;
    float water = texture2D(oceanMap,mapUV).r;
    float specular = pow(max(dot(reflect(-sunlight,n),v),0.),54.) * water;
    float dusk = smoothstep(-.18,.12,incidence);
    vec3 cities = texture2D(nightMap,mapUV).rgb;
    color = base * (.017 + 1.45*pow(day,.75)) * (1.-.68*shade);
    color += vec3(1.,.89,.7)*specular*.66*dusk;
    color += cities*vec3(1.85,1.45,1.02)*(1.-dusk);
    color = mix(color,vec3(.009 + 1.24*pow(day,.65)),smoothstep(.02,.98,cloud));
    if(air){
      float rim = pow(1.-facing,3.);
      color += vec3(.026,.23,.64) * (rim*1.35 + .037) * (.04+.96*dusk);
      color += vec3(.43,.105,.016)*exp(-abs(incidence+.035)*24.)*(.045+rim);
    }
    color*=irradiance*(1.-.975*blocked);
  }else if(body==1){
    // A lunar regolith approximation preserves the bright limb at full phase.
    color=base*(.003+irradiance*(1.-blocked)*(1.7*day/(day+facing+.06)+.65*day)
      +lunarLight(n,blocked,day));
  }else{
    float granule = texture2D(surface,mapUV*vec2(7.,5.)).r;
    float brightness = (.34+.66*facing)*(.44+.9*base.r+.18*granule);
    color = vec3(2.25, .69+.46*base.g, .14+.22*base.g) * brightness;
  }
  color = 1. - exp(-color*exposure);
  // UV seam is at the boundary of the indexed mesh, not inside a triangle.
  vec2 cell = mapUV * vec2(24.,12.);
  vec2 line = abs(fract(cell+.5)-.5) / max(fwidth(cell),vec2(.00001));
  if(grid) color = mix(color,vec3(.35,.7,.96),.38*(1.-smoothstep(.2,1.,min(line.x,line.y))));
  if(equator) color = mix(color,vec3(1.,.58,.18),1.-smoothstep(.4,1.3,abs(mapUV.y-.5)/max(fwidth(mapUV.y),.000001)));
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}
