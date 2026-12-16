varying vec3 direction;
uniform sampler2D sky, patterns;
uniform bool stars, galaxy, figures, air, ecliptic;
uniform float radiusSin, exposure;
uniform vec3 center, light;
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
  if(body==2){
    float angle = atan(radial.y,radial.x);
    float corona = .68*exp(-d*23.)+.075*exp(-d*6.)+.005*exp(-d*2.);
    corona *= .95+.055*sin(angle*17.)+.04*cos(angle*49.);
    color += vec3(1.,.42,.095)*corona;
  }
  if(body==0 && air){
    float day = smoothstep(-.24,.26,dot(normalize(radial),light)+dot(-center,light)*radiusSin);
    color += vec3(.065,.38,.95)*(.024+.976*day)*(.62*exp(-d*166.)+.095*exp(-d*34.));
  }
  gl_FragColor = vec4(1.-exp(-color*exposure),1.);
  #include <colorspace_fragment>
}
