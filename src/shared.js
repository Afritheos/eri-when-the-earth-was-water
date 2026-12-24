// Shared uniforms, GLSL chunks and the CPU mirror of the "drying" field that
// terrain, water and every plant react to.
import * as THREE from 'three';

export const HEARTHS = 5;
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Deterministic random, so the world is the same on every visit.
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const NEAR = 260; // half-size of the detailed height map
export const FAR = 1700;

export const U = {
  uTime: { value: 0 },
  uSunDir: { value: V(0, 1, 0) },     // true sun, may be below the horizon
  uSunCol: { value: V(1, 1, 1) },     // sunlight reaching the ground
  uLightDir: { value: V(0, 1, 0) },   // whichever of sun or moon is lighting us
  uLightCol: { value: V(1, 1, 1) },
  uNight: { value: 0 },
  uSky: { value: null },
  uHNear: { value: null },
  uHFar: { value: null },
  uHearth: { value: Array.from({ length: HEARTHS }, () => new THREE.Vector4(0, 0, 0, 0)) },
  uFire: { value: Array.from({ length: HEARTHS + 2 }, () => new THREE.Vector4(0, -100, 0, 0)) },
  uLevel: { value: 0 },
  uSink: { value: 1.5 },
  uWither: { value: 0 },
  uLand: { value: 1 }, // 0 = far hills still under the water, 1 = risen
  uWind: { value: 0.5 },
  uRain: { value: 0 },
  uNoise3: { value: null },
  uCover: { value: 0.5 },
  uHaze: { value: 1 },
  uSkyOpen: { value: new THREE.Vector4(0, 0, 0, 0) }, // x,z,radius,strength
};

