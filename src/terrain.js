import * as THREE from 'three';
import { U, NOISE, FIELD, FIELD_U, Pass, patch, heightAt, pick, FAR } from './shared.js';

const TILE = /* glsl */`
varying vec2 vUv; uniform float uMode;
float h1(vec2 p,float P){ p=mod(p,P); vec3 q=fract(vec3(p.xyx)*.1031+.07); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 h2(vec2 p,float P){ return vec2(h1(p,P),h1(p+vec2(37.,91.),P)); }
float vn(vec2 p,float P){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h1(i,P),h1(i+vec2(1,0),P),f.x),mix(h1(i+vec2(0,1),P),h1(i+vec2(1,1),P),f.x),f.y); }
float fb(vec2 u,float P,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*vn(u*P,P); P*=2.; a*=.5; } return s; }
vec3 vor(vec2 u,float P){ vec2 p=u*P,i=floor(p),f=fract(p); float a=9.,b=9.,id=0.; for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 g=vec2(x,y),o=h2(i+g,P); float d=length(g+o-f); if(d<a){ b=a; a=d; id=h1(i+g+5.,P);} else if(d<b) b=d; } return vec3(a,b-a,id); }
float straw(vec2 u,float P,float len,float w){ vec2 p=u*P,i=floor(p),f=fract(p); float m=0.; for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){ vec2 g=vec2(x,y),o=h2(i+g,P); float a=h1(i+g+11.,P)*6.283; vec2 d=vec2(cos(a),sin(a)),q=f-g-o; q+=d.yx*vec2(1,-1)*pow(dot(q,d),2.)*(h1(i+g+3.,P)-.5)*.8; float t=clamp(dot(q,d),-len,len); m=max(m,smoothstep(w,w*.3,length(q-d*t))*(.5+.5*h1(i+g+23.,P))); } return m; }
void main(){
  vec2 u=vUv; vec3 c; float h;
  if(uMode<.5){ // wet river mud: smooth lumps, silt ripples, organic grit and rotting stems
    float a=fb(u,4.,7), b=fb(u+.37,9.,5), gr=fb(u+.73,32.,4); float s=straw(u,11.,.34,.028)*.85; vec3 k=vor(u+vec2(a,b)*.05,26.);
    h=a*.72+smoothstep(.45,.0,k.x)*.10+s*.16+gr*.06+.05*sin((u.y*46.+b*9.)*6.283)*smoothstep(.4,.6,b);
    c=mix(vec3(.026,.020,.014),vec3(.095,.068,.042),smoothstep(.28,.72,a)); c=mix(c,vec3(.045,.052,.024),smoothstep(.50,.68,b)*.65); c=mix(c,vec3(.11,.082,.042),s*.65); c*=mix(.86,1.14,gr);
  } else if(uMode<1.5){ // drying West African laterite clay, deeply cracked at two scales with mineral grit
    vec2 w=u+(vec2(fb(u,8.,4),fb(u+.5,8.,4))-.5)*.11; vec3 k=vor(w,7.),q=vor(w+.21,19.); float a=fb(u,12.,6), gr=fb(u+.19,44.,4);
    float e=smoothstep(.0,.14,k.y), e2=smoothstep(.0,.10,q.y); float curl=smoothstep(.14,.44,k.y);
    h=e*(.62+.12*(1.-curl)+k.z*.10)+e2*.08+a*.14+gr*.05;
    c=mix(vec3(.23,.094,.041),vec3(.40,.205,.108),a*.85+k.z*.28-.14); c*=mix(.11,1.,e)*mix(.68,1.,e2); c=mix(c,c*vec3(1.15,1.07,.96),1.-curl); c*=mix(.90,1.12,gr);
  } else { // forest-edge humus soil: dark organic crumbs, laterite pebbles, dried grass litter
    float a=fb(u,6.,7), gr=fb(u+.61,38.,4); vec3 k=vor(u,31.),q=vor(u+.4,60.); float s=max(straw(u,9.,.42,.022),straw(u+.31,15.,.40,.026)); float peb=smoothstep(.30,.12,k.x)*step(.60,k.z);
    h=a*.52+peb*.22+smoothstep(.4,.1,q.x)*.08+s*.20+gr*.06;
    c=mix(vec3(.065,.036,.020),vec3(.180,.102,.054),a); c=mix(c,vec3(.26,.155,.095)*(.6+k.z*.6),peb*.85); c=mix(c,vec3(.34,.255,.122),s*.78); c*=mix(.88,1.12,gr);
  }
  gl_FragColor=vec4(c,h);
}`;
const TILE_N = /* glsl */`varying vec2 vUv; uniform sampler2D uT; uniform float uS;
void main(){ float e=1./1024.; float h=texture2D(uT,vUv).a; vec2 g=vec2(texture2D(uT,vUv+vec2(e,0)).a-texture2D(uT,vUv-vec2(e,0)).a,texture2D(uT,vUv+vec2(0,e)).a-texture2D(uT,vUv-vec2(0,e)).a)*uS;
float o=0.; for(int i=0;i<12;i++){ float a=float(i)*2.4; float r=(float(i)+1.)*.0011; o+=max(0.,texture2D(uT,vUv+r*vec2(cos(a),sin(a))).a-h); }
gl_FragColor=vec4(-g,clamp(1.-o*.55,0.,1.),1.); }`;

