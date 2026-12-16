// Coordinates are in radii of the illuminated body. Work in units of
// the solar angular radius to resolve the narrow umbra in float precision.
uniform vec3 sourcePos, blockerPos;
uniform float sourceSize, blockerSize, irradiance;
float obscuration(vec3 point){
  if(blockerSize==0.)return 0.;
  vec3 s=sourcePos-point, b=blockerPos-point;
  if(dot(s,b)<=0. || dot(s,s)<=dot(b,b)) return 0.;
  float a=asin(sourceSize/length(s));
  float r=asin(min(1.,blockerSize/length(b)))/a;
  float d=2.*asin(.5*length(normalize(s)-normalize(b)))/a;
  if(d>=1.+r) return 0.;
  if(d<=abs(1.-r)) return min(1.,r*r);
  float x=(d*d+1.-r*r)/(2.*d);
  return clamp((acos(clamp(x,-1.,1.))+r*r*acos(clamp((d-x)/r,-1.,1.))
    -d*sqrt(max(0.,1.-x*x)))/3.14159265,0.,1.);
}

// Earthshine follows the illuminated fraction of Earth seen from the Moon.
// A faint copper component approximates light refracted through Earth's limb.
vec3 lunarLight(vec3 n,float shade,float day){
  vec3 earth=normalize(blockerPos);
  float phase=.5-.5*dot(earth,normalize(sourcePos));
  return vec3(.05,.075,.12)*max(0.,dot(n,earth))*phase+
    vec3(.32,.044,.013)*day*pow(shade,5.);
}
