import * as THREE from 'three';
import { U, NOISE, FIELD, FIELD_U, HEARTHS, patch, pick, rng, heightAt, riverX, PLACE, V, smooth, lerp } from './shared.js';
import { Geo } from './geo.js';

const up = V(0, 1, 0);

// ---- leaf cluster texture -------------------------------------------------
function leafTexture(kind) {
  const S = 512, r = rng(kind === 'fine' ? 5 : 9), mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d', { willReadFrequently: true }); };
  const col = mk(), al = mk(); col.fillStyle = '#384e19'; col.fillRect(0, 0, S, S); al.fillStyle = '#000'; al.fillRect(0, 0, S, S);
  const leaf = (x, y, a, L, W) => {
    const young = r() < .11, aged = !young && r() < .08;
    const hue = (young ? 76 : aged ? 68 : 86) + r() * (young ? 12 : 28);
    const li = (young ? 24 : aged ? 18 : 16) + r() * 14;
    const sa = (young ? 48 : aged ? 32 : 40) + r() * 24;
    const path = (g) => {
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(W * 1.04, L * .22, W * .94, L * .64, 0, L);
      g.bezierCurveTo(-W * .94, L * .64, -W * 1.04, L * .22, 0, 0);
    };
    for (const [g, isA] of [[col, 0], [al, 1]]) {
      g.save(); g.translate(x, y); g.rotate(a); path(g);
      if (isA) { g.fillStyle = '#fff'; g.fill(); } else {
        // Soft ambient occlusion shadow beneath overlapping leaves
        g.save(); g.shadowColor = 'rgba(8,16,4,.40)'; g.shadowBlur = 4; g.shadowOffsetY = 1.5;
        const lg = g.createLinearGradient(0, 0, 0, L);
        lg.addColorStop(0, `hsl(${hue + 6} ${sa * .94}% ${li * .72}%)`);
        lg.addColorStop(.45, `hsl(${hue} ${sa}% ${li}%)`);
        lg.addColorStop(1, `hsl(${hue - 8} ${Math.min(72, sa * 1.08)}% ${li * 1.15}%)`);
        g.fillStyle = lg; g.fill(); g.restore();

        // Clip inside blade for folded lamina shade, waxy cuticle sheen & curved pinnate veins
        g.clip();
        const q = g.createLinearGradient(-W, 0, W, 0);
        q.addColorStop(0, 'rgba(6,16,3,.30)');
        q.addColorStop(.47, 'rgba(10,22,5,.10)');
        q.addColorStop(.51, 'rgba(210,234,152,.13)');
        q.addColorStop(.68, 'rgba(228,244,186,.08)');
        q.addColorStop(1, 'rgba(12,24,6,.12)');
        g.fillStyle = q; g.fillRect(-W * 1.2, 0, W * 2.4, L * 1.05);

        // Subtle organic chlorophyll mottling
        for (let m = 0; m < 2; m++) {
          const mx = (r() - .5) * W * .9, my = (.2 + r() * .6) * L, mr = W * (.45 + r() * .45);
          const mg = g.createRadialGradient(mx, my, 0, mx, my, mr);
          mg.addColorStop(0, r() < .5 ? 'rgba(220,236,140,.09)' : 'rgba(10,24,6,.12)');
          mg.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = mg; g.fillRect(-W * 1.2, 0, W * 2.4, L * 1.05);
        }

        // Midrib shadow trough + bright sunlit central vein
        g.strokeStyle = 'rgba(12,24,5,.36)'; g.lineWidth = 2.0; g.beginPath(); g.moveTo(-.7, 0); g.lineTo(-.4, L * .94); g.stroke();
        g.strokeStyle = `hsl(${hue - 14} 46% ${Math.min(76, li * 1.85)}% / .82)`; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, L * .95); g.stroke();

        // Curved lateral veins with subtle shade relief
        for (let k = 1; k < 8; k++) {
          const t = k / 8.4 * L, sp = Math.sin(Math.PI * (k / 8.4));
          for (const s of [-1, 1]) {
            g.strokeStyle = 'rgba(10,20,5,.22)'; g.lineWidth = .9; g.beginPath();
            g.moveTo(0, t + .7); g.quadraticCurveTo(s * W * .42 * sp, t + L * .045, s * W * .82 * sp, t + L * .125); g.stroke();
            g.strokeStyle = `hsl(${hue - 12} 44% ${Math.min(74, li * 1.65)}% / .48)`; g.lineWidth = .65; g.beginPath();
            g.moveTo(0, t); g.quadraticCurveTo(s * W * .42 * sp, t + L * .04, s * W * .82 * sp, t + L * .12); g.stroke();
          }
        }
        // Fine leaf edge definition
        path(g); g.strokeStyle = `hsl(${hue - 6} ${sa}% ${li * 1.3}% / .22)`; g.lineWidth = .8; g.stroke();
      }
      g.restore();
    }
  };
  const fine = kind === 'fine';
  for (let k = 0; k < (fine ? 9 : 5); k++) { // twigs radiating from the centre, leaves in pairs
    const a = k / (fine ? 9 : 5) * 6.283 + r() * .6, len = S * (.36 + r() * .1); const dx = -Math.sin(a), dy = Math.cos(a);
    const bend = (r() - .5) * 14, mx = S / 2 + dx * len * .5 - dy * bend, my = S / 2 + dy * len * .5 + dx * bend;
    const ex = S / 2 + dx * len, ey = S / 2 + dy * len;
    for (const g of [col, al]) {
      g.strokeStyle = g === al ? '#fff' : '#3a2b15'; g.lineWidth = 3.2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(S / 2, S / 2); g.quadraticCurveTo(mx, my, ex, ey); g.stroke();
      if (g !== al) { g.strokeStyle = '#5c4627'; g.lineWidth = 1.1; g.beginPath(); g.moveTo(S / 2 + 1, S / 2); g.quadraticCurveTo(mx + 1, my, ex, ey); g.stroke(); }
    }
    const ptAt = (t) => { const u = 1 - t; return [u * u * S / 2 + 2 * u * t * mx + t * t * ex, u * u * S / 2 + 2 * u * t * my + t * t * ey]; };
    const n = fine ? 7 : 5;
    for (let j = 1; j <= n; j++) for (const s of [-1, 1]) { const [px, py] = ptAt(j / n); leaf(px, py, a + s * (.95 - .4 * j / n) + (r() - .5) * .4, S * (fine ? .105 : .19) * (.8 + r() * .4), S * (fine ? .025 : .05)); }
    leaf(ex, ey, a, S * (fine ? .1 : .15), S * (fine ? .024 : .042));
  }
  const c = col.getImageData(0, 0, S, S), a = al.getImageData(0, 0, S, S).data; for (let i = 0; i < a.length; i += 4) c.data[i + 3] = a[i];
  const t = new THREE.DataTexture(new Uint8Array(c.data.buffer), S, S); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}

