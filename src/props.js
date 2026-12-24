import * as THREE from 'three';
import { U, V, NOISE, pick, patch, rng, heightAt, lerp, smooth, clamp, PLACE } from './shared.js';
import { Geo } from './geo.js';
import { foliage } from './flora.js';

// Procedural surface: colour, bump and roughness from 3D noise in object space.
export function surf({ a, b, scale = [6, 6, 6], bump = .004, rough = [.8, .95], metal = 0, crack = 0, side = THREE.FrontSide, map = null, vertexColors = false, patina = 0, env = 1 }) {
  const m = new THREE.MeshStandardMaterial({ metalness: metal, side, map, vertexColors, envMapIntensity: env });
  return patch(m, {
    key: 'surf' + (map ? 'm' : '') + (vertexColors ? 'v' : ''), uniforms: { uA: { value: V(...a) }, uB: { value: V(...b) }, uS: { value: V(...scale) }, uK: { value: new THREE.Vector4(bump, rough[0], rough[1], crack) }, uPat: { value: patina }, ...pick('uNoise3') },
    vHead: 'varying vec3 vO;', v: { begin_vertex: '@ vO=position;' },
    fHead: 'varying vec3 vO; uniform vec3 uA,uB,uS; uniform vec4 uK; uniform float uPat; uniform highp sampler3D uNoise3; float sN,sH; float relief(vec3 p,vec2 w){ float c=uK.w>0.?smoothstep(.0,.035,abs(textureLod(uNoise3,p*1.7+.4,0.).g-.5))*uK.w+1.-uK.w:1.; return (textureLod(uNoise3,p,0.).g*.5+mix(.5,textureLod(uNoise3,p*3.7+.2,0.).g,w.x)*.35+mix(.5,textureLod(uNoise3,p*13.+.6,0.).g,w.y)*.22)*c; }',
    f: {
      map_fragment: /* glsl */`@ { vec3 p=vO*uS*.07; float n=textureLod(uNoise3,p,0.).g, f=textureLod(uNoise3,p*3.7+.2,0.).g, g=textureLod(uNoise3,p*13.+.6,0.).g; sN=n*.55+f*.3+g*.15;
        float c=uK.w>0.?smoothstep(.0,.035,abs(textureLod(uNoise3,p*1.7+.4,0.).g-.5))*uK.w+1.-uK.w:1.; sH=(n*.5+f*.35+g*.22)*c; diffuseColor.rgb*=mix(uA,uB,smoothstep(.36,.64,sN))*(.72+.56*g)*mix(.45,1.,c);
        if(uPat>0.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.09,.17,.12),uPat*smoothstep(.52,.62,f+n*.2-.1)); }`,
      roughnessmap_fragment: 'float roughnessFactor=mix(uK.y,uK.z,smoothstep(.35,.65,sN));',
      metalnessmap_fragment: 'float metalnessFactor=metalness*(uPat>0.?1.-uPat*.8*smoothstep(.52,.62,sN+.03):1.);',
      // Relief is sampled one pixel across and one down, so shading stays smooth
      // at any resolution, and detail finer than a pixel fades out.
      normal_fragment_maps: `{ vec3 k=uS*.07, p=vO*k, px=dFdx(vO)*k, py=dFdy(vO)*k; float fp=max(length(px),length(py))*64.; vec2 w=1.-smoothstep(vec2(.5),vec2(1.6),fp*vec2(3.7,13.)*.5); float h0=relief(p,w), hx=(relief(p+px,w)-h0)*uK.x, hy=(relief(p+py,w)-h0)*uK.x;
        vec3 dx=dFdx(-vViewPosition),dy=dFdy(-vViewPosition); vec3 r1=cross(dy,normal),r2=cross(normal,dx); float det=dot(dx,r1); vec3 g=sign(det)*(hx*r1+hy*r2); normal=normalize(abs(det)*normal-g*smoothstep(40.,4.,length(vViewPosition))); }`,
    },
  });
}
export const MAT = {};
export function initMaterials() {
  Object.assign(MAT, {
    termite: surf({ a: [.22, .090, .040], b: [.37, .180, .092], scale: [9, 5, 9], bump: .062, crack: .26 }),
    clay: surf({ a: [.18, .080, .042], b: [.31, .160, .088], scale: [14, 14, 14], bump: .019, crack: .34 }),
    pot: surf({ a: [.082, .034, .020], b: [.18, .076, .039], scale: [20, 26, 20], bump: .004, rough: [.44, .72], side: THREE.DoubleSide }),
    wood: surf({ a: [.052, .027, .014], b: [.155, .086, .043], scale: [70, 7, 70], bump: .007, rough: [.58, .85] }),
    bark: surf({ a: [.052, .038, .026], b: [.175, .128, .085], scale: [50, 12, 50], bump: .024 }),
    hide: surf({ a: [.12, .062, .03], b: [.30, .175, .092], scale: [30, 30, 30], bump: .005, rough: [.52, .78], side: THREE.DoubleSide }),
    stone: surf({ a: [.052, .048, .043], b: [.165, .148, .128], scale: [16, 16, 16], bump: .017, rough: [.52, .84] }),
    iron: surf({ a: [.045, .04, .038], b: [.15, .125, .105], scale: [40, 40, 40], bump: .0025, rough: [.36, .66], metal: .88 }),
    bronze: surf({ a: [.52, .30, .11], b: [.82, .54, .23], scale: [26, 26, 26], bump: .0018, rough: [.20, .42], metal: .96, patina: .48, env: 1.35 }),
    soil: surf({ a: [.070, .034, .018], b: [.175, .086, .044], scale: [30, 30, 30], bump: .038 }),
    thatch: surf({ a: [.18, .120, .056], b: [.38, .275, .142], scale: [40, 40, 40], bump: 0, vertexColors: true, side: THREE.DoubleSide }),
  });
}
const mk = (g, m, o = {}) => { const k = new THREE.Mesh(g, m); k.castShadow = k.receiveShadow = true; Object.assign(k, o.set || {}); if (o.p) k.position.set(...o.p); if (o.r) k.rotation.set(...o.r); if (o.s) k.scale.setScalar(o.s); return k; };
const W = [1, 1, 1], white = () => W;
export const setOn = (o, x, z, dy = 0) => { o.position.set(x, heightAt(x, z) + dy, z); return o; };

