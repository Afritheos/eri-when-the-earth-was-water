// Atmosphere: a small Rayleigh/Mie scattering solve baked into a sky-view
// table each time the sun moves. Sky, fog and image lighting all read it.
import * as THREE from 'three';
import { U, Pass, NOISE, pick, V, clamp, smooth, lerp } from './shared.js';

const ATMOS = /* glsl */`
varying vec2 vUv; uniform vec3 uSunDir; uniform float uHaze;
const float PI=3.14159265,R0=6371e3,R1=6471e3;
vec2 rsi(vec3 o,vec3 d,float r){ float b=dot(d,o),c=dot(o,o)-r*r,q=b*b-c; if(q<0.) return vec2(1e5,-1e5); q=sqrt(q); return vec2(-b-q,-b+q); }
void main(){
  float az=vUv.x*PI, e=vUv.y*2.-1.; float el=sign(e)*e*e*PI*.5; float el0=max(el,.004);
  float sel=asin(clamp(uSunDir.y,-1.,1.));
  vec3 s=vec3(cos(sel),sin(sel),0.), d=vec3(cos(el0)*cos(az),sin(el0),cos(el0)*sin(az)), o=vec3(0.,R0+60.,0.);
  vec3 kr=vec3(5.5e-6,13.0e-6,22.4e-6); float km=1.1e-5*uHaze;
  float L=rsi(o,d,R1).y, ds=L/20., t=0., odR=0., odM=0.; vec3 sr=vec3(0.),sm=vec3(0.),ms=vec3(0.);
  for(int i=0;i<20;i++){
    vec3 p=o+d*(t+ds*.5); float h=length(p)-R0, a=exp(-h/8e3)*ds, b=exp(-h/1.2e3)*ds; odR+=a; odM+=b;
    float js=rsi(p,s,R1).y/8., jt=0., jR=0., jM=0.;
    for(int j=0;j<8;j++){ float jh=length(p+s*(jt+js*.5))-R0; jR+=exp(-jh/8e3)*js; jM+=exp(-jh/1.2e3)*js; jt+=js; }
    float shade=rsi(p,s,R0).x>0.&&rsi(p,s,R0).x<1e8&&dot(p,s)<0.?0.:1.;
    vec3 att=exp(-(km*(odM+jM)+kr*(odR+jR))); sr+=a*att*shade; sm+=b*att*shade;
    ms+=(a*kr+b*km)*exp(-(km*odM+kr*odR))*exp(-kr*jR*.35)*shade; t+=ds;
  }
  float mu=dot(d,s), g=.77;
  float pr=3./(16.*PI)*(1.+mu*mu), pm=3./(8.*PI)*((1.-g*g)*(1.+mu*mu))/(pow(1.+g*g-2.*g*mu,1.5)*(2.+g*g));
  vec3 c=20.*(pr*kr*sr+pm*km*sm+ms*.042);
  c+=vec3(.0013,.0022,.0048)*(1.-.5*clamp(el,0.,1.)); // deep starlit tropical airglow
  if(el<0.) c*=mix(1.,.35,smoothstep(0.,.5,-el));
  gl_FragColor=vec4(c,1.);
}`;

export const SKY = /* glsl */`
uniform sampler2D uSky; uniform vec3 uSunDir;
vec3 skyLut(vec3 d){
  vec2 a=normalize(d.xz+vec2(1e-5,0.)), b=normalize(uSunDir.xz+vec2(1e-5,0.));
  float el=asin(clamp(d.y,-1.,1.))/1.5707963;
  return textureLod(uSky,vec2(acos(clamp(dot(a,b),-1.,1.))/3.14159265,.5+.5*sign(el)*sqrt(abs(el))),0.).rgb;
}`;

