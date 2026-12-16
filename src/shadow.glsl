// Receiver radii in eye or body coordinates. One slot for every possible
// intervening body (32 entries less the Sun and the receiver).
uniform vec3 sourcePos, bouncePos;
uniform vec4 occluders[30];
uniform int count;
uniform float sourceSize, irradiance, bouncePower;
const float circleTau=6.28318530718;

float discMask(float r,float d){
  if(d>=1.+r)return 0.;
  if(d<=abs(1.-r))return min(1.,r*r);
  float x=(d*d+1.-r*r)/(2.*d);
  float y=sqrt(max(0.,1.-x*x));
  return clamp((atan(y,x)+r*r*atan(y,d-x)-d*y)/3.14159265,0.,1.);
}

// Integrate exposed arcs of the clipped union. Walk to the next intersection
// instead of allocating or sorting an array of endpoints per fragment.
float unionMask(vec3 discs[31],int last){
  float area=0.;
  for(int i=0;i<=last;i++){
    vec3 a=discs[i];
    float lo=0.;
    for(int stepIndex=0;stepIndex<=2*last;stepIndex++){
      float hi=circleTau;
      for(int j=0;j<=last;j++){
        vec3 b=discs[j];
        vec2 v=b.xy-a.xy;
        float d=length(v);
        if(d>=a.z+b.z || d<=abs(a.z-b.z))continue;
        float phi=atan(v.y,v.x);
        float c=clamp((d*d+a.z*a.z-b.z*b.z)/(2.*d*a.z),-1.,1.);
        float delta=atan(sqrt(max(0.,1.-c*c)),c);
        vec2 cuts=mod(phi+vec2(-delta,delta),circleTau);
        if(cuts.x>lo)hi=min(hi,cuts.x);
        if(cuts.y>lo)hi=min(hi,cuts.y);
      }
      float mid=.5*(lo+hi);
      vec2 p=a.xy+a.z*vec2(cos(mid),sin(mid));
      bool covered=false;
      for(int j=1;j<=last;j++){
        vec3 b=discs[j];
        float gap=distance(a.xy,b.xy);
        if(all(equal(a,b)))covered=covered||j<i;
        else if(gap<=abs(a.z-b.z))covered=covered||a.z<b.z;
        else if(gap<a.z+b.z && distance(p,b.xy)<b.z)covered=true;
      }
      if(i==0?covered:(!covered && dot(p,p)<=1.)){
        float span=hi-lo;
        area+=a.z*(a.z*span+a.x*(sin(hi)-sin(lo))-a.y*(cos(hi)-cos(lo)));
      }
      if(hi==circleTau)break;
      lo=hi;
    }
  }
  return clamp(area/circleTau,0.,1.);
}

// ANGLE's asin approximation has a nonzero error near zero, larger than
// Mercury's angular radius. Use the odd Taylor polynomial for small angles.
float arcSin(float x){
  float q=x*x;
  return x<.1?x*(1.+q*(1./6.+q*(.075+q*5./112.))):asin(x);
}

float obscuration(vec3 point){
  if(count==0)return 0.;
  vec3 s=sourcePos-point;
  float solar=arcSin(sourceSize/length(s));
  vec3 axis=normalize(s);
  vec3 east=normalize(cross(abs(axis.z)>.99?vec3(1,0,0):vec3(0,0,1),axis));
  vec3 north=cross(axis,east);
  vec3 discs[31];
  discs[0]=vec3(0,0,1);
  int hits=0;
  for(int i=0;i<count;i++){
    vec3 b=occluders[i].xyz-point;
    if(dot(s,b)<=0. || dot(s,s)<=dot(b,b))continue;
    float r=arcSin(min(1.,occluders[i].w/length(b)))/solar;
    vec3 unitB=normalize(b);
    float d=2.*arcSin(.5*length(axis-unitB))/solar;
    if(d>=1.+r)continue;
    if(r>=1.+d)return 1.;
    if(count==1)return discMask(r,d);
    vec2 v=vec2(dot(unitB,east),dot(unitB,north));
    hits++;
    discs[hits]=vec3(v*(d/max(length(v),1.e-15)),r);
  }
  if(hits==0)return 0.;
  if(hits==1)return discMask(discs[1].z,length(discs[1].xy));
  return unionMask(discs,hits);
}

// One diffuse bounce, normalised by the 1 AU solar flux. The copper term
// is transmitted sunlight through Earth's atmosphere, not Earthshine.
float reflectedLight(vec3 point,vec3 n){
  vec3 ray=bouncePos-point;
  return bouncePower*max(0.,dot(n,ray))/max(1.e-12,pow(length(ray),3.));
}
vec3 lunarLight(float shade,float day){
  return vec3(.32,.044,.013)*day*pow(shade,5.);
}
