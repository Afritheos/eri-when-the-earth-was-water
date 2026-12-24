import * as THREE from 'three';
import { U, V, rng, pick, HEARTHS, clamp, lerp } from './shared.js';
import { SKY } from './sky.js';

const SOFT = `uniform sampler2D tDepth; uniform vec2 uRes; uniform vec2 uNF; float sceneZ(){ float z=textureLod(tDepth,gl_FragCoord.xy/uRes,0.).r*2.-1.; return 2.*uNF.x*uNF.y/(uNF.y+uNF.x-z*(uNF.y-uNF.x)); }`;

export class FX {
  constructor(scene, post) {
    this.scene = scene; this.fires = []; this.dep = { tDepth: { value: post.main.depthTexture }, uRes: { value: new THREE.Vector2(1, 1) }, uNF: { value: new THREE.Vector2(.08, 4200) } };
    this.box = new THREE.BoxGeometry(2, 1, 2).translate(0, .5, 0); this.quad = new THREE.PlaneGeometry(1, 1);
    this.rain(); this.motes(); this.birds();
  }

  // One fire = marched flame volume + sparks + smoke. k is its strength.
  fire(R = .4, H = 1.2, o = {}) {
    const G = new THREE.Group(), k = { value: 0 }, seed = Math.random() * 50, add = { transparent: true, depthTest: false, depthWrite: false };
    const flame = new THREE.Mesh(this.box, new THREE.ShaderMaterial({
      ...add, blending: THREE.AdditiveBlending, side: THREE.BackSide, uniforms: { ...this.dep, ...pick('uTime', 'uNoise3', 'uWind'), k, uSeed: { value: seed }, uInv: { value: new THREE.Matrix4() } },
      vertexShader: 'varying vec3 vP; varying vec3 vO; varying float vZ; uniform mat4 uInv; void main(){ vP=position; vO=(uInv*vec4(cameraPosition,1.)).xyz; vec4 m=modelViewMatrix*vec4(position,1.); vZ=-m.z; gl_Position=projectionMatrix*m; }',
      fragmentShader: `varying vec3 vP,vO; varying float vZ; uniform float uTime,k,uSeed,uWind; uniform highp sampler3D uNoise3; ${SOFT}
        void main(){ vec3 d=vP-vO; float L=length(d); d/=L; vec3 iv=1./d, a=(vec3(-1.,0.,-1.)-vO)*iv, b=(vec3(1.,1.,1.)-vO)*iv; vec3 mn=min(a,b); float t0=max(max(max(mn.x,mn.y),mn.z),0.), t1=min(L,L*sceneZ()/vZ); if(t1<=t0) discard;
          float ds=(t1-t0)/36., t=t0+ds*fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584)))+uTime*7.); vec3 c=vec3(0.); float T=uTime*1.12+uSeed, e=.36+.64*k;
          for(int i=0;i<36;i++){ vec3 p=vO+d*t; float y=p.y/e; if(y<1.){ vec3 n=vec3(textureLod(uNoise3,vec3(p.xz*.30,p.y*.30-T*.64).xzy,0.).g,textureLod(uNoise3,vec3(p.xz*.36+.4,p.y*.38-T*.74).xzy,0.).g,textureLod(uNoise3,vec3(p.xz*1.05,p.y*.82-T*1.38).xzy,0.).g)-.5;
            vec2 q=p.xz+n.xy*2.5*y+vec2(uWind*.5,uWind*.25)*y*y; float r=length(q)*(1.+y*.62), f=(.74+n.z*1.12)*pow(max(1.-y,0.),.74)-r-n.z*1.55*y; f=smoothstep(.0,.36,f)*smoothstep(0.,.045,p.y); float h=clamp(f*(1.35-y*.92),0.,1.5);
            // Blackbody fire palette: incandescent white-gold core -> amber tongues -> deep crimson tips
            vec3 col=mix(vec3(.92,.14,.02),mix(vec3(1.,.48,.07),vec3(1.,.92,.58),smoothstep(.65,1.25,h)),smoothstep(.15,.72,h));
            c+=col*f*(.35+1.85*h); } t+=ds; }
          gl_FragColor=vec4(c*ds*32.*k,1.); }`,
    }));
    flame.scale.set(R * 1.15, H, R * 1.15); flame.position.y = .06; flame.frustumCulled = false; G.add(flame);
    const n = o.sparks ?? 90, r = rng(9), sd = new Float32Array(n * 4).map(() => r()), pg = new THREE.InstancedBufferGeometry(); pg.index = this.quad.index; pg.attributes.position = this.quad.attributes.position; pg.attributes.uv = this.quad.attributes.uv; pg.setAttribute('s', new THREE.InstancedBufferAttribute(sd, 4)); pg.instanceCount = n;
    const uUp = { value: o.up ?? 2.6 }; const sparks = new THREE.Mesh(pg, new THREE.ShaderMaterial({ ...add, blending: THREE.AdditiveBlending, uniforms: { ...this.dep, ...pick('uTime', 'uWind'), k, uR: { value: R }, uUp },
      vertexShader: `attribute vec4 s; uniform float uTime,k,uR,uUp,uWind; varying float vL; varying vec2 vU; varying float vZ; void main(){ float l=fract(uTime*(.22+s.x*.35)+s.y), a=s.z*6.283; vec3 p=vec3(cos(a),0.,sin(a))*uR*sqrt(s.w)*.8; p.y+=.1+uUp*l*(.5+s.x); p.x+=sin(l*9.+s.y*20.)*.16*l+uWind*l*l*1.6; p.z+=cos(l*7.+s.x*20.)*.16*l+uWind*l*l*.8; vL=(1.-l)*step(s.w,k*1.05)*k; vec4 m=modelViewMatrix*vec4(p,1.); vZ=-m.z; float z=(.0035+.006*s.x)*(1.+vZ*.07); m.xy+=position.xy*vec2(z,z*(2.2-l)); vU=uv-.5; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying float vL,vZ; varying vec2 vU; ${SOFT} void main(){ if(sceneZ()<vZ) discard; float d=smoothstep(.5,.0,length(vU)); gl_FragColor=vec4(vec3(1.,.33+.3*vL,.06)*d*vL*28.,1.); }` }));
    sparks.frustumCulled = false; G.add(sparks);
    const m = o.smoke ?? 26, sg = pg.clone(); sg.setAttribute('s', new THREE.InstancedBufferAttribute(new Float32Array(m * 4).map(() => r()), 4)); sg.instanceCount = m;
    const smoke = new THREE.Mesh(sg, new THREE.ShaderMaterial({ ...add, uniforms: { ...this.dep, ...pick('uTime', 'uWind', 'uNoise3', 'uSky', 'uSunDir', 'uLightCol'), k, uR: { value: R } },
      vertexShader: `attribute vec4 s; uniform float uTime,uR,uWind; varying float vL,vZ,vS; varying vec2 vU; void main(){ float l=fract(uTime*.075+s.y); vec3 p=vec3((s.x-.5)*uR,.5+l*7.,(s.z-.5)*uR); p.x+=uWind*l*l*5.+sin(l*5.+s.w*9.)*.4*l; p.z+=uWind*l*l*2.4+cos(l*4.+s.x*9.)*.4*l; vL=l; vS=s.w; vec4 m=modelViewMatrix*vec4(p,1.); vZ=-m.z; float a=s.w*6.+uTime*.12*(s.x-.5), z=uR*1.3+l*2.7; m.xy+=mat2(cos(a),sin(a),-sin(a),cos(a))*position.xy*z; vU=uv; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying float vL,vZ,vS; varying vec2 vU; uniform float k; uniform vec3 uLightCol; uniform highp sampler3D uNoise3; ${SOFT} ${SKY} void main(){ float d=length(vU-.5)*2.; float n=textureLod(uNoise3,vec3(vU*.42+vS*3.,vL*.7+vS),0.).r; float a=smoothstep(1.,.15,d+(.55-n)*1.2)*smoothstep(0.,.12,vL)*pow(1.-vL,1.6)*.20*min(k*1.4,1.)*clamp((sceneZ()-vZ)*1.4,0.,1.)*smoothstep(.3,1.4,vZ); vec3 c=(skyLut(vec3(0.,1.,0.))*1.6+uLightCol*.05)*.55+vec3(1.,.32,.07)*exp(-vL*13.)*k*2.2; gl_FragColor=vec4(c,a); }` }));
    smoke.frustumCulled = false; smoke.renderOrder = -1; G.add(smoke);
    this.scene.add(G); const f = { group: G, k, flame, R, power: o.power ?? 1, light: null, slot: this.fires.length, set visible(v) { G.visible = v; } }; this.fires.push(f); return f;
  }

