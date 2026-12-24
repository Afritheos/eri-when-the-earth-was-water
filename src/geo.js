// Small mesh builder: accumulates coloured tubes, quads and lathes into one geometry.
import * as THREE from 'three';
export class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.i = []; }
  v(p, n, c, u = 0, w = 0) { this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.c.push(c[0], c[1], c[2]); this.uv.push(u, w); return this.p.length / 3 - 1; }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  // path: points; rad(t, angle) -> radius; col(t, angle) -> [r,g,b]
  tube(path, rad, col, seg = 8, capped = true) {
    const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), n = path.length; const rings = [];
    N.set(1, 0, 0);
    for (let k = 0; k < n; k++) {
      T.subVectors(path[Math.min(k + 1, n - 1)], path[Math.max(k - 1, 0)]).normalize();
      B.crossVectors(T, N); if (B.lengthSq() < 1e-4) B.crossVectors(T, new THREE.Vector3(0, 0, 1)); B.normalize(); N.crossVectors(B, T).normalize();
      const ring = [], t = k / (n - 1);
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * Math.PI * 2, r = rad(t, a), d = N.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
        ring.push(this.v(d.clone().multiplyScalar(r).add(path[k]), d, col(t, a), j / seg, t));
      }
      rings.push(ring);
    }
    for (let k = 0; k < n - 1; k++) for (let j = 0; j < seg; j++) this.quad(rings[k][j], rings[k][j + 1], rings[k + 1][j + 1], rings[k + 1][j]);
    if (capped) for (const [k, s] of [[0, -1], [n - 1, 1]]) {
      T.subVectors(path[Math.min(k + 1, n - 1)], path[Math.max(k - 1, 0)]).normalize().multiplyScalar(s);
      const c = this.v(path[k], T, col(k ? 1 : 0, 0)); const r = rings[k].map(q => this.v({ x: this.p[q * 3], y: this.p[q * 3 + 1], z: this.p[q * 3 + 2] }, T, col(k ? 1 : 0, 0)));
      for (let j = 0; j < seg; j++) s > 0 ? this.i.push(c, r[j], r[j + 1]) : this.i.push(c, r[j + 1], r[j]);
    }
    return this;
  }
  // profile: [radius, y] pairs, turned about the Y axis
  lathe(profile, col, seg = 48, at = { x: 0, y: 0, z: 0 }, wob = () => 0) {
    const rows = [];
    for (let k = 0; k < profile.length; k++) {
      const a = profile[Math.max(0, k - 1)], b = profile[Math.min(profile.length - 1, k + 1)];
      const tx = b[0] - a[0], ty = b[1] - a[1], l = Math.hypot(tx, ty) || 1, row = [];
      for (let j = 0; j <= seg; j++) {
        const q = j / seg * Math.PI * 2, r = profile[k][0] + wob(q, profile[k][1]);
        row.push(this.v({ x: Math.cos(q) * r + at.x, y: profile[k][1] + at.y, z: Math.sin(q) * r + at.z }, { x: ty / l * Math.cos(q), y: -tx / l, z: ty / l * Math.sin(q) }, col(k / (profile.length - 1), q), j / seg, k / (profile.length - 1)));
      }
      rows.push(row);
    }
    for (let k = 0; k < rows.length - 1; k++) for (let j = 0; j < seg; j++) this.quad(rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]);
    return this;
  }
  add(geometry, col, m) {
    const g = geometry.clone(); if (m) g.applyMatrix4(m); const b = this.p.length / 3, P = g.attributes.position, N = g.attributes.normal;
    for (let k = 0; k < P.count; k++) this.v({ x: P.getX(k), y: P.getY(k), z: P.getZ(k) }, { x: N.getX(k), y: N.getY(k), z: N.getZ(k) }, typeof col === 'function' ? col(P.getX(k), P.getY(k), P.getZ(k)) : col);
    if (g.index) for (const q of g.index.array) this.i.push(q + b); else for (let k = 0; k < P.count; k++) this.i.push(k + b);
    return this;
  }
  build(smoothNormals = false) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.i);
    if (smoothNormals) g.computeVertexNormals(); return g;
  }
}
