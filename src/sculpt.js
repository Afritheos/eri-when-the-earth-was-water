// Pure sculpting code (no rendering), so it can run in a worker.
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x), lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const ell = (x, y, z, c, r) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = len3(a, b, d), k1 = len3(a / r[0], b / r[1], d / r[2]); return k1 < 1e-9 ? -Math.min(...r) : k0 * (k0 - 1) / k1; };
const cone = (x, y, z, a, b, ra, rb) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2]; const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz)); return len3(px - bx * t, py - by * t, pz - bz * t) - lerp(ra, rb, t); };

// Rest-pose joints, right-hand side mirrored from these (x > 0 is the left).
export const J = {
  hips: [0, .96, 0], spine: [0, 1.08, -.005], chest: [0, 1.25, -.012], neck: [0, 1.475, -.022], head: [0, 1.575, -.012],
  clav: [.035, 1.445, .005], arm: [.185, 1.435, -.015], fore: [.300, 1.165, -.030], hand: [.372, .925, .022], tip: [.405, .79, .05],
  thigh: [.092, .925, 0], shin: [.106, .505, .012], foot: [.108, .085, -.022], toe: [.122, .02, .13],
};

function bodySDF(o) {
  const f = o.female ? 1 : 0, bulk = o.bulk ?? 1, shW = f ? .93 : 1;
  return (X, y, z) => {
    const x = Math.abs(X); let d;
    // torso
    d = ell(x, y, z, [0, 1.30, -.012], [.142 * shW * bulk, .175, .098]);
    d = smin(d, ell(x, y, z, [0, 1.115, .002], [.124 * (f ? .88 : 1), .15, f ? .084 : .087]), .085);
    d = smin(d, ell(x, y, z, [0, .965, -.006], [.142 * (f ? 1.1 : 1), .105, .098]), .06);
    d = smin(d, cone(x, y, z, [.03, 1.475, -.026], [.172, 1.436, -.018], .050, .052), .06);
    d = smin(d, ell(x, y, z, [.088, 1.40, -.055], [.075, .062, .042]), .045); // shoulder blade
    if (!f) { d = smin(d, ell(x, y, z, [.070, 1.345, .052], [.084, .056, (o.age ? .026 : .032) * bulk]), .055); d = smax(d, -(len3(x * 1.4, (y - 1.30) * .16, z - .112) - .008), .02); }
    else d = smin(d, ell(x, y, z, [.07, 1.285, .068], [.056, .062, .055]), .03);
    d = smin(d, cone(x, y, z, [.128, 1.36, -.03], [.09, 1.14, -.015], .042 * bulk, .02), .05); // flank
    if (!f) for (const yy of [1.185, 1.125, 1.065]) d = smin(d, ell(x, y, z, [.03, yy, .072], [.026, .026, .017]), .012);
    d = smax(d, -(len3(x, (y - 1.045) * .8, z - .09) - .008), .012);
    d = smax(d, -(cone(x, y, z, [0, 1.36, -.115], [0, 1.02, -.10], .012, .012)), .03); // spine furrow
    d = smin(d, ell(x, y, z, [.066, .915, -.062], [.076, .082, .066]), .035);
    // neck
    d = smin(d, cone(x, y, z, [0, 1.44, -.026], [0, 1.60, -.016], .069 * (f ? .82 : 1), .0575 * (f ? .84 : 1)), .045);
    d = smin(d, cone(x, y, z, [.012, 1.462, .032], [.052, 1.605, -.012], .012, .015), .02);
    // arm
    const aw = f ? .84 : bulk;
    d = smin(d, ell(x, y, z, [.196, 1.410, -.014], [.056 * aw, .070, .060 * aw]), .035);
    let a = cone(x, y, z, [.192, 1.40, -.016], J.fore, .044 * aw, .034 * aw);
    a = smin(a, ell(x, y, z, [.238, 1.295, .006], [.030 * aw, .075, .030 * aw]), .02);
    a = smin(a, ell(x, y, z, [.246, 1.305, -.046], [.030 * aw, .085, .028 * aw]), .02);
    a = smin(a, cone(x, y, z, J.fore, J.hand, .036 * aw, .0245 * aw), .02);
    a = smin(a, ell(x, y, z, [.322, 1.105, -.012], [.036 * aw, .075, .037 * aw]), .03);
    d = smin(d, a, .02);
    // hand: palm, four curled fingers, thumb. Fingers curl toward +z / inward.
    if (x > .3 && y < 1.0) {
      let h = ell(x, y, z, [.385, .876, .036], [.021, .048, .036]);
      h = smin(h, cone(x, y, z, J.hand, [.382, .895, .032], .0235, .022), .02);
      for (let i = 0; i < 4; i++) {
        const zz = .064 - i * .0185, L = [.92, 1.03, 1, .82][i], k = [.398 - i * .001, .838, zz], m = [.399, .838 - .040 * L, zz + .002], n = [.374, .838 - .056 * L, zz + .004], e = [.354, .838 - .042 * L, zz + .005];
        let q = cone(x, y, z, k, m, .0098, .0088); q = smin(q, cone(x, y, z, m, n, .0088, .0082), .005); q = smin(q, cone(x, y, z, n, e, .0082, .0072), .005); h = smin(h, q, .008);
      }
      h = smin(h, smin(cone(x, y, z, [.378, .895, .058], [.366, .857, .086], .0135, .0112), cone(x, y, z, [.366, .857, .086], [.352, .829, .088], .0108, .0088), .006), .014);
      d = smin(d, h, .012);
    }
    // leg
    let l = cone(x, y, z, J.thigh, J.shin, .080 * (f ? 1.05 : 1), .050);
    l = smin(l, ell(x, y, z, [.105, .74, .030], [.060, .165, .052 * bulk]), .04);
    l = smin(l, ell(x, y, z, [.095, .72, -.034], [.052, .15, .045]), .04);
    l = smin(l, ell(x, y, z, [.107, .508, .038], [.034, .037, .026]), .025); // kneecap
    l = smin(l, cone(x, y, z, J.shin, J.foot, .045, .0285), .03);
    l = smin(l, ell(x, y, z, [.108, .375, -.028], [.043 * bulk, .105, .044]), .03);
    l = smin(l, ell(x, y, z, [.108, .092, -.018], [.034, .026, .033]), .02);
    l = smin(l, cone(x, y, z, [.108, .055, -.045], [.108, .034, -.052], .030, .030), .025);
    l = smin(l, cone(x, y, z, [.109, .068, .0], [.118, .028, .115], .034, .021), .03);
    l = smin(l, ell(x, y, z, [.118, .026, .112], [.041, .020, .042]), .02);
    for (let i = 0; i < 5; i++) { const tx = .094 + i * .0165, tz = .158 - i * i * .0032 + (i === 0 ? .002 : 0), r = i ? .0095 : .0135; l = smin(l, cone(x, y, z, [tx, .022, .135 - i * .004], [tx, .013, tz + .008], r, r * .92), .008); }
    l = Math.max(l, -y + .001);
    d = smin(d, l, .022);
    return d;
  };
}

