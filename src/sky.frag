varying vec3 direction;
uniform sampler2D sky, patterns;
uniform bool stars, galaxy, figures, air, ecliptic;
uniform float radiusSin, exposure;
uniform vec3 center, light;
uniform vec3 solarDirection, zenith;
uniform float solarRadius, airBlend;
uniform int body;
const float PI = 3.14159265;
void main(){
  vec3 ray = normalize(direction);
  // NASA equatorial maps: RA increases to the left, 0h at the centre.
  vec2 uv=vec2(.5-atan(ray.y,ray.x)/(2.*PI), .5+asin(clamp(ray.z,-1.,1.))/PI);
  vec3 color = vec3(.0008,.0014,.0032);
  vec3 field = texture2D(sky,uv).rgb;
  vec3 diffuse = textureLod(sky,uv,5.).rgb;
  if(stars) color += pow(max(field-diffuse,vec3(0.)),vec3(1.65))*(body==2?.045:.34);
  if(galaxy) color += diffuse*.37;
  if(figures) color += texture2D(patterns,uv).r*vec3(.16,.45,.76);
  float plane = dot(ray,vec3(0.,-.397777,.917482));
  if(ecliptic) color += vec3(.78,.35,.09)*(1.-smoothstep(.0004,.0014,abs(plane)));
  vec3 radial = ray-center*dot(ray,center);
  float d = max(0.,length(radial)/radiusSin-1.);
  if(dot(ray,solarDirection)>0.){
    vec3 radialSun=ray-solarDirection*dot(ray,solarDirection);
    float d=max(0.,length(radialSun)/solarRadius-1.);
    float angle = atan(radial.y,radial.x);
    float corona = .68*exp(-d*23.)+.075*exp(-d*6.)+.005*exp(-d*2.);
    corona *= .95+.055*sin(angle*17.)+.04*cos(angle*49.);
    color += vec3(1.,.42,.095)*corona;
  }
  if(body==0 && air && dot(ray,center)>0.){
    float day = smoothstep(-.24,.26,dot(normalize(radial),light)+dot(-center,light)*radiusSin);
    color += (1.-airBlend)*vec3(.065,.38,.95)*(.024+.976*day)*(.62*exp(-d*166.)+.095*exp(-d*34.));
  }
  // Preview sky for surface orientation. Detailed scattering belongs to phase 4.
  float elevation=dot(zenith,solarDirection);
  float daylight=smoothstep(-.16,.18,elevation);
  float horizon=exp(-max(0.,dot(ray,zenith))*5.);
  vec3 blue=mix(vec3(.035,.22,.64),vec3(.55,.84,1.),horizon);
  float dusk=exp(-abs(elevation)*12.)*horizon;
  color=mix(color,blue,daylight*airBlend*.97);
  color+=airBlend*(vec3(1.,.25,.048)*dusk+vec3(.8,.52,.23)*daylight*pow(max(0.,dot(ray,solarDirection)),240.));
  gl_FragColor = vec4(1.-exp(-color*exposure),1.);
  #include <colorspace_fragment>
}
