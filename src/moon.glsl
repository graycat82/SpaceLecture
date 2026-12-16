// Spacecraft mosaics and synthetic albedo in fixed coordinates. Both the globe and local horizon
// use the same continuous spherical field, including the longitude seam.
float seed3(vec3 p){
  p=fract(p*vec3(.1031,.103,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
float strata(vec3 p){
  vec3 i=floor(p),u=smoothstep(0.,1.,fract(p));
  vec2 d=vec2(0.,1.);
  return mix(mix(mix(seed3(i),seed3(i+d.yxx),u.x),mix(seed3(i+d.xyx),seed3(i+d.yyx),u.x),u.y),
             mix(mix(seed3(i+d.xxy),seed3(i+d.yxy),u.x),mix(seed3(i+d.xyy),seed3(i+1.),u.x),u.y),u.z);
}
float basin(vec3 p){
  vec3 cell=floor(p);
  float r=length(fract(p)-.5)*3.;
  r*=1.+seed3(cell);
  return smoothstep(.68,.94,r)-smoothstep(.94,1.2,r)-.42*(1.-smoothstep(.5,.85,r));
}
vec3 moonColor(int id,vec2 uv,sampler2D atlas){
  // Use only the projected image inside the NASA latitude/longitude frame.
  // Titan's map starts at 360 W, the other Cassini maps at 180 W.
  if(id==606){
    vec2 st=vec2(.046,.09)+vec2(fract(uv.x+.5),uv.y)*vec2(.922,.818);
    return vec3(.89,.51,.19)*(.12+texture2D(atlas,st).r);
  }
  if(id>=601 && id<=605){
    float value=texture2D(atlas,uv).r;
    return vec3(.93,.96,1.)*(id==602?1.95:1.38)*pow(value,.7);
  }
  vec2 a=(uv-.5)*vec2(6.2831853,3.14159265);
  vec3 n=vec3(cos(a.x)*cos(a.y),sin(a.x)*cos(a.y),sin(a.y));
  vec3 p=n*4.+mod(float(id),43.);
  float broad=strata(p);
  float v=.45*broad+.26*strata(p*3.7)+.16*strata(p*11.)+.09*strata(p*35.)+.04*strata(p*109.);
  float cracks=1.-smoothstep(.003,.026,abs(strata(p*1.8+v*.13)-.52));
  float pits=.23*basin(3.*p)+.27*basin(9.*p)+.24*basin(21.*p);
  vec3 ice=mix(vec3(.21,.23,.25),vec3(.86,.88,.92),smoothstep(.22,.77,v));
  if(id<500)return vec3(.29,.218,.17)*(.28+v+pits);
  if(id==501){
    vec3 sulfur=mix(vec3(.45,.123,.037),vec3(1.,.78,.31),smoothstep(.31,.57,v));
    return mix(sulfur,vec3(.05,.02,.01),smoothstep(.76,.84,strata(p*5.)));
  }
  if(id==502)return mix(ice*vec3(1.,.87,.67),vec3(.27,.103,.055),cracks*.73);
  // Synchronous prograde moons move towards negative fixed Y.
  if(id==608){
    vec2 st=vec2(.041,.098)+uv*vec2(.925,.838);
    return vec3(texture2D(atlas,st).r*1.4)*mix(.14,1.,smoothstep(-.21,.15,n.y+.9*n.z*n.z+v-.55));
  }
  if(id==801){
    vec3 map=texture2D(atlas,uv).rgb;
    return mix(ice*.47,map,smoothstep(.001,.05,dot(map,vec3(1.))));
  }
  float tint=(id==504 || id==702 || id==704 || id>=802)?.32:id==503?.61:1.;
  return ice*tint*(1.+pits-.27*cracks);
}