// ---- the anthill Eri lands on: a cathedral termite mound --------------------
const spires = [[1.05, .60, .46, .42], [-.80, .95, .40, .30], [-1.0, -.62, .55, 1.25], [.45, -1.15, .40, .55], [.2, 1.45, .34, .25]];
export function moundH(x, z) {
  const r = Math.hypot(x, z), a = Math.atan2(z, x); if (r > 3.6) return -9;
  const k = 1 + .10 * Math.sin(a * 3 + 1) + .07 * Math.sin(a * 5 + 2) + .04 * Math.sin(a * 11);
  let h = 2.55 * Math.pow(1 - smooth(.48, 3.3, r * k), 1.25); const rib = Math.sin(a * 9 + r * 2) * .09 * smooth(.5, 1.1, r) * smooth(3, 1.6, r);
  for (const [sx, sz, w, sh] of spires) h = Math.max(h, 0) + sh * Math.exp(-((x - sx) ** 2 + (z - sz) ** 2) / (w * w * .55)) * smooth(.45, .85, r);
  return h + rib - .16 - .5 * smooth(2.7, 3.5, r);
}
const spire = (seed) => (x, z) => { // the ordinary kind: one leaning cathedral tower with buttresses
  const r = Math.hypot(x + .12 * Math.sin(seed), z), a = Math.atan2(z, x), k = 1 + .16 * Math.sin(a * 5 + seed) + .09 * Math.sin(a * 9 + seed * 2); return 4.3 * Math.exp(-Math.pow(r * k / 1.05, 1.15)) + .55 * Math.exp(-((x - 1.1 * Math.cos(seed)) ** 2 + (z - 1.1 * Math.sin(seed)) ** 2) / .16) - .16 - .5 * smooth(2.7, 3.5, r); };
export function mound(seed = 0) {
  const H = seed ? spire(seed) : moundH;
  const g = new Geo(), R = 150, A = 220, rows = []; const jit = (x, y, z) => Math.sin(x * 17 + y * 9) * Math.sin(z * 19 - y * 7) * .022 + Math.sin(x * 41 + z * 37 + y * 31) * .008;
  for (let i = 0; i <= R; i++) { const r = 3.55 * Math.pow(i / R, .85), row = []; for (let j = 0; j <= A; j++) { const a = j / A * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r, y = H(x, z), n = jit(x, y, z); row.push(g.v({ x: x * (1 + n), y: y + n, z: z * (1 + n) }, { x: 0, y: 1, z: 0 }, W)); } rows.push(row); }
  for (let i = 0; i < R; i++) for (let j = 0; j < A; j++) g.quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  return mk(g.build(true), MAT.termite);
}

