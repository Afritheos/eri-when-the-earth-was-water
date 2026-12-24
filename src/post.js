import * as THREE from 'three';
import { U, Pass, NOISE, pick, HEARTHS } from './shared.js';
import { SKY, CLOUD } from './sky.js';

const HF = THREE.HalfFloatType;
const rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: HF, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
const RECON = /* glsl */`
uniform sampler2D tDepth; uniform mat4 uInvVP; uniform vec3 uCam; uniform vec2 uNF;
vec3 worldAt(vec2 uv,float z){ vec4 p=uInvVP*vec4(uv*2.-1.,z*2.-1.,1.); return p.xyz/p.w; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

export class Post {
  constructor(renderer) {
    this.r = renderer; this.scale = 1; this.cloudSteps = 44;
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: HF, samples: 4, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.comp = rt(); this.ao = rt(); this.cloud = rt(); this.rays = rt(); this.raysB = rt();
    this.down = Array.from({ length: 6 }, () => rt()); this.upT = Array.from({ length: 5 }, () => rt());
    this.lum = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }));
    const cam = this.cam = { tDepth: { value: this.main.depthTexture }, uInvVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uNF: { value: new THREE.Vector2(.1, 4000) }, uPx: { value: new THREE.Vector2() }, uFrame: { value: 0 } };
    this.uBeam = { value: new THREE.Vector4(0, 0, 0, 0) }; this.uMist = { value: 1 }; this.uFog = { value: 1 }; this.uAbove = { value: 0 };

    this.pAO = new Pass(/* glsl */`varying vec2 vUv; uniform vec2 uPx; ${RECON}
      void main(){ float z=textureLod(tDepth,vUv,0.).r; if(z>=.99999){ gl_FragColor=vec4(1.); return; }
        vec3 p=worldAt(vUv,z); vec2 e=uPx; vec3 px=worldAt(vUv+vec2(e.x,0),textureLod(tDepth,vUv+vec2(e.x,0),0.).r)-p, mx=p-worldAt(vUv-vec2(e.x,0),textureLod(tDepth,vUv-vec2(e.x,0),0.).r);
        vec3 py=worldAt(vUv+vec2(0,e.y),textureLod(tDepth,vUv+vec2(0,e.y),0.).r)-p, my=p-worldAt(vUv-vec2(0,e.y),textureLod(tDepth,vUv-vec2(0,e.y),0.).r);
        vec3 n=normalize(cross(dot(px,px)<dot(mx,mx)?px:mx,dot(py,py)<dot(my,my)?py:my)); float d=distance(p,uCam); if(dot(n,uCam-p)<0.) n=-n;
        float R=.55+d*.012, sr=min(R/d*.85,.13), a=ign(gl_FragCoord.xy)*6.283, o=0.;
        for(int i=0;i<14;i++){ float f=(float(i)+.5)/14.; float an=a+float(i)*2.39996; vec2 q=vUv+vec2(cos(an)*uPx.x/uPx.y,sin(an))*sr*f; vec3 v=worldAt(q,textureLod(tDepth,q,0.).r)-p; float vv=dot(v,v); o+=max(0.,dot(v,n)-.012*d*.4-.01)/(vv+.012)*sqrt(R)*smoothstep(R*R*2.,0.,vv); }
        gl_FragColor=vec4(pow(clamp(1.-o/14.*1.12,0.,1.),1.42)); }`, { ...cam });

    this.pCloud = new Pass(/* glsl */`varying vec2 vUv; uniform float uFrame; ${NOISE} ${RECON} ${SKY} ${CLOUD}
      void main(){ vec3 rd=normalize(worldAt(vUv,.9)-uCam); float z=textureLod(tDepth,vUv,0.).r; if(uCam.y<CB&&(z<.99999||rd.y<.004)){ gl_FragColor=vec4(0.); return; }
        vec3 amb=skyLut(vec3(0.,1.,0.))*2.4+skyLut(normalize(vec3(rd.x,.12,rd.z)))*.5;
        vec4 c=clouds(uCam,rd,STEPS,ign(gl_FragCoord.xy+uFrame*5.588),amb);
        gl_FragColor=vec4(min(c.rgb,vec3(80.)),c.a); }`,
      { ...cam, ...pick('uSky', 'uSunDir', 'uNoise3', 'uCover', 'uSkyOpen', 'uLightDir', 'uLightCol', 'uNight'), uCloudTime: { value: 0 } }, { defines: { STEPS: 44 } });

    this.pComp = new Pass(/* glsl */`varying vec2 vUv; uniform sampler2D tMain,tAO,tCloud; uniform vec4 uBeam,uFire[${HEARTHS + 2}]; uniform float uMist,uFog,uTime,uLevel,uFrame,uRain; uniform highp sampler3D uNoise3; uniform vec3 uLightDir,uLightCol; uniform vec2 uPx; ${RECON} ${SKY}
      float hg(float m,float g){ return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*m,1.5)); }
      void main(){
        vec3 c=texture2D(tMain,vUv).rgb; float z=textureLod(tDepth,vUv,0.).r; bool sky=z>=.99999; vec3 w=worldAt(vUv,min(z,.99999)), rd=w-uCam; float d=length(rd); rd/=d; if(sky) d=(rd.y<-.0005&&uCam.y>100.)?min(uCam.y/-rd.y,60000.):5000.;
        if(!sky){ float ao=0.; vec2 e=uPx*2.; ao=(texture2D(tAO,vUv+e*vec2(-1,-1)).r+texture2D(tAO,vUv+e*vec2(1,-1)).r+texture2D(tAO,vUv+e*vec2(-1,1)).r+texture2D(tAO,vUv+e).r+texture2D(tAO,vUv).r*2.)/6.; c*=mix(ao,1.,smoothstep(1.,14.,dot(c,vec3(.33)))*.7); }
        vec4 cl=vec4(0.); for(int y=-1;y<2;y++)for(int x=-1;x<2;x++) cl+=texture2D(tCloud,vUv+vec2(x,y)*uPx*1.7); cl/=9.;
        bool above=uCam.y>620.; if(sky&&!above) c=c*(1.-cl.a)+cl.rgb;
        // Aerial haze: a thin well-mixed layer plus a dense one hugging the ground.
        float y0=uCam.y-uLevel, y1=y0+rd.y*d, dy=rd.y*d; dy=abs(dy)<.02?.02:dy;
        float H=26., od=uFog*(.00030*140.*(exp(-max(y0,0.)/140.)-exp(-max(y1,0.)/140.))/dy*d+.0011*H*(exp(-max(y0,0.)/H)-exp(-max(y1,0.)/H))/dy*d);
        float mu=dot(rd,uLightDir); vec3 hz=skyLut(normalize(vec3(rd.x,max(rd.y,.035),rd.z)));
        vec3 T=exp(-od*vec3(.85,1.,1.22)), fogC=hz*.95+uLightCol*hg(mu,.72)*.05;
        if(sky) T=mix(vec3(1.),T,uCam.y>100.?1.-smoothstep(-.03,.0,rd.y):.35*smoothstep(.22,0.,rd.y));
        c=c*T+fogC*(1.-T);
        // Low mist, marched so it drifts in banks and can catch the fire and the sun.
        float mt=min(d,150.), ds=mt/12., t=ds*ign(gl_FragCoord.xy+uFrame*3.7), M=1.; vec3 ml=vec3(0.); vec3 mc=skyLut(vec3(0.,1.,0.))*1.6+hz*.55+uLightCol*(hg(mu,.68)*.55+.03);
        if(uMist>.01&&y0<60.) for(int i=0;i<12;i++){ vec3 p=uCam+rd*t; float h=p.y-uLevel; if(h<7.){ float n=textureLod(uNoise3,vec3(p.x+uTime*.55,h*2.2,p.z+uTime*.25)*.016,0.).g; float r=uMist*.017*exp(-max(h,0.)*.75)*smoothstep(.36,.72,n); float a=1.-exp(-r*ds); ml+=M*a*mc; M*=1.-a; } t+=ds; }
        c=c*M+ml;
        for(int i=0;i<${HEARTHS + 2};i++){ vec4 f=uFire[i]; if(f.w>0.){ vec3 q=uCam-f.xyz; float b=dot(q,rd), h=sqrt(max(dot(q,q)-b*b,.0025)); c+=vec3(1.,.38,.10)*f.w*.0027*(.55+uMist*1.15)*(atan((d+b)/h)-atan(b/h))/(h+.32); } }
        if(uBeam.w>0.){ vec2 q=uCam.xz-uBeam.xy; float l=length(rd.xz)+1e-4; vec2 r=rd.xz/l; float b=dot(q,r), h=sqrt(max(dot(q,q)-b*b,.01)); float k=(atan((d*l+b)/(h+uBeam.z))-atan(b/(h+uBeam.z)))/(h+uBeam.z); c+=vec3(1.,.86,.62)*uBeam.w*k*.5; }
        if(above) c=c*(1.-cl.a)+cl.rgb;
        gl_FragColor=vec4(max(c,0.),1.); }`,
      { ...cam, tMain: { value: this.main.texture }, tAO: { value: this.ao.texture }, tCloud: { value: this.cloud.texture }, uBeam: this.uBeam, uMist: this.uMist, uFog: this.uFog, ...pick('uFire', 'uTime', 'uLevel', 'uNoise3', 'uLightDir', 'uLightCol', 'uSky', 'uSunDir', 'uRain') });

    this.pDown = new Pass(`varying vec2 vUv; uniform sampler2D t; uniform vec2 e; uniform float first;
      vec3 s(vec2 o){ vec3 c=min(texture2D(t,vUv+o*e).rgb,vec3(60.)); return c; } vec3 k(vec3 a,vec3 b,vec3 c,vec3 d){ vec3 m=(a+b+c+d)*.25; return first>.5?m/(1.+dot(m,vec3(.3))*.25):m; }
      void main(){ vec3 A=s(vec2(-2,-2)),B=s(vec2(0,-2)),C=s(vec2(2,-2)),D=s(vec2(-2,0)),E=s(vec2(0)),F=s(vec2(2,0)),G=s(vec2(-2,2)),H=s(vec2(0,2)),I=s(vec2(2,2)),J=s(vec2(-1,-1)),K=s(vec2(1,-1)),L=s(vec2(-1,1)),M=s(vec2(1,1));
      gl_FragColor=vec4(k(J,K,L,M)*.5+(k(A,B,D,E)+k(B,C,E,F)+k(D,E,G,H)+k(E,F,H,I))*.125,1.); }`, { t: { value: null }, e: { value: new THREE.Vector2() }, first: { value: 0 } });
    this.pUp = new Pass(`varying vec2 vUv; uniform sampler2D t,b; uniform vec2 e; uniform float k;
      void main(){ vec3 c=vec3(0.); for(int y=-1;y<2;y++)for(int x=-1;x<2;x++) c+=texture2D(t,vUv+vec2(x,y)*e).rgb*float((2-abs(x))*(2-abs(y))); gl_FragColor=vec4(mix(texture2D(b,vUv).rgb,c/16.,k),1.); }`, { t: { value: null }, b: { value: null }, e: { value: new THREE.Vector2() }, k: { value: .6 } });
    this.pLum = new Pass(`varying vec2 vUv; uniform sampler2D t,p; uniform float k; void main(){ float s=0.,w=0.; for(int y=0;y<8;y++)for(int x=0;x<8;x++){ vec2 u=(vec2(x,y)+.5)/8.; float q=exp(-3.*dot(u-.5,u-.5)); s+=q*log(max(dot(texture2D(t,u).rgb,vec3(.2126,.7152,.0722)),2e-4)); w+=q; } float o=texture2D(p,vec2(.5)).r; gl_FragColor=vec4(k>=1.?s/w:mix(o,s/w,k),0.,0.,1.); }`, { t: { value: null }, p: { value: null }, k: { value: 1 } });
    this.uSunPx = { value: new THREE.Vector3() };
    this.pRays = new Pass(/* glsl */`varying vec2 vUv; uniform sampler2D tDepth,tComp,tPrev; uniform vec3 uSunPx; uniform float uStage; void main(){ vec2 s=(uSunPx.xy-vUv)*(uStage<.5?.05:.32); vec3 c=vec3(0.); float w=0.;
      for(int i=0;i<16;i++){ vec2 u=vUv+s*(float(i)/16.); float k=1.-float(i)/24.; if(uStage<.5){ float z=textureLod(tDepth,u,0.).r; c+=k*(z>=.99999?min(texture2D(tComp,u).rgb,vec3(14.))*smoothstep(.55,.0,distance(u,uSunPx.xy)):vec3(0.)); } else c+=k*texture2D(tPrev,u).rgb; w+=k; } gl_FragColor=vec4(c/w,1.); }`, { tDepth: cam.tDepth, tComp: { value: this.comp.texture }, tPrev: { value: this.raysB.texture }, uSunPx: this.uSunPx, uStage: { value: 0 } });

    this.look = { exposure: { value: 1 }, adapt: { value: .55 }, sat: { value: 1.07 }, warm: { value: 0 }, vig: { value: .30 }, fade: { value: 0 }, white: { value: 0 }, bloom: { value: .092 }, key: { value: .2 } };
    this.pFinal = new Pass(/* glsl */`varying vec2 vUv; uniform sampler2D tComp,tBloom,tRays,tLum; uniform vec3 uSunPx; uniform vec2 uPx; uniform float exposure,adapt,sat,warm,vig,fade,white,bloom,key,uT,uNight;
      vec3 agx(vec3 v){ const mat3 a=mat3(.856627153315983,.137318972929847,.11189821299995,.0951212405381588,.761241990602591,.0767994186031903,.0482516061458583,.101439036467562,.811302368396859), b=mat3(1.1271005818144368,-.1413297634984383,-.14132976349843826,-.11060664309660323,1.157823702216272,-.11060664309660294,-.016493938717834573,-.016493938717834257,1.2519364065950405), t=mat3(.6274,.0691,.0164,.3293,.9195,.0880,.0433,.0113,.8956), q=mat3(1.6605,-.1246,-.0182,-.5876,1.1329,-.1006,-.0728,-.0083,1.1187);
        v=a*(t*v); v=clamp((log2(max(v,1e-10))+12.47393)/16.5,0.,1.); vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
        float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.),vec3(1.26)); v=l+(v*1.04-l)*(1.18*sat); v=b*v; v=pow(max(v,0.),vec3(2.2)); return clamp(q*v,0.,1.); }
      float hh(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
      void main(){ vec2 d=vUv-.5; float r2=dot(d,d); vec3 c; c.g=texture2D(tComp,vUv).g; c.r=texture2D(tComp,vUv-d*r2*.0010).r; c.b=texture2D(tComp,vUv+d*r2*.0010).b;
        vec3 n=texture2D(tComp,vUv+vec2(uPx.x,0)).rgb+texture2D(tComp,vUv-vec2(uPx.x,0)).rgb+texture2D(tComp,vUv+vec2(0,uPx.y)).rgb+texture2D(tComp,vUv-vec2(0,uPx.y)).rgb; vec3 sh=c+(c-n*.25)*.20; c=clamp(sh,min(c,n*.25)*.86,max(c,n*.25)*1.18);
        c=mix(c,texture2D(tBloom,vUv).rgb*1.6,bloom)+texture2D(tRays,vUv).rgb*uSunPx.z;
        float av=exp(texture2D(tLum,vec2(.5)).r); float ev=exposure*mix(1.,clamp(key/av,.18,14.),adapt); c*=ev;
        c*=mix(vec3(1.),vec3(1.12,1.,.82),warm); c*=1.-vig*smoothstep(.12,.78,r2*1.85);
        c=agx(c);
        // Subtle filmic split-tone: rich cool moonlight in deep shadows, golden fire warmth in highlights
        float lum=dot(c,vec3(.2126,.7152,.0722));
        c+=mix(vec3(-.004,.001,.010)*uNight,vec3(.009,.004,-.002),smoothstep(.12,.72,lum))*smoothstep(0.,.06,lum);
        c=clamp(c,0.,1.);
        c=mix(12.92*c,1.055*pow(max(c,0.),vec3(1./2.4))-.055,step(.0031308,c));
        c+=(hh(gl_FragCoord.xy+fract(uT)*517.)-.5)*.014*(1.-.6*dot(c,vec3(.33))); c=mix(c,vec3(1.,.97,.9),white)*(1.-fade); gl_FragColor=vec4(c,1.); }`,
      { tComp: { value: this.comp.texture }, tBloom: { value: this.upT[0].texture }, tRays: { value: this.rays.texture }, tLum: { value: null }, uSunPx: this.uSunPx, uPx: cam.uPx, uT: U.uTime, ...pick('uNight'), ...this.look });
    this.first = true;
  }

  setSize(w, h) {
    this.w = w; this.h = h; const s = (t, k) => t.setSize(Math.max(1, w / k | 0), Math.max(1, h / k | 0));
    s(this.main, 1); s(this.comp, 1); s(this.ao, 2); s(this.cloud, 2); s(this.rays, 3); s(this.raysB, 3);
    this.down.forEach((t, i) => s(t, 2 << i)); this.upT.forEach((t, i) => s(t, 2 << i)); this.cam.uPx.value.set(1 / w, 1 / h);
  }

  render(scene, fx, camera, dt, cloudTime) {
    const r = this.r, c = this.cam;
    r.setRenderTarget(this.main); r.clear(); r.render(scene, camera);
    c.uInvVP.value.copy(camera.projectionMatrix).multiply(camera.matrixWorldInverse).invert(); c.uCam.value.setFromMatrixPosition(camera.matrixWorld); c.uNF.value.set(camera.near, camera.far); c.uFrame.value = (c.uFrame.value + 1) % 64;
    this.pCloud.u.uCloudTime.value = cloudTime;
    this.pAO.render(r, this.ao); this.pCloud.render(r, this.cloud); this.pComp.render(r, this.comp);
    const ac = r.autoClear; r.autoClear = false; r.setRenderTarget(this.comp); r.render(fx, camera); r.autoClear = ac;
    let src = this.comp.texture, sw = this.w, sh = this.h;
    this.down.forEach((t, i) => { this.pDown.u.t.value = src; this.pDown.u.e.value.set(1 / sw, 1 / sh); this.pDown.u.first.value = i ? 0 : 1; this.pDown.render(r, t); src = t.texture; sw = t.width; sh = t.height; });
    for (let i = 4; i >= 0; i--) { const b = this.down[i]; this.pUp.u.t.value = i === 4 ? this.down[5].texture : this.upT[i + 1].texture; this.pUp.u.b.value = b.texture; this.pUp.u.e.value.set(1 / (b.width / 2), 1 / (b.height / 2)); this.pUp.render(r, this.upT[i]); }
    this.pLum.u.t.value = this.down[4].texture; this.pLum.u.p.value = this.lum[0].texture; this.pLum.u.k.value = this.first ? 1 : 1 - Math.exp(-dt * 1.6); this.pLum.render(r, this.lum[1]); this.lum.reverse(); this.first = false;
    this.pFinal.u.tLum.value = this.lum[0].texture;
    const s = U.uSunDir.value.clone().multiplyScalar(1000).add(c.uCam.value).project(camera), f = camera.getWorldDirection(new THREE.Vector3()).dot(U.uSunDir.value);
    this.uSunPx.value.set(s.x * .5 + .5, s.y * .5 + .5, Math.max(0, f - .22) * .27 * (U.uSunDir.value.y > -.05 ? 1 : 0));
    this.pRays.u.uStage.value = 0; this.pRays.u.tPrev.value = null; this.pRays.render(r, this.raysB); this.pRays.u.uStage.value = 1; this.pRays.u.tPrev.value = this.raysB.texture; this.pRays.render(r, this.rays);
    this.pFinal.render(r, null);
  }
}
