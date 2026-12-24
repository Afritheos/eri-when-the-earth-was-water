// Everything heard is synthesised: ambience, fire, bellows, and a small Igbo
// ensemble (udu pot drum, ogene bell, ekwe slit drum, oja flute, voices).
import { clamp, lerp, U } from './shared.js';
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const BELL = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1]; // the 12/8 time-line shared across West Africa
export class Audio {
  constructor() { this.on = false; this.mood = 'none'; this.vol = .8; this.levels = {}; }
  start() {
    if (this.on) { this.ctx.resume(); return; } const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)(); this.on = true;
    this.master = C.createGain(); this.master.gain.value = this.vol; const lim = C.createDynamicsCompressor(); lim.threshold.value = -12; lim.ratio.value = 5; this.master.connect(lim).connect(C.destination);
    this.rev = C.createConvolver(); const n = C.sampleRate * 3.4, ir = C.createBuffer(2, n, C.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += (Math.random() * 2 - 1 - lp) * lerp(.75, .10, t); d[i] = lp * Math.pow(1 - t, 3.2); } } this.rev.buffer = ir; const rg = C.createGain(); rg.gain.value = .55; this.rev.connect(rg).connect(this.master);
    const nb = this.noise = C.createBuffer(1, C.sampleRate * 4, C.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.amb = { wind: this.loop('bandpass', 340, .6), water: this.loop('lowpass', 520, .3), air: this.loop('bandpass', 1500, .4), fire: this.loop('lowpass', 420, .5), rain: this.loop('highpass', 1900, .3) };
    this.music = C.createGain(); this.music.gain.value = .8; this.music.connect(this.master); const ms = C.createGain(); ms.gain.value = .55; this.music.connect(ms).connect(this.rev);
    this.step = 0; this.next = C.currentTime + .2; this.timer = setInterval(() => this.tick(), 50);
  }
  loop(type, f, q) { const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noise; s.loop = true; const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = C.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.master); s.start(0, Math.random() * 3); return { g, b }; }
  set(name, v, t = 1) { if (this.on) this.amb[name].g.gain.setTargetAtTime(v, this.ctx.currentTime, t); }
  volume(v) { this.vol = v; if (this.on) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .1); }
  ambience(st) { // st: {alt, wet, fire, day, green}
    if (!this.on) return; const T = U.uTime.value, gust = .6 + .4 * Math.sin(T * .37) * Math.sin(T * .23 + 1);
    this.set('wind', (.05 + .22 * clamp(st.alt / 700) + .05 * U.uWind.value) * gust); this.amb.wind.b.frequency.setTargetAtTime(260 + 320 * gust + st.alt * .18, this.ctx.currentTime, .6);
    this.set('water', .16 * st.wet * (.75 + .25 * Math.sin(T * .9))); this.set('air', .012 * st.day * (1 - clamp(st.alt / 200))); this.set('fire', st.fire * .28); this.set('rain', U.uRain.value * .16);
    const now = this.ctx.currentTime, low = st.alt < 60;
    if (st.fire > .04 && Math.random() < .25 * st.fire + .04) this.crackle(now, st.fire);
    if (low && Math.random() < .05 * st.wet) this.frog(now); if (low && Math.random() < .035 * U.uNight.value) this.cricket(now); if (low && st.green > .5 && Math.random() < .010 * st.day) this.bird(now); if (low && st.wet > .3 && Math.random() < .03) this.drip(now);
  }
  env(g, t, a, p, d) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(.0001, t + a + d); }
  tone(type, f, t, a, p, d, out = this.master, bend) { const C = this.ctx, o = C.createOscillator(), g = C.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (bend) o.frequency.exponentialRampToValueAtTime(bend[0], t + bend[1]); this.env(g, t, a, p, d); o.connect(g).connect(out); o.start(t); o.stop(t + a + d + .05); return o; }
  burst(type, f, q, t, a, p, d, out = this.master, bend) { const C = this.ctx, s = C.createBufferSource(), b = C.createBiquadFilter(), g = C.createGain(); s.buffer = this.noise; b.type = type; b.frequency.setValueAtTime(f, t); if (bend) b.frequency.exponentialRampToValueAtTime(bend[0], t + bend[1]); b.Q.value = q; this.env(g, t, a, p, d); s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 3); s.stop(t + a + d + .05); }
  pan(v) { const p = this.ctx.createStereoPanner(); p.pan.value = v; p.connect(this.master); p.connect(this.rev); return p; }
  crackle(t, k) { this.burst('bandpass', 900 + Math.random() * 3800, 5, t + Math.random() * .1, .001, .18 * k + Math.random() * .2 * k, .012 + Math.random() * .03); }
  frog(t) { const p = this.pan(Math.random() * 2 - 1), f = 150 + Math.random() * 260, v = .008 + Math.random() * .018, n = 2 + Math.random() * 5 | 0; for (let i = 0; i < n; i++) this.tone('sawtooth', f, t + i * .085, .008, v, .05, p, [f * .8, .05]); }
  cricket(t) { const p = this.pan(Math.random() * 2 - 1), f = 3900 + Math.random() * 1300; for (let i = 0; i < 7; i++) this.tone('sine', f, t + i * .042, .006, .007, .022, p); }
  bird(t) { const p = this.pan(Math.random() * 2 - 1); let f = 1700 + Math.random() * 1900; for (let i = 0, n = 2 + Math.random() * 5 | 0; i < n; i++) { this.tone('sine', f, t + i * .14, .015, .014, .09, p, [f * (1.1 + Math.random() * .35), .08]); f *= .9 + Math.random() * .2; } }
  drip(t) { const p = this.pan(Math.random() * 2 - 1), f = 500 + Math.random() * 800; this.tone('sine', f, t, .003, .02, .10, p, [f * 1.9, .07]); }
  // actions
  whoosh(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('bandpass', 260, .9, t, .10, .34 * k, .34, this.master, [780, .22]); this.burst('lowpass', 170, .6, t, .06, .55 * k, .40); this.udu(t, .55 * k, 0); }
  splash(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('bandpass', 700 + Math.random() * 500, .8, t, .015, .12 * k, .22, this.master, [300, .2]); this.burst('highpass', 2600, .5, t + .03, .02, .025 * k, .18); }
  step_(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('lowpass', 380 + Math.random() * 180, .7, t, .006, .16 * k, .075); this.burst('bandpass', 2100, .7, t + .01, .01, .022 * k, .07); }
  clink(v = .12) { if (!this.on) return; const t = this.ctx.currentTime, p = this.pan(-.2); [1, 2.32, 3.87, 5.6].forEach((r, i) => this.tone('sine', 1380 * r * (1 + Math.random() * .004), t, .001, v / (1 + i), .5 / (1 + i * .8), p)); this.burst('highpass', 3000, 1, t, .001, v, .02, p); }
  thunder(v = .8) { if (!this.on) return; const t = this.ctx.currentTime; for (let i = 0; i < 5; i++) this.burst('lowpass', 210 - i * 28, .5, t + i * .22 + Math.random() * .2, .05, v * (1 - i * .15), 1.3 + i * .55, i % 2 ? this.rev : this.master); }
  chime() { if (!this.on) return; const t = this.ctx.currentTime; this.ogene(t, .10, 0); this.ogene(t + .19, .08, 1); }
  plant() { if (!this.on) return; const t = this.ctx.currentTime; this.burst('lowpass', 300, .8, t, .01, .4, .16); this.udu(t, .4, 1); }
  call(dur = 3) { if (!this.on) return; const t = this.ctx.currentTime; this.voice(50, t, dur, .11); this.voice(57, t + .25, dur, .09); this.voice(62, t + .7, dur, .07); }
  // instruments
  udu(t, v, high) { const f = high ? 176 : 82; this.tone('sine', f * 1.7, t, .003, v * .8, high ? .16 : .40, this.music, [f, .055]); this.tone('sine', f * 2.02, t, .002, v * .18, .09, this.music); this.burst('bandpass', high ? 1400 : 520, 1.4, t, .001, v * .25, .03, this.music); if (!high && Math.random() < .25) this.tone('sine', f * .9, t + .10, .03, v * .25, .22, this.music, [f * 1.5, .16]); }
  ogene(t, v, high) { const f = high ? 742 : 548; [1, 2.71, 5.15, 6.9].forEach((r, i) => this.tone(i ? 'sine' : 'triangle', f * r, t, .001, v / (1 + i * 1.3), .42 / (1 + i * .6), this.music)); this.burst('highpass', 4000, .7, t, .001, v * .3, .012, this.music); }
  ekwe(t, v, high) { const f = high ? 498 : 372; this.tone('triangle', f, t, .001, v, .075, this.music, [f * .93, .05]); this.burst('bandpass', f * 2.1, 5, t, .001, v * .5, .04, this.music); }
  shaker(t, v) { this.burst('highpass', 5200, .7, t, .012, v, .035, this.music); }
  oja(m, t, d, v, from) { const C = this.ctx, g = C.createGain(), o = C.createOscillator(), o2 = C.createOscillator(), vb = C.createOscillator(), vg = C.createGain(), h = C.createGain(); const f = mtof(m); o.type = 'sine'; o2.type = 'triangle'; h.gain.value = .22; for (const x of [o, o2]) { x.frequency.setValueAtTime(mtof(from ?? m - 1), t); x.frequency.exponentialRampToValueAtTime(f, t + .07); } vb.frequency.value = 5.1; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * .010, t + Math.min(.6, d)); vb.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + .06); g.gain.setValueAtTime(v * .85, t + d * .7); g.gain.linearRampToValueAtTime(.0001, t + d); o.connect(g); o2.connect(h).connect(g); g.connect(this.music); const e = t + d + .05; for (const x of [o, o2, vb]) { x.start(t); x.stop(e); } this.burst('bandpass', f * 2, 3, t, .03, v * .35, d * .8, this.music); }
  voice(m, t, d, v) { const C = this.ctx, out = C.createGain(); out.gain.setValueAtTime(.0001, t); out.gain.linearRampToValueAtTime(v, t + d * .35); out.gain.setValueAtTime(v, t + d * .65); out.gain.linearRampToValueAtTime(.0001, t + d); out.connect(this.music); const F = [[420, 7, 1], [780, 9, .5], [2500, 11, .08]].map(([f, q, a]) => { const b = C.createBiquadFilter(), g = C.createGain(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = a; b.connect(g).connect(out); return b; }); for (let k = 0; k < 4; k++) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = (k - 1.5) * 7 + Math.random() * 4; const l = C.createOscillator(), lg = C.createGain(); l.frequency.value = 4 + Math.random() * 1.6; lg.gain.value = 5; l.connect(lg).connect(o.detune); l.start(t); l.stop(t + d + .1); F.forEach(b => o.connect(b)); o.start(t); o.stop(t + d + .1); } }

  score(m) { if (this.mood !== m) { this.mood = m; this.step = 0; if (this.on) this.next = Math.max(this.next, this.ctx.currentTime + .15); } }
  tick() {
    const C = this.ctx; if (C.state !== 'running') return; if (this.next < C.currentTime - .5) this.next = C.currentTime + .05;
    const bpm = { forge: 9.6, green: 8.6, village: 9.2 }[this.mood] || 4; // twelfth-notes per second
    while (this.next < C.currentTime + .18) { this.play(this.mood, this.step++, this.next); this.next += 1 / bpm; }
  }
  play(m, s, t) {
    const b = s % 12, bar = s / 12 | 0, R = Math.random, P = [62, 64, 67, 69, 72, 74, 76, 79]; // D-based pentatonic
    const drums = (k) => { if (BELL[b]) this.ogene(t, .040 * k, b === 0 || b === 7); if (b % 3 === 0) this.udu(t, (b === 0 ? .42 : .26) * k, b === 6 || b === 9 ? 1 : 0); if ([2, 5, 8, 10, 11].includes(b) && R() < .75) this.udu(t, .17 * k, 1); if ([1, 4, 5, 7, 10].includes(b) && bar % 4 > 0) this.ekwe(t, .075 * k, b % 2); this.shaker(t, (b % 3 === 0 ? .022 : .010) * k); };
    const flute = (every, prob, oct = 12, v = .055) => { if (s % every === 0 && R() < prob) { let i = 2 + R() * 4 | 0, tt = t; for (let k = 0, n = 2 + R() * 4 | 0; k < n; k++) { const d = [.28, .42, .56, 1.2][R() * 4 | 0] * (k === n - 1 ? 1.7 : 1); this.oja(P[i] + oct, tt, d, v, P[clamp(i + (R() < .5 ? -1 : 1), 0, 7)] + oct); tt += d * .92; i = clamp(i + [-2, -1, -1, 1, 1, 2][R() * 6 | 0], 0, 7); } } };
    const pad = (every, ch, v) => { if (s % every === 0) ch[(s / every | 0) % ch.length].forEach((n, i) => this.voice(n, t + i * .12, every / 4 * 1.25, v)); };
    if (m === 'sky') { pad(24, [[50, 57, 62], [48, 55, 64], [45, 57, 60], [43, 55, 62]], .034); flute(28, .7, 12, .045); }
    if (m === 'marsh') { pad(40, [[38, 50], [38, 45], [36, 48]], .040); flute(36, .75, 0, .05); if (s % 44 === 20) this.udu(t, .22, 0); }
    if (m === 'forge') { drums(1); if (s % 48 === 0) pad(48, [[50, 57], [48, 55]], .03); }
    if (m === 'green') { drums(.72); if (s % 24 === 0) [[50, 57, 62, 66], [55, 59, 62, 67], [47, 57, 62, 66], [45, 57, 61, 64]][bar / 2 % 4 | 0].forEach((n, i) => this.voice(n, t + i * .03, 3.0, .030)); flute(24, .85, 12, .06); }
    if (m === 'grief') { pad(36, [[38, 45, 50], [36, 43, 51], [38, 45, 53]], .042); flute(32, .65, 0, .05); }
    if (m === 'village') { drums(.85); flute(24, .8, 12, .05); if (s % 48 === 24) { [62, 64, 67, 64, 62].forEach((n, i) => { this.voice(n, t + i * .33, .5, .045); this.voice(n - 5, t + i * .33, .5, .03); }); } }
  }
}