// ---- forge ---------------------------------------------------------------------
export function coals(R, n, h = .1) {
  const r = rng(n), g = new THREE.IcosahedronGeometry(1, 1), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const k = 1 + .22 * Math.sin(P.getX(i) * 7 + P.getY(i) * 5) + .12 * Math.sin(P.getZ(i) * 13); P.setXYZ(i, P.getX(i) * k, P.getY(i) * k * .8, P.getZ(i) * k); } g.computeVertexNormals();
  const uHeat = { value: 0 }, m = new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: .95 });
  patch(m, { key: 'coal', uniforms: { uHeat, ...pick('uTime', 'uNoise3') }, vHead: 'varying vec3 vC; varying float vUp;', v: { begin_vertex: '@ vC=(instanceMatrix*vec4(position,1.)).xyz; vUp=position.y;' }, fHead: 'varying vec3 vC; varying float vUp; uniform float uHeat,uTime; uniform highp sampler3D uNoise3;', f: { emissivemap_fragment: 'float n=textureLod(uNoise3,vC*2.2+vec3(0.,uTime*.05,0.),0.).g, f=textureLod(uNoise3,vC*9.-vec3(uTime*.09,0.,0.),0.).g; float t=clamp(uHeat*(1.35-.55*vUp)-(n*.9+f*.6-.45),0.,1.3); totalEmissiveRadiance+=vec3(1.,.21*t+.05,.035*t*t)*t*t*13.;' } });
  const k = new THREE.InstancedMesh(g, m, n), M = new THREE.Matrix4(); for (let i = 0; i < n; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * R, s = R * (.09 + r() * .10); M.compose(V(Math.cos(a) * d, h * (1 - (d / R) ** 2) * (.4 + r() * .8), Math.sin(a) * d), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)), V(s, s, s)); k.setMatrixAt(i, M); }
  k.castShadow = false; k.receiveShadow = true; k.userData.uHeat = uHeat; return k;
}
export function hearth(R = .42) { // clay bowl, wind-hole on +x
  const g = new Geo(); g.lathe([[R * 1.42, -.08], [R * 1.38, .05], [R * 1.22, .19], [R * 1.08, .235], [R * .95, .22], [R * .86, .10], [R * .55, .035], [.001, .02]], white, 56, undefined, (q, y) => .012 * Math.sin(q * 5) + .008 * Math.sin(q * 11 + y * 20));
  const G = new THREE.Group(); G.add(mk(g.build(true), MAT.clay)); const c = coals(R * .82, 110, .11); c.position.y = .06; G.add(c); G.userData.heat = c.userData.uHeat; return G;
}
export function forge() {
  const G = new THREE.Group(), h = hearth(.44); G.add(h); G.userData.heat = h.userData.heat;
  // Double-chambered bellows: carved bowls under loose goatskin, worked with two sticks.
  const B = new THREE.Group(); B.position.set(1.32, 0, 0); G.add(B); G.userData.sticks = [];
  const body = new Geo();
  for (const s of [1, -1]) { body.lathe([[.001, 0], [.13, 0], [.19, .05], [.205, .15], [.198, .19], [.175, .19], [.165, .10], [.001, .08]], white, 40, { x: 0, y: 0, z: s * .215 }); body.tube([V(-.12, .085, s * .19), V(-.34, .085, s * .10), V(-.56, .10, s * .045), V(-.80, .12, s * .02)], t => lerp(.062, .040, t), white, 16); }
  B.add(mk(body.build(true), MAT.wood)); B.add(mk(new THREE.CylinderGeometry(.052, .078, .34, 24).rotateZ(Math.PI / 2 - .12), MAT.clay, { p: [-.90, .135, 0] }));
  for (const s of [1, -1]) {
    const sk = new Geo(); sk.lathe([[.206, 0], [.212, .02], [.196, .10], [.150, .32], [.085, .66], [.034, .92], [.022, 1]], white, 48, undefined, (q, y) => y * (1 - y) * .05 * Math.sin(q * 9 + y * 5)); const skin = mk(sk.build(true), MAT.hide, { p: [0, .172, s * .215] }); B.add(skin);
    const tie = mk(new THREE.TorusGeometry(.206, .0085, 8, 40).rotateX(Math.PI / 2), MAT.bark, { p: [0, .182, s * .215] }); B.add(tie);
    const st = new Geo().tube([V(0, -.05, 0), V(.004, .25, .003), V(-.003, .6, 0), V(0, .74, 0)], t => .0155 - .002 * t, white, 10).build(true), stick = mk(st, MAT.wood, { p: [0, .4, s * .215] }); B.add(stick); G.userData.sticks.push({ skin, stick, z: s * .215 });
  }
  G.userData.pump = (l, r) => [l, r].forEach((v, i) => { const { skin, stick } = G.userData.sticks[i], hh = lerp(.09, .30, v); skin.scale.set(1 + .10 * (1 - v), hh, 1 + .10 * (1 - v)); stick.position.y = .172 + hh; });
  G.userData.grip = (i, v) => V(1.32, .172 + lerp(.09, .30, v) + .60, G.userData.sticks[i].z); G.userData.pump(1, 0);
  const an = new THREE.IcosahedronGeometry(.27, 4), P = an.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 1 + .09 * Math.sin(x * 14 + 1) * Math.sin(z * 11) + .05 * Math.sin(y * 23 + x * 9); P.setXYZ(i, x * k * 1.05, Math.min(y * k, .155), z * k * .85); } an.computeVertexNormals();
  G.add(mk(an, MAT.stone, { p: [-.52, .13, .62], r: [0, .4, 0] }));
  const blade = mk(new THREE.BoxGeometry(.30, .012, .045, 8, 1, 2), new THREE.MeshStandardMaterial({ color: 0x120a07, roughness: .7, emissive: new THREE.Color(1, .2, .03), emissiveIntensity: 9 }), { p: [-.50, .294, .62], r: [0, .7, 0] }); G.add(blade); G.userData.blade = blade;
  const st1 = stool(), st2 = stool(); st1.position.set(2.0, 0, 0); st2.position.set(-1.12, 0, .30); G.add(st1, st2);
  const r = rng(4); for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = 1.1 + r() * 1.5; const l = mk(new THREE.IcosahedronGeometry(.025 + r() * .05, 1), i % 3 ? MAT.iron : MAT.stone, { p: [Math.cos(a) * d - .2, .005, Math.sin(a) * d - .4], r: [r() * 6, r() * 6, 0] }); l.scale.y = .6; G.add(l); }
  const heap = coals(.40, 90, .20); heap.position.set(-.35, 0, -1.15); G.add(heap);
  const pt = pot(.17); pt.position.set(-1.35, 0, -.75); G.add(pt);
  return G;
}
export function hammer() { const G = new THREE.Group(); G.add(mk(new THREE.CylinderGeometry(.013, .016, .34, 12).rotateX(Math.PI / 2), MAT.wood, { p: [0, 0, .05] }), mk(new THREE.CylinderGeometry(.026, .034, .12, 14), MAT.iron, { p: [0, 0, .20] })); return G; }
export function stool() { const g = new Geo(); g.lathe([[.001, .0], [.16, 0], [.165, .035], [.06, .075], [.052, .19], [.075, .27], [.19, .325], [.20, .365], [.17, .372], [.001, .355]], white, 40); return mk(g.build(true), MAT.wood); }
export function pot(R = .2, m = MAT.pot) { const g = new Geo(); g.lathe([[.001, .0], [R * .45, .01 * R], [R * .86, R * .42], [R, R * .92], [R * .90, R * 1.36], [R * .56, R * 1.68], [R * .50, R * 1.82], [R * .66, R * 2.02], [R * .62, R * 2.03], [R * .45, R * 1.82], [R * .50, R * 1.6], [R * .8, R * 1.2]], white, 44); return mk(g.build(true), m); }
export function emberBowl() { const G = new THREE.Group(), g = new Geo(); g.lathe([[.001, 0], [.06, .002], [.115, .045], [.132, .095], [.122, .097], [.10, .05], [.001, .03]], white, 40); G.add(mk(g.build(true), MAT.pot)); const c = coals(.10, 40, .045); c.position.y = .055; G.add(c); G.userData.heat = c.userData.uHeat; return G; }
export function ofoStaff() { const g = new Geo(), pts = []; for (let i = 0; i <= 26; i++) { const t = i / 26; pts.push(V(.014 * Math.sin(t * 7), t * .52, .012 * Math.cos(t * 9))); } g.tube(pts, (t, a) => (.019 - .004 * t) * (1 + .34 * Math.pow(Math.abs(Math.sin(t * 15)), 9) + .06 * Math.sin(a * 4 + t * 30)), white, 14); for (const [t, a] of [[.35, .5], [.62, 3.2], [.8, 1.9]]) { const o = pts[t * 26 | 0]; g.tube([o, o.clone().add(V(Math.cos(a) * .05, .045, Math.sin(a) * .05)), o.clone().add(V(Math.cos(a) * .07, .11, Math.sin(a) * .06))], q => .009 * (1 - q * .5), white, 8); } const G = new THREE.Group(); G.add(mk(g.build(true), MAT.bark)); for (let i = 0; i < 7; i++) G.add(mk(new THREE.TorusGeometry(.020, .0022, 6, 22).rotateX(Math.PI / 2), MAT.iron, { p: [.002, .10 + i * .0052, .006] })); return G; }

