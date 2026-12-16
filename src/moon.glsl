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
// North-up, planetocentric, east-positive. Wrap derivatives as well as U
// so sampling across ±180° does not pull in the coarsest mip level.
vec3 moonColor(int id,vec3 point,sampler2D atlas){
  vec3 n=normalize(point);
  float lon=dot(n.xy,n.xy)<1.e-14?0.:atan(n.y,n.x);
  vec2 uv=.5+vec2(lon/6.2831853,atan(n.z,length(n.xy))/3.14159265);
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=floor(dx.x+.5);
  dy.x-=floor(dy.x+.5);
  vec4 texel=textureGrad(atlas,uv,dx,dy);
  if(id<500)return texel.rgb*vec3(.78,.63,.51);
  if(id==501)return texel.rgb;
  if(id==502)return texel.rgb*vec3(1.25,1.12,.94);
  if(id==503)return texel.rgb*vec3(.98,.91,.83);
  if(id==504)return texel.rgb*vec3(.72,.66,.61);
  if(id>=601 && id<=605)return vec3(.93,.96,1.)*(id==602?1.95:1.38)*pow(texel.r,.7);
  vec3 p=n*4.+mod(float(id),43.);
  float v=.45*strata(p)+.26*strata(p*3.7)+.16*strata(p*11.)+.09*strata(p*35.)+.04*strata(p*109.);
  if(id==606)return vec3(.89,.51,.19)*(.12+mix(.18+.08*v,texel.r,texel.a));
  if(id==608)return vec3(texel.r*1.4)*mix(.14,1.,smoothstep(-.21,.15,n.y+.9*n.z*n.z+v-.55));
  // Alpha is a separate coverage mask, independent of the terrain's albedo.
  vec3 ice=mix(vec3(.21,.23,.25),vec3(.86,.88,.92),smoothstep(.22,.77,v));
  float pits=.23*basin(3.*p)+.27*basin(9.*p)+.24*basin(21.*p);
  float tint=(id==702 || id==704 || id>=802)?.32:1.;
  vec3 inferred=ice*tint*(.68+pits);
  if(id>=802)return inferred;
  return mix(inferred,texel.rgb*(id==801?1.:tint*1.35),texel.a);
}
