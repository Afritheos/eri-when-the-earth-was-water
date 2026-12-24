// People. A body is described as a signed distance field (bones, muscle masses,
// face), turned into a mesh with surface nets, then skinned to a skeleton that
// is posed with inverse kinematics.
import * as THREE from 'three';
import { V, clamp, lerp, smooth, rng, U, pick, NOISE, patch, HEARTHS } from './shared.js';

import { J, BONES, PARENT, at, shape } from './sculpt.js';
import SculptWorker from './sculpt.worker.js?worker&inline';

const cache = new Map(), keyOf = (o) => JSON.stringify([o.female, o.age, o.bulk, o.beard, o.hair, o.long, o.wide, o.lod]);
const toGeo = (d) => { const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', d.P, 3], ['normal', d.N, 3], ['aRest', d.P, 3], ['aMask', d.M, 3], ['skinIndex', d.si, 4], ['skinWeight', d.sw, 4]]) g.setAttribute(n, new THREE.BufferAttribute(a, s)); g.setIndex(new THREE.BufferAttribute(d.I, 1)); return g; };
// Sculpts each distinct body once, in parallel; falls back to this thread.
export function sculptAll(list) {
  const todo = new Map(list.map(o => [keyOf(o), o]));
  return Promise.all([...todo].map(([k, o]) => new Promise((res) => {
    const done = (r) => { cache.set(k, { body: toGeo(r.body), cloth: toGeo(r.cloth) }); res(); };
    try { const w = new SculptWorker(); w.onmessage = (e) => { done(e.data); w.terminate(); }; w.onerror = () => { w.terminate(); done(shape(o)); }; w.postMessage(o); } catch { done(shape(o)); }
  })));
}

const SKIN_HEAD = `varying vec3 vRest,vMask,vWPos; uniform vec3 uTone; uniform float uSweat,uChalk,uIchi; uniform vec3 uLightDir,uLightCol; uniform vec4 uFire[${HEARTHS + 2}]; ${NOISE}
 uniform highp sampler3D uNoise3; const mat3 RM=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6);
 float bN(vec3 p,float s){ p=RM*p*s*.028; return (textureLod(uNoise3,p,0.).g+textureLod(uNoise3,p.zxy*1.9+.3,0.).g-1.)*3.2; }`;
function skinMat({ tone = [.115, .052, .028], sweat = .5, chalk = 0, ichi = 0 }) {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .52, clearcoat: .14, clearcoatRoughness: .35, specularIntensity: .62 });
  return patch(m, {
    key: 'skin', uniforms: { uTone: { value: new THREE.Vector3(...tone) }, uSweat: { value: sweat }, uChalk: { value: chalk }, uIchi: { value: ichi }, ...pick('uLightDir', 'uLightCol', 'uNoise3', 'uFire') },
    vHead: 'attribute vec3 aRest,aMask; varying vec3 vRest,vMask,vWPos;', v: { begin_vertex: '@ vRest=aRest; vMask=aMask;', worldpos_vertex: '@\n vWPos=(modelMatrix*vec4(transformed,1.)).xyz;' }, fHead: SKIN_HEAD + ' float sR;',
    f: {
      map_fragment: /* glsl */`{ vec3 p=vRest; float n=bN(p,9.)*.5, f=bN(p,60.)*.33; vec3 c=uTone*(1.+n*.16+f*.10);
        c=mix(c,c*vec3(1.25,.92,.85),smoothstep(.03,.0,abs(p.y-1.632)-.02)*smoothstep(.04,.09,p.z)*.5*step(1.5,p.y)); // warmth across nose and cheeks
        c=mix(c,c*.72,smoothstep(.022,.008,distance(vec3(abs(p.x),p.y,p.z),vec3(.032,1.663,.076)))*.7);
        c=mix(c,vec3(.125,.048,.038),vMask.y*.75); c=mix(c,uTone*vec3(2.0,1.75,1.55),vMask.z*.55);
        { vec2 q=vec2(abs(p.x),p.y); float t=clamp((q.x-.013)/.036,0.,1.); float br=smoothstep(.0052-.0025*t,.0018,abs(q.y-(1.6885+.0062*sin(t*2.3))))*smoothstep(.009,.015,q.x)*smoothstep(.054,.046,q.x)*step(.045,p.z); c=mix(c,vec3(.010,.007,.006),br*(.55+.45*smoothstep(-.5,.5,bN(p,1500.)))); }
        float curl=vnoise(p.xy*900.)*vnoise(p.zy*900.+4.); c=mix(c,vec3(.0065,.0055,.005)*(1.+curl*2.5),vMask.x);
        sR=mix(mix(.68,.44,uSweat*smoothstep(-.6,.5,n)),.93,vMask.x); sR=mix(sR,.34,vMask.y*.7);
        float ax=abs(p.x);
        if(uIchi>0.&&p.y>1.69&&p.z>.03){ float s=smoothstep(.0011,.0004,abs(mod(ax*.9+p.y*.55,.0085)-.00425))*(1.-vMask.x)*step(ax,.055); c=mix(c,c*1.55,s*uIchi); sR=mix(sR,.35,s); }
        if(uChalk>0.){ float dry=smoothstep(-.5,.35,bN(p,120.)*.5+n); // nzu: white chalk rings and lines
          float k=0.; if(ax>.18&&p.y>.9) k=max(smoothstep(.006,.004,abs(p.y-1.345)),max(smoothstep(.006,.004,abs(p.y-1.318)),smoothstep(.005,.003,abs(p.y-1.03))));
          if(ax<.17&&p.y>1.05&&p.y<1.47&&p.z>.0) k=max(k,smoothstep(.006,.004,abs(length(vec2(ax,(p.y-1.47)*1.0))-.165))); if(p.y>1.655&&p.y<1.69&&ax>.046&&p.z>.0) k=max(k,smoothstep(.0042,.003,abs(length(p.yz-vec2(1.667,.045))-.012)));
          c=mix(c,vec3(.62,.59,.52),k*uChalk*(.35+.65*dry)); sR=mix(sR,.95,k*uChalk); }
        diffuseColor.rgb=c; }`,
      roughnessmap_fragment: 'float roughnessFactor=sR;',
      normal_fragment_maps: /* glsl */`{ float h=(bN(vRest,900.)*.00006+bN(vRest,260.)*.00010)*(1.-vMask.x)+vMask.x*(vnoise(vRest.xy*700.)*vnoise(vRest.zy*700.))*.0016; vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition); vec3 r1=cross(dy,normal),r2=cross(normal,dx); float det=dot(dx,r1); vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2); normal=normalize(abs(det)*normal-g*smoothstep(4.,.6,length(vViewPosition))); }`,
      lights_fragment_end: `@ { vec3 Lv=normalize((viewMatrix*vec4(uLightDir,0.)).xyz); float w=dot(geometryNormal,Lv);
        reflectedLight.directDiffuse+=vec3(.026,.007,.003)*uLightCol*smoothstep(-.38,.12,w)*smoothstep(.50,.0,w)*.15*(1.-vMask.x);
        // Warm firelight subsurface wrap + sweat rim highlights around the forge and village bonfire
        float rim=pow(1.-max(dot(geometryNormal,geometryViewDir),0.),2.6)*(1.-vMask.x);
        for(int i=0;i<${HEARTHS + 2};i++){ vec4 f=uFire[i]; if(f.w>0.){ vec3 dl=f.xyz-vWPos; float d2=dot(dl,dl)+.4; vec3 flv=normalize((viewMatrix*vec4(dl,0.)).xyz); float fw=dot(geometryNormal,flv);
          float att=f.w/(2.2+d2*1.4);
          reflectedLight.directDiffuse+=vec3(.042,.011,.003)*att*smoothstep(-.45,.35,fw)*(1.-vMask.x);
          reflectedLight.directSpecular+=vec3(1.,.55,.22)*att*rim*(.10+.18*uSweat)*smoothstep(-.2,.5,fw); } } }`,
    },
  });
}
function clothMat({ colour = [.42, .35, .25], stripe = [.16, .07, .03], indigo = 0 }) {
  const m = new THREE.MeshStandardMaterial({ roughness: .95, side: THREE.DoubleSide });
  return patch(m, {
    key: 'cloth', uniforms: { uA: { value: new THREE.Vector3(...colour) }, uB: { value: new THREE.Vector3(...stripe) } },
    vHead: 'attribute vec3 aRest; varying vec3 vRest;', v: { begin_vertex: '@ vRest=aRest;' }, fHead: `varying vec3 vRest; uniform vec3 uA,uB; ${NOISE} float tH;`,
    f: {
      map_fragment: /* glsl */`{ vec3 p=vRest; float a=atan(p.z,p.x)*.16; vec2 q=vec2(a,p.y); vec2 t=q*vec2(1450.,1450.); float D=length(vViewPosition), fade=smoothstep(3.5,.8,D);
        float weave=sin(t.x)*sin(t.y)*.5+.5; tH=mix(.5,weave,fade)*.0007; float slub=vnoise(vec2(q.x*30.,q.y*420.))*.5+vnoise(vec2(q.x*420.,q.y*30.))*.5;
        vec3 c=uA*(.9+.16*slub+.12*(weave-.5)*fade)*(1.+.22*fbm2(q*12.,3)); float b=smoothstep(.0035,.0025,abs(mod(p.y,.115)-.03))+smoothstep(.002,.0012,abs(mod(p.y,.115)-.042)); c=mix(c,uB*(.8+.4*slub),clamp(b,0.,1.)*.85);
        c*=mix(.72,1.,smoothstep(.5,.62,p.y+vnoise(q*40.)*.03)); diffuseColor.rgb=c; }`,
      normal_fragment_maps: '{ vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition); vec3 r1=cross(dy,normal),r2=cross(normal,dx); float det=dot(dx,r1); vec3 g=sign(det)*(dFdx(tH)*r1+dFdy(tH)*r2); normal=normalize(abs(det)*normal-g); }',
      lights_fragment_end: '@ { float sh=pow(1.-max(dot(geometryNormal,geometryViewDir),0.),3.2); reflectedLight.indirectDiffuse+=diffuseColor.rgb*sh*.22; }',
    },
  });
}
function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ roughness: .42, clearcoat: .55, clearcoatRoughness: .10, envMapIntensity: .55 });
  return patch(m, { key: 'eye', vHead: 'varying vec3 vE;', v: { begin_vertex: '@ vE=normalize(position);' }, fHead: 'varying vec3 vE;', f: { map_fragment: '{ float r=acos(clamp(normalize(vE).z,-1.,1.)); vec3 c=mix(vec3(.50,.43,.36),vec3(.36,.22,.16),smoothstep(.55,1.2,r)); float a=atan(vE.y,vE.x); vec3 ir=vec3(.040,.018,.008)*(1.+.5*sin(a*23.)*sin(a*41.)); c=mix(ir,c,smoothstep(.50,.57,r)); c=mix(vec3(.002),c,smoothstep(.20,.24,r)); c*=mix(.45,1.,smoothstep(.62,.1,vE.y)); diffuseColor.rgb=c; }' } });
}