// ---- Igbo-Ukwu roped vessel ------------------------------------------------------
export function ropedPot() {
  const G = new THREE.Group(), g = new Geo();
  const prof = [[.105, 0], [.108, .008], [.098, .02], [.072, .05], [.060, .075], [.066, .088], [.100, .110], [.125, .145], [.132, .185], [.122, .225], [.092, .258], [.062, .275], [.054, .295], [.058, .318], [.078, .340], [.083, .345], [.078, .347], [.050, .318], [.047, .295]];
  g.lathe(prof, white, 72);
  const rAt = (y) => { for (let i = 1; i < prof.length; i++) if (prof[i][1] >= y) { const a = prof[i - 1], b = prof[i]; return lerp(a[0], b[0], (y - a[1]) / (b[1] - a[1] || 1)); } return .05; };
  const n = 14, rope = (f, y0, y1) => { const p = []; for (let i = 0; i <= 90; i++) { const y = lerp(y0, y1, i / 90), a = f(i / 90), r = rAt(y) + .0062; p.push(V(Math.cos(a) * r, y, Math.sin(a) * r)); } g.tube(p, (t, a) => .0046 * (1 + .24 * Math.sin(a * 2 + t * 190)), white, 8); };
  for (let k = 0; k < n; k++) for (const s of [1, -1]) rope(t => k / n * 6.283 + s * (t * 2.25 / n * 6.283), .012, .272);
  for (const y of [.012, .078, .272, .30]) { const p = []; for (let i = 0; i <= 80; i++) { const a = i / 80 * 6.283, r = rAt(y) + .006; p.push(V(Math.cos(a) * r, y, Math.sin(a) * r)); } g.tube(p, (t, a) => .0058 * (1 + .22 * Math.sin(a * 2 + t * 260)), white, 8, false); }
  for (let j = 0; j < 5; j++) for (let k = 0; k < n; k++) { const y = .026 + (j + .5) * .260 / 4.5 * .98; if (y > .27) continue; const a = (k + (j % 2 ? .5 : 0)) / n * 6.283, r = rAt(y) + .009; g.add(new THREE.SphereGeometry(.0072, 8, 6), W, new THREE.Matrix4().makeTranslation(Math.cos(a) * r, y, Math.sin(a) * r)); }
  G.add(mk(g.build(true), MAT.bronze)); return G;
}

