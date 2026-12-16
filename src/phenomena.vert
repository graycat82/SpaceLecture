uniform int body;
uniform float seconds,size;
uniform vec3 eye,sun;
varying vec4 emission;
const float tau=6.2831853;
float hash(float x){
  x=fract(x*.1031);
  x*=x+33.33;
  return fract(x*(x+x));
}
vec3 surfaceAt(float lon,float lat){
  return vec3(cos(lon)*cos(lat),sin(lat),-sin(lon)*cos(lat));
}
void main(){
  float i=float(gl_VertexID);
  float u=hash(i+1.),v=hash(i+393.7),w=hash(i+2045.3);
  vec3 p;
  if(body==2){
    // Filaments rise between two fixed footpoints and fall back to the Sun.
    float arc=mod(i,11.);
    float t=fract(u+seconds*.062);
    float arch=sin(t*3.14159265);
    float resolved=smoothstep(2.,6.,size);
    float strand=sin(t*tau*2.+floor(v*4.)*1.57+arc);
    float lon=arc*2.4+(t-.5)*(.14+.12*hash(arc));
    float lat=.44*sin(arc*1.6)+arch*((w-.5)*.015+.011*strand*resolved);
    p=surfaceAt(lon,lat)*(1.+arch*(.065+.067*hash(arc+9.)+.019*v+.008*strand*resolved));
    emission=vec4(1.,.22+.32*v,.07,.052+.048*resolved);
  }else if(body==0){
    // Two rippling curtains around a tilted illustrative magnetic axis.
    float lon=u*tau;
    float lat=1.18+.035*sin(lon*7.+seconds*.42)+.011*sin(lon*23.-seconds)+.012*w;
    vec3 n=surfaceAt(lon,lat*sign(mod(i,2.)-.5));
    n.xy=mat2(.9848,.17365,-.17365,.9848)*n.xy;
    p=n*(1.012+.046*v);
    float night=1.-smoothstep(-.35,.06,dot(n,sun));
    float folds=.65+.35*sin(52.*lon+seconds*1.4);
    emission=vec4(mix(vec3(.13,1.,.62),vec3(.76,.18,.52),v*v),night*folds*.15*(1.-.8*v));
  }else{
    // Io: ballistic fans. Enceladus: narrow jets around the south pole.
    bool ice=body==602;
    float vent=mod(i,ice?6.:5.);
    float t=fract(u+seconds*(ice?.14:.23));
    float bearing=tau*w;
    float flight=ice?t:4.*t*(1.-t);
    float h=flight*(ice?.21+.18*v:.105+.042*v);
    float r=t*(ice?.04:.24)*sqrt(v);
    float lon=vent*2.4;
    float lat=ice?-1.49+.036*sin(vent):.62*sin(vent*2.3);
    vec3 n=surfaceAt(lon,lat);
    vec3 east=surfaceAt(lon+1.5707963,0.);
    p=n*(1.+h)+r*(east*cos(bearing)+cross(n,east)*sin(bearing));
    vec3 tint=ice?vec3(.49,.83,1.):mix(vec3(1.,.26,.04),vec3(.72,.69,.61),smoothstep(.01,.18,t));
    emission=vec4(tint,(ice?.033:.095)*(1.-t));
  }
  // Depth is compressed per body. Test the eye segment against the scaled
  // sphere explicitly to hide particles behind its limb.
  vec3 delta=eye-p;
  float k=clamp(-dot(p,delta)/dot(delta,delta),0.,1.);
  if(length(p+k*delta)<1.)emission.a=0.;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  gl_PointSize=size*(.75+.5*w);
}