// ---- shared foliage material: grows with the land, sways, glows when backlit
let keyN = 0;
export function foliage({ far = false, afloat = false, grow = true, sway = .02, trans = .5, wet = false, tint = .3, witherTo = [.26, .18, .07], ...o }) {
  const body = /* glsl */`
    vec2 ip=vec2(0.); vec3 iw=vec3(0.);
    #ifdef USE_INSTANCING
      iw=instanceMatrix[3].xyz; ip=iw.xz;
    #else
      iw=modelMatrix[3].xyz; ip=iw.xz;
    #endif
    float gs=${grow ? 'smoothstep(0.,1.,greenAt(ip)*1.05)' : '1.'}${wet ? '*(1.-smoothstep(.1,.8,dryAt(ip)))' : ''}${far ? '*smoothstep(farK(ip)*.75,farK(ip)*.75+.25,uLand+(farK(ip)<.01?1.:0.))' : ''};
    transformed*=gs*(.35+.65*gs);${afloat ? 'transformed.y+=waterY(ip);' : ''}
    float sw=max(position.y,0.)*uWind; float ph=dot(ip,vec2(.13,.17));
    transformed.x+=sw*${sway.toFixed(4)}*(sin(uTime*1.1+ph)+.5*sin(uTime*2.7+ph*3.+position.x*.8)+.7);
    transformed.z+=sw*${sway.toFixed(4)}*(.7*sin(uTime*.9+ph*1.3)+.35*sin(uTime*3.3+position.z*.9));`;
  const opts = { roughness: .74, side: THREE.DoubleSide, vertexColors: false, ...o };
  const m = new THREE.MeshStandardMaterial(opts);
  const vHeadD = `${FIELD} uniform float uWind,uWither;`;
  const vHead = `varying float vTint; varying float vWi;${far ? '' : ` varying vec4 vFL; uniform vec4 uFire[${HEARTHS + 2}];`} ${vHeadD} float hh(vec2 p){ return fract(sin(dot(p,vec2(12.98,78.23)))*43758.5); }`;
  const uniD = { ...FIELD_U(), ...pick('uWind', 'uWither') };
  const uni = { ...uniD, ...pick('uLightDir', 'uLightCol', 'uRain', ...(far ? [] : ['uFire'])) };
  const fireVert = far ? '' : /* glsl */`
    vFL=vec4(0.);
    if(gs>.01){
      vec3 wpos=vec3(0.);
      #ifdef USE_INSTANCING
        wpos=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
      #else
        wpos=(modelMatrix*vec4(transformed,1.)).xyz;
      #endif
      float fLum=0., bA=0.; vec3 bD=vec3(0.,1.,0.);
      for(int i=0;i<${HEARTHS + 2};i++){
        vec4 fi=uFire[i];
        if(fi.w>0.){
          vec3 dl=fi.xyz-wpos;
          float att=fi.w/(2.4+dot(dl,dl)*1.05);
          fLum+=att;
          if(att>bA){ bA=att; bD=dl; }
        }
      }
      if(fLum>.006) vFL=vec4((viewMatrix*vec4(normalize(bD),0.)).xyz,fLum);
    }
`;
  const fireFrag = far ? '' : /* glsl */`
    if(vFL.w>.006){
      vec3 flv=normalize(vFL.xyz+vec3(0.,1e-5,0.));
      float fd=max(dot(geometryNormal,flv),0.)*.55+.22;
      float fb=pow(max(dot(-geometryViewDir,flv),0.),3.2)*${trans.toFixed(2)}*.52;
      reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.38,.50,.12)*vFL.w*(fd+fb)*.58;
      reflectedLight.directSpecular+=vec3(1.,.50,.18)*vFL.w*(fres*.045+pow(max(dot(geometryNormal,normalize(flv+geometryViewDir)),0.),24.)*.025)*fresh;
    }`;
  const leafLight = trans > 0 ? /* glsl */`
    vec3 Lv=normalize((viewMatrix*vec4(uLightDir,0.)).xyz);
    float ndv=max(dot(geometryNormal,geometryViewDir),0.);
    float fres=pow(1.-ndv,3.6);
    float leaf=smoothstep(-.005,.03,diffuseColor.g-diffuseColor.r*.85);
    float fresh=leaf*(1.-vWi*.78);
    float bl=pow(max(dot(-geometryViewDir,Lv),0.),4.4)*.85+smoothstep(-.25,.85,dot(-geometryNormal,Lv))*.22;
    vec3 sssTint=mix(vec3(1.18,1.25,.32),vec3(1.25,.86,.30),vWi);
    reflectedLight.directDiffuse+=diffuseColor.rgb*sssTint*uLightCol*bl*${trans.toFixed(2)}*.30;
    vec3 hv=normalize(Lv+geometryViewDir);
    float cuti=pow(max(dot(geometryNormal,hv),0.),30.)*smoothstep(-.05,.38,dot(geometryNormal,Lv));
    float wetB=1.+uRain*1.15;
    reflectedLight.directSpecular=reflectedLight.directSpecular*mix(.16,.28,fresh)+uLightCol*(cuti*.016+fres*.0035*max(dot(geometryNormal,Lv)+.25,0.))*fresh*wetB;
    reflectedLight.indirectSpecular*=mix(.36,.52,fresh*(.45+.55*uRain));
    ${fireFrag}` : /* glsl */`
    float ndv=max(dot(geometryNormal,geometryViewDir),0.);
    float fres=pow(1.-ndv,3.6); float fresh=0.;
    reflectedLight.directSpecular*=.22; reflectedLight.indirectSpecular*=.45;
    ${fireFrag}`;
  patch(m, {
    key: 'fol' + keyN++, uniforms: uni, vHead,
    v: { begin_vertex: `@ ${body} ${fireVert} vTint=hh(ip); vWi=uWither;` },
    fHead: `varying float vTint; varying float vWi;${far ? '' : ' varying vec4 vFL;'} uniform vec3 uLightDir,uLightCol; uniform float uRain;`,
    f: {
      color_fragment: `@ diffuseColor.rgb*=mix(1.-${tint.toFixed(2)},1.+${tint.toFixed(2)},vTint); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(${witherTo.map(x => x.toFixed(3))})*(.5+dot(diffuseColor.rgb,vec3(2.))),vWi*(.45+.5*vTint)*${grow ? '1.' : '.6'});`,
      lights_fragment_end: `@ { ${leafLight} }`,
    },
  });
  const d = new THREE.MeshDepthMaterial({ map: o.map || null, alphaTest: o.alphaTest || 0, side: THREE.DoubleSide });
  patch(d, { key: 'fold' + keyN++, uniforms: uniD, vHead: vHeadD, v: { begin_vertex: `@ ${body}` } });
  m.userData.depth = d;
  return m;
}