const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const basis = (d, n) => { const y = d.clone().normalize(), x = n.clone().addScaledVector(y, -n.dot(y)).normalize(), z = V().crossVectors(x, y); return new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(x, y, z)); };

export class Figure {
  // o: female, age, bulk, beard, hair, long, tone, cloth, stripe, chalk, ichi, sweat, scale
  constructor(o = {}) {
    const key = keyOf(o); if (!cache.has(key)) { const r = shape(o); cache.set(key, { body: toGeo(r.body), cloth: toGeo(r.cloth) }); } const s = cache.get(key);
    this.o = o; this.root = new THREE.Group(); this.b = {};
    for (const n of BONES) { const b = this.b[n] = new THREE.Bone(); b.name = n; const p = at(n), q = PARENT[n] ? at(PARENT[n]) : [0, 0, 0]; b.position.set(p[0] - q[0], p[1] - q[1], p[2] - q[2]); b.userData.rest = b.position.clone(); if (PARENT[n]) this.b[PARENT[n]].add(b); }
    this.root.add(this.b.hips); this.root.updateMatrixWorld(true);
    const sk = new THREE.Skeleton(BONES.map(n => this.b[n]));
    this.skin = skinMat(o); this.wrap = clothMat({ colour: o.cloth, stripe: o.stripe });
    for (const [g, m] of [[s.body, this.skin], [s.cloth, this.wrap]]) { const k = new THREE.SkinnedMesh(g, m); k.bind(sk, new THREE.Matrix4()); k.frustumCulled = false; k.castShadow = k.receiveShadow = true; this.root.add(k); }
    const em = eyeMaterial(), eg = new THREE.SphereGeometry(.0127, 24, 18); this.eyes = [1, -1].map(x => { const e = new THREE.Mesh(eg, em); e.position.set(.0318 * x, 1.6652 - J.head[1], .0665 - J.head[2]); this.b.head.add(e); return e; });
    this.root.scale.setScalar(o.scale || 1); this.t = Math.random() * 10;
    this.look = null; this.pose = {}; this.set({});
  }
  // All positions are in figure space, metres, feet at y = 0, facing +z.
  set(p) { this.pose = { hips: [0, .955, 0], hipR: [0, 0, 0], spine: [0, 0, 0], chest: [0, 0, 0], neck: [0, 0, 0], head: [0, 0, 0], handL: [.30, .90, .10], handR: [-.30, .90, .10], footL: [.11, .085, 0], footR: [-.11, .085, -.03], elbL: [.25, 0, -1], elbR: [-.25, 0, -1], kneeL: [.18, 0, 1], kneeR: [-.18, 0, 1], wristL: [0, 0, 0], wristR: [0, 0, 0], footLR: [0, .15, 0], footRR: [0, -.15, 0], ...this.pose, ...p }; return this; }
  limb(a, b, c, target, pole, restN, footRot, wristRot) {
    const A = this.b[a], B = this.b[b], C = this.b[c], inv = this.root.matrixWorld.clone().invert();
    const pA = V().setFromMatrixPosition(A.matrixWorld).applyMatrix4(inv), l1 = B.userData.rest.length(), l2 = C.userData.rest.length();
    const T = V(...target), d = T.clone().sub(pA), D = clamp(d.length(), Math.abs(l1 - l2) + .02, l1 + l2 - .004); d.normalize();
    const P = V(...pole); P.addScaledVector(d, -P.dot(d)).normalize(); const ca = clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), sa = Math.sqrt(1 - ca * ca);
    const mid = pA.clone().addScaledVector(d, ca * l1).addScaledVector(P, sa * l1), end = pA.clone().addScaledVector(d, D), n = V().crossVectors(d, P).normalize();
    const r1 = B.userData.rest, r2 = C.userData.rest;
    const q1 = basis(mid.clone().sub(pA), n).multiply(basis(r1, restN).invert()), q2 = basis(end.clone().sub(mid), n).multiply(basis(r2, restN).invert());
    const pq = (o) => { const q = new THREE.Quaternion(); o.matrixWorld.decompose(V(), q, V()); const rq = new THREE.Quaternion(); this.root.matrixWorld.decompose(V(), rq, V()); return rq.invert().multiply(q); };
    A.quaternion.copy(pq(A.parent).invert().multiply(q1)); B.quaternion.copy(q1.clone().invert().multiply(q2));
    if (footRot) C.quaternion.copy(q2.clone().invert().multiply(_q.setFromEuler(new THREE.Euler(...footRot, 'YXZ')))); else C.quaternion.setFromEuler(new THREE.Euler(...wristRot));
    A.updateMatrixWorld(true);
  }
  update(dt = 0) {
    this.t += dt; const p = this.pose, b = this.b, br = Math.sin(this.t * 1.35) * .5 + .5; this.root.updateMatrixWorld(true);
    b.hips.position.set(...p.hips); b.hips.rotation.set(...p.hipR); b.spine.rotation.set(...p.spine); b.chest.rotation.set(p.chest[0] - br * .014, p.chest[1], p.chest[2]); b.chest.scale.set(1 + br * .006, 1, 1 + br * .016);
    b.neck.rotation.set(...p.neck); b.head.rotation.set(...p.head);
    if (this.look) { // turn head and eyes toward a world point
      b.hips.updateMatrixWorld(true); const l = b.neck.worldToLocal(this.look.clone()).sub(b.head.position), y = clamp(Math.atan2(l.x, l.z), -1.1, 1.1), x = clamp(-Math.atan2(l.y - .09, Math.hypot(l.x, l.z)), -.6, .7);
      this.ly = lerp(this.ly ?? 0, y, 1 - Math.exp(-dt * 3)); this.lx = lerp(this.lx ?? 0, x, 1 - Math.exp(-dt * 3)); b.head.rotation.set(this.lx * .8, this.ly * .8, 0); this.eyes.forEach(e => e.rotation.set(clamp(x - this.lx * .8, -.3, .3), clamp(y - this.ly * .8, -.4, .4), 0));
    }
    this.root.updateMatrixWorld(true);
    this.limb('armL', 'foreL', 'handL', p.handL, p.elbL, V(.92, .39, 0), null, p.wristL);
    this.limb('armR', 'foreR', 'handR', p.handR, p.elbR, V(.92, -.39, 0), null, p.wristR);
    this.limb('thighL', 'shinL', 'footL', p.footL, p.kneeL, V(-1, 0, 0), p.footLR); this.limb('thighR', 'shinR', 'footR', p.footR, p.kneeR, V(-1, 0, 0), p.footRR);
    this.root.updateMatrixWorld(true); return this;
  }
}

