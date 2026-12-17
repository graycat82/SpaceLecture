varying vec3 direction;
uniform sampler2D sky, patterns;
uniform float skyGain;
uniform bool coordinates, vivid, galaxy, figures, air, ecliptic;
uniform float radiusSin, exposure,solarPixels,sunBloom;
uniform bool detail;
uniform vec3 solarPole;
uniform vec3 center, light;
uniform vec3 solarDirection, zenith;
uniform float solarRadius, airBlend, visibility, opaqueVisibility;
uniform int body;
const float PI = 3.14159265;
void main(){
  vec3 ray = normalize(direction);
  // NASA equatorial maps: RA increases to the left, 0h at the centre.
  vec2 uv=vec2(.5-atan(ray.y,ray.x)/(2.*PI), .5+asin(clamp(ray.z,-1.,1.))/PI);
  vec3 color = vec3(.0008,.0014,.0032);
  // Wrap derivatives at RA 12h to avoid a blurred seam.
  vec2 dx=dFdx(uv),dy=dFdy(uv);
  dx.x-=round(dx.x);
  dy.x-=round(dy.x);
  if(galaxy){
    vec3 field=textureGrad(sky,uv,dx,dy).rgb;
    // The 8K SVS plate has about 1/4 the linear intensity per texel of the
    // 4K plate. Match the display exposure across the two source resolutions.
    if(textureSize(sky,0).x==8192)field*=4.;
    float glare=1.-.98*smoothstep(.87,1.,dot(ray,solarDirection));
    if(vivid)field=max(vec3(0.),mix(vec3(dot(field,vec3(.21,.72,.07))),field,1.65));
    color+=field*skyGain*glare*(vivid?.42:.135);
  }
  if(coordinates){
    vec2 grid=uv*vec2(24.,12.);
    vec2 width=max(vec2(.000001),(abs(dx)+abs(dy))*vec2(24.,12.));
    vec2 dist=abs(fract(grid+.5)-.5)/width;
    float line=1.-smoothstep(.18,1.,min(dist.x,dist.y));
    color+=vec3(.033,.104,.16)*line;
  }
  if(figures) color += textureGrad(patterns,uv,dx,dy).r*vec3(.16,.45,.76);
  float plane = dot(ray,vec3(0.,-.397777,.917482));
  if(ecliptic) color += vec3(.78,.35,.09)*(1.-smoothstep(.0004,.0014,abs(plane)));
  vec3 radial = ray-center*dot(ray,center);
  float d = max(0.,length(radial)/radiusSin-1.);
  float bloom=0.;
  if(dot(ray,solarDirection)>0.){
    vec3 radialSun=ray-solarDirection*dot(ray,solarDirection);
    float d=max(0.,length(radialSun)/solarRadius-1.);
    // Add a compact white core and softer forward scatter after sky attenuation.
    if(sunBloom>0. && d<32.){
      bloom=sunBloom*(3.8*exp(-1.65*d)+.62*exp(-.22*d));
    }
    // Project onto a stable solar tangent frame, independent of camera roll.
    vec3 x=cross(solarDirection,solarPole);
    if(dot(x,x)<.00001)x=cross(solarDirection,vec3(1,0,0));
    x=normalize(x);
    float angle=atan(dot(radialSun,cross(x,solarDirection)),dot(radialSun,x)+1.e-15);
    float corona = .68*exp(-d*23.)+.075*exp(-d*6.)+.005*exp(-d*2.);
    corona *= .95+.055*sin(angle*17.)+.04*cos(angle*49.);
    float streamers=pow(abs(sin(7.*angle+.22*sin(angle*21.))),6.);
    corona+=(1.-opaqueVisibility)*(.22+.11*streamers)*exp(-d*1.9);
    if(detail && d<5.){
      float nearMix=smoothstep(12.,140.,solarPixels);
      float plume=sin(5.*angle+.47*sin(13.*angle+1.4*d));
      float filaments=sin(89.*angle+.8*sin(33.*angle)+d*5.);
      corona*=1.+nearMix*(.19*plume+.058*filaments);
      // Longer equatorial streamers align to the same projected solar pole.
      float fan=pow(abs(cos(angle+.1*plume)),4.);
      corona+=nearMix*(.022+.16*(1.-opaqueVisibility))*fan*streamers*exp(-1.38*d);
      corona+=nearMix*.071*pow(abs(plume),9.)*exp(-d*6.);
    }
    color += mix(vec3(.84,.93,1.),vec3(1.,.42,.095),opaqueVisibility)*corona;
  }
  if(body==0 && air && dot(ray,center)>0.){
    float day = smoothstep(-.24,.26,dot(normalize(radial),light)+dot(-center,light)*radiusSin);
    color += (1.-airBlend)*vec3(.065,.38,.95)*(.024+.976*day)*(.56*exp(-d*222.)+.085*exp(-d*54.));
  }
  // Single-scattering approximation. Slant path grows at the horizon;
  // Rayleigh and forward Mie phases scatter the attenuated solar spectrum.
  if(airBlend>0.0001){
    float elevation=dot(zenith,solarDirection);
    float mu=clamp(dot(ray,solarDirection),-1.,1.);
    float h=max(0.,dot(ray,zenith));
    float path=1./sqrt(h*h+.003);
    float sunlight=1./sqrt(pow(max(elevation,0.),2.)+.001);
    vec3 beta=vec3(.045,.104,.245);
    vec3 absorption=vec3(.012,.019,.003);
    vec3 transmission=exp(-(beta+absorption+.023)*path*airBlend);
    vec3 incident=exp(-(beta+absorption+.018)*sunlight*.53);
    float mie=detail?.36/pow(1.64-1.6*mu,1.5):.36;
    float rayleigh=.75*(1.+mu*mu);
    float day=smoothstep(-.115,.08,elevation);
    vec3 scatter=(1.-transmission)*incident*(rayleigh+.095*mie)*day;
    float dusk=exp(-abs(elevation+.027)*19.)*exp(-h*5.);
    scatter+=vec3(.96,.205,.035)*dusk*(.14+.86*pow(max(mu,0.),5.))*airBlend;
    if(detail)scatter+=vec3(.022,.068,.22)*exp(-abs(elevation)*13.)*airBlend;
    if(body==5){
      // Dust reddens the sky while the forward lobe near the Sun stays blue.
      float sunset=exp(-abs(elevation)*8.);
      float forward=pow(max(0.,mu),76.);
      // Wider twilight aureole under fine dust, strongest near the horizon.
      if(detail)forward=mix(forward,pow(max(0.,mu),23.),.42*sunset);
      vec3 dust=vec3(.52,.19,.072)*(1.+.28*exp(-h*6.));
      vec3 blue=vec3(.13,.35,.72)+vec3(.18,.39,.65)*sunset;
      scatter=mix(dust,blue,forward)*smoothstep(-.18,.15,elevation)*airBlend;
    }else if(body==4 || body==606){
      transmission*=1.-airBlend;
      vec3 tint=body==4?vec3(.9,.55,.21):vec3(.79,.36,.075);
      float diffuse=body==4?.16+.71*day:.14+.85*day;
      scatter=tint*diffuse*(1.+.18*exp(-h*4.))*airBlend;
    }else if(body>=6){
      scatter*=body==8?vec3(.72,1.16,1.):body==9?vec3(.46,.8,1.12):vec3(2.1,1.4,.7);
    }
    float lit=.009+.991*visibility;
    color=color*transmission*(1.-.995*day*airBlend*lit)+scatter*lit;
  }
  color+=vec3(1.,.96,.85)*bloom;
  gl_FragColor = vec4(1.-exp(-color*exposure),1.);
  #include <colorspace_fragment>
}