export function instanced(geo, mat, items, { cast = true, receive = true, layer = 0 } = {}) {
  const m = new THREE.InstancedMesh(geo, mat, items.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = V(), e = new THREE.Euler();
  items.forEach((t, i) => { q.setFromEuler(e.set(t.rx || 0, t.r || 0, t.rz || 0, 'YXZ')); s.set(t.s * (t.w || 1), t.s, t.s * (t.w || 1)); m.setMatrixAt(i, M.compose(V(t.x, t.y, t.z), q, s)); });
  m.castShadow = cast; m.receiveShadow = receive; if (mat.userData.depth) m.customDepthMaterial = mat.userData.depth; m.layers.set(layer); m.computeBoundingSphere(); m.boundingSphere.radius += 6;
  return m;
}
// Splits instances into map sectors so off-screen ones are culled.
export function sectors(geo, mat, items, opts, cell = 90) {
  const g = new THREE.Group(), by = new Map();
  for (const t of items) { const k = Math.floor(t.x / cell) + ',' + Math.floor(t.z / cell); (by.get(k) || by.set(k, []).get(k)).push(t); }
  for (const list of by.values()) g.add(instanced(geo, mat, list, opts));
  return g;
}

// ---- grass ----------------------------------------------------------------
function grass(count, size, inner, height, width, segs) {
  const g = new THREE.InstancedBufferGeometry(), p = [], idx = [];
  for (let k = 0; k <= segs; k++) { const t = k / segs; if (k === segs) p.push(0, 1, 0); else p.push(-1, t, 0, 1, t, 0); }
  for (let k = 0; k < segs; k++) { const a = k * 2; if (k === segs - 1) idx.push(a, a + 1, a + 2); else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(p.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
  const r = rng(count), off = new Float32Array(count * 4); for (let i = 0; i < off.length; i++) off[i] = r();
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 4)); g.instanceCount = count;
  const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .52 });
  const uCam = { value: V() };
  const nearFire = inner === 0;
  const gFireV = nearFire ? /* glsl */`
        vFL=vec4(0.);
        if(k>.02){
          float fLum=0., bA=0.; vec3 bD=vec3(0.,1.,0.);
          for(int i=0;i<${HEARTHS + 2};i++){ vec4 fi=uFire[i]; if(fi.w>0.){ vec3 dl=fi.xyz-gp; float att=fi.w/(2.0+dot(dl,dl)*1.05); fLum+=att; if(att>bA){ bA=att; bD=dl; } } }
          if(fLum>.006) vFL=vec4((viewMatrix*vec4(normalize(bD),0.)).xyz,fLum);
        }` : '';
  const gFireF = nearFire ? /* glsl */`
        if(vFL.w>.006){
          vec3 flv=normalize(vFL.xyz+vec3(0.,1e-5,0.));
          float fb=pow(max(dot(-geometryViewDir,flv),0.),3.2)*.65+.35;
          reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(1.42,.52,.12)*vFL.w*fb*(.35+.65*vT)*.62;
          reflectedLight.directSpecular+=vec3(1.,.52,.18)*vFL.w*(fres*.045+pow(max(dot(geometryNormal,normalize(flv+geometryViewDir)),0.),24.)*.025)*vT*fresh;
        }` : '';
  patch(m, {
    key: 'grass' + size, uniforms: { ...FIELD_U(), ...pick('uWind', 'uWither', 'uLightDir', 'uLightCol', 'uRain', ...(nearFire ? ['uFire'] : [])), uCam },
    vHead: `attribute vec4 aOff; varying vec3 vG;${nearFire ? ` varying vec4 vFL; uniform vec4 uFire[${HEARTHS + 2}];` : ''} varying float vT,vDew; uniform float uWind,uWither; uniform vec3 uCam; ${NOISE} ${FIELD}`,
    v: {
      beginnormal_vertex: /* glsl */`
        vec2 q=uCam.xz+(fract(aOff.xy-uCam.xz/${size.toFixed(1)})-.5)*${size.toFixed(1)};
        float hs=hash12(floor(q*3.1)+aOff.zw), a=aOff.z*6.283; float y0=hAt(q), gr=greenAt(q), wy=waterY(q);
        float clump=vnoise(q*.5)*.5+.5, tall=vnoise(q*.055+4.)*.5+.5; float D=distance(q,uCam.xz);
        float k=smoothstep(.12,.9,gr*1.35-aOff.w*.35)*smoothstep(.03,.22,y0-wy+aOff.w*.04)*smoothstep(${(size * .5).toFixed(1)},${(size * .40).toFixed(1)},D)*smoothstep(${(inner - 4).toFixed(1)},${(inner + 3).toFixed(1)},D+aOff.w*3.);
        for(int i=0;i<${HEARTH_CLEAR};i++) k*=smoothstep(uClear[i].z,uClear[i].z+2.2,distance(q,uClear[i].xy)+aOff.w*1.4-.7);
        float H=${height.toFixed(3)}*(.45+.85*clump*clump+.8*tall*tall)*(.6+.8*aOff.w)*k*(1.-.35*uWither); float t=position.y;
        vec2 f=vec2(cos(a),sin(a)), sd=vec2(-f.y,f.x);
        float wind=uWind*(.35+.65*(vnoise(q*.11-uTime*vec2(.55,.3))*.5+.5))+.05*sin(uTime*2.6+aOff.z*40.);
        vec2 bend=f*(.25+.55*aOff.w+.5*uWither)+vec2(.8,.45)*wind*1.1; float W=${width.toFixed(4)}*(.7+.6*aOff.z)*(1.-t*.55)*(1.+D*${(.018).toFixed(3)})*step(.02,k);
        vec3 gp=vec3(q.x,y0-.02,q.y)+vec3(sd.x,0.,sd.y)*position.x*W+vec3(bend.x*t*t*H*.75,H*(t-.22*t*t*length(bend)),bend.y*t*t*H*.75);
        vec3 objectNormal=normalize(vec3(f.x*.35+sd.x*position.x*.5-bend.x*t*.5,1.1,f.y*.35+sd.y*position.x*.5-bend.y*t*.5));
        ${gFireV}
        vT=t; vDew=smoothstep(.64,.98,hs)*smoothstep(.45,.95,t);
        vec3 g1=mix(vec3(.028,.068,.011),vec3(.088,.148,.022),aOff.w*.68+tall*.42);
        g1=mix(g1,vec3(.022,.076,.020),clump*(1.-aOff.w)*.32);
        g1=mix(g1,vec3(.25,.20,.072),step(.88,aOff.z*.6+aOff.w*.4)*.78);
        vG=mix(g1,mix(vec3(.32,.235,.10),vec3(.21,.13,.05),aOff.z),uWither*.92)*(.32+.88*t);`,
      begin_vertex: 'vec3 transformed=gp;',
    },
    fHead: `varying vec3 vG;${nearFire ? ' varying vec4 vFL;' : ''} varying float vT,vDew; uniform vec3 uLightDir,uLightCol; uniform float uWither,uRain;`,
    f: {
      color_fragment: 'diffuseColor.rgb=vG;',
      normal_fragment_begin: 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;',
      lights_fragment_end: /* glsl */`@ {
        vec3 Lv=normalize((viewMatrix*vec4(uLightDir,0.)).xyz);
        float ndv=max(dot(geometryNormal,geometryViewDir),0.);
        float fres=pow(1.-ndv,3.4);
        float fresh=1.-uWither*.82;
        float bl=pow(max(dot(-geometryViewDir,Lv),0.),4.5)*.92+smoothstep(-.25,.85,dot(-geometryNormal,Lv))*.20;
        vec3 sssTint=mix(vec3(1.20,1.24,.32),vec3(1.24,.85,.30),uWither);
        reflectedLight.directDiffuse+=diffuseColor.rgb*sssTint*uLightCol*bl*vT*.32;
        vec3 hv=normalize(Lv+geometryViewDir);
        float cuti=pow(max(dot(geometryNormal,hv),0.),34.)*smoothstep(-.05,.35,dot(geometryNormal,Lv));
        float dew=(.38+.62*uRain+vDew*.55)*fresh*vT;
        reflectedLight.directSpecular=reflectedLight.directSpecular*.36+uLightCol*(cuti*.022+fres*.0045)*dew;
        reflectedLight.indirectSpecular*=vT*(.40+.28*uRain*fresh);
        ${gFireF}
      }`,
    },
  });
  // Clearings, so grass never pokes through the forge, paths or houses.
  const old = m.onBeforeCompile; m.onBeforeCompile = (s) => { s.uniforms.uClear = uClear; old(s); s.vertexShader = `uniform vec3 uClear[${HEARTH_CLEAR}];\n` + s.vertexShader; };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.layers.set(1); mesh.userData.uCam = uCam; mesh.userData.full = count;
  return mesh;
}
const HEARTH_CLEAR = 8;
export const uClear = { value: Array.from({ length: HEARTH_CLEAR }, () => V(0, 0, -9)) };

