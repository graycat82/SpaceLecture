// Radial optical depth in equatorial radii. Shared by the visible ring
// and the inverse ray from a point on the planet towards the Sun.
float ringDepth(int id,float r){
  if(id==7){
    if(r<1.23 || r>2.33)return 0.;
    float bands=.87+.09*sin(r*186.)+.045*sin(436.*r)+.035*cos(720.*r);
    if(r<1.53)return .16*bands;
    if(r<1.95)return (1.35+.4*cos(21.*r))*bands;
    if(r<2.025)return .042*bands;
    if(r<2.27)return (abs(r-2.215)<.004?.06:.63)*bands;
    return abs(r-2.326)<.003?.24:0.;
  }
  if(id==8 && r<2.05){
    float d=min(min(abs(r-1.75),abs(r-1.79)),min(abs(r-1.89),abs(r-2.0)));
    return .38*(1.-smoothstep(.002,.008,d));
  }
  if(id==9 && r<2.6){
    float d=min(abs(r-2.15),abs(r-2.54));
    return .105*(1.-smoothstep(.003,.014,d));
  }
  return 0.;
}
float ringTransmission(int id,vec3 p,vec3 light,vec3 axis){
  float slope=dot(light,axis);
  if(abs(slope)<.0001)return 1.;
  float t=-dot(p,axis)/slope;
  if(t<=0.)return 1.;
  return exp(-ringDepth(id,length(p+t*light))/abs(slope));
}