function bakeTile(renderer, mode, strength) {
  const mk = () => new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 8, depthBuffer: false });
  const a = mk(), n = mk();
  new Pass(TILE, { uMode: { value: mode } }).render(renderer, a);
  new Pass(TILE_N, { uT: { value: a.texture }, uS: { value: strength } }).render(renderer, n);
  return [a.texture, n.texture];
}

export function buildTerrain(renderer) {
  const tiles = [bakeTile(renderer, 0, 7), bakeTile(renderer, 1, 9), bakeTile(renderer, 2, 7)];
  renderer.setRenderTarget(null);
  const N = 460, P = N + 1, pos = new Float32Array(P * P * 3), nor = new Float32Array(P * P * 3), idx = new Uint32Array(N * N * 6);
  const warp = (t) => { const a = Math.abs(t); return Math.sign(t) * (130 * a + (FAR - 140) * a * a * a * a + 0); };
  let o = 0;
  for (let j = 0; j < P; j++) for (let i = 0; i < P; i++, o += 3) {
    const x = warp(i / N * 2 - 1), z = warp(j / N * 2 - 1), e = .35 + Math.max(Math.abs(x), Math.abs(z)) * .004;
    pos[o] = x; pos[o + 1] = heightAt(x, z); pos[o + 2] = z;
    const dx = heightAt(x - e, z) - heightAt(x + e, z), dz = heightAt(x, z - e) - heightAt(x, z + e), l = Math.hypot(dx, 2 * e, dz);
    nor[o] = dx / l; nor[o + 1] = 2 * e / l; nor[o + 2] = dz / l;
  }
  o = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * P + i; idx.set([a, a + P, a + 1, a + 1, a + P, a + P + 1], o); o += 6; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));

  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  const tu = {}; tiles.forEach(([a, n], i) => { tu['tA' + i] = { value: a }; tu['tN' + i] = { value: n }; });
  patch(m, {
    key: 'terrain', uniforms: { ...FIELD_U(), ...pick('uWither', 'uRain'), ...tu },
    vHead: `varying vec3 vW; varying vec3 vWN; ${FIELD}`,
    v: { begin_vertex: '@ transformed.y=rise(transformed.y,transformed.xz);', worldpos_vertex: '@\n vW=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mix(normal,vec3(0.,1.,0.),farK(position.xz)*(1.-uLand)));' },
    fHead: `varying vec3 vW; varying vec3 vWN; uniform sampler2D tA0,tN0,tA1,tN1,tA2,tN2; uniform float uWither,uRain; ${NOISE} ${FIELD}
      vec3 gN; float gR,gAO;
      vec4 two(sampler2D t,vec2 p,float m){ return mix(texture2D(t,p),texture2D(t,p.yx*.37+.31),m); }`,
    f: {
      map_fragment: /* glsl */`{
        vec2 p=vW.xz; float d=length(vViewPosition); float mx=mix(.30,.62,smoothstep(8.,60.,d));
        float dry=dryAt(p), grn=greenAt(p), wy=waterY(p), above=vW.y-wy;
        float lush=grn; float n=fbm2(p*.09,4), nf=fbm2(p*.8,3);
        vec4 a0=two(tA0,p/4.6,mx),a1=two(tA1,p/3.1,mx),a2=two(tA2,p/2.5,mx); vec3 n0=two(tN0,p/4.6,mx).xyz,n1=two(tN1,p/3.1,mx).xyz,n2=two(tN2,p/2.5,mx).xyz;
        float shore=smoothstep(.42,.02,above+n*.25);
        float w1=dry*(1.-shore)*(1.-lush*.9), w2=smoothstep(.15,.75,lush+n*.35-shore*.15+(smoothstep(200.,420.,length(p))*uLand))*(1.-shore*.6);
        w2=max(w2,uWither*dry*.35*(1.-shore)*(1.-w1)); float w0=max(0.,1.-w1-w2);
        // Height-aware blending, so mud stays in the cracks longest.
        vec3 w=vec3(w0,w1,w2)*(vec3(a0.a,a1.a,a2.a)+.15); w=pow(w,vec3(2.2)); w/=dot(w,vec3(1.))+1e-5;
        vec3 c=a0.rgb*w.x+a1.rgb*w.y+a2.rgb*w.z; vec3 nn=n0*w.x+n1*w.y+n2*w.z;
        c*=1.+n*.45+nf*.2;
        vec3 leaf=mix(vec3(.046,.082,.018),vec3(.085,.115,.026),n+.5); leaf=mix(leaf,vec3(.20,.145,.055),uWither*.9);
        float carpet=w.z*(.42+.5*smoothstep(6.,60.,d)); carpet=max(carpet,smoothstep(230.,420.,length(p))*.9*smoothstep(-.2,.6,above));
        c=mix(c,leaf*(.75+.5*nf),clamp(carpet,0.,1.));
        c=mix(c,vec3(.185,.122,.072)*(.7+.9*a1.a+.4*nf),uWither*.62*dry*(1.-shore));
        float wet=clamp(max(smoothstep(.38,-.03,above+nf*.09),(1.-dry)*smoothstep(1.15,.08,above)),0.,1.); wet=max(wet,uRain*.78);
        float hMix=a0.a*w.x+a1.a*w.y+a2.a*w.z;
        float pool=wet*smoothstep(.56,.35,hMix);
        float micro=fbm2(p*6.5,2)*smoothstep(14.,2.,d);
        c*=1.+micro*.10;
        c*=mix(1.,.46,wet);
        gR=mix(mix(.91,.97,w.y),mix(.38,.07,pool),wet); gR=mix(gR,.92,carpet);
        gAO=mix(1.,nn.z,.86); float far=smoothstep(95.,18.,d)*(1.-pool*.85);
        gN=normalize(vWN+vec3(nn.x,0.,nn.y)*1.50*far);
        diffuseColor.rgb=c;
      }`,
      roughnessmap_fragment: 'float roughnessFactor=gR;',
      normal_fragment_maps: 'normal=normalize((viewMatrix*vec4(gN,0.)).xyz);',
      aomap_fragment: 'reflectedLight.indirectDiffuse*=gAO; reflectedLight.directDiffuse*=mix(1.,gAO,.35); reflectedLight.indirectSpecular*=gAO;',
    },
  });
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; mesh.frustumCulled = false;
  return mesh;
}