// Cloud slab shared by the full-screen march, the reflections and the lighting.
export const CLOUD = /* glsl */`
uniform highp sampler3D uNoise3; uniform float uCover,uCloudTime; uniform vec4 uSkyOpen; uniform vec3 uLightDir,uLightCol; uniform float uNight;
const float CB=620., CT=1450.;
float cloudD(vec3 p,bool fine){
  float h=(p.y-CB)/(CT-CB); if(h<0.||h>1.) return 0.;
  vec3 q=p+vec3(uCloudTime*9.,0.,uCloudTime*4.);
  float base=textureLod(uNoise3,q*.00023,0.).r, big=textureLod(uNoise3,vec3(q.xz*.000052,.31),0.).g;
  float cov=uCover+(big-.5)*.62;
  if(uSkyOpen.w>0.) cov-=uSkyOpen.w*smoothstep(uSkyOpen.z,uSkyOpen.z*.25,distance(p.xz,uSkyOpen.xy));
  float prof=smoothstep(0.,.12,h)*smoothstep(1.,.35,h);
  float d=base*prof-(1.-cov)*.62; if(d<=0.) return 0.;
  if(fine){ float e=textureLod(uNoise3,q*.00125+vec3(0.,uCloudTime*.003,0.),0.).r*.62+textureLod(uNoise3,q*.0047,0.).r*.38; d-=(1.-e)*.24*(1.-d*.8); }
  return clamp(d*4.6,0.,1.);
}
float hg(float m,float g){ return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*m,1.5)); }
vec4 clouds(vec3 ro,vec3 rd,int steps,float jit,vec3 amb){
  float a=(CB-ro.y)/rd.y,b=(CT-ro.y)/rd.y; float t0=max(0.,min(a,b)),t1=max(a,b);
  if(t1<=0.||abs(rd.y)<1e-4) return vec4(0.);
  bool ab=ro.y>CB; if(t0>90000.) return vec4(0.);
  t1=min(t1,t0+(ab?7000.:5200.)); float n=float(steps), ds=(t1-t0)/n, t=t0+ds*jit, T=1.; vec3 L=vec3(0.);
  float mu=dot(rd,uLightDir), ph=mix(hg(mu,.72),hg(mu,-.22),.35)*1.25+.02;
  for(int i=0;i<steps;i++){
    vec3 p=ro+rd*t; float d=cloudD(p,true);
    if(d>.002){
      float s=0.; for(int j=1;j<5;j++) s+=cloudD(p+uLightDir*float(j*j)*22.,false)*float(2*j-1)*22.;
      float od=s*.029, h=(p.y-CB)/(CT-CB);
      float powder=1.-exp(-d*12.);
      vec3 li=uLightCol*(exp(-od)+.36*exp(-od*.22)+.14*exp(-od*.055))*ph*powder*(1.12-.28*exp(-od*2.4))*3.35+amb*(.28+.84*h);
      float ex=exp(-d*ds*.022); L+=T*li*(1.-ex); T*=ex; if(T<.01) break;
    }
    t+=ds;
  }
  float fade=exp(-t0/(ab?42000.:9500.)); return vec4(L*fade,(1.-T)*fade);
}`;