function headSDF(o) {
  const f = o.female ? 1 : 0, age = o.age || 0, w = o.wide ?? 1;
  return (X, y, z) => {
    const x = Math.abs(X);
    let d = ell(x, y, z, [0, 1.694, -.016], [.0745, .090, .0945]);
    d = smin(d, ell(x, y, z, [0, 1.668, -.045], [.070, .070, .062]), .03);
    d = smin(d, ell(x, y, z, [0, 1.634, .026], [.0575 * w, .072, .0585]), .035);
    d = smin(d, cone(x, y, z, [.056 * w, 1.622, -.008], [.022, 1.563, .060], .017, .014), .026); // jaw
    d = smin(d, ell(x, y, z, [0, 1.556, .069], [.0205, .0135, .0145]), .02); // chin
    d = smin(d, ell(x, y, z, [.0445 * w, 1.645, .052], [.0195, .0125, .0190]), .024); // cheekbone
    d = smin(d, ell(x, y, z, [.034, 1.611, .055], [.025 - .006 * age, .024, .022 - .006 * age]), .02);
    d = smin(d, cone(x, y, z, [.014, 1.6855, .0800], [.045, 1.6865, .0640], f ? .0055 : .0075, f ? .0055 : .0070), .022); // brow
    d = smax(d, -ell(x, y, z, [.0325, 1.6655, .0940], [.0180, .0108, .0150]), .013); // socket
    const eye = [.0318, 1.6652, .0665];
    let lid = len3(x - eye[0], y - eye[1], z - eye[2]) - .0149; // lids are a shell over the eyeball with a slit
    lid = smax(lid, -ell(x, y, z, [.0320, 1.6648 + (x - .032) * .10, .0835], [.0130, .0048 - age * .0006, .016]), .0020);
    d = smin(d, lid, .0085);
    // nose: broad base, soft bridge
    let n = cone(x, y, z, [0, 1.676, .0795], [0, 1.637, .0965], .0078, .0105);
    n = smin(n, ell(x, y, z, [0, 1.6295, .1005], [.0135, .0105, .0125]), .01);
    n = smin(n, ell(x, y, z, [.0148, 1.6265, .0895], [.0098, .0088, .0118]), .0065);
    n = smax(n, -ell(x, y, z, [.0088, 1.6190, .0955], [.0052, .0040, .0068]), .003);
    d = smin(d, n, .0095);
    // mouth: muzzle volume, two full lips, a parting line, philtrum
    d = smin(d, ell(x, y, z, [0, 1.597, .0655], [.033, .025, .0265]), .018);
    let up = ell(x, y, z, [.0085, 1.6035 - x * .11, .0885], [.0195, .0062, .0095]);
    let lo = ell(x, y, z, [0, 1.5915 + x * .10, .0868], [.0225, .0074, .0100]);
    let m = smin(up, lo, .0015); d = smin(d, m, .0045);
    d = smax(d, -ell(x, y, z, [0, 1.5985 - x * .05, .099], [.0245, .0011, .0125]), .0018);
    d = smax(d, -ell(x, y, z, [0, 1.6125, .0960], [.0030, .0060, .0035]), .004);
    if (age) { d = smax(d, -cone(x, y, z, [.023, 1.628, .089], [.034, 1.600, .080], .0022, .0022), .006 * age); for (const q of [1.706, 1.717, 1.728]) d = smax(d, -ell(x, y, z, [0, q + x * .1, .082], [.034, .0011, .010]), .004 * age); }
    // ear
    let e = ell(x, y, z, [.0775, 1.652, -.012], [.0085, .0295, .0175]); e = smax(e, -ell(x, y, z, [.0865, 1.655, -.008], [.0075, .0195, .0095]), .005); e = smin(e, ell(x, y, z, [.0765, 1.627, -.004], [.0065, .0085, .0075]), .006); d = smin(d, e, .006);
    // close-cropped hair, with a soft hairline
    if (o.hair !== 0) { const h = hairMask(x, y, z); if (h > 0) d -= (o.hair || .0036) * h * (1 + .25 * Math.sin(x * 900) * Math.sin(y * 900) * Math.sin(z * 900)); }
    if (o.beard) { const b = beardMask(x, y, z); d -= o.beard * b; }
    if (f) { // braided crest
      const r = Math.abs(len3(0, y - 1.70, z + .02) - .108); const c = Math.max(len3(x, r, 0) - .017 - .004 * Math.sin(Math.atan2(y - 1.70, z + .02) * 26), 1.735 - y - (z < -.02 ? .09 : 0)); d = smin(d, c, .006);
    }
    d = smin(d, cone(x, y, z, [0, 1.47, -.024], [0, 1.60, -.016], .066 * (f ? .82 : 1), .0575 * (f ? .84 : 1)), .03);
    d = smin(d, cone(x, y, z, [.012, 1.462, .032], [.052, 1.605, -.012], .012, .015), .02);
    return d;
  };
}
const hairMask = (x, y, z) => { const line = 1.728 - .062 * smooth(.03, -.02, z) - .012 * smooth(.03, .07, x) * smooth(.06, .02, z) - .05 * smooth(-.03, -.08, z); return smooth(line - .003, line + .007, y); };
const beardMask = (x, y, z) => smooth(1.612, 1.592, y + (x < .03 ? .0 : -.012)) * smooth(1.52, 1.545, y) * smooth(.0, .03, z) * (1 - smooth(.012, .004, Math.abs(y - 1.598)) * smooth(.028, .02, x));