  rain() {
    const n = 5200, r = rng(3), g = new THREE.InstancedBufferGeometry(); g.index = this.quad.index; g.attributes.position = this.quad.attributes.position; g.attributes.uv = this.quad.attributes.uv; g.setAttribute('s', new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map(() => r()), 4)); g.instanceCount = n;
    this.rainMesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...this.dep, ...pick('uTime', 'uRain', 'uSky', 'uSunDir', 'uLightCol') },
      vertexShader: `attribute vec4 s; uniform float uTime,uRain; varying float vA,vZ; varying vec2 vU; void main(){ vec3 b=vec3(26.,15.,26.), p=vec3(s.x,s.y-uTime*(.75+.2*s.w),s.z)*b; p=mod(p-cameraPosition,b)-b*.5; vec3 v=normalize(vec3(.09,-1.,.04)), sd=normalize(cross(v,p)); vec3 w=p+cameraPosition+sd*position.x*.0026*(1.+length(p)*.30)-v*position.y*.62; vec4 m=viewMatrix*vec4(w,1.); vZ=-m.z; vU=uv; vA=step(s.w,uRain)*smoothstep(13.,5.,length(p))*smoothstep(1.,2.4,vZ); gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying float vA,vZ; varying vec2 vU; uniform vec3 uLightCol; ${SOFT} ${SKY} void main(){ if(vA<.01||sceneZ()<vZ) discard; gl_FragColor=vec4(skyLut(vec3(0.,1.,0.))*2.6+uLightCol*.05,vA*.26*smoothstep(.5,.1,abs(vU.x-.5))*smoothstep(0.,.3,vU.y)); }` })); this.rainMesh.frustumCulled = false; this.scene.add(this.rainMesh);
  }
  motes() { // pollen by day, fireflies by night
    const n = 420, r = rng(12), g = new THREE.InstancedBufferGeometry(); g.index = this.quad.index; g.attributes.position = this.quad.attributes.position; g.attributes.uv = this.quad.attributes.uv; g.setAttribute('s', new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map(() => r()), 4)); g.instanceCount = n; this.uMotes = { value: 0 };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...this.dep, ...pick('uTime', 'uNight', 'uLightDir', 'uLightCol'), uK: this.uMotes },
      vertexShader: `attribute vec4 s; uniform float uTime,uNight; varying float vA,vZ,vB; varying vec2 vU; void main(){ vec3 b=mix(vec3(16.,5.,16.),vec3(44.,3.5,44.),uNight), p=s.xyz*b+vec3(sin(uTime*.31+s.w*40.),.6*sin(uTime*.43+s.x*50.),cos(uTime*.27+s.y*40.))*.7+vec3(uTime*.18,0.,uTime*.1)*(1.-uNight); p=mod(p-cameraPosition,b)-b*.5; vec4 m=viewMatrix*vec4(p+cameraPosition,1.); vZ=-m.z; vB=s.w; vA=smoothstep(b.x*.5,b.x*.3,length(p))*smoothstep(.3,1.,vZ); m.xy+=position.xy*mix(.007,.028+vZ*.0025,uNight); vU=uv-.5; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying float vA,vZ,vB; varying vec2 vU; uniform float uNight,uTime,uK; uniform vec3 uLightCol; ${SOFT} void main(){ if(sceneZ()<vZ) discard; float d=smoothstep(.5,0.,length(vU)); float bl=pow(max(sin(uTime*(.85+vB)+vB*90.),0.),5.); gl_FragColor=vec4(mix(uLightCol*.055,vec3(.72,1.,.22)*4.2*bl*step(vB,.62),uNight)*d*vA*uK,1.); }` })); m.frustumCulled = false; this.scene.add(m);
  }
  birds() { // cattle egrets crossing in a loose skein
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .26, .05, .03, 0, 0, 0, -.30, 0, 0, .26, 0, 0, -.30, -.05, .03, 0, .03, .02, .11, .34, .02, .06, .03, .02, -.12, .34, .02, .06, .30, .02, -.12, .03, .02, -.12, .34, .02, .06, .62, .02, -.08, .30, .02, -.12, -.03, .02, .11, -.03, .02, -.12, -.34, .02, .06, -.34, .02, .06, -.03, .02, -.12, -.30, .02, -.12, -.34, .02, .06, -.30, .02, -.12, -.62, .02, -.08, .0, .02, .24, .025, .0, .30, 0, .05, .44, 0, .05, .44, -.025, .0, .30, 0, .02, .24], 3)); g.computeVertexNormals();
    const n = 34, r = rng(20), ig = new THREE.InstancedBufferGeometry().copy(g); ig.setAttribute('s', new THREE.InstancedBufferAttribute(new Float32Array(n * 4).map(() => r()), 4)); ig.instanceCount = n; this.uBirds = { value: 0 };
    const m = new THREE.Mesh(ig, new THREE.ShaderMaterial({ side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, uniforms: { ...this.dep, ...pick('uTime', 'uSky', 'uSunDir', 'uLightCol', 'uLightDir'), uK: this.uBirds },
      vertexShader: `attribute vec4 s; uniform float uTime; varying float vZ; varying vec3 vN; void main(){ float t=uTime*.045+floor(s.w*3.)*.33, u=fract(t); vec3 c=mix(vec3(-190.,17.,150.),vec3(170.,30.,-190.),u); vec3 f=normalize(vec3(360.,0.,-340.)), r=vec3(-f.z,0.,f.x); float k=(s.x-.5)*2.; c+=r*k*17.-f*abs(k)*13.+vec3(0.,s.y*5.+sin(uTime*.7+s.z*9.)*.7,0.); vec3 p=position; float w=abs(p.x), fl=sin(uTime*(6.6+s.z)+s.x*20.); p.y+=w*fl*.95-max(w-.32,0.)*fl*.5; p*=1.25; vec3 q=c+r*-p.x+vec3(0.,p.y,0.)+f*p.z; vN=normalize(vec3(0.,1.,0.)+r*sign(p.x)*fl*.8); vec4 m=viewMatrix*vec4(q,1.); vZ=-m.z; gl_Position=projectionMatrix*m; }`,
      fragmentShader: `varying float vZ; varying vec3 vN; uniform float uK; uniform vec3 uLightDir,uLightCol; ${SOFT} ${SKY} void main(){ if(uK<.01||sceneZ()<vZ) discard; vec3 c=.75*(skyLut(vec3(0.,1.,0.))*1.8+uLightCol*(.10+.20*abs(dot(vN,uLightDir)))); gl_FragColor=vec4(mix(c,skyLut(vec3(0.,.1,1.)),1.-exp(-vZ*.0022)),uK); }` })); m.frustumCulled = false; this.scene.add(m);
  }

  update(dt, w, h) {
    this.dep.uRes.value.set(w, h); const s = U.uFire.value; for (const v of s) v.w = 0;
    this.fires.forEach((f, i) => { f.group.visible = f.k.value > .01; if (!f.group.visible) { if (f.light) f.light.intensity = 0; return; } f.group.updateMatrixWorld(true); f.flame.material.uniforms.uInv.value.copy(f.flame.matrixWorld).invert(); const t = U.uTime.value * 1 + i * 7, fl = .86 + .10 * Math.sin(t * 11.3) * Math.sin(t * 7.1) + .07 * Math.sin(t * 23.7 + 1), p = V().setFromMatrixPosition(f.group.matrixWorld), k = f.k.value * fl * f.power; if (i < s.length) s[i].set(p.x, p.y + .45, p.z, k * 9); if (f.light) { f.light.position.set(p.x + .03 * Math.sin(t * 9), p.y + .55 + .05 * Math.sin(t * 13), p.z + .03 * Math.cos(t * 8)); f.light.intensity = k * f.lum; } });
  }
}