export const POSES = {
  stand: {},
  staff: { handR: [-.36, 1.16, .24], elbR: [-.8, -.3, -.6], handL: [.27, .92, .08], hipR: [0, 0, .02], footR: [-.13, .085, -.06], footL: [.12, .085, .05] },
  plead: { handR: [-.27, 1.50, .33], handL: [.27, 1.50, .33], elbR: [-.6, -1, 0], elbL: [.6, -1, 0], chest: [-.12, 0, 0], neck: [-.18, 0, 0], head: [-.3, 0, 0], wristL: [-.5, 0, 0], wristR: [-.5, 0, 0] },
  stool: { hips: [0, .46, -.10], hipR: [.12, 0, 0], spine: [.22, 0, 0], chest: [.16, 0, 0], neck: [-.1, 0, 0], footL: [.24, .085, .36], footR: [-.24, .085, .34], kneeL: [.55, .3, 1], kneeR: [-.55, .3, 1], handL: [.21, .56, .33], handR: [-.21, .56, .33], elbL: [.9, -.1, -.4], elbR: [-.9, -.1, -.4] },
  ground: { hips: [0, .13, -.12], hipR: [-.12, 0, 0], spine: [.18, 0, 0], chest: [.12, 0, 0], footL: [.12, .085, .52], footR: [-.16, .085, .46], kneeL: [.3, 1, .4], kneeR: [-.35, 1, .4], handL: [.19, .44, .34], handR: [-.18, .46, .30], elbL: [1, -.2, -.3], elbR: [-1, -.2, -.3] },
  kneel: { hips: [0, .50, -.10], hipR: [.25, 0, 0], spine: [.3, 0, 0], chest: [.22, 0, 0], neck: [.1, 0, 0], head: [.15, 0, 0], footL: [.14, .085, .26], footR: [-.12, .07, -.42], kneeL: [.15, .3, 1], kneeR: [-.1, -1, .7], footRR: [1.0, 0, 0], handL: [.16, .16, .48], handR: [-.12, .14, .50], elbL: [1, .1, -.2], elbR: [-1, .1, -.2] },
};
