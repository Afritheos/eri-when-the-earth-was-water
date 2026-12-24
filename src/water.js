import * as THREE from 'three';
import { U, FIELD, FIELD_U, NOISE, pick, HEARTHS, FAR } from './shared.js';
import { SKY } from './sky.js';

export class Water {
  constructor() {
    const N = 260, P = N + 1, pos = new Float32Array(P * P * 3), idx = []; let o = 0;
    const warp = (t) => { const a = Math.abs(t); return Math.sign(t) * (150 * a + (FAR * 1.6 - 150) * a ** 5); };
    for (let j = 0; j < P; j++) for (let i = 0; i < P; i++, o += 3) { pos[o] = warp(i / N * 2 - 1); pos[o + 2] = warp(j / N * 2 - 1); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * P + i; idx.push(a, a + P, a + 1, a + 1, a + P, a + P + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx);
    this.rt = new THREE.WebGLRenderTarget(960, 540, { type: THREE.HalfFloatType, samples: 2 });
    this.matrix = new THREE.Matrix4();
    this.uRip = { value: new THREE.Vector4(0, 0, 0, 0) };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: true, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...FIELD_U(), ...pick('uSky', 'uSunDir', 'uLightDir', 'uLightCol', 'uWind', 'uRain', 'uFire'), uRefl: { value: this.rt.texture }, uMat: { value: this.matrix }, uRip: this.uRip },
      vertexShader: `varying vec3 vW; varying vec4 vR; uniform mat4 uMat; ${FIELD}
        void main(){ vec3 p=position; p.y=waterY(p.xz); vW=p; vR=uMat*vec4(p.x,uLevel,p.z,1.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
      fragmentShader: /* glsl */`
        varying vec3 vW; varying vec4 vR; uniform sampler2D uRefl; uniform vec3 uLightDir,uLightCol; uniform float uWind,uRain; uniform vec4 uRip; uniform vec4 uFire[${HEARTHS + 2}];
        ${NOISE} ${FIELD} ${SKY}
        float wv(vec2 p){ float t=uTime; return vnoise(p*.55+vec2(t*.22,t*.11))*.5+vnoise(p*1.4-vec2(t*.31,-t*.18))*.25+vnoise(p*3.7+vec2(-t*.5,t*.42))*.11+vnoise(p*9.+t*.9)*.04; }
        float drops(vec2 p){ float s=0.; for(int i=0;i<2;i++){ vec2 q=p*(1.6+float(i)*.9)+float(i)*3.7,id=floor(q); float r=hash12(id+float(i)*9.); float t=fract(uTime*1.3+r); vec2 c=hash22(id+floor(uTime*1.3+r))*.6+.2; float d=length(fract(q)-c); s+=sin((d-t*.45)*46.)*smoothstep(.09,0.,abs(d-t*.42))*(1.-t); } return s; }
        void main(){
          vec2 p=vW.xz; float depth=vW.y-hAt(p); if(depth<-.02) discard;
          vec3 V=cameraPosition-vW; float dist=length(V); V/=dist;
          float gust=smoothstep(-.35,.6,vnoise(p*.021+uTime*.05))*.85+.15; float calm=smoothstep(0.,.6,depth);
          float amp=(.055+.16*uWind*gust)*calm/(1.+dist*.012), e=.05+dist*.0016;
          float h=wv(p); vec2 g=vec2(wv(p+vec2(e,0))-h,wv(p+vec2(0,e))-h)/e*amp;
          if(uRain>.01&&dist<40.){ float k=drops(p); g+=vec2(drops(p+vec2(.02,0))-k,drops(p+vec2(0,.02))-k)*.9*uRain*smoothstep(40.,8.,dist); }
          if(uRip.w>0.){ vec2 q=p-uRip.xy; float d=length(q)+1e-3; g+=q/d*sin(d*9.-uTime*7.)*.13*uRip.w*exp(-d*.8); }
          vec3 N=normalize(vec3(-g.x,1.,-g.y));
          float nv=max(dot(N,V),.02), F=.02+.98*pow(1.-nv,5.);
          vec2 uv=vR.xy/vR.w+N.xz*vec2(.55,.75)*(.25+.75/(1.+dist*.03)); vec3 R=reflect(-V,N); R.y=abs(R.y);
          vec3 refl=texture2D(uRefl,clamp(uv,.002,.998)).rgb;
          float slope=smoothstep(.25,.0,abs(vW.y-uLevel)); refl=mix(skyLut(normalize(R)),refl,.35+.65*slope);
          vec3 L=uLightDir,H=normalize(L+V); float a=.0009+.00002*dist, nh=max(dot(N,H),0.), q=nh*nh*(a-1.)+1.;
          vec3 spec=min(uLightCol*a/(3.1416*q*q)*.25*(.02+.98*pow(1.-max(dot(H,V),0.),5.))*step(0.,L.y),vec3(90.));
          for(int i=0;i<${HEARTHS + 2};i++){ vec4 f=uFire[i]; if(f.w>0.){ vec3 l=f.xyz-vW; float d2=dot(l,l); l/=sqrt(d2); vec3 hh=normalize(l+V); float n2=max(dot(N,hh),0.),b=.004,k=n2*n2*(b-1.)+1.; spec+=vec3(1.,.42,.12)*f.w*b/(3.14*k*k)*.6/(6.+d2)*(.05+F); } }
          float T=exp(-max(depth,0.)*(2.6+1.6*(1.-nv)));
          vec3 amb=skyLut(vec3(0.,1.,0.))*2.4+uLightCol*max(L.y,0.)*.22;
          vec3 body=mix(vec3(.030,.034,.017),vec3(.052,.046,.024),smoothstep(-.4,.5,vnoise(p*.05)))*amb;
          float scum=smoothstep(.16,.02,depth)*smoothstep(-.05,.5,vnoise(p*5.+.3*uTime*.1)+.3*vnoise(p*21.))*.35;
          float al=1.-(1.-F)*T; vec3 c=refl*F+spec+(1.-F)*(1.-T)*body; c+=scum*vec3(.13,.115,.085)*amb; al=min(1.,al+scum*.6);
          float edge=smoothstep(-.02,.03,depth); gl_FragColor=vec4(min(c,vec3(90.))*edge,al*edge);
        }`,
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    this.cam = new THREE.PerspectiveCamera();
    this.plane = new THREE.Plane(); this.q = new THREE.Vector4(); this.cp = new THREE.Vector4();
  }

  setSize(w, h, scale) { this.rt.setSize(Math.max(2, w * scale | 0), Math.max(2, h * scale | 0)); }

  // Mirrors the scene about the water plane with an oblique near clip.
  reflect(renderer, scene, camera, sky) {
    const L = U.uLevel.value, c = this.cam;
    camera.updateMatrixWorld();
    const pos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld), rot = new THREE.Matrix4().extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(pos), up = new THREE.Vector3(0, 1, 0).applyMatrix4(rot);
    c.position.set(pos.x, 2 * L - pos.y, pos.z); c.up.set(up.x, -up.y, up.z);
    look.y = 2 * L - look.y; c.lookAt(look); c.far = camera.far; c.near = camera.near;
    c.updateMatrixWorld(); c.projectionMatrix.copy(camera.projectionMatrix);
    this.matrix.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    this.plane.setComponents(0, 1, 0, -L + .04).applyMatrix4(c.matrixWorldInverse);
    const cp = this.cp.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant), P = c.projectionMatrix.elements;
    const q = this.q; q.x = (Math.sign(cp.x) + P[8]) / P[0]; q.y = (Math.sign(cp.y) + P[9]) / P[5]; q.z = -1; q.w = (1 + P[10]) / P[14];
    cp.multiplyScalar(2 / cp.dot(q)); P[2] = cp.x; P[6] = cp.y; P[10] = cp.z + 1; P[14] = cp.w;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    c.layers.set(0); // grass sits on layer 1 and is left out
    this.mesh.visible = false; sky.dome.visible = false; sky.domeReflect.visible = true;
    const au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, c);
    renderer.shadowMap.autoUpdate = au;
    this.mesh.visible = true; sky.dome.visible = true; sky.domeReflect.visible = false;
  }
}