export class Sky {
  constructor(renderer) {
    this.renderer = renderer;
    this.lut = new THREE.WebGLRenderTarget(256, 160, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    U.uSky.value = this.lut.texture;
    this.bake = new Pass(ATMOS, pick('uSunDir', 'uHaze'));
    this.uCloudTime = { value: 0 };
    const mat = (reflect) => new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
      uniforms: { ...pick('uSunDir', 'uSunCol', 'uSky', 'uNoise3', 'uCover', 'uSkyOpen', 'uLightDir', 'uLightCol', 'uNight', 'uTime'), uCloudTime: this.uCloudTime, uCloudy: { value: reflect ? 1 : 0 }, uGround: { value: V(.05, .055, .04) }, uEnv: { value: 0 } },
      vertexShader: `varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.); gl_Position=p.xyww; gl_Position.z=p.w*.999999; }`,
      fragmentShader: /* glsl */`
        varying vec3 vD; uniform vec3 uSunCol,uGround; uniform float uCloudy,uEnv,uTime; ${NOISE} ${SKY} ${CLOUD}
        void main(){
          vec3 d=normalize(vD), c=skyLut(d); float mu=dot(d,uSunDir);
          if(uEnv<.5&&d.y<0.){ // open water beyond the edge of the map, seen from the air
            float F=.02+.98*pow(1.+d.y,5.); c=skyLut(vec3(d.x,-d.y,d.z))*F+vec3(.03,.034,.018)*(skyLut(vec3(0.,1.,0.))*2.4+uLightCol*.2)+uSunCol*.05*pow(max(dot(reflect(d,vec3(0.,1.,0.)),uSunDir),0.),260.); }
          if(uEnv<.5){
            float sd=smoothstep(.99994,.99997,mu); c+=uSunCol*sd*900.*smoothstep(-.02,.01,d.y);
            if(uNight>.01&&d.y>0.){
              // Stars on a spherical grid, a band for the Milky Way, and the moon.
              vec2 s=vec2(atan(d.z,d.x)*90.,asin(d.y)*90.); vec2 id=floor(s); vec2 r=hash22(id); float b=hash12(id+7.);
              float st=smoothstep(.05+.03*b,0.,length((fract(s)-.5-(r-.5)*.8)*vec2(cos(asin(d.y)),1.)))*step(.62,b);
              float band=exp(-pow(dot(d,normalize(vec3(.5,.35,-.8)))*3.2,2.));
              float tw=.75+.25*sin(uTime*3.+b*90.);
              c+=uNight*(st*tw*mix(vec3(1.,.84,.68),vec3(.75,.87,1.),r.x)*(.012+.5*pow((b-.62)/.38,9.))+band*.006*smoothstep(-.45,.75,fbm2(d.xz*5.+d.y*3.,6))*vec3(.8,.85,1.))*smoothstep(0.,.2,d.y);
              float m=dot(d,uLightDir); c+=uNight*smoothstep(.99985,.99990,m)*vec3(1.,.96,.88)*(1.6+.7*vnoise(d.xy*190.)+.4*vnoise(d.xy*420.));
              c+=uNight*vec3(.5,.6,.8)*pow(max(m,0.),900.)*.05;
            }
          }
          if(uCloudy>.5&&d.y>.012){ vec4 k=clouds(vec3(0.),d,14,.5,skyLut(vec3(0.,1.,0.))*2.2+skyLut(normalize(vec3(d.x,.1,d.z)))*.4); c=c*(1.-k.a)+k.rgb; }
          if(uEnv>.5&&d.y<0.) c=mix(c,uGround*(uLightCol*max(uLightDir.y,0.)*.32+skyLut(vec3(0.,1.,0.))*3.),smoothstep(0.,-.12,d.y));
          gl_FragColor=vec4(min(c,vec3(uEnv>.5?60.:2000.)),1.);
        }`,
    });
    const geo = new THREE.SphereGeometry(10, 48, 32);
    this.dome = new THREE.Mesh(geo, mat(false));
    this.domeReflect = new THREE.Mesh(geo, mat(true));
    for (const m of [this.dome, this.domeReflect]) { m.frustumCulled = false; m.renderOrder = -10; }
    this.domeReflect.visible = false;
    this.envScene = new THREE.Scene();
    const em = mat(true); em.uniforms.uEnv.value = 1; this.envMat = em;
    const ed = new THREE.Mesh(geo, em); ed.frustumCulled = false; this.envScene.add(ed);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envAge = 99; this.lastKey = '';
  }

  // hour: 0..24. The land is six degrees north, so the sun climbs almost overhead.
  setHour(hour) {
    const a = (hour - 6) / 12 * Math.PI;
    const s = V(Math.cos(a), Math.sin(a), 0).applyAxisAngle(V(1, 0, 0), .32).applyAxisAngle(V(0, 1, 0), .55);
    U.uSunDir.value.copy(s);
    const el = Math.asin(clamp(s.y, -1, 1));
    const m = 1 / (Math.max(Math.sin(el), 0) + .15 * Math.pow(Math.max(el * 57.3, -3.2) + 3.885, -1.253));
    const hz = U.uHaze.value, up = smooth(-.035, .03, el);
    U.uSunCol.value.set(...[5.5e-6, 13e-6, 22.4e-6].map(k => 20 * up * Math.exp(-(k * 8e3 + 1.1e-5 * hz * 1.2e3) * m)));
    const night = smooth(-.06, -.2, el); U.uNight.value = night;
    if (night > 0) {
      const moon = V(-.42, .62, .5).normalize();
      U.uLightDir.value.copy(moon); U.uLightCol.value.set(.10, .135, .2).multiplyScalar(night);
    } else { U.uLightDir.value.copy(s); if (s.y < .02) U.uLightDir.value.y = .02; U.uLightDir.value.normalize(); U.uLightCol.value.copy(U.uSunCol.value); }
    this.hour = hour;
  }

  update(scene, dt) {
    const key = U.uSunDir.value.toArray().map(x => x.toFixed(4)).join() + U.uHaze.value.toFixed(2);
    if (key !== this.lastKey) { this.bake.render(this.renderer, this.lut); this.lastKey = key; }
    this.envAge += dt;
    const ek = key + U.uCover.value.toFixed(2);
    if (this.envAge > .35 && ek !== this.envKey || !this.env) {
      const rt = this.pmrem.fromScene(this.envScene, 0, .1, 100);
      scene.environment = rt.texture; this.env?.dispose(); this.env = rt; this.envAge = 0; this.envKey = ek;
    }
  }
}
export { lerp };
