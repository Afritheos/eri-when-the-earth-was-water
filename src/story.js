import * as THREE from 'three';
import { U, V, PLACE, clamp, lerp, smooth, heightAt, rng } from './shared.js';
import { Figure, POSES } from './figure.js';
import * as P from './props.js';
import { uClear } from './flora.js';
import { VO } from './vo_manifest.js';
import { stripHtml } from './i18n.js';

const ease = (t) => t * t * (3 - 2 * t), dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const DAYS = ['Eke', 'Orie', 'Afọ', 'Nkwọ'];

export const CAST = {
  eri: { chalk: 1, cloth: [.55, .50, .40], stripe: [.20, .07, .03], sweat: .5 },
  smith: { beard: .012, age: 1, bulk: 1.12, sweat: 1, cloth: [.17, .085, .045], stripe: [.05, .03, .02], tone: [.075, .034, .019] },
  woman: { female: true, long: true, lod: 1.45, cloth: [.05, .07, .16], stripe: [.55, .5, .4] },
  man: { lod: 1.45, cloth: [.5, .44, .34], stripe: [.1, .05, .03] },
  elder: { age: 1, beard: .009, ichi: 1, long: true, bulk: .93, cloth: [.68, .64, .55], stripe: [.35, .08, .04], tone: [.095, .045, .026] },
};

export const CHAPTERS = [
  ['descent', 'Mbịda', 'The descent'], ['water', 'Ụwa mmiri', 'The world of water'], ['bellows', 'Eko', 'The bellows'],
  ['ofo', 'Ọfọ', 'The staff of truth'], ['silence', 'Ji na ede', 'Yam and cocoyam'], ['nri', 'Nri', 'The kingdom'],
];

export class Story {
  constructor(g) {
    Object.assign(this, g); this.ticks = new Set(); this.cine = null; this.marks = []; this.chapter = null; this.t = 0; this.carry = 0; this.greenLand = 0; this._saySeq = 0;
    this.E = { hour: 6.5, cover: .5, mist: 1, fog: 1, haze: 1, wind: .5, wither: 0, rain: 0, level: 0, sink: 1.5, exp: 1, warm: 0, sat: 1.05, land: 0, dry0: 0, dry1: 0, dry2: 0, dry3: 0, grn0: 0, beam: 0, open: 0, motes: 0, birds: 0, vig: .32, bloom: .075 };
    this.build();
  }

  // ---- time -------------------------------------------------------------------
  add(fn) { const run = this.run; this.ticks.add(fn); fn.run = run; return fn; }
  wait(s) { return new Promise(r => { let t = 0; const f = (dt) => { t += dt; if (t >= s) { this.ticks.delete(f); r(); } }; this.add(f); }); }
  until(c) { return new Promise(r => { const f = (dt) => { if (c(dt)) { this.ticks.delete(f); r(); } }; this.add(f); }); }
  tween(d, fn, e = ease) { return new Promise(r => { let t = 0; const f = (dt) => { t = Math.min(d, t + dt); fn(e(t / d), dt); if (t >= d) { this.ticks.delete(f); r(); } }; this.add(f); }); }
  env(to, d = 0) { if (!d) { Object.assign(this.E, to); return Promise.resolve(); } const from = {}; for (const k in to) from[k] = this.E[k]; return this.tween(d, t => { for (const k in to) this.E[k] = lerp(from[k], to[k], t); }); }
  async say(text, d) {
    const seq = ++this._saySeq;
    const plain = stripHtml(text);
    const entry = VO[plain];
    d ??= 2.2 + plain.length * .055;
    const vlang = this.audio.voiceLang;
    if (entry && vlang !== 'off' && this.audio.voiceVol > .01) {
      const clipDur = vlang === 'ig' ? (entry.durIg ?? entry.dur) : entry.dur;
      d = Math.max(d, clipDur + .55);
      this.audio.speak(entry.id).catch(() => {});
    }
    this.ui.say(text);
    await this.wait(d);
    if (seq === this._saySeq) this.ui.say('');
    await this.wait(.55);
  }
  async fade(on, d = 1.4) { const f = this.look.fade, a = f.value; await this.tween(d, t => f.value = lerp(a, on ? 1 : 0, t)); }
  async title(n, i) { const [, ig, en] = CHAPTERS[i]; this.ui.card(n, ig, en); await this.wait(4.2); this.ui.show('card', false); }
  // Hold or press to act, near a point.
  async act(text, near, { r = 2.4, hold = 0, key = 'E', onHold } = {}) {
    let p = 0; this.pl.hit = {}; const guide = near && !this.marks.length; if (guide) this.marks = [this.mark(near, 1.7)]; // never leave the player without a direction
    await this.until(dt => { const ok = !near || dist(this.pl.pos, near) < r; if (!ok) { p = 0; this.ui.prompt(null); return false; }
      if (hold) { p = clamp(p + (this.pl.act ? dt : -dt * 1.5) / hold); if (this.pl.act) onHold?.(p, dt); } this.ui.prompt(text, p, key); return hold ? p >= 1 : this.pl.took('KeyE', 'Act'); });
    if (guide) this.marks = []; this.ui.prompt(null);
  }
  shot(fn) { this.cine = { fn, t: 0 }; this.ui.cinema(true); this.pl.enabled = false; this.pl.frozenLook = true; }
  endShot() { this.cine = null; this.ui.cinema(false); this.pl.enabled = true; this.pl.frozenLook = false; }
  look3(p, l, fov = 50) { const c = this.camera; c.position.copy(p); c.position.y = Math.max(c.position.y, heightAt(p.x, p.z) + .25, U.uLevel.value + .3); c.lookAt(l); this.fov = fov; }
  mark(p, h = 1.6) { return { x: p.x, y: heightAt(p.x, p.z) + h, z: p.z, d: 0, p }; }