export const NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y)*2.-1.; }
float fbm2(vec2 p,int o){ float a=.5,s=0.; for(int i=0;i<o;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+17.3; a*=.5; } return s; }
`;

export const FIELD = /* glsl */`
uniform vec4 uHearth[${HEARTHS}];
uniform float uLevel,uSink,uTime,uLand;
uniform sampler2D uHNear,uHFar;
float farK(vec2 p){ return smoothstep(150.,240.,length(p)); }
float rise(float h,vec2 p){ return mix(h,min(h,-.45)-.5,farK(p)*(1.-uLand)); }
float hAt(vec2 p){
  float n=textureLod(uHNear,p/${(NEAR * 2).toFixed(1)}+.5,0.).r;
  float f=textureLod(uHFar,p/${(FAR * 2).toFixed(1)}+.5,0.).r;
  vec2 a=abs(p); return rise(mix(n,f,smoothstep(${(NEAR - 30).toFixed(1)},${(NEAR - 4).toFixed(1)},max(a.x,a.y))),p);
}
float edgeN(vec2 p){ return 3.*sin(p.x*.21+1.3*sin(p.y*.13))*cos(p.y*.17+1.1*sin(p.x*.11))+1.2*sin(p.x*.63+p.y*.41); }
float river(vec2 p){ float c=-98.+25.*sin(p.y*.012)+12.*sin(p.y*.031); return smoothstep(31.,17.,abs(p.x-c)); }
float dryAt(vec2 p){ float n=edgeN(p),d=0.; for(int i=0;i<${HEARTHS};i++){ vec4 h=uHearth[i]; d=max(d,smoothstep(0.,1.,(h.z-distance(p,h.xy)+n)/9.)*min(1.,h.z/6.)); } return d; }
float greenAt(vec2 p){ float n=edgeN(p*1.7)*1.6,d=0.; for(int i=0;i<${HEARTHS};i++){ vec4 h=uHearth[i]; d=max(d,smoothstep(0.,1.,(h.w-distance(p,h.xy)+n)/16.)*min(1.,h.w/8.)); } return d; }
float waterY(vec2 p){ return uLevel-dryAt(p)*(1.-river(p))*uSink; }
`;

const edgeN = (x, y) => 3 * Math.sin(x * .21 + 1.3 * Math.sin(y * .13)) * Math.cos(y * .17 + 1.1 * Math.sin(x * .11)) + 1.2 * Math.sin(x * .63 + y * .41);
export const riverX = (z) => -98 + 25 * Math.sin(z * .012) + 12 * Math.sin(z * .031);
export function dryAt(x, z) {
  const n = edgeN(x, z); let d = 0;
  for (const h of U.uHearth.value) d = Math.max(d, smooth(0, 1, (h.z - Math.hypot(x - h.x, z - h.y) + n) / 9) * Math.min(1, h.z / 6));
  return d;
}
export const waterY = (x, z) => U.uLevel.value - dryAt(x, z) * (1 - smooth(31, 17, Math.abs(x - riverX(z)))) * U.uSink.value;

// Named places. Everything in the story happens at one of these.
export const PLACE = {
  mound: V(0, 0, 0),
  forge: V(13, 0, -11),
  hearths: [V(60, 0, -36), V(22, 0, 62), V(-46, 0, -50)],
  ofo: V(38, 0, 26),
  graves: V(-13, 0, 15),
  field: V(-6, 0, 38),
  village: V(-42, 0, 24),
};

const HEIGHT = /* glsl */`
${NOISE}
uniform float uSpan; varying vec2 vUv;
void knoll(inout float h,vec2 p,vec2 c,float r0,float r1,float t){ h=mix(h,t+vnoise(p*.9)*.04,smoothstep(r1,r0,distance(p,c)+vnoise(p*.35)*1.2)); }
void main(){
  vec2 p=(vUv-.5)*uSpan; float r=length(p);
  float h=-.42+fbm2(p*.011,4)*1.9+fbm2(p*.055+9.,4)*.75+fbm2(p*.33,3)*.16;
  h=h>0.?h*.55:h;
  // Slow swells of ground in the distance, then the escarpment to the east.
  h+=smoothstep(300.,1300.,r)*(fbm2(p*.0028+3.1,5)*85.+26.)*smoothstep(-.9,.5,p.x/max(r,1.));
  h+=smoothstep(420.,1500.,r)*(fbm2(p*.004,4)*24.+5.);
  float c=-98.+25.*sin(p.y*.012)+12.*sin(p.y*.031);
  float d=abs(p.x-c)+vnoise(p*.12)*2.;
  h=mix(h,max(h,.25),smoothstep(44.,34.,d)*.6);
  h=mix(h,-4.6+vnoise(p*.05),smoothstep(33.,15.,d));
  knoll(h,p,vec2(${PLACE.mound.x},${PLACE.mound.z}),3.,7.,-.16);
  knoll(h,p,vec2(${PLACE.forge.x},${PLACE.forge.z}),4.5,13.,.06);
  ${PLACE.hearths.map(k => `knoll(h,p,vec2(${k.x},${k.z}),2.6,6.5,.13);`).join('\n  ')}
  knoll(h,p,vec2(${PLACE.ofo.x},${PLACE.ofo.z}),3.,9.,-.12);
  knoll(h,p,vec2(${PLACE.graves.x},${PLACE.graves.z}),4.,9.,-.12);
  knoll(h,p,vec2(${PLACE.field.x},${PLACE.field.z}),10.,16.,-.14);
  knoll(h,p,vec2(${PLACE.village.x},${PLACE.village.z}),18.,26.,-.13);
  gl_FragColor=vec4(h,0.,0.,1.);
}`;

export const FSV = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
const quadGeo = new THREE.PlaneGeometry(2, 2);
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
export class Pass {
  constructor(fragmentShader, uniforms = {}, opts = {}) {
    this.material = new THREE.ShaderMaterial({ vertexShader: FSV, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...opts });
    this.mesh = new THREE.Mesh(quadGeo, this.material);
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.mesh);
    this.u = uniforms;
  }
  render(renderer, target) { renderer.setRenderTarget(target); renderer.render(this.scene, quadCam); }
}

// Heights are computed once on the GPU, then read back, so the shaders and the
// walking code agree exactly on where the ground is.
const cpu = {};
export function bakeHeights(renderer) {
  const N = 1024;
  const make = (span) => {
    const rt = new THREE.WebGLRenderTarget(N, N, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    new Pass(HEIGHT, { uSpan: { value: span } }).render(renderer, rt);
    const px = new Float32Array(N * N * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, N, N, px);
    const h = new Float32Array(N * N);
    for (let i = 0; i < h.length; i++) h[i] = px[i * 4];
    return [rt.texture, h];
  };
  const [tn, near] = make(NEAR * 2), [tf, far] = make(FAR * 2);
  U.uHNear.value = tn; U.uHFar.value = tf;
  Object.assign(cpu, { near, far, N });
  renderer.setRenderTarget(null);
}
function sample(a, span, x, z) {
  const N = cpu.N, u = clamp((x / span + .5) * N - .5, 0, N - 1.001), v = clamp((z / span + .5) * N - .5, 0, N - 1.001);
  const i = u | 0, j = v | 0, f = u - i, g = v - j, k = j * N + i;
  return (a[k] * (1 - f) + a[k + 1] * f) * (1 - g) + (a[k + N] * (1 - f) + a[k + N + 1] * f) * g;
}
export function heightAt(x, z) {
  const m = Math.max(Math.abs(x), Math.abs(z));
  const t = smooth(NEAR - 30, NEAR - 4, m);
  return t >= 1 ? sample(cpu.far, FAR * 2, x, z) : t <= 0 ? sample(cpu.near, NEAR * 2, x, z)
    : lerp(sample(cpu.near, NEAR * 2, x, z), sample(cpu.far, FAR * 2, x, z), t);
}

// Tiling 3D noise: R = billowy (clouds), G = plain fractal (mist, fire).
export function bakeNoise3() {
  const N = 48, data = new Uint8Array(N * N * N * 4), r = rng(77);
  const lattice = (P) => { const a = new Float32Array(P * P * P); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const value = (L, P, x, y, z) => {
    x *= P / N; y *= P / N; z *= P / N;
    const i = x | 0, j = y | 0, k = z | 0; let f = x - i, g = y - j, h = z - k;
    f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); h = h * h * (3 - 2 * h);
    const i1 = (i + 1) % P, j1 = ((j + 1) % P) * P, k1 = ((k + 1) % P) * P * P, j0 = j * P, k0 = k * P * P;
    const a = L[i + j0 + k0] * (1 - f) + L[i1 + j0 + k0] * f, b = L[i + j1 + k0] * (1 - f) + L[i1 + j1 + k0] * f;
    const c = L[i + j0 + k1] * (1 - f) + L[i1 + j0 + k1] * f, d = L[i + j1 + k1] * (1 - f) + L[i1 + j1 + k1] * f;
    return (a * (1 - g) + b * g) * (1 - h) + (c * (1 - g) + d * g) * h;
  };
  const cells = (P) => { const a = new Float32Array(P * P * P * 3); for (let i = 0; i < a.length; i++) a[i] = r(); return a; };
  const worley = (C, P, x, y, z) => {
    x *= P / N; y *= P / N; z *= P / N; const X = x | 0, Y = y | 0, Z = z | 0; let m = 9;
    for (let c = -1; c < 2; c++) for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) {
      const k = (((X + a + P) % P) + ((Y + b + P) % P) * P + ((Z + c + P) % P) * P * P) * 3;
      const dx = X + a + C[k] - x, dy = Y + b + C[k + 1] - y, dz = Z + c + C[k + 2] - z;
      const d = dx * dx + dy * dy + dz * dz; if (d < m) m = d;
    }
    return 1 - Math.min(1, Math.sqrt(m));
  };
  const V1 = lattice(6), V2 = lattice(12), V3 = lattice(24), W1 = cells(4), W2 = cells(9), W3 = cells(16);
  let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
    const f = value(V1, 6, x, y, z) * .55 + value(V2, 12, x, y, z) * .3 + value(V3, 24, x, y, z) * .15;
    const w = worley(W1, 4, x, y, z) * .58 + worley(W2, 9, x, y, z) * .28 + worley(W3, 16, x, y, z) * .14;
    data[o] = clamp(w * .62 + f * .5 - .08) * 255; data[o + 1] = f * 255; data[o + 2] = w * 255; data[o + 3] = 255;
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  U.uNoise3.value = t;
}

// Adds code to a built-in material while keeping its lighting and shadows.
export function patch(mat, { uniforms = {}, vHead = '', fHead = '', v = {}, f = {}, key }) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = vHead + '\n' + s.vertexShader; s.fragmentShader = fHead + '\n' + s.fragmentShader;
    for (const [k, c] of Object.entries(v)) s.vertexShader = s.vertexShader.replace(`#include <${k}>`, c.replace('@', `#include <${k}>\n`));
    for (const [k, c] of Object.entries(f)) s.fragmentShader = s.fragmentShader.replace(`#include <${k}>`, c.replace('@', `#include <${k}>\n`));
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}
export const pick = (...names) => Object.fromEntries(names.map(n => [n, U[n]]));
export const FIELD_U = () => pick('uHearth', 'uLevel', 'uSink', 'uTime', 'uHNear', 'uHFar', 'uLand');