function clothSDF(o) {
  const top = o.female ? 1.385 : 1.035, bot = o.long ? .30 : .52;
  return (X, y, z) => {
    const x = Math.abs(X), a = Math.atan2(z, X);
    let d = ell(x, y, z, [0, .965, -.008], [.170, .15, .130]);
    d = smin(d, cone(x, y, z, [.055, .94, .0], [.082 + (o.long ? .01 : 0), bot, .004], .124, .112), .10);
    d = smin(d, ell(x, y, z, [0, .70, .004], [.15, .35, .112]), .07);
    if (o.female) { d = smin(d, ell(x, y, z, [0, 1.24, .010], [.150, .22, .118]), .06); d = smin(d, ell(x, y, z, [.066, 1.295, .066], [.062, .066, .060]), .03); }
    const g = smooth(top - .04, .62, y);
    d -= g * (.0065 * Math.sin(a * 15 + 2.2 * Math.sin(a * 3 + 1) + y * 3) + .0042 * Math.sin(a * 27 + y * 9 + 2)); // hanging folds
    d -= .009 * smooth(.055, .0, Math.abs(y - (top - .032))) * (1 + .25 * Math.sin(y * 260 + a * 2)); // rolled waist
    d -= .006 * smooth(.02, .0, Math.abs(Math.sin(a - 1.9 + (y - .8) * .6)) - .0) * (a > 0 ? 1 : 0) * g; // overlap edge
    return Math.max(d, y - top, bot - y);
  };
}