// ---- palms ------------------------------------------------------------------
function palm(r, { h = 9, fronds = 26, pairs = 40, len = 4, raffia = false, low = false }) {
  const g = new Geo(), lean = V((r() - .5) * .9, 0, (r() - .5) * .9), path = [], n = low ? 6 : 26;
  for (let k = 0; k <= n; k++) { const t = k / n; path.push(V(lean.x * t * t, h * t - .4, lean.z * t * t)); }
  g.tube(path, (t, a) => { const ring = low ? 0 : .035 * ((t * n * 1.0 + a / 6.283) % 1); return lerp(raffia ? .26 : .23, .165, t) * (1 + .8 * Math.exp(-t * 14)) + ring + (t > .82 ? .05 : 0); }, (t, a) => { const v = .8 + .4 * Math.sin(a * 7 + t * 90) * .5; return [.115 * v, .085 * v, .055 * v]; }, low ? 5 : 12, false);
  const top = path[n];
  for (let f = 0; f < fronds; f++) {
    const u = f / fronds, az = f * 2.39996 + r() * .3, el = lerp(raffia ? 1.42 : 1.36, raffia ? .55 : -.75, Math.pow(u, .85)), L = len * (.75 + .35 * Math.sin(Math.PI * Math.min(1, u + .25))) * (.92 + r() * .16), dead = !raffia && u > .9;
    const dir = V(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)), side = V(-Math.sin(az), 0, Math.cos(az)), pts = [], ns = low ? 5 : 12, droop = raffia ? .38 : .52 + r() * .15;
    for (let k = 0; k <= ns; k++) { const t = k / ns; pts.push(top.clone().addScaledVector(dir, L * t).add(V(0, -L * droop * t * t * (el > 0 ? 1 : .6), 0))); }
    const base = dead ? [.20, .13, .065] : [.085 + r() * .03, .125 + r() * .035, .032];
    g.tube(pts, t => lerp(low ? .05 : .035, .006, t), () => dead ? [.2, .14, .08] : [.17, .17, .06], 3, false);
    for (let p = 2; p < pairs; p++) {
      const t = Math.pow(p / pairs, .9), kf = t * ns, k0 = Math.min(ns - 1, kf | 0), c = pts[k0].clone().lerp(pts[k0 + 1], kf - k0), tan = pts[k0 + 1].clone().sub(pts[k0]).normalize();
      const nrm = V().crossVectors(side, tan).normalize(); if (nrm.y < 0) nrm.negate();
      for (const s of [-1, 1]) {
        const ll = L * .21 * Math.pow(Math.sin(Math.PI * lerp(.16, .97, t)), .6) * (.85 + r() * .3), w = (low ? .055 : .021) * (.7 + .5 * Math.sin(Math.PI * t));
        const lift = (((p + (s > 0 ? 1 : 0)) % 3) - 1) * .32 + .12, d = side.clone().multiplyScalar(s).addScaledVector(tan, .75).addScaledVector(nrm, lift).normalize();
        const wv = tan.clone().multiplyScalar(w), mid = c.clone().addScaledVector(d, ll * .5).add(V(0, -ll * .06, 0)), tip = c.clone().addScaledVector(d, ll).add(V(0, -ll * (.34 + r() * .25), 0));
        const nn = nrm.clone().addScaledVector(d, -.15).normalize(), v = .75 + r() * .5, cc = base.map(x => x * v), ct = cc.map((x, i) => x * (i === 2 ? .9 : 1.35));
        const a = g.v(c.clone().sub(wv), nn, cc), b = g.v(c.clone().add(wv), nn, cc);
        if (low) { const e = g.v(tip, nn, ct); g.i.push(a, b, e); } else { const m1 = g.v(mid.clone().sub(wv), nn, cc), m2 = g.v(mid.clone().add(wv), nn, cc), e = g.v(tip, nn.clone().addScaledVector(up, .2).normalize(), ct); g.quad(a, b, m2, m1); g.i.push(m1, m2, e); }
      }
    }
  }
  if (!raffia && !low) for (let k = 0; k < 5; k++) { // bunches of red palm fruit
    const a = k * 1.4 + r(), c = top.clone().add(V(Math.cos(a) * .3, -.22, Math.sin(a) * .3));
    for (let j = 0; j < 26; j++) { const q = V(r() - .5, r() - .7, r() - .5).normalize().multiplyScalar(.17); g.add(new THREE.IcosahedronGeometry(.045, 0), r() < .5 ? [.32, .05, .015] : [.10, .02, .012], new THREE.Matrix4().makeTranslation(c.x + q.x, c.y + q.y, c.z + q.z)); }
  }
  return g.build();
}

