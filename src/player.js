import * as THREE from 'three';
import { U, V, clamp, lerp, smooth, heightAt, waterY, riverX } from './shared.js';
import { moundH } from './props.js';
export class Player {
  constructor(camera, dom, audio) {
    this.cam = camera; this.dom = dom; this.audio = audio; this.pos = V(0, 3, 0); this.vel = V(); this.yaw = 0; this.pitch = 0; this.keys = {}; this.enabled = false; this.eye = 1.62; this.bob = 0; this.sens = 1; this.colliders = []; this.hit = {}; this.stick = { x: 0, y: 0 }; this.shake = 0; this.wet = 0; this.ground = 0; this.touch = false; this.fp = V(); this.roll = 0;
    const down = (c) => { if (!this.keys[c]) this.hit[c] = true; this.keys[c] = true; };
    addEventListener('keydown', e => { if (e.repeat) return; if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code) && this.enabled) e.preventDefault(); down(e.code); }); addEventListener('keyup', e => this.keys[e.code] = false); addEventListener('blur', () => { this.keys = {}; });
    dom.addEventListener('mousedown', e => { down(e.button === 2 ? 'MouseR' : 'MouseL'); this.drag = true; if (this.wantLock && document.pointerLockElement !== dom) this.lock(); }); addEventListener('mouseup', e => { this.keys[e.button === 2 ? 'MouseR' : 'MouseL'] = false; this.drag = false; }); dom.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('mousemove', e => { if (document.pointerLockElement === dom || (this.drag && !this.touch)) this.turn(e.movementX * .0021, e.movementY * .0021); });
    // Touch: left half walks, right half looks.
    const T = {}; dom.addEventListener('touchstart', e => { e.preventDefault(); this.touch = true; document.body.classList.add('touch'); for (const t of e.changedTouches) { const left = t.clientX < innerWidth * .42; T[t.identifier] = { left, x: t.clientX, y: t.clientY, ox: t.clientX, oy: t.clientY }; down(t.clientX < innerWidth / 2 ? 'TouchL' : 'TouchR'); } }, { passive: false });
    dom.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) { const q = T[t.identifier]; if (!q) continue; if (q.left) { this.stick.x = clamp((t.clientX - q.ox) / 55, -1, 1); this.stick.y = clamp((t.clientY - q.oy) / 55, -1, 1); } else this.turn((t.clientX - q.x) * .005, (t.clientY - q.y) * .005); q.x = t.clientX; q.y = t.clientY; } }, { passive: false });
    const end = e => { for (const t of e.changedTouches) { const q = T[t.identifier]; if (q?.left) this.stick.x = this.stick.y = 0; delete T[t.identifier]; } this.keys.TouchL = this.keys.TouchR = false; }; dom.addEventListener('touchend', end); dom.addEventListener('touchcancel', end);
  }
  lock() { if (this.touch) return; try { const p = this.dom.requestPointerLock(); p?.catch?.(() => {}); } catch { /* dragging still turns the view */ } }
  turn(x, y) { if (this.frozenLook) return; this.yaw -= x * this.sens; this.pitch = clamp(this.pitch - y * this.sens, -1.45, 1.45); }
  took(...c) { const r = c.some(k => this.hit[k]); return r; }
  get act() { return this.keys.KeyE || this.keys.Act; }
  face(x, y, z) { const dx = x - this.pos.x, dz = z - this.pos.z; this.yaw = Math.atan2(-dx, -dz); this.pitch = Math.atan2(y - (this.pos.y + this.eye), Math.hypot(dx, dz)); }
  groundAt(x, z) { return Math.max(heightAt(x, z), moundH(x, z)); }
  put(x, z) { this.pos.set(x, this.groundAt(x, z), z); this.vel.set(0, 0, 0); this.sy = this.pos.y; }
  update(dt) {
    const k = this.keys, f = this.enabled ? 1 : 0; let mx = ((k.KeyD || k.ArrowRight) ? 1 : 0) - ((k.KeyA || k.ArrowLeft) ? 1 : 0) + this.stick.x, mz = ((k.KeyS || k.ArrowDown) ? 1 : 0) - ((k.KeyW || k.ArrowUp) ? 1 : 0) + this.stick.y; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; } mx *= f; mz *= f;
    const depth = Math.max(0, waterY(this.pos.x, this.pos.z) - this.groundAt(this.pos.x, this.pos.z)); this.wet = depth; const run = (k.ShiftLeft || k.ShiftRight || (this.touch && l > .95)) ? 2.05 : 1, sp = 2.75 * run * lerp(1, .36, clamp(depth / .75));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), wx = (mx * c + mz * s) * sp, wz = (-mx * s + mz * c) * sp, a = 1 - Math.exp(-dt * (depth > .2 ? 4.5 : 9)); this.vel.x += (wx - this.vel.x) * a; this.vel.z += (wz - this.vel.z) * a;
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    for (const o of this.colliders) { if (o.on && !o.on()) continue; const dx = nx - o.x, dz = nz - o.z, d = Math.hypot(dx, dz), R = o.r + .28; if (o.gap !== undefined) { if (d > o.r + .30 || d < o.r - .52 || Math.abs(((Math.atan2(dz, dx) - o.gap + 9.4248) % 6.2832) - 3.1416) < .22) continue; const t = d > o.r - .11 ? o.r + .30 : o.r - .52; nx = o.x + dx / d * t; nz = o.z + dz / d * t; } else if (d < R && d > 1e-4) { nx = o.x + dx / d * R; nz = o.z + dz / d * R; } }
    const R = Math.hypot(nx, nz); if (R > 150) { nx *= 150 / R; nz *= 150 / R; }
    this.pos.x = nx; this.pos.z = nz; const g = Math.max(this.groundAt(nx, nz), waterY(nx, nz) - 1.12); this.ground = g; // past chest depth he swims
    this.sy = lerp(this.sy ?? g, g, 1 - Math.exp(-dt * 11)); this.pos.y = this.sy;
    const v = Math.hypot(this.vel.x, this.vel.z), old = this.bob; this.bob += v * dt * (run > 1 ? 1.75 : 2.15); if (Math.floor(old / Math.PI) !== Math.floor(this.bob / Math.PI) && v > .4) depth > .04 ? this.audio.splash(clamp(depth * 2 + .3)) : this.audio.step_(run > 1 ? 1.2 : .8);
    this.moved = v;
  }
  apply(dt) {
    const v = clamp(this.moved || 0, 0, 4) / 4, b = this.bob, c = this.cam; this.shake = Math.max(0, this.shake - dt * .5); const q = this.shake * this.shake * .03, t = U.uTime.value * 31;
    const sink = clamp(this.wet, 0, .5) * .18; c.position.set(this.pos.x + Math.cos(b) * .022 * v * Math.cos(this.yaw), this.pos.y + this.eye - sink + Math.abs(Math.sin(b)) * .045 * v + Math.sin(U.uTime.value * 1.3) * .004, this.pos.z - Math.cos(b) * .022 * v * Math.sin(this.yaw));
    c.rotation.set(this.pitch + Math.sin(t) * q, this.yaw + Math.sin(t * 1.3) * q, Math.cos(b) * .003 * v + Math.sin(t * .9) * q, 'YXZ');
  }
}