// Surface nets on a sparse grid.
export function mesh(sdf, lo, hi, h) {
  const n = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h) + 1), [nx, ny, nz] = n, B = 6, g = new Float32Array(nx * ny * nz).fill(1), id = (i, j, k) => i + nx * (j + ny * k);
  const rad = B * h * .9 + .03;
  for (let c = 0; c < nz; c += B) for (let b = 0; b < ny; b += B) for (let a = 0; a < nx; a += B) {
    const m = sdf(lo[0] + (a + B / 2) * h, lo[1] + (b + B / 2) * h, lo[2] + (c + B / 2) * h);
    if (Math.abs(m) > rad) { if (m < 0) for (let k = c; k < Math.min(c + B, nz); k++) for (let j = b; j < Math.min(b + B, ny); j++) for (let i = a; i < Math.min(a + B, nx); i++) g[id(i, j, k)] = -1; continue; }
    for (let k = c; k < Math.min(c + B, nz); k++) for (let j = b; j < Math.min(b + B, ny); j++) for (let i = a; i < Math.min(a + B, nx); i++) g[id(i, j, k)] = sdf(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  }
  const vi = new Int32Array(nx * ny * nz).fill(-1), P = [], I = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v = []; let m = 0; for (let q = 0; q < 8; q++) { const s = g[id(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; v.push(s); if (s < 0) m |= 1 << q; }
    if (m === 0 || m === 255) continue;
    let x = 0, y = 0, z = 0, c = 0;
    for (let q = 0; q < 8; q++) for (const b of [1, 2, 4]) { if (q & b) continue; const r = q | b; if ((v[q] < 0) === (v[r] < 0)) continue; const t = v[q] / (v[q] - v[r]); x += (q & 1) + (b === 1 ? t : 0); y += (q >> 1 & 1) + (b === 2 ? t : 0); z += (q >> 2) + (b === 4 ? t : 0); c++; }
    vi[id(i, j, k)] = P.length / 3; P.push(lo[0] + (i + x / c) * h, lo[1] + (j + y / c) * h, lo[2] + (k + z / c) * h);
  }
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; f ? I.push(a, b, c, a, c, d) : I.push(a, c, b, a, d, c); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = g[id(i, j, k)] < 0;
    if (s !== g[id(i + 1, j, k)] < 0) quad(vi[id(i, j - 1, k - 1)], vi[id(i, j, k - 1)], vi[id(i, j, k)], vi[id(i, j - 1, k)], s);
    if (s !== g[id(i, j + 1, k)] < 0) quad(vi[id(i - 1, j, k - 1)], vi[id(i - 1, j, k)], vi[id(i, j, k)], vi[id(i, j, k - 1)], s);
    if (s !== g[id(i, j, k + 1)] < 0) quad(vi[id(i - 1, j - 1, k)], vi[id(i, j - 1, k)], vi[id(i, j, k)], vi[id(i - 1, j, k)], s);
  }
  const N = new Float32Array(P.length), e = h * .6;
  for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i + 1], z = P[i + 2]; const q0 = sdf(x + e, y - e, z - e), q1 = sdf(x - e, y - e, z + e), q2 = sdf(x - e, y + e, z - e), q3 = sdf(x + e, y + e, z + e), a = q0 - q1 - q2 + q3, b = -q0 - q1 + q2 + q3, c = -q0 + q1 - q2 + q3, l = len3(a, b, c) || 1; N[i] = a / l; N[i + 1] = b / l; N[i + 2] = c / l; }
  return { P, N, I };
}