// ---- broadleaf trees --------------------------------------------------------
function tree(r, { h = 13, spread = .8, buttress = .5, cards = 1500, size = 1.5, depth = 4 }) {
  const wood = new Geo(), tips = [];
  const branch = (o, d, len, rad, lvl) => {
    const n = lvl === 0 ? 14 : 6, pts = [o.clone()], dir = d.clone(), p = o.clone();
    for (let k = 1; k <= n; k++) { dir.add(V((r() - .5) * .22, lvl ? .035 : .05, (r() - .5) * .22)).normalize(); p.addScaledVector(dir, len / n); pts.push(p.clone()); if (lvl >= depth - 1) tips.push(p.clone()); }
    wood.tube(pts, (t, a) => { let q = lerp(rad, rad * .58, t); if (!lvl) q *= 1 + buttress * Math.exp(-t * 13) * (1.2 + 1.9 * Math.pow(Math.max(0, Math.cos(a * 2.5 + .6)), 3)); return q * (1 + .05 * Math.sin(a * 9 + t * 21)); }, (t, a) => { const v = .8 + .3 * Math.sin(a * 5 + t * 40) * Math.sin(a * 13); return [.135 * v, .108 * v, .082 * v]; }, lvl === 0 ? 20 : lvl === 1 ? 9 : 5, false);
    if (lvl >= depth) return;
    const kids = lvl === 0 ? 6 : 3; const spin = r() * 6.28;
    for (let k = 0; k < kids; k++) {
      const a = spin + k / kids * 6.283 + (r() - .5) * .6, T = dir, s = V(Math.cos(a), 0, Math.sin(a)); s.addScaledVector(T, -s.dot(T)).normalize();
      const from = lvl === 0 ? pts[n - (k % 4)] : pts[n - (k % 2)];
      branch(from, T.clone().multiplyScalar(lvl ? .75 : .55).addScaledVector(s, spread * (.8 + r() * .5)).normalize(), len * (lvl ? .72 : .42) * (.8 + r() * .4), rad * (lvl ? .52 : .42), lvl + 1);
    }
  };
  branch(V(0, -.5, 0), V((r() - .5) * .12, 1, (r() - .5) * .12).normalize(), h * .55, h * .031, 0);
  const c = tips.reduce((a, b) => a.add(b), V()).divideScalar(tips.length), leaf = new Geo();
  let ry = 0, rx = 0; tips.forEach(t => { ry = Math.max(ry, Math.abs(t.y - c.y)); rx = Math.max(rx, Math.hypot(t.x - c.x, t.z - c.z)); });
  for (let k = 0; k < cards; k++) {
    const t = tips[(r() * tips.length) | 0], o = t.clone().add(V((r() - .5), (r() - .5) * .8, (r() - .5)).multiplyScalar(size * 1.05)), s = size * (.45 + r() * .4);
    const out = V((o.x - c.x) / rx, (o.y - c.y) / ry + .35, (o.z - c.z) / rx), q = out.length(); out.normalize(); const sh = .32 + .85 * smooth(.25, 1.1, q);
    const X = V(r() - .5, (r() - .5) * .5, r() - .5).normalize(), Y = V().crossVectors(X, V(r() - .5, r() - .5, r() - .5)).normalize(), col = [sh, sh, sh];
    const v = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => leaf.v(o.clone().addScaledVector(X, a * s).addScaledVector(Y, b * s), out.clone().addScaledVector(X, a * .25).addScaledVector(Y, b * .25).normalize(), col, a * .5 + .5, b * .5 + .5)); leaf.quad(...v);
  }
  return [wood.build(true), leaf.build()];
}