  // ---- everything the story needs, placed once -------------------------------------
  build() {
    const S = this.scene, grp = () => { const g = new THREE.Group(); S.add(g); return g; }; const F = PLACE.forge, fy = heightAt(F.x, F.z);
    S.add(P.mound()); this.rope = P.rope(2600); this.rope.position.set(.62, 0, .34); S.add(this.rope);
    const small = [[-9, -14, .5], [27, 9, .62], [-24, 6, .44], [44, -20, .7], [-16, -36, .55], [8, 44, .5], [70, 12, .8], [-60, -20, .7]]; for (const [x, z, s] of small) { const m = P.mound(x); m.scale.setScalar(s); m.rotation.y = x; m.position.set(x, Math.max(heightAt(x, z) - .05, -.22), z); S.add(m); this.pl.colliders.push({ x, z, r: 1.7 * s }); }
    // forge
    const fg = this.forgeG = grp(); fg.position.set(F.x, fy, F.z); this.forge = P.forge(); fg.add(this.forge);
    this.smith = new Figure(CAST.smith); this.smith.root.position.set(-1.12, 0, .30); this.smith.root.rotation.y = Math.PI / 2; this.smith.set({ ...POSES.stool, hips: [0, .48, -.02] }); fg.add(this.smith.root); this.hammer = P.hammer(); this.hammer.position.set(.012, -.085, .03); this.smith.b.handR.add(this.hammer);
    this.eri = new Figure(CAST.eri); this.eri.root.position.set(2.0, 0, 0); this.eri.root.rotation.y = -Math.PI / 2; this.eri.set({ ...POSES.stool, hips: [0, .48, -.04] }); fg.add(this.eri.root); this.eri.root.visible = false;
    this.fForge = this.fx.fire(.46, 1.35, { power: 1 }); this.fForge.group.position.set(F.x, fy, F.z);
    // the three hearths
    this.hearths = PLACE.hearths.map((p, i) => { const G = grp(), h = P.hearth(.5), y = heightAt(p.x, p.z); G.position.set(p.x, y, p.z); G.rotation.y = i * 2; G.add(h); const f = this.fx.fire(.5, 1.5, { sparks: 70 }); f.group.position.set(p.x, y, p.z); return { G, heat: h.userData.heat, f, p }; });
    this.fSky = this.fx.fire(1.1, 5, { sparks: 160, up: 14, smoke: 0, power: 2.2 }); this.fSky.group.position.y = -999;
    this.bowl = P.emberBowl(); S.add(this.bowl); this.fBowl = this.fx.fire(.075, .30, { sparks: 16, smoke: 5, up: .8, power: .22 });
    // ofo
    this.ofo = P.ofoStaff(); S.add(this.ofo); this.ofoSmith = P.ofoStaff(); this.ofoSmith.scale.setScalar(1.1); this.ofoSmith.position.set(-1.0, .33, -.42); this.ofoSmith.rotation.set(0, 0, .12); fg.add(this.ofoSmith);
    // graves, where the first yam and cocoyam rose
    const g = PLACE.graves, G = this.gravesG = grp(); G.position.set(g.x, heightAt(g.x, g.z), g.z); const a = P.longMound(1.75, .55), b = P.longMound(1.5, .5); a.position.x = b.position.x = 0; a.position.z = -.85; b.position.z = .85; G.add(a, b);
    this.firstYam = P.yam(3); this.firstYam.position.set(.1, .28, -.85); this.firstEde = P.cocoyam(5); this.firstEde.position.set(0, .16, .85); this.firstEde.scale.setScalar(1.15); G.add(this.firstYam, this.firstEde);
    this.nri = new Figure({ ...CAST.eri, chalk: .7, ichi: 1, tone: [.105, .048, .027], cloth: [.60, .56, .47] }); this.nri.root.position.set(2.5, 0, .1); this.nri.root.rotation.y = -Math.PI / 2; this.nri.set({ ...POSES.ground }); G.add(this.nri.root);
    // yam field
    const fl = PLACE.field; this.fieldG = grp(); this.crops = []; for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) { const x = fl.x + (i - 1.5) * 2.6 + (j % 2) * .6, z = fl.z + (j - 1) * 2.9, y = heightAt(x, z), h = P.heap(.62, .5, i + j * 4), c = (i + j) % 4 === 3 ? P.cocoyam(40 + i + j * 4) : P.yam(20 + i + j * 4); h.position.set(x, y, z); c.position.set(x, y + (c.userData.stake ? .30 : .32), z); if (c.userData.stake) c.userData.stake.visible = false; this.fieldG.add(h, c); this.crops.push({ x, z, c, done: false, grow: 0 }); }
    this.village();
  }
  village() {
    const c = PLACE.village, G = this.villageG = new THREE.Group(); this.scene.add(G); const on = () => G.visible; this.villagers = [];
    for (let i = 0; i < 6; i++) { const a = i / 6 * 6.283 + .35, R = 14 + (i % 2) * 1.6, x = c.x + Math.cos(a) * R, z = c.z + Math.sin(a) * R, h = P.hut(i); h.position.set(x, heightAt(x, z), z); const th = Math.PI - a; h.rotation.y = th; h.scale.setScalar(i % 3 === 0 ? 1.12 : 1); G.add(h); this.pl.colliders.push({ x, z, r: 2.25 * h.scale.x, gap: -th, on }); }
    const pts = []; for (let k = 0; k <= 22; k++) { const a = .85 + k / 22 * 4.9; pts.push([c.x + Math.cos(a) * 21.5, c.z + Math.sin(a) * 21.5]); } G.add(P.fence(pts));
    const y = heightAt(c.x, c.z), h = P.hearth(.55); h.position.set(c.x, y, c.z); G.add(h); this.vHeat = h.userData.heat; this.fVil = this.fx.fire(.6, 1.8, { sparks: 130, smoke: 32, power: 1.25 }); this.fVil.group.position.set(c.x, y, c.z); this.pl.colliders.push({ x: c.x, z: c.z, r: .85, on });
    // shrine with the roped bronze vessel
    const s = this.shrine = V(c.x + 5.2, 0, c.z - 4.6); s.y = heightAt(s.x, s.z); const pl = P.stool(); pl.scale.set(1.5, 1.55, 1.5); pl.position.copy(s); G.add(pl); const pot = this.pot = P.ropedPot(); pot.scale.setScalar(1.0); pot.position.set(s.x, s.y + .565, s.z); G.add(pot); this.pl.colliders.push({ x: s.x, z: s.z, r: .4, on });
    const put = (o, pose, x, z, look, role) => { const f = new Figure(o); f.root.position.set(x, heightAt(x, z), z); f.root.rotation.y = Math.atan2(look.x - x, look.z - z); f.set({ ...pose }); G.add(f.root); f.root.traverse(m => m.layers.set(1)); f.role = role; f.home = V(x, 0, z); f.seed = x * 3.1 + z; this.villagers.push(f); this.pl.colliders.push({ x, z, r: .32, on }); return f; };
    const at = (a, r) => [c.x + Math.cos(a) * r, c.z + Math.sin(a) * r], W = CAST.woman, M = CAST.man;
    const [ex, ez] = [s.x + .3, s.z - 1.0]; this.elder = put(CAST.elder, { ...POSES.stool, hips: [0, .48, -.04] }, ex, ez, V(c.x, 0, c.z), 'elder'); const es = P.stool(); es.position.set(ex, heightAt(ex, ez), ez); G.add(es);
    for (const [k, a] of [[0, 2.5], [1, 2.95], [2, 3.4]]) { const [x, z] = at(a, 3.3); const f = put({ ...M, tone: [[.09, .04, .023], [.12, .058, .032], [.075, .034, .02]][k], cloth: [[.35, .16, .07], [.5, .44, .34], [.10, .11, .17]][k] }, POSES.ground, x, z, c, 'drum'); const u = P.pot(.17); u.position.set(0, 0, .36); f.root.add(u); f.k = k; }
    for (let k = 0; k < 4; k++) { const [x, z] = at(5.0 + k * .42, 4.1); const f = put({ ...W, cloth: [[.045, .06, .16], [.42, .10, .05], [.06, .06, .13], [.55, .42, .18]][k], tone: [[.10, .046, .026], [.13, .062, .034], [.085, .038, .022], [.11, .052, .03]][k], scale: .95 - k * .012 }, POSES.stand, x, z, c, 'dance'); f.k = k; }
    for (const [k, a, r, o] of [[0, 1.1, 5.2, M], [1, 1.42, 5.0, W], [2, .6, 6.5, M]]) { const [x, z] = at(a, r); put({ ...o, tone: [[.11, .05, .028], [.09, .042, .025], [.125, .06, .034]][k], cloth: [[.6, .55, .45], [.5, .2, .09], [.16, .08, .05]][k] }, k === 2 ? POSES.staff : POSES.stand, x, z, k < 2 ? V(...[at([1.42, 1.1][k], 5)[0], 0, at([1.42, 1.1][k], 5)[1]]) : c, 'talk'); }
    const r = rng(17); for (let i = 0; i < 9; i++) { const a = i * .7 + .2, R = 10.6 + r() * 1.2, [x, z] = at(a, R), q = P.pot(.14 + r() * .13); q.position.set(x, heightAt(x, z), z); q.rotation.y = r() * 6; G.add(q); }
    const [yx, yz] = at(5.6, 9.2), yams = new THREE.Group(); yams.position.set(yx, heightAt(yx, yz), yz); for (let i = 0; i < 16; i++) { const t = new THREE.Mesh(new THREE.CapsuleGeometry(.075, .32, 6, 14), P.MAT.bark); t.castShadow = t.receiveShadow = true; const row = i < 8 ? 0 : i < 13 ? 1 : 2, k = i - [0, 8, 13][row]; t.position.set((k - [3.5, 2, 1][row]) * .155, .07 + row * .13, r() * .05); t.rotation.set(Math.PI / 2, 0, (r() - .5) * .16); yams.add(t); } G.add(yams);
    this.fence = true;
  }

  // Puts the world into the state each chapter begins with.
  reset(i) {
    this.run = (this.run || 0) + 1; this._saySeq++; this.ticks.clear(); this.cine = null; this.audio.stopVoice(); this.ui.cinema(false); this.marks = []; this.ui.say(''); this.ui.prompt(null); this.ui.objective(null); for (const k of ['card', 'rhythm', 'heat', 'day', 'end', 'note', 'free']) this.ui.show(k, false);
    const E = this.E, done = i >= 3; Object.assign(E, { hour: 6.55, cover: .5, mist: 1, fog: 1, haze: 1, wind: .45, wither: 0, rain: 0, level: done ? -1 : 0, sink: done ? .6 : 1.5, land: done ? 1 : 0, exp: 1, warm: 0, sat: 1.05, dry0: done ? 600 : i === 2 ? 7 : 0, dry1: 0, dry2: 0, dry3: 0, grn0: done ? 600 : 0, beam: 0, open: 0, motes: done ? 1 : 0, birds: done ? 1 : 0, vig: .32, bloom: .075 });
    this.rope.visible = i < 2; this.forgeG.visible = i >= 2 && i < 4; this.fForge.k.value = this.forgeG.visible ? .5 : 0; this.forge.userData.heat.value = .7; this.eri.root.visible = false; this.smith.root.visible = true; this.ofoSmith.visible = false;
    this.hearths.forEach(h => { h.f.k.value = done && i < 4 ? .45 : 0; h.heat.value = done && i < 4 ? .7 : 0; }); this.fSky.k.value = 0; this.fBowl.k.value = 0; this.bowl.visible = false; this.carry = 0;
    this.gravesG.visible = i >= 4; this.nri.root.visible = false; this.firstYam.userData.grow.value = this.firstEde.userData.grow.value = i > 4 ? 1 : 0; this.firstYam.userData.stake.visible = i > 4; this.fieldG.visible = i >= 4; this.crops.forEach(c => { c.done = i > 4; c.grow = c.c.userData.grow.value = i > 4 ? 1 : 0; if (c.c.userData.stake) c.c.userData.stake.visible = i > 4; });
    this.villageG.visible = i >= 5; this.fVil.k.value = i >= 5 ? 1 : 0; this.vHeat.value = i >= 5 ? .9 : 0; this.ofo.visible = false; this.look.fade.value = 1; this.look.white.value = 0; this.fov = null;
    const clr = [[PLACE.forge, 3.3, i < 4], ...PLACE.hearths.map(p => [p, 1.1, i < 4]), [PLACE.graves, 2.3, i >= 4], [PLACE.field, 5.6, i >= 4], [PLACE.village, 9.5, i >= 5], [PLACE.mound, 2.6, true]]; clr.forEach(([p, r, on], k) => uClear.value[k].set(p.x, p.z, on ? r : -9));
    this.pl.enabled = true; this.pl.frozenLook = false; this.pl.pos.set(0, 5, 0); this.pl.free = null; this.post.first = true; this.holding = false; this.ended = false; this.roam = false; this.focus = 0; this.smith.look = null; this.elder.look = null;
  }
  async go(i, cont = false) { const soft = cont && (i === 1 || i === 2), k = soft && { E: { ...this.E }, p: this.pl.pos.clone(), y: this.pl.yaw, pt: this.pl.pitch, f: this.look.fade.value, w: this.look.white.value }; this.reset(i); if (soft) { Object.assign(this.E, k.E); this.pl.pos.copy(k.p); this.pl.sy = k.p.y; this.pl.yaw = k.y; this.pl.pitch = k.pt; this.look.fade.value = k.f; this.look.white.value = k.w; this.post.first = false; } this.soft = soft; const run = this.run; this.chapter = i; this.onChapter?.(i); await this['ch_' + CHAPTERS[i][0]](); if (run === this.run && i + 1 < CHAPTERS.length) this.go(i + 1, true); }

  // ==== 1. The descent ==============================================================
  async ch_descent() {
    const { pl, E, audio } = this; audio.score('sky'); Object.assign(E, { hour: 6.62, cover: .70, mist: .6, fog: .8, wind: .7 }); pl.put(0, 0); pl.face(200, 2, -60); const ground = pl.pos.y; let y = 2350; pl.free = { y }; pl.enabled = false; pl.pitch = -.18;
    this.fade(false, 3); this.title('One', 0);
    let sp = 0; const fall = this.until(dt => { const h = y - ground, fast = pl.keys.Space || pl.act || pl.keys.TouchR; sp += ((fast ? 120 : 40) * clamp(h / 130 + .035) - sp) * (1 - Math.exp(-dt * 1.2)); y = Math.max(ground, y - sp * dt); pl.free = { y }; if (h < 1800) this.ui.prompt(h > 160 ? 'Hold to descend faster' : null, 0, pl.touch ? 'Hold' : 'Space'); return h < .02; });
    (async () => { await this.wait(4.6); await this.say('Before there were people, before there was a place to stand, there was Chukwu, and there was the sky.'); await this.say('And Chukwu let down a man named Eri.'); await this.say('He came with nothing beneath him, because beneath him there was nothing yet.'); })();
    await fall; this.ui.prompt(null); pl.free = null; pl.sy = ground; pl.shake = .5; audio.step_(1.6); await this.wait(1.2);
  }

  // ==== 2. The world of water ==========================================================
  async ch_water() {
    const { pl, E, audio } = this; if (!this.soft) { pl.put(0, 0); pl.face(20, 1, -14); } pl.enabled = true; audio.score('marsh'); this.env({ cover: .62, fog: 1, mist: 1, wind: .45 }, 4); await Promise.all([this.fade(false, 1.6), this.title('Two', 1)]);
    await this.say('An anthill. It was the only thing in all the world that was not water.');
    this.ui.objective('Step down and look for dry ground'); let far = 0, t = 0; await this.until(dt => { const d = Math.hypot(pl.pos.x, pl.pos.z); far = Math.max(far, d); if (d > 3) t += dt; return far > 9 && t > 5 || t > 18; }); pl.shake = .35; audio.splash(1.4);
    this.ui.objective(null); await this.say('The earth took hold of his feet. It was soft as pap, all the way down.'); await this.say('No seed could root in it. No house could stand on it. No fire would stay lit.');
    const top = PLACE.mound; this.ui.objective('Climb back up the anthill'); this.marks = [this.mark(top, 3.4)]; await this.until(() => Math.hypot(pl.pos.x, pl.pos.z) < 1.0); this.marks = []; this.ui.objective('Call to Chukwu');
    let called = false; await this.act('Hold to call out', null, { hold: 3.2, onHold: (p) => { if (!called) { called = true; audio.call(4.5); } pl.shake = Math.max(pl.shake, p * .35); E.wind = .45 + p * .5; E.open = Math.max(E.open, p * .35); } }); this.ui.objective(null);
    audio.score('none'); audio.thunder(1); pl.face(PLACE.forge.x, 24, PLACE.forge.z); this.look.white.value = .35; this.tween(1.4, t => this.look.white.value = .35 * (1 - t)); pl.shake = 1;
    const F = PLACE.forge, fy = heightAt(F.x, F.z), from = V(5.5, 3.6, 8.5); this.shot((t) => { const y = Math.max(1.2, 330 * Math.pow(1 - clamp((t - 1.2) / 6.2), 1.6)); this.look3(from.clone().add(V(-t * .12, 0, t * .08)), V(F.x, fy + lerp(y, .9, smooth(7.2, 9.5, t)), F.z), 55); });
    this.env({ open: 1, beam: 1.0, hour: 6.75 }, 3.5); this.say('And the sky answered.', 3.4); await this.wait(1.2);
    this.fSky.k.value = 1; await this.tween(6.2, t => { this.fSky.group.position.set(F.x, fy + 330 * Math.pow(1 - t, 1.6), F.z); this.fSky.k.value = .7 + .3 * t; }, t => t);
    audio.thunder(1.2); pl.shake = 1.3; this.look.white.value = .9; this.forgeG.visible = true; this.fForge.k.value = .9; this.forge.userData.heat.value = 1; this.fSky.k.value = 0; this.rope.visible = false; this.tween(2.4, t => this.look.white.value = .9 * (1 - t)); this.env({ dry0: 7, beam: .12, open: .55 }, 5);
    await this.wait(2.2); await this.say('A blacksmith from Ọka, which others call Awka. He brought charcoal. He brought fire. He brought the bellows, <em lang="ig">eko</em>.'); this.endShot(); pl.put(1.2, .4); pl.face(F.x, 1, F.z); this.env({ beam: 0, open: .3 }, 6);
  }

  // ==== 3. The bellows ==================================================================
  async ch_bellows() {
    const { pl, E, audio, ui } = this, F = PLACE.forge, u = this.forge.userData; if (!this.soft) { pl.put(1.6, .5); pl.face(F.x, 1, F.z); } this.ofoSmith.visible = false; audio.score('marsh'); await Promise.all([this.fade(false, 1.5), this.title('Three', 2)]);
    ui.objective('Go to the blacksmith'); this.marks = [this.mark(F, 1.9)]; this.smith.look = pl.pos; await this.until(() => dist(pl.pos, F) < 4.6); this.marks = []; this.say('“Sit. The water will not leave because you ask it. It will leave because you <em>work</em>.”', 5.5); await this.act('Take the bellows', F, { r: 3.6 }); ui.objective(null); this.smith.look = null;
    await this.fade(true, .7); this.eri.root.visible = true; pl.enabled = false; audio.score('forge'); let beat = 0, l = 1, side = -1, heat = .35, prog = 0, last = -9, clock = 0, combo = 0; const v = [1, 0];
    const cy = this.forgeG.position.y; this.shot((t) => { const a = 1.25 + Math.sin(t * .07) * .55 + prog * .5, R = lerp(3.5, 4.6, prog), c = V(F.x + .55 + Math.cos(a) * R, cy + lerp(.95, 1.9, prog) + .12 * Math.sin(t * .2), F.z + Math.sin(a) * R); this.look3(c, V(F.x + .55, cy + .72, F.z), 42); });
    ui.show('rhythm', true); ui.rhythm(0, side, heat, prog); this.fade(false, .8); let hinted = 0; const S0 = { ...E };
    await this.until(dt => {
      clock += dt; const L = pl.took('KeyA', 'ArrowLeft', 'MouseL', 'TouchL'), R = pl.took('KeyD', 'ArrowRight', 'MouseR', 'TouchR'); const press = L ? -1 : R ? 1 : 0;
      if (press) { const gap = clock - last, right = press !== side || last < 0, timed = gap > .34 && gap < 1.05; if (right) { side = press; last = clock; combo = timed ? combo + 1 : 0; heat = clamp(heat + (timed ? .085 : .025)); audio.whoosh(timed ? .8 : .4); beat++; } else { combo = 0; heat = clamp(heat - .03); } }
      heat = clamp(heat - dt * (.05 + .05 * heat)); prog = clamp(prog + dt * smooth(.40, .95, heat) / 24); if (clock > 9 && beat < 3 && !hinted) { hinted = 1; this.say(pl.touch ? 'Left, then right. Tap each side of the screen in turn, slow and even, like breathing.' : 'Left, then right. Press <b>A</b> and <b>D</b> in turn, slow and even, like breathing.', 5); }
      const k = 1 - Math.exp(-dt * 11); v[0] += ((side < 0 ? 0 : 1) - v[0]) * k; v[1] += ((side < 0 ? 1 : 0) - v[1]) * k; this.pump(v); this.fForge.k.value = lerp(.35, 1.25, heat); u.heat.value = lerp(.65, 1.25, heat); E.dry0 = lerp(7, 35, prog); E.hour = lerp(S0.hour, 7.35, prog); E.mist = lerp(S0.mist, .75, prog); ui.rhythm(clock - last, side, heat, prog); return prog >= 1;
    });
    ui.show('rhythm', false); await this.say('The fire breathed, and the water drew back from it like a frightened thing.', 5); await this.fade(true, .8); this.eri.root.visible = false; this.endShot(); pl.put(F.x + 2.6, F.z + 2.2); pl.face(F.x - 1, .9, F.z); this.fForge.k.value = .75; this.smith.look = pl.pos; await this.fade(false, .8);
    this.say('“One fire dries one field. Take this. There are three hearths standing in the marsh. Do not let it die.”', 6.5); await this.act('Take the embers', F, { r: 4 }); this.smith.look = null; this.carry = 1; this.bowl.visible = true; ui.show('heat', true); audio.chime();
    const left = new Set(this.hearths); let lit = 0, warned = 0; const obj = () => ui.objective('Carry fire to the three hearths. Water cools it quickly', `${lit} / 3`); obj();
    while (left.size) {
      this.marks = [...left].map(h => this.mark(h.p, 1.5)); let target = null;
      await this.until(dt => { const near = dist(pl.pos, F) < 4.2; if (this.carry > 0 || near) this.carry = clamp(this.carry - dt * (near ? -.6 : .0070 + .016 * clamp(pl.wet / .5))); if (this.carry <= 0 && !warned) { warned = 1; this.say('The embers have gone dark. Go back to the smith for more.', 4); this.marks = [this.mark(F, 1.9)]; } if (this.carry > .5 && warned) { warned = 0; this.marks = [...left].map(h => this.mark(h.p, 1.5)); } ui.heat(this.carry); target = this.carry > .02 && [...left].find(h => dist(pl.pos, h.p) < 2.3); return target; });
      let puff = 0; await this.act('Hold to feed the hearth', target.p, { r: 2.6, hold: 2.6, onHold: (p, dt) => { puff -= dt; if (puff <= 0) { puff = .62; audio.whoosh(.6); } target.f.k.value = p * .7; target.heat.value = p * .9; } });
      left.delete(target); lit++; this.carry = 1; obj(); const i = this.hearths.indexOf(target) + 1; pl.shake = .4; audio.chime(); target.f.k.value = 1.2; this.tween(6, t => { E['dry' + i] = 47 * t; target.f.k.value = lerp(1.2, .6, t); }); this.env({ hour: E.hour + .35, mist: E.mist - .12 }, 6); if (lit === 1) this.say('Steam rose. Under the steam there was ground.', 4); if (lit === 2) this.say('He walked, and for the first time his footsteps made a sound.', 4.4);
    }
    this.marks = []; ui.objective(null); ui.show('heat', false); await this.wait(1.6); await this.fade(true, 1); this.carry = 0; this.bowl.visible = false; this.fBowl.k.value = 0;
    // Pick the turn that keeps the rising camera clear of the trees.
    let a0 = 0, best = -1; for (let q = 0; q < 6.28; q += .1) { let m = 99; for (let u = 0; u < .75; u += .03) { const a = q + u * 1.9, R = lerp(26, 74, ease(clamp(u))); for (const c of pl.colliders) if (c.on) m = Math.min(m, Math.hypot(F.x + Math.cos(a) * R - c.x, F.z + Math.sin(a) * R - c.z)); } if (m > best) { best = m; a0 = q; } }
    audio.score('green'); this.shot((t) => { const u = t / 21, a = a0 + u * 1.9, R = lerp(26, 74, ease(clamp(u))), h = lerp(3.2, 25, ease(clamp(u * 1.05))); this.look3(V(F.x + Math.cos(a) * R, h, F.z + Math.sin(a) * R), V(F.x - 5, lerp(1.5, 3, u), F.z + 8), 52); }); await this.fade(false, 1.2);
    this.env({ dry0: 600, level: -1, sink: .6 }, 9); this.env({ hour: 9.3, mist: .12, cover: .42, open: 0, fog: .42 }, 12); await this.wait(2.2); this.env({ grn0: 600 }, 26); this.env({ land: 1 }, 15); this.env({ motes: 1, birds: 1 }, 6); await this.say('The water went into the river, and the river kept it.'); await this.say('And the earth, which had been waiting under there all that time, remembered what it was for.', 6.4); await this.wait(4.5); await this.fade(true, 1.4); this.endShot(); E.grn0 = 600;
  }
  pump(v) { const f = this.forge.userData; f.pump(v[0], v[1]); const M = this.eri.root, T = [0, 1].map(i => M.worldToLocal(this.forge.localToWorld(f.grip(i, v[i])))); T.forEach(q => { q.z -= .085; q.y += .015; }); this.eri.set({ handL: T[0].x > 0 ? T[0].toArray() : T[1].toArray(), handR: T[0].x > 0 ? T[1].toArray() : T[0].toArray(), spine: [.26, (v[0] - v[1]) * .07, 0], chest: [.16, (v[0] - v[1]) * .05, 0], elbL: [.7, -.6, -.5], elbR: [-.7, -.6, -.5], head: [.16, 0, 0] }); }

  // ==== 4. The staff of truth ===============================================================
  async ch_ofo() {
    const { pl, E, audio, ui } = this, F = PLACE.forge, T = PLACE.ofo; Object.assign(E, { hour: 9.4, mist: .22, cover: .40, fog: .75, wind: .5 }); audio.score('green'); pl.put(F.x + 3.2, F.z + 3); pl.face(T.x, 3, T.z); this.smith.look = pl.pos; await Promise.all([this.fade(false, 1.8), this.title('Four', 3)]);
    this.say('“I have dried your world, Eri. A smith does not work without a sign of his right to work.”', 6); const o = this.ofo, ox = T.x - 2.1, oz = T.z - 1.6; o.visible = true; o.position.set(ox, heightAt(ox, oz) + .10, oz); o.rotation.set(0, .6, 1.48); ui.objective('Find the ọfọ tree. Take the branch it has let fall'); this.marks = [this.mark(V(ox, 0, oz), 1.0)];
    await this.until(() => dist(pl.pos, { x: ox, z: oz }) < 6); this.say('Nobody cuts <em lang="ig">ọfọ</em>. The tree lets a branch fall when it is ready, and what falls is truth.', 6); await this.act('Pick up the ọfọ', { x: ox, z: oz }, { r: 2.2 }); audio.chime(); this.holding = true; this.marks = [this.mark(F, 1.9)]; ui.objective('Bring it to the blacksmith'); await this.until(() => dist(pl.pos, F) < 4.4); this.marks = []; await this.act('Give the ọfọ', F, { r: 4.4 }); this.holding = false; o.visible = false; this.ofoSmith.visible = true; audio.chime(); ui.objective(null);
    await this.say('So the smiths of Awka carry their authority to this day, and wherever Igbo people went, a smith from Awka had been there first.', 7); this.smith.look = null; await this.fade(true, 2);
  }

  // ==== 5. Yam and cocoyam =====================================================================
  async ch_silence() {
    const { pl, E, audio, ui } = this, g = PLACE.graves; Object.assign(E, { hour: 16.9, wither: 1, haze: 3.4, cover: .22, mist: .15, fog: 1.7, wind: .75, birds: 0, motes: .5, sat: .86, warm: .35 }); audio.score('grief'); pl.put(g.x + 24, g.z - 9); pl.face(g.x, 1, g.z); ui.say(''); this.look.fade.value = 1;
    await this.wait(.8); await this.say('While Eri lived, Chukwu fed his people from the sky, with <em lang="ig">azụ igwe</em>.', 5); await this.say('Then Eri died, and the sky stopped giving.', 4); await Promise.all([this.fade(false, 2.4), this.title('Five', 4)]);
    this.say('You are Nri, his son. The land is dry now, and it is empty, and everyone in it is hungry.', 6); ui.objective('Walk to the two mounds of earth'); this.marks = [this.mark(g, 1.4)]; await this.until(() => dist(pl.pos, g) < 11); this.marks = [];
    await this.say('Nri asked for food. The answer that came was the hardest thing ever asked of him.', 5.6); await this.say('His first son. His first daughter.', 4); ui.objective(null); await this.act('Hold to keep vigil', g, { r: 3.6, hold: 2 });
    await this.fade(true, 1.4); this.nri.root.visible = true; const gy = this.gravesG.position.y; this.shot(t => { const a = lerp(2.55, 1.75, ease(clamp(t / 40))); this.look3(V(g.x + Math.cos(a) * 5.0, gy + lerp(.75, 1.35, clamp(t / 34)), g.z + Math.sin(a) * 5.0), V(g.x + .7, gy + .62, g.z - .1), 44); }); this.fade(false, 1.6); ui.show('day', true);
    const H0 = 17.2; await this.tween(27, t => { const h = H0 + t * 24 * 12; E.hour = h % 24; const d = Math.min(12, 1 + Math.floor(t * 12)); ui.day(d, DAYS[(d - 1) % 4]); E.haze = lerp(3.4, 1.2, t); E.cover = lerp(.25, .74, t); }, t => t); ui.show('day', false);
    audio.thunder(.9); this.env({ hour: 17.2 - 0, rain: 1, cover: .78, mist: .7 }, 2.5); this.env({ warm: 0, sat: 1.05, fog: 1 }, 4); await this.say('Three weeks of four days. On the twelfth day it rained.', 4.6); audio.score('sky'); this.firstYam.userData.stake.visible = true;
    this.tween(13, t => { this.firstYam.userData.grow.value = t; this.firstEde.userData.grow.value = clamp(t * 1.15); }); this.env({ wither: .35 }, 14); await this.say('From the grave of the son rose <em lang="ig">ji</em>, the yam.', 5.2); await this.say('From the grave of the daughter rose <em lang="ig">ede</em>, the cocoyam.', 5.2); await this.wait(2.4); await this.fade(true, 1.6); this.endShot(); this.nri.root.visible = false;
    const fl = PLACE.field; Object.assign(E, { hour: 7.6, rain: .0, cover: .5, haze: 1, mist: .45, fog: .85, warm: .05 }); pl.put(fl.x + 1, fl.z - 10.5); pl.face(fl.x, .4, fl.z); audio.score('green'); await this.fade(false, 1.6); this.say('Nobody would go hungry for this again. He broke the first yam into pieces and called every household.', 6);
    let n = 0; ui.objective('Plant for every household', '0 / 12'); await this.until(dt => { let near = null, nd = 1.75; for (const c of this.crops) { if (!c.done) { const d = dist(pl.pos, c); if (d < nd) { nd = d; near = c; } } } this.ui.prompt(near ? 'Plant' : null); if (near && pl.took('KeyE', 'Act')) { near.done = true; n++; audio.plant(); if (near.c.userData.stake) near.c.userData.stake.visible = true; ui.objective('Plant for every household', `${n} / 12`); this.tween(9, t => near.c.userData.grow.value = t); E.wither = Math.max(0, .35 * (1 - n / 12)); } return n >= 12; });
    ui.prompt(null); ui.objective(null); this.env({ birds: 1, hour: 8.6 }, 6); await this.say('He could have named a price. He gave the yam to everyone, and asked only that no blood be spilled on the ground that feeds you.', 8); await this.wait(1.5); await this.fade(true, 2);
  }

  // ==== 6. The kingdom ==============================================================================
  async ch_nri() {
    const { pl, E, audio, ui } = this, c = PLACE.village; Object.assign(E, { hour: 18.9, cover: .28, mist: .28, fog: .8, wind: .3, birds: 0, motes: 1, exp: 1.25 }); audio.score('village'); pl.put(c.x + 21, c.z + 3); pl.face(c.x, 1.4, c.z); this.villagers.forEach(f => { if (f.role === 'talk' || f.role === 'elder') f.look = null; });
    await Promise.all([this.fade(false, 2.4), this.title('Six', 5)]); this.env({ hour: 20.4 }, 60); this.say('They called the town Nri. Its strength was not in soldiers. Its priests walked unarmed from town to town, and quarrels ended where they stood.', 8);
    const s = this.shrine; ui.objective('Walk through the village. See what stands at the shrine'); this.marks = [this.mark(s, 1.6)]; await this.until(() => dist(pl.pos, s) < 3.4); this.marks = []; this.elder.look = pl.pos; await this.act('Look closely', s, { r: 2.6 });
    ui.objective(null); const p = this.pot.position; this.shot(t => { const a = 1.0 + t * .16; this.look3(V(p.x + Math.cos(a) * .92, p.y + .36, p.z + Math.sin(a) * .92), V(p.x, p.y + .17, p.z), 32); }); this.focus = 1; this._saySeq++; ui.say(''); ui.show('note', true); this.audio.speak('note_bronze').catch(() => {}); await this.act('Step back', null); ui.show('note', false); this.audio.stopVoice(); this.focus = 0; this.endShot(); this.elder.look = null;
    this.say('Sit with them a while. When you are ready, go to the fire.', 4.5); ui.objective('Join them at the fire'); this.marks = [this.mark(c, 1.6)]; await this.until(() => dist(pl.pos, c) < 6); this.marks = []; await this.act('Sit by the fire', c, { r: 3.4 }); ui.objective(null);
    await this.fade(true, 1); const y = heightAt(c.x, c.z); this.shot(t => { const u = ease(clamp(t / 34)), a = 4.18 + t * .03, R = lerp(5.4, 38, u); this.look3(V(c.x + Math.cos(a) * R, y + lerp(1.35, 19, u), c.z + Math.sin(a) * R), V(c.x, y + lerp(1.0, 9, u * u), c.z), 48); }); this.fade(false, 1.4); await this.wait(2); await this.say('The water is still down there. Dig deep enough anywhere in this country and you will meet it.', 6.4); await this.say('But we are standing.', 4); await this.wait(9); ui.show('end', true); this.ended = true; await this.until(() => this.roam); 
  }
  freeRoam() { this.reset(5); this.chapter = 6; const c = PLACE.village; Object.assign(this.E, { hour: 16.8, cover: .4, mist: .25, fog: .8 }); this.pl.put(c.x + 7, c.z + 8.2); this.pl.face(c.x, 1.4, c.z); this.audio.score('village'); this.fade(false, 1.5); this.ui.show('free', true); this.onChapter?.(6); }

  // ---- per frame ----------------------------------------------------------------------------------------
  update(dt) {
    this.t += dt; for (const f of [...this.ticks]) if (this.ticks.has(f)) f(dt); this.pl.hit = {};
    const E = this.E, t = this.t, h = U.uHearth.value; h[0].z = E.dry0; h[0].w = E.grn0; h[1].z = E.dry1; h[2].z = E.dry2; h[3].z = E.dry3;
    U.uLevel.value = E.level; U.uSink.value = E.sink; U.uLand.value = E.land; U.uWither.value = E.wither; U.uWind.value = E.wind * (1 + .3 * Math.sin(t * .31) * Math.sin(t * .17)); U.uRain.value = E.rain; U.uCover.value = E.cover; U.uHaze.value = E.haze; U.uSkyOpen.value.set(PLACE.forge.x, PLACE.forge.z, 900, E.open);
    this.post.uMist.value = E.mist; this.post.uFog.value = E.fog; this.post.uBeam.value.set(PLACE.forge.x, PLACE.forge.z, 1.6, E.beam); this.look.exposure.value = E.exp; this.look.warm.value = E.warm; this.look.sat.value = E.sat; this.fx.uMotes.value = E.motes; this.fx.uBirds.value = E.birds;
    if (this.forgeG.visible && this.smith.root.visible) this.hammering(t);
    const cam = this.camera.position; for (const f of [this.smith, this.eri, this.nri]) if (f.root.visible && f.root.parent.visible) f.update(dt);
    if (this.villageG.visible) for (const f of this.villagers) { const d = Math.hypot(f.home.x - cam.x, f.home.z - cam.z); if (d < 70) { this.live(f, t, dt); f.update(dt); } }
    if (this.holding) { const c = this.camera, o = this.ofo; o.position.copy(c.localToWorld(V(.24, -.42, -.62))); o.quaternion.copy(c.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-.25, .3, -.18))); }
  }
  late() { // after the camera has settled
    if (this.bowl.visible) { const c = this.camera, b = Math.sin(this.pl.bob) * .008; c.updateMatrixWorld(); const p = c.localToWorld(V(.25, -.34 + b, -.60)); this.bowl.position.copy(p); this.bowl.rotation.set(0, this.pl.yaw, 0); this.bowl.userData.heat.value = lerp(.25, .92, this.carry); this.fBowl.k.value = this.carry > .02 ? lerp(.15, .9, this.carry) : 0; this.fBowl.group.position.copy(p).add(V(0, .06, 0)); }
  }
  hammering(t) {
    const c = (t * .82) % 4, f = this.smith; let y = .62; const cyc = c % 1; if (c < 3) { y = cyc < .55 ? lerp(.46, .98, ease(cyc / .55)) : cyc < .72 ? lerp(.98, .46, ((cyc - .55) / .17) ** 2) : .46 + .05 * Math.sin((cyc - .72) / .28 * 3.14); if (cyc >= .72 && !this.struck) { this.struck = true; if (dist(this.pl.pos, PLACE.forge) < 40) this.audio.clink(.10 * clamp(1.4 - dist(this.pl.pos, PLACE.forge) / 34, .06, 1)); } if (cyc < .5) this.struck = false; }
    const up = (y - .46) / .52; f.set({ handR: [-.30, y, .50 - up * .12], elbR: [-.9, -.1 + up * .3, -.4], wristR: [lerp(.75, -.25, up), 0, 0], handL: [-.02, .50, .46], elbL: [.9, -.3, -.2], spine: [.30 - up * .08, -.10, 0], chest: [.18 - up * .05, -.08, 0], head: f.look ? [0, 0, 0] : [.22, -.18, 0] });
  }
  live(f, t, dt) {
    const s = f.seed; if (f.role === 'drum') { const b = t * 9.2 / 3 * Math.PI + f.k * 1.1, l = Math.max(0, Math.sin(b)), r = Math.max(0, -Math.sin(b)); f.set({ handL: [.11, .37 + l * .13, .40], handR: [-.10, .36 + r * .13, .38], elbL: [.9, .1, -.3], elbR: [-.9, .1, -.3], head: [.12 + .07 * Math.sin(b * .5), Math.sin(t * .4 + s) * .3, 0], spine: [.20, Math.sin(b * .5) * .05, 0] }); }
    if (f.role === 'dance') { const b = t * 9.2 / 6 * Math.PI, k = Math.sin(b + 0), d = Math.abs(k), sw = Math.sin(b * .5); f.set({ hips: [k * .035, .885 - .035 * d, -.05], hipR: [.24, k * .10, k * .05], spine: [.16, -k * .10, -k * .05], chest: [.10, -k * .12, 0], head: [-.25, k * .10, 0], footL: [.13, .085 + Math.max(0, k) * .07, .05], footR: [-.13, .085 + Math.max(0, -k) * .07, .02], handL: [.34, .98 + .07 * sw, .26 + k * .07], handR: [-.34, .98 - .07 * sw, .26 - k * .07], elbL: [.9, -.2, -.5], elbR: [-.9, -.2, -.5] }); const c = PLACE.village, a = 5.0 + f.k * .42 + Math.sin(t * .12) * .5, x = c.x + Math.cos(a) * 4.1, z = c.z + Math.sin(a) * 4.1; f.root.position.set(x, heightAt(x, z), z); f.root.rotation.y = Math.atan2(c.x - x, c.z - z); }
    if (f.role === 'talk') { const g = Math.sin(t * .7 + s), q = Math.max(0, Math.sin(t * .23 + s)); if (!f.pose.staff) f.set({ hips: [g * .012, .952, 0], handL: [.27 - q * .04, .93 + q * .20, .11 + q * .20], head: [.03 * g, .12 * Math.sin(t * .31 + s), 0], chest: [0, .04 * g, 0] }); }
    if (f.role === 'elder') f.set({ head: f.look ? [0, 0, 0] : [.05, .2 * Math.sin(t * .2), 0] });
  }
}