export const BONES = ['hips', 'spine', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'thighL', 'shinL', 'footL', 'clavR', 'armR', 'foreR', 'handR', 'thighR', 'shinR', 'footR'];
export const PARENT = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', clavL: 'chest', armL: 'clavL', foreL: 'armL', handL: 'foreL', thighL: 'hips', shinL: 'thighL', footL: 'shinL', clavR: 'chest', armR: 'clavR', foreR: 'armR', handR: 'foreR', thighR: 'hips', shinR: 'thighR', footR: 'shinR' };
export const at = (n) => { const s = n.endsWith('R') ? -1 : 1, k = /[LR]$/.test(n) ? n.slice(0, -1) : n, p = J[k]; return [p[0] * s, p[1], p[2]]; };
const SEG = { hips: ['hips', [0, .88, 0], .10], spine: ['spine', J.chest, .10], chest: ['chest', [0, 1.44, -.02], .11], neck: ['neck', J.head, .05], head: ['head', [0, 1.74, 0], .08], clav: ['clav', J.arm, .05], arm: ['arm', J.fore, .043], fore: ['fore', J.hand, .033], hand: ['hand', J.tip, .03], thigh: ['thigh', J.shin, .078], shin: ['shin', J.foot, .042], foot: ['foot', J.toe, .034] };
function weights(P, cloth) {
  const n = P.length / 3, B = BONES.length, idx = new Uint16Array(n * 4), wt = new Float32Array(n * 4), ds = new Float32Array(B);
  const segs = BONES.map(b => { const R = b.endsWith('R'), L = b.endsWith('L'), k = R || L ? b.slice(0, -1) : b, s = SEG[k], e = [...s[1]]; if (R) e[0] *= -1; return { a: at(b), e, r: s[2], side: L ? 1 : R ? -1 : 0, k, on: !cloth || ['hips', 'thigh', 'shin', 'spine', 'chest'].includes(k), T: cloth ? .045 : { clav: .03, arm: .026, chest: .03, spine: .03, hips: .03, thigh: .026, hand: .012, foot: .012 }[k] || .017 }; });
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let m = 9;
    for (let q = 0; q < B; q++) { const s = segs[q]; let d = 9; if (s.on && !(s.side && x * s.side < -.012 && !cloth)) { d = cone(x, y, z, s.a, s.e, s.r, s.r); if (cloth && s.k === 'shin') d += .03; if (cloth && y > .9 && y < 1.04 && s.k !== 'hips') d += .05; } ds[q] = d; if (d < m) m = d; }
    let sum = 0;
    for (let k = 0; k < 4; k++) { let b = -1, v = 0; for (let q = 0; q < B; q++) if (ds[q] < 8) { const e = Math.exp(-(ds[q] - m) / segs[q].T); if (e > v) { v = e; b = q; } } if (b < 0) break; idx[i * 4 + k] = b; wt[i * 4 + k] = v; sum += v; ds[b] = 9; }
    for (let k = 0; k < 4; k++) wt[i * 4 + k] /= sum;
  }
  return [idx, wt];
}
function assemble(parts, mask, cloth) {
  const n = parts.reduce((a, m) => a + m.P.length, 0), P = new Float32Array(n), N = new Float32Array(n), I = new Uint32Array(parts.reduce((a, m) => a + m.I.length, 0)); let o = 0, k = 0;
  for (const m of parts) { const b = o / 3; P.set(m.P, o); N.set(m.N, o); for (const v of m.I) I[k++] = v + b; o += m.P.length; }
  const M = new Float32Array(n); if (mask) for (let i = 0; i < n; i += 3) M.set(mask(P[i], P[i + 1], P[i + 2]), i);
  const [si, sw] = weights(P, cloth); return { P, N, I, M, si, sw };
}
export function shape(o) {
  const b = bodySDF(o), hd = headSDF(o), S = .004;
  const all = (x, y, z) => y < 1.45 ? b(x, y, z) : y > 1.6 ? hd(x, y, z) : smin(b(x, y, z), hd(x, y, z), .018);
  const parts = [
    mesh((x, y, z) => Math.max(all(x, y, z), y - 1.568), [-.44, -.006, -.17], [.44, 1.59, .20], .0085 * (o.lod || 1)),
    mesh((x, y, z) => Math.max(all(x, y, z), 1.5405 - y), [-.115, 1.534, -.15], [.115, 1.84, .135], .0030 * (o.lod || 1)),
  ];
  // Lips, hair, beard, palms/soles are painted from the rest pose.
  const mask = (X, y, z) => { const x = Math.abs(X); const lip = smooth(.004, .0, Math.min(ell(x, y, z, [.0085, 1.6035 - x * .11, .0885], [.0195, .0062, .0095]), ell(x, y, z, [0, 1.5915 + x * .10, .0868], [.0225, .0074, .0100]))) * (y > 1.5 ? 1 : 0); const hair = y > 1.55 ? Math.max(o.hair === 0 ? 0 : hairMask(x, y, z), o.beard ? beardMask(x, y, z) : 0, o.female && y > 1.72 ? 1 : 0) : 0; const palm = Math.max(y < .02 ? 1 : 0, y < .92 && x > .33 ? smooth(.384, .366, x) : 0); return [hair, lip, palm]; };
  const body = assemble(parts, mask, false);
  const cl = mesh(clothSDF(o), [-.27, .27, -.20], [.27, o.female ? 1.40 : 1.05, .21], .0085 * (o.lod || 1)); // drop the caps so the wrapper is open top and bottom
  const top = o.female ? 1.385 : 1.035, bot = o.long ? .30 : .52, I = []; for (let i = 0; i < cl.I.length; i += 3) { const y = [0, 1, 2].map(k => cl.P[cl.I[i + k] * 3 + 1]), ny = [0, 1, 2].map(k => Math.abs(cl.N[cl.I[i + k] * 3 + 1])); if (Math.max(...y) < bot + .006 && Math.min(...ny) > .6) continue; if (Math.min(...y) > top - .006 && Math.min(...ny) > .6) continue; I.push(cl.I[i], cl.I[i + 1], cl.I[i + 2]); } cl.I = I;
  return { body, cloth: assemble([cl], null, true) };
}