const grown = () => U.uHearth.value[0].w > 60;
export const dist2 = (a, x, z) => Math.hypot(a.x - x, a.z - z);
export function buildFlora() {
  const G = new THREE.Group(), r = rng(1234);
  const broad = leafTexture('broad'), fine = leafTexture('fine');
  const clear = [[PLACE.mound, 9], [PLACE.forge, 12], [PLACE.ofo, 8], [PLACE.graves, 9], [PLACE.field, 17], [PLACE.village, 27], ...PLACE.hearths.map(p => [p, 9])];
  const free = (x, z, pad = 0) => clear.every(([p, q]) => dist2(p, x, z) > q + pad) && Math.abs(x - riverX(z)) > 27;
  const scatter = (n, r0, r1, ok, make, pw = .6) => { const a = []; for (let k = 0, t = 0; k < n && t < n * 40; t++) { const d = lerp(r0, r1, Math.pow(r(), pw)), q = r() * 6.283, x = Math.cos(q) * d, z = Math.sin(q) * d, y = heightAt(x, z); if (ok(x, z, y)) { a.push({ x, z, y: y - .05, r: r() * 6.283, ...make(x, z, y) }); k++; } } return a; };
  const patchy = (x, z) => Math.sin(x * .043 + 1) * Math.cos(z * .051 - 2) + .5 * Math.sin(x * .11 + z * .09) > (r() - .6) * 1.4;

  const g1 = grass(300000, 52, 0, .46, .0068, 4), g2 = grass(230000, 210, 21, .55, .021, 2); G.add(g1, g2);

  // Reeds stand in the first shallows; lilies float on them.
  const reed = new Geo();
  for (let k = 0; k < 24; k++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * .42, h = .9 + r() * 1.3, bx = (r() - .5) * .8, bz = (r() - .5) * .8, w = .011 + r() * .008, sd = V(Math.cos(a), 0, Math.sin(a)); let p0, p1; const c0 = r();
    for (let s = 0; s <= 5; s++) { const t = s / 5, c = V(Math.cos(a * 3) * d + bx * t * t * h * .5, h * t * (1 - .1 * t) - .5, Math.sin(a * 3) * d + bz * t * t * h * .5), ww = w * (1 - t * .85), col = c0 < .25 ? [.22 * (.5 + t), .17 * (.5 + t), .08] : [.05 + .07 * t, .085 + .08 * t, .022]; const n = V(-sd.z, .5, sd.x).normalize(); const A = reed.v(c.clone().addScaledVector(sd, -ww), n, col), B = reed.v(c.clone().addScaledVector(sd, ww), n, col); if (s) reed.quad(p0, p1, B, A); p0 = A; p1 = B; }
    if (r() < .3) { const c = V(Math.cos(a * 3) * d + bx * h * .5, h * .9 - .5, Math.sin(a * 3) * d + bz * h * .5); reed.tube([c.clone().add(V(0, -.14, 0)), c, c.clone().add(V(0, .12, 0))], t => .016 * Math.sin(Math.PI * (t * .7 + .15)), () => [.13, .07, .03], 5); }
  }
  const reeds = scatter(1500, 7, 210, (x, z, y) => y < .02 && y > -.75 && patchy(x, z) && clear.every(([p, q]) => dist2(p, x, z) > Math.min(q, 6)), () => ({ s: .75 + r() * .75 }), .62);
  G.add(sectors(reed.build(), foliage({ grow: false, wet: true, sway: .05, vertexColors: true, trans: .6 }), reeds, { cast: true }));

  const pad = new Geo();
  for (let k = 0; k < 9; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * .9, R = .10 + r() * .15, cx = Math.cos(a) * d, cz = Math.sin(a) * d, rot = r() * 6.28, col = [.045 + r() * .04, .085 + r() * .05, .022], y = .006 + k * .0022, c = pad.v({ x: cx, y, z: cz }, up, col); let p = -1; for (let j = 0; j <= 18; j++) { const q = rot + .22 + j / 18 * (6.283 - .44), e = R * (1 + .04 * Math.sin(q * 5)), v = pad.v({ x: cx + Math.cos(q) * e, y: y + .006 * (1 + Math.sin(q * 3)), z: cz + Math.sin(q) * e }, { x: Math.cos(q) * .12, y: 1, z: Math.sin(q) * .12 }, col.map(x => x * 1.25)); if (p >= 0) pad.i.push(c, v, p); p = v; } }
  const petals = (cx, cz) => { for (let l = 0; l < 3; l++) for (let j = 0; j < 9; j++) { const a = j / 9 * 6.283 + l * .3, e = .35 + l * .45, R = .1 - l * .018, d = V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), s = V(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(.017), o = V(cx, .03, cz), m = o.clone().addScaledVector(d, R * .55), n = V(-d.x * .5, 1, -d.z * .5).normalize(), q = [.75, .55, .68]; const A = pad.v(o, n, q), B = pad.v(m.clone().add(s), n, q), C = pad.v(o.clone().addScaledVector(d, R), n, [.8, .72, .78]), D = pad.v(m.clone().sub(s), n, q); pad.quad(A, B, C, D); } };
  petals(.2, .1); petals(-.5, .45);
  const lilies = scatter(700, 9, 170, (x, z, y) => y < -.22 && y > -1.6 && patchy(z, x) && dist2(PLACE.forge, x, z) > 8, () => ({ y: .0, s: .7 + r() * .9 }), .62);
  G.add(sectors(pad.build(), foliage({ grow: false, wet: true, afloat: true, sway: 0, vertexColors: true, roughness: .32, trans: .1 }), lilies, { cast: false }));

  // Oil palms rise with the dry land. Raffia palms were always in the water.
  const pm = foliage({ vertexColors: true, sway: .007, roughness: .44, trans: .54 }), pmStill = foliage({ grow: false, vertexColors: true, sway: .007, roughness: .44, trans: .54 });
  const land = (x, z, y) => free(x, z) && y > -.75;
  const hi = [0, 1].map(k => palm(r, { h: 8 + k * 3.5, fronds: 25 }));
  const nearP = scatter(64, 16, 150, (x, z, y) => land(x, z, y) && patchy(x, z), () => ({ s: .8 + r() * .35 }), .7);
  hi.forEach((g, k) => G.add(sectors(g, pm, nearP.filter((_, i) => i % 2 === k), {}, 60)));
  const raf = palm(r, { h: 2.2, fronds: 15, pairs: 34, len: 6.2, raffia: true });
  G.add(sectors(raf, pmStill, scatter(74, 48, 236, (x, z, y) => free(x, z, 3) && y > -.9 && y < .1 && patchy(z, x), () => ({ s: .75 + r() * .5 }), .7), {}, 70));
  const lowP = palm(r, { h: 10, fronds: 17, pairs: 15, len: 4.4, low: true });
  G.add(sectors(lowP, foliage({ far: true, grow: false, vertexColors: true, sway: .007, roughness: .5, trans: .45 }), scatter(420, 235, 900, (x, z, y) => y > -.4 && Math.abs(x - riverX(z)) > 30, () => ({ s: .8 + r() * .5 }), .7), { cast: false }, 300));

  const lm = (g, map) => foliage({ grow: g, far: !g, map, alphaTest: .42, alphaToCoverage: true, vertexColors: true, sway: .006, roughness: .5, trans: .7, tint: .22 });
  const wm = foliage({ vertexColors: true, sway: .004, roughness: .95, trans: 0, side: THREE.FrontSide, witherTo: [.12, .1, .08] }), leafA = lm(true, broad), leafB = lm(true, fine);
  const kinds = [[{ h: 17, spread: .85, buttress: .9, cards: 2300, size: 1.55 }, leafB], [{ h: 11, spread: 1.0, buttress: .3, cards: 1700, size: 1.35 }, leafA], [{ h: 8, spread: .9, buttress: .2, cards: 1100, size: 1.1 }, leafA]];
  const trees = scatter(120, 24, 215, (x, z, y) => land(x, z, y) && free(x, z, 3) && patchy(z * 1.3, x), () => ({ s: .8 + r() * .5 }), .7);
  const colliders = [...trees.map(t => ({ x: t.x, z: t.z, r: .55 * t.s, on: grown })), ...nearP.map(t => ({ x: t.x, z: t.z, r: .3 * t.s, on: grown })), { x: PLACE.ofo.x, z: PLACE.ofo.z, r: .5, on: grown }];
  kinds.forEach(([o, mat], k) => { const [w, l] = tree(r, o), it = trees.filter((_, i) => i % 3 === k); G.add(sectors(w, wm, it, {}, 70), sectors(l, mat, it, {}, 70)); });

  const [fw, fl] = tree(r, { h: 15, spread: .9, cards: 130, size: 3.0, depth: 2 }), farM = lm(false, fine), farW = foliage({ far: true, grow: false, vertexColors: true, sway: .002, roughness: 1, trans: 0 });
  const farT = scatter(2600, 225, 1350, (x, z, y) => y > -.1 && Math.abs(x - riverX(z)) > 30 && (Math.sin(x * .012 + 2) * Math.cos(z * .014) + .5 * Math.sin(x * .03 + z * .02) > -.35 || r() < .12), () => ({ s: .65 + r() * .75 }), .75);
  G.add(sectors(fl, farM, farT, { cast: false }, 340), sectors(fw, farW, farT.filter(t => Math.hypot(t.x, t.z) < 420), { cast: false }, 340));

  const shrub = new Geo();
  for (let k = 0; k < 34; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * .75, o = V(Math.cos(a) * d, .18 + r() * .75 * (1 - d * .7), Math.sin(a) * d), s = .24 + r() * .16, n = V(o.x, .5 + o.y, o.z).normalize(), X = V(r() - .5, (r() - .5) * .5, r() - .5).normalize(), Y = V().crossVectors(X, V(r() - .5, r() - .5, r() - .5)).normalize(), sh = .4 + .6 * o.y; shrub.quad(...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => shrub.v(o.clone().addScaledVector(X, p * s).addScaledVector(Y, q * s), n, [sh, sh, sh], p * .5 + .5, q * .5 + .5))); }
  const sg = shrub.build(), shr = scatter(900, 9, 190, (x, z, y) => land(x, z, y) && patchy(x * 1.7, z * 1.7), () => ({ s: .6 + r() * 1.1 }), .65);
  const sA = foliage({ map: broad, alphaTest: .42, alphaToCoverage: true, vertexColors: true, sway: .03, roughness: .5, trans: .6 });
  G.add(sectors(sg, sA, shr, {}, 60));

  // The ofo tree (Detarium), alone in its clearing.
  const [ow, ol] = tree(r, { h: 10, spread: 1.05, buttress: .5, cards: 1900, size: 1.2 }); const oy = heightAt(PLACE.ofo.x, PLACE.ofo.z);
  const at = [{ x: PLACE.ofo.x, y: oy, z: PLACE.ofo.z, r: 1, s: 1 }]; G.add(instanced(ow, wm, at), instanced(ol, leafB, at));

  return { group: G, grass: [g1, g2], trees: colliders };
}