// ---- houses, painted with uli -------------------------------------------------------
function uliTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512; const g = c.getContext('2d'), r = rng(31); g.fillStyle = '#fff'; g.fillRect(0, 0, 2048, 512); g.strokeStyle = 'rgba(38,24,18,.86)'; g.fillStyle = 'rgba(38,24,18,.86)'; g.lineCap = 'round';
  const spiral = (x, y, R, s) => { g.lineWidth = 7; g.beginPath(); for (let a = 0; a < 15; a += .12) { const q = R * a / 15; g.lineTo(x + Math.cos(a * s) * q, y + Math.sin(a * s) * q); } g.stroke(); };
  for (let k = 0; k < 8; k++) { const x = 128 + k * 256, m = k % 4;
    if (m === 0) { spiral(x - 40, 210, 62, 1); spiral(x + 62, 286, 42, -1); g.lineWidth = 6; g.beginPath(); g.moveTo(x + 22, 210); g.quadraticCurveTo(x + 60, 180, x + 98, 262); g.stroke(); }
    if (m === 1) { g.lineWidth = 6; for (let i = 0; i < 5; i++) { g.beginPath(); g.arc(x, 330, 26 + i * 25, Math.PI * 1.08, Math.PI * 1.92); g.stroke(); } g.beginPath(); g.arc(x, 322, 9, 0, 7); g.fill(); }
    if (m === 2) { g.lineWidth = 6; for (let i = -2; i < 3; i++) { g.beginPath(); g.moveTo(x + i * 30, 132); g.bezierCurveTo(x + i * 30 + 42, 200, x + i * 30 - 42, 268, x + i * 30, 344); g.stroke(); } }
    if (m === 3) { g.lineWidth = 6; for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { const X = x - 78 + i * 52, Y = 170 + j * 62; g.beginPath(); g.moveTo(X, Y - 24); g.lineTo(X + 22, Y); g.lineTo(X, Y + 24); g.lineTo(X - 22, Y); g.closePath(); g.stroke(); if ((i + j) % 2) { g.beginPath(); g.arc(X, Y, 5, 0, 7); g.fill(); } } } }
  g.fillStyle = 'rgba(96,38,20,.82)'; g.fillRect(0, 402, 2048, 110); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${r() * .3})`; g.fillRect(r() * 2048, r() * 512, 2 + r() * 9, 1 + r() * 5); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
let hutParts;
export function hut(seed = 1) {
  if (!hutParts) {
    const wall = new Geo(), R = 2.25, H = 1.95, A = 112, rows = [], door = .30; const rr = (a, y) => R + .02 * Math.sin(a * 7 + y * 3) + .014 * Math.sin(a * 17 - y * 8) + .05 * (1 - y / H);
    for (const inn of [0, 1]) { const rs = []; for (let i = 0; i <= 20; i++) { const y = i / 20 * H - .25 * (i === 0 ? 1 : 0), row = []; for (let j = 0; j <= A; j++) { const a = door + (j / A) * (Math.PI * 2 - door * 2), r = rr(a, y) - inn * .24, s = inn ? -1 : 1; row.push(wall.v({ x: Math.cos(a) * r, y, z: Math.sin(a) * r }, { x: Math.cos(a) * s, y: 0, z: Math.sin(a) * s }, W, a / 6.283 * 2, Math.max(0, y) / H)); } rs.push(row); } for (let i = 0; i < 20; i++) for (let j = 0; j < A; j++) inn ? wall.quad(rs[i][j], rs[i][j + 1], rs[i + 1][j + 1], rs[i + 1][j]) : wall.quad(rs[i][j], rs[i + 1][j], rs[i + 1][j + 1], rs[i][j + 1]); rows.push(rs); }
    for (const j of [0, A]) for (let i = 0; i < 20; i++) { const [a, b, c, d] = [rows[0][i][j], rows[0][i + 1][j], rows[1][i + 1][j], rows[1][i][j]]; j ? wall.quad(a, b, c, d) : wall.quad(a, d, c, b); }
    wall.add(new THREE.BoxGeometry(.26, .42, 1.42), W, new THREE.Matrix4().makeTranslation(R - .13, H - .2, 0));
    const th = new Geo(), r = rng(8), cone = [[3.05, 1.62], [.05, 3.75]]; // layered straw
    th.lathe([[2.9, 1.66], [2.0, 2.33], [1.0, 3.03], [.03, 3.72]], () => [.35, .35, .35], 40); th.lathe([[2.95, 1.60], [2.2, 1.95], [.03, 3.5]], () => [.25, .25, .25], 40);
    for (let l = 0; l < 17; l++) { const t = l / 17, R0 = lerp(cone[0][0], cone[1][0], t), y0 = lerp(cone[0][1], cone[1][1], t), n = Math.ceil(R0 * 88); for (let k = 0; k < n; k++) { const a = (k + r()) / n * 6.283, L = .42 + r() * .26, w = .011 + r() * .014, da = (r() - .5) * .10, sl = V(-.82, .575, 0), o = V(R0 + .05 + r() * .05, y0 + .02 + r() * .05, 0), e = o.clone().addScaledVector(sl, L).add(V(.025, .045, 0)), rot = (v, q) => V(v.x * Math.cos(q), v.y, v.x * Math.sin(q)), s = V(-Math.sin(a) * w, 0, Math.cos(a) * w), N = V(Math.cos(a) * .575 + (r() - .5) * .5, .82, Math.sin(a) * .575 + (r() - .5) * .5).normalize(), c = .55 + r() * .75, C = [c, c * (.94 + r() * .08), c * .9], D = C.map(x => x * .5); const p = rot(o, a), q = rot(e, a + da); th.quad(th.v(p.clone().sub(s), N, C), th.v(p.clone().add(s), N, C), th.v(q.clone().add(s), N, D), th.v(q.clone().sub(s), N, D)); } }
    const eave = new Geo(); for (let k = 0; k < 10; k++) { const a = (k + .5) / 10 * 6.283; eave.tube([V(Math.cos(a) * 2.62, -.3, Math.sin(a) * 2.62), V(Math.cos(a) * 2.60, 1.86, Math.sin(a) * 2.60)], () => .045, white, 9); }
    hutParts = { wall: wall.build(true), thatch: th.build(), posts: eave.build(true), mat: surf({ a: [.30, .155, .085], b: [.46, .27, .165], scale: [7, 7, 7], bump: .02, map: uliTexture(), crack: .15 }) };
  }
  const G = new THREE.Group(); G.add(mk(hutParts.wall, hutParts.mat), mk(hutParts.thatch, MAT.thatch), mk(hutParts.posts, MAT.wood)); return G;
}
export function fence(pts) { const g = new Geo(), r = rng(61); for (let i = 0; i < pts.length - 1; i++) { const [a, b] = [pts[i], pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = L / .085 | 0; for (let k = 0; k < n; k++) { const t = k / n, x = lerp(a[0], b[0], t) + (r() - .5) * .04, z = lerp(a[1], b[1], t) + (r() - .5) * .04, y = heightAt(x, z), h = 1.15 + r() * .3; g.tube([V(x, y - .2, z), V(x + (r() - .5) * .06, y + h, z + (r() - .5) * .06)], t => .024 - .008 * t, () => W, 5); } } return mk(g.build(), MAT.wood); }

// ---- crops that grow by a uniform -----------------------------------------------------
function leafInto(g, o, dir, up, L, W0, t0, heart, col) {
  const s = V().crossVectors(dir, up).normalize(), n = V().crossVectors(s, dir).normalize(), N = 9, prev = []; const w = (t) => heart ? W0 * Math.pow(Math.sin(Math.PI * Math.pow(t * .93 + .07, .62)), .85) : W0 * (t < .12 ? .75 + t * 2 : Math.pow(1 - (t - .12) / .88, .8));
  for (let i = 0; i <= N; i++) { const t = i / N, c = o.clone().addScaledVector(dir, L * (t - (heart ? .14 : .22) * 0)).addScaledVector(n, -L * .28 * t * t), ww = w(t) * (i === N ? 0 : 1), row = []; for (const k of [-1, -.5, 0, .5, 1]) { const back = (heart ? .16 : .30) * Math.pow(1 - t, 3) * Math.abs(k) * L, p = c.clone().addScaledVector(s, ww * k).addScaledVector(n, Math.abs(k) * ww * .22).addScaledVector(dir, -back), v = 1 - .25 * (Math.abs(k) === .5 ? 1 : 0) + (k === 0 ? .35 : 0); row.push(g.v(p, n.clone().addScaledVector(s, -k * .35).normalize(), col.map(x => x * v), t0, 0)); g.o.push(o.x, o.y, o.z); } if (i) for (let k = 0; k < 4; k++) g.quad(prev[k], prev[k + 1], row[k + 1], row[k]); prev.splice(0, 5, ...row); }
}
function cropMesh(g) {
  const geo = g.build(); geo.setAttribute('aO', new THREE.Float32BufferAttribute(g.o, 3)); const uGrow = { value: 0 }; const m = foliage({ grow: false, vertexColors: true, sway: .012, roughness: .45, trans: .6 });
  const wrap = (mat) => { const f = mat.onBeforeCompile, k = mat.customProgramCacheKey(); mat.onBeforeCompile = (s) => { f(s); s.uniforms.uGrow = uGrow; s.vertexShader = 'uniform float uGrow; attribute vec3 aO;\n' + s.vertexShader.replace('vec2 ip=vec2(0.);', 'float gk=smoothstep(uv.x,uv.x+.16,uGrow*1.16); transformed=mix(aO,transformed,gk); vec2 ip=vec2(0.);'); if (!s.vertexShader.includes('attribute vec2 uv')) s.vertexShader = s.vertexShader; }; mat.customProgramCacheKey = () => 'crop' + (mat.isMeshDepthMaterial ? 'd' : ''); };
  wrap(m); wrap(m.userData.depth); const k = mk(geo, m); k.customDepthMaterial = m.userData.depth; k.userData.uGrow = uGrow; return k;
}
const tubeO = (g, pts, rad, col, seg, t0, t1) => { const b = g.p.length / 3; g.tube(pts, rad, () => col, seg, false); const n = pts.length; for (let i = b; i < g.p.length / 3; i++) { const k = Math.floor((i - b) / (seg + 1)), c = pts[k]; g.uv[i * 2] = lerp(t0, t1, k / (n - 1)); g.o.push(c.x, c.y, c.z); } };
export function yam(seed) {
  const r = rng(seed), G = new THREE.Group(), g = new Geo(); g.o = []; const H = 2.3 + r() * .4, ph = r() * 6, pts = []; for (let i = 0; i <= 70; i++) { const t = i / 70, a = ph + t * 21, q = .035 + .012 * Math.sin(t * 30); pts.push(V(Math.cos(a) * q, .28 + t * (H - .3), Math.sin(a) * q)); } tubeO(g, pts, t => .0085 * (1 - t * .6), [.12, .13, .04], 6, 0, .82);
  for (let i = 3; i < 70; i += 1.0) { const t = i / 70, a = r() * 6.283, p = pts[i | 0], d = V(Math.cos(a), .15 - r() * .35, Math.sin(a)).normalize(), pe = p.clone().addScaledVector(d, .06 + r() * .10).add(V(0, .035, 0)), L = (.115 + r() * .075) * (1 - t * .3), k = .8 + r() * .5; tubeO(g, [p, p.clone().lerp(pe, .5).add(V(0, .02, 0)), pe], () => .003, [.13, .15, .05], 4, t * .82, t * .82 + .05); leafInto(g, pe, d.clone().add(V(0, -.55 - r() * .4, 0)).normalize(), V(0, 1, 0), L, L * .50, t * .82 + .05, true, [.055 * k, .125 * k, .026]); }
  const crop = cropMesh(g); G.add(crop); const stake = new Geo().tube([V(0, -.1, 0), V(.02, 1.2, .01), V(0, H + .1, .02)], t => .02 - .006 * t, white, 8).build(true); const sm = mk(stake, MAT.wood); G.add(sm); G.userData = { grow: crop.userData.uGrow, stake: sm }; return G;
}
export function cocoyam(seed) {
  const r = rng(seed), g = new Geo(); g.o = []; for (let k = 0; k < 13; k++) { const a = k * 2.4 + r() * .4, el = lerp(1.4, .72, k / 13), L = lerp(1.05, .62, k / 13) * (.85 + r() * .3), d = V(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)), pts = []; for (let i = 0; i <= 8; i++) { const t = i / 8; pts.push(V(Math.cos(a) * .04, .16, Math.sin(a) * .04).addScaledVector(d, L * t).add(V(Math.cos(a) * .12 * t * t, -.07 * t * t, Math.sin(a) * .12 * t * t))); } const t0 = (12 - k) / 13 * .7, c = .85 + r() * .4; tubeO(g, pts, t => .017 * (1 - t * .55), [.10, .14, .05], 7, t0, t0 + .1); leafInto(g, pts[8], V(Math.cos(a), -.55, Math.sin(a)).normalize(), V(0, 1, 0), .40 + r() * .12, .19 + r() * .05, t0 + .12, false, [.052 * c, .118 * c, .030]); } const m = cropMesh(g), G = new THREE.Group(); G.add(m); G.userData = { grow: m.userData.uGrow }; return G;
}
export function heap(R = .5, H = .42, seed = 1) { const g = new Geo(); g.lathe([[R * 1.15, -.10], [R, .02], [R * .84, H * .42], [R * .55, H * .80], [R * .25, H * .97], [.001, H]], white, 40, undefined, (q, y) => .03 * Math.sin(q * 5 + seed) + .02 * Math.sin(q * 13 + y * 17 + seed * 3)); return mk(g.build(true), MAT.soil); }
export function longMound(L = 1.7, W0 = .62, H = .36) { const g = new THREE.SphereGeometry(1, 64, 28), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), n = 1 + .05 * Math.sin(x * 9 + z * 7) + .03 * Math.sin(x * 23 - z * 19); P.setXYZ(i, x * L / 2 * n * 1.1, Math.max(y, -.2) * H * n, z * W0 * n * .72); } g.computeVertexNormals(); return mk(g, MAT.soil); }
export function rope(H) { const g = new Geo(), p = []; for (let i = 0; i <= 260; i++) p.push(V(Math.sin(i * .11) * .02, (i / 260) ** 2.2 * H, Math.cos(i * .13) * .02)); g.tube(p, (t, a) => .028 * (1 + .22 * Math.sin(a * 2 + t * 900)), white, 10); return mk(g.build(), MAT.hide); }
