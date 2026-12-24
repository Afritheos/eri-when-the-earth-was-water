// Everything musical & ambient is synthesised: rich Igbo ensemble (udu pot drum,
// ogene twin gong, ekwe slit drum, ichaka gourd rattle, oja wooden flute,
// ubo-aka thumb-piano, warm vocal choir) + bilingual African voiceover (English / Igbo).
import { clamp, lerp, U } from './shared.js';

const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const BELL = [1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1]; // West African 12/8 timeline

export class Audio {
  constructor() {
    this.on = false;
    this.mood = 'none';
    this.vol = .82;
    this.voiceVol = 1.0;
    this.voiceLang = 'en'; // 'en' | 'ig' | 'off'
    this.levels = {};
    this._voCache = new Map();
    this._voCur = null;
    this._voSeq = 0;
  }

  start() {
    if (this.on) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.on = true;

    // Master chain: warm low-shelf + gentle high smoothing + glue compressor
    this.master = C.createGain();
    this.master.gain.value = this.vol;
    const warmShelf = C.createBiquadFilter();
    warmShelf.type = 'lowshelf'; warmShelf.frequency.value = 115; warmShelf.gain.value = 2.4;
    const airSmooth = C.createBiquadFilter();
    airSmooth.type = 'highshelf'; airSmooth.frequency.value = 5600; airSmooth.gain.value = -3.2;
    const lim = C.createDynamicsCompressor();
    lim.threshold.value = -13; lim.knee.value = 12; lim.ratio.value = 4.5; lim.attack.value = .008; lim.release.value = .18;
    this.master.connect(warmShelf).connect(airSmooth).connect(lim).connect(C.destination);

    // Warm open-air / wooden-space stereo reverb
    this.rev = C.createConvolver();
    const n = Math.floor(C.sampleRate * 3.2), ir = C.createBuffer(2, n, C.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / n;
        lp += (Math.random() * 2 - 1 - lp) * lerp(.55, .07, t);
        d[i] = lp * Math.pow(1 - t, 3.0) * (i < 420 ? i / 420 : 1);
      }
    }
    this.rev.buffer = ir;
    const rg = C.createGain(); rg.gain.value = .48;
    this.rev.connect(rg).connect(this.master);

    // Pre-baked white noise buffer
    const nb = this.noise = C.createBuffer(1, C.sampleRate * 4, C.sampleRate), nd = nb.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    // Duckable ambience & music buses so narrator voiceover sits effortlessly in front
    this.musicDuck = C.createGain();
    this.musicDuck.gain.value = 1;
    this.musicDuck.connect(this.master);

    this.ambBus = C.createGain();
    this.ambBus.gain.value = 1;
    this.ambBus.connect(this.musicDuck);

    this.amb = {
      wind: this.loop('bandpass', 330, .6),
      water: this.loop('lowpass', 480, .35),
      air: this.loop('bandpass', 1450, .4),
      fire: this.loop('lowpass', 390, .55),
      rain: this.loop('highpass', 1850, .35),
    };

    this.music = C.createGain();
    this.music.gain.value = .82;
    this.music.connect(this.musicDuck);
    const ms = C.createGain(); ms.gain.value = .52;
    this.music.connect(ms).connect(this.rev);

    // Voiceover bus (bypasses musicDuck; subtle warm room tail)
    this.voBus = C.createGain();
    this.voBus.gain.value = this.voiceVol;
    this.voBus.connect(this.master);
    const voRev = C.createGain(); voRev.gain.value = .14;
    this.voBus.connect(voRev).connect(this.rev);

    this.step = 0;
    this.next = C.currentTime + .2;
    this.timer = setInterval(() => this.tick(), 45);
  }

  loop(type, f, q) {
    const C = this.ctx, s = C.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q;
    const g = C.createGain(); g.gain.value = 0;
    s.connect(b).connect(g).connect(this.ambBus);
    s.start(0, Math.random() * 3);
    return { g, b };
  }

  set(name, v, t = 1) { if (this.on) this.amb[name].g.gain.setTargetAtTime(v, this.ctx.currentTime, t); }
  volume(v) { this.vol = v; if (this.on) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .1); }
  setVoiceVolume(v) { this.voiceVol = v; if (this.on && this.voBus) this.voBus.gain.setTargetAtTime(v, this.ctx.currentTime, .08); }
  setVoiceLang(lang) {
    this.voiceLang = lang;
    if (lang === 'off') this.stopVoice();
  }

  duck(on) {
    if (!this.on || !this.musicDuck) return;
    const now = this.ctx.currentTime;
    this.musicDuck.gain.setTargetAtTime(on ? .44 : 1.0, now, on ? .18 : .45);
  }

  stopVoice() {
    this._voSeq++;
    if (this._voCur) {
      try { this._voCur.stop(); } catch {}
      try { this._voCur.disconnect(); } catch {}
      this._voCur = null;
    }
    this.duck(false);
  }

  // Plays a pre-generated English or native Igbo voiceover clip from ./vo/<lang>/<id>.mp3
  // Returns actual clip duration in seconds (or null if voice is off / unavailable).
  async speak(id) {
    if (!id || this.voiceLang === 'off' || this.voiceVol <= .01) return null;
    this.start();
    if (this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch {} }
    const seq = ++this._voSeq;
    if (this._voCur) { try { this._voCur.stop(); } catch {} this._voCur = null; }
    const lang = this.voiceLang === 'ig' ? 'ig' : 'en';
    const key = `${lang}/${id}`;
    const url = lang === 'ig' ? `./vo/ig/${id}.mp3` : `./vo/${id}.mp3`;
    let buf = this._voCache.get(key);
    if (!buf) {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        if (seq !== this._voSeq) return null;
        buf = await this.ctx.decodeAudioData(arr);
        this._voCache.set(key, buf);
      } catch {
        return null;
      }
    }
    if (seq !== this._voSeq) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1.08, this.ctx.currentTime);
    src.connect(g).connect(this.voBus);
    this._voCur = src;
    this.duck(true);
    src.onended = () => {
      if (this._voCur === src) {
        this._voCur = null;
        this.duck(false);
      }
    };
    src.start(this.ctx.currentTime + .04);
    return buf.duration;
  }

  ambience(st) { // st: {alt, wet, fire, day, green}
    if (!this.on) return;
    const T = U.uTime.value, gust = .6 + .4 * Math.sin(T * .37) * Math.sin(T * .23 + 1);
    this.set('wind', (.045 + .21 * clamp(st.alt / 700) + .05 * U.uWind.value) * gust);
    this.amb.wind.b.frequency.setTargetAtTime(250 + 310 * gust + st.alt * .18, this.ctx.currentTime, .6);
    this.set('water', .15 * st.wet * (.75 + .25 * Math.sin(T * .9)));
    this.set('air', .012 * st.day * (1 - clamp(st.alt / 200)));
    this.set('fire', st.fire * .26);
    this.set('rain', U.uRain.value * .16);
    const now = this.ctx.currentTime, low = st.alt < 60;
    if (st.fire > .04 && Math.random() < .26 * st.fire + .04) this.crackle(now, st.fire);
    if (low && Math.random() < .045 * st.wet) this.frog(now);
    if (low && Math.random() < .038 * U.uNight.value) this.cricket(now);
    if (low && st.green > .5 && Math.random() < .012 * st.day) this.bird(now);
    if (low && st.wet > .3 && Math.random() < .028) this.drip(now);
  }

  env(g, t, a, p, d) {
    g.gain.setValueAtTime(.0001, t);
    g.gain.linearRampToValueAtTime(p, t + a);
    g.gain.exponentialRampToValueAtTime(.0001, t + a + d);
  }
  tone(type, f, t, a, p, d, out = this.ambBus, bend) {
    const C = this.ctx, o = C.createOscillator(), g = C.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (bend) o.frequency.exponentialRampToValueAtTime(bend[0], t + bend[1]);
    this.env(g, t, a, p, d); o.connect(g).connect(out); o.start(t); o.stop(t + a + d + .05); return o;
  }
  burst(type, f, q, t, a, p, d, out = this.ambBus, bend) {
    const C = this.ctx, s = C.createBufferSource(), b = C.createBiquadFilter(), g = C.createGain();
    s.buffer = this.noise; b.type = type; b.frequency.setValueAtTime(f, t);
    if (bend) b.frequency.exponentialRampToValueAtTime(bend[0], t + bend[1]);
    b.Q.value = q; this.env(g, t, a, p, d); s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 3); s.stop(t + a + d + .05);
  }
  pan(v, out = this.ambBus) {
    const p = this.ctx.createStereoPanner(); p.pan.value = v; p.connect(out); p.connect(this.rev); return p;
  }

  // Natural soundscape details
  crackle(t, k) { this.burst('bandpass', 950 + Math.random() * 3900, 5.5, t + Math.random() * .1, .001, .16 * k + Math.random() * .19 * k, .010 + Math.random() * .026, this.ambBus); }
  frog(t) { const p = this.pan(Math.random() * 2 - 1), f = 145 + Math.random() * 240, v = .007 + Math.random() * .016, n = 2 + Math.random() * 5 | 0; for (let i = 0; i < n; i++) this.tone('sawtooth', f, t + i * .085, .008, v, .048, p, [f * .8, .048]); }
  cricket(t) { const p = this.pan(Math.random() * 2 - 1), f = 3850 + Math.random() * 1250; for (let i = 0; i < 7; i++) this.tone('sine', f, t + i * .042, .006, .0065, .020, p); }
  bird(t) { const p = this.pan(Math.random() * 2 - 1); let f = 1680 + Math.random() * 1850; for (let i = 0, n = 2 + Math.random() * 5 | 0; i < n; i++) { this.tone('sine', f, t + i * .14, .015, .013, .09, p, [f * (1.1 + Math.random() * .35), .08]); f *= .9 + Math.random() * .2; } }
  drip(t) { const p = this.pan(Math.random() * 2 - 1), f = 490 + Math.random() * 780; this.tone('sine', f, t, .003, .018, .095, p, [f * 1.9, .07]); }

  // Gameplay actions
  whoosh(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('bandpass', 250, .85, t, .09, .34 * k, .34, this.ambBus, [760, .22]); this.burst('lowpass', 165, .6, t, .06, .52 * k, .40, this.ambBus); this.udu(t, .48 * k, 0); }
  splash(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('bandpass', 680 + Math.random() * 480, .8, t, .015, .12 * k, .22, this.ambBus, [290, .2]); this.burst('highpass', 2500, .5, t + .03, .02, .024 * k, .18, this.ambBus); }
  step_(k = 1) { if (!this.on) return; const t = this.ctx.currentTime; this.burst('lowpass', 360 + Math.random() * 170, .7, t, .006, .15 * k, .075, this.ambBus); this.burst('bandpass', 2050, .7, t + .01, .01, .020 * k, .07, this.ambBus); }
  clink(v = .12) { if (!this.on) return; const t = this.ctx.currentTime, p = this.pan(-.25); [1, 2.34, 3.89, 5.55].forEach((r, i) => this.tone('sine', 1360 * r * (1 + Math.random() * .004), t, .001, v / (1 + i), .52 / (1 + i * .8), p)); this.burst('highpass', 3100, 1, t, .001, v, .018, p); }
  thunder(v = .8) { if (!this.on) return; const t = this.ctx.currentTime; for (let i = 0; i < 5; i++) this.burst('lowpass', 205 - i * 26, .5, t + i * .22 + Math.random() * .2, .05, v * (1 - i * .15), 1.35 + i * .55, i % 2 ? this.rev : this.ambBus); }
  chime() { if (!this.on) return; const t = this.ctx.currentTime; this.ogene(t, .11, 0); this.ogene(t + .19, .09, 1); }
  plant() { if (!this.on) return; const t = this.ctx.currentTime; this.burst('lowpass', 290, .8, t, .01, .38, .16, this.ambBus); this.udu(t, .42, 1); }
  call(dur = 3) { if (!this.on) return; const t = this.ctx.currentTime; this.voice(50, t, dur, .10); this.voice(57, t + .28, dur, .085); this.voice(62, t + .72, dur, .065); }

  // ---- Refined Igbo Traditional Ensemble ----
  // Udu: clay pot drum (liquid belly resonance + crisp hand-slap)
  udu(t, v, high) {
    const f = high ? 174 : 78;
    const out = this.pan(high ? -.18 : -.06, this.music);
    this.tone('sine', f * (high ? 1.55 : 1.92), t, .0025, v * .82, high ? .15 : .44, out, [f, high ? .042 : .068]);
    this.tone('sine', f * 2.04, t, .002, v * .16, .085, out);
    // Warm palm skin slap transient
    this.burst('bandpass', high ? 1550 : 480, 1.5, t, .001, v * .30, .026, out);
    // Classic resonant udu mouth pitch-swell on open bass hits
    if (!high && Math.random() < .32) {
      this.tone('sine', f * .88, t + .095, .025, v * .28, .25, out, [f * 1.58, .17]);
    }
  }

  // Ogene: twin forged-iron gong (authentic inharmonic metal partials + wood striker)
  ogene(t, v, high, muted = false) {
    const f = high ? 738 : 546;
    const out = this.pan(high ? .28 : .22, this.music);
    const dec = muted ? .16 : .46;
    [1, 2.58, 4.92, 6.75].forEach((r, i) => {
      this.tone(i ? 'sine' : 'triangle', f * r, t, .001, v / (1 + i * 1.35), dec / (1 + i * .65), out);
    });
    this.burst('bandpass', 3600, 1.4, t, .0008, v * .32, .010, out);
  }

  // Ekwe: hollowed hardwood slit-drum (warm woody body + crisp mallet knock)
  ekwe(t, v, high) {
    const f = high ? 488 : 366;
    const out = this.pan(-.32, this.music);
    this.tone('triangle', f * 1.03, t, .0015, v * .92, .095, out, [f * .94, .055]);
    this.tone('sine', f * 2.12, t, .001, v * .22, .045, out);
    this.burst('bandpass', f * 2.2, 4.2, t, .001, v * .46, .032, out);
  }

  // Ichaka: beaded calabash gourd rattle (organic two-part shake)
  ichaka(t, v, accent = false) {
    const out = this.pan(.38, this.music);
    this.burst('bandpass', accent ? 6200 : 5400, 1.1, t, .006, v * (accent ? 1.25 : .85), accent ? .042 : .026, out);
    if (accent) this.burst('highpass', 7200, .7, t + .018, .004, v * .55, .022, out);
  }

  // Ubo-aka / Ngedegwu: Igbo thumb-piano & wooden bar resonator (warm organic plucks)
  ubo(m, t, v = .075, panPos = 0) {
    const C = this.ctx, f = mtof(m), out = this.pan(panPos, this.music);
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(f * 5.2, t); lp.frequency.exponentialRampToValueAtTime(f * 1.6, t + .55);
    lp.connect(out);
    // Fundamental + woody 2.75x tine overtone + subtle thumb-pluck click
    this.tone('sine', f, t, .002, v, .85, lp);
    this.tone('triangle', f * 2.0, t, .002, v * .28, .28, lp);
    this.tone('sine', f * 2.76, t, .001, v * .11, .09, lp);
    this.burst('bandpass', f * 2.5, 2.2, t, .001, v * .24, .012, out);
  }

  // Oja: traditional Igbo notched wooden flute (breathy chiff, warm wood tone, expressive scoop)
  oja(m, t, d, v, from) {
    const C = this.ctx, f = mtof(m), out = this.pan((Math.random() - .5) * .35, this.music);
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(3400, f * 3.1); lp.Q.value = .6;
    const g = C.createGain(), o = C.createOscillator(), o2 = C.createOscillator(), vb = C.createOscillator(), vg = C.createGain(), h = C.createGain();
    o.type = 'sine'; o2.type = 'triangle'; h.gain.value = .17;
    const f0 = mtof(from ?? m - 2);
    for (const x of [o, o2]) {
      x.frequency.setValueAtTime(f0, t);
      x.frequency.exponentialRampToValueAtTime(f, t + .065);
    }
    vb.frequency.value = 5.4;
    vg.gain.setValueAtTime(0, t);
    vg.gain.setValueAtTime(0, t + Math.min(.14, d * .3));
    vg.gain.linearRampToValueAtTime(f * .011, t + Math.min(.55, d * .85));
    vb.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
    g.gain.setValueAtTime(.0001, t);
    g.gain.linearRampToValueAtTime(v, t + .045);
    g.gain.setValueAtTime(v * .88, t + d * .72);
    g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g); o2.connect(h).connect(g); g.connect(lp).connect(out);
    const e = t + d + .06;
    for (const x of [o, o2, vb]) { x.start(t); x.stop(e); }
    // Characteristic airy wooden chiff at onset + soft breath sustain
    this.burst('bandpass', f * 1.9, 3.2, t, .012, v * .42, .075, out);
    this.burst('bandpass', f * 1.4, 2.5, t + .03, .04, v * .18, d * .75, out);
  }

  // Warm hushed vocal choir / Igbo chant pad (filtered & velvety, zero digital buzz)
  voice(m, t, d, v) {
    const C = this.ctx, out = C.createGain();
    out.gain.setValueAtTime(.0001, t);
    out.gain.linearRampToValueAtTime(v, t + Math.min(.55, d * .35));
    out.gain.setValueAtTime(v * .92, t + d * .65);
    out.gain.exponentialRampToValueAtTime(.0001, t + d);
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1850;
    out.connect(lp).connect(this.music);
    const F = [[390, 5.5, 1.0], [790, 7.5, .48], [2150, 9.0, .06]].map(([f, q, a]) => {
      const b = C.createBiquadFilter(), g = C.createGain();
      b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; g.gain.value = a;
      b.connect(g).connect(out); return b;
    });
    for (let k = 0; k < 3; k++) {
      const o = C.createOscillator();
      o.type = k === 1 ? 'triangle' : 'sawtooth';
      o.frequency.value = mtof(m);
      o.detune.value = (k - 1) * 7.5 + (Math.random() - .5) * 3;
      const l = C.createOscillator(), lg = C.createGain();
      l.frequency.value = 4.4 + Math.random() * 1.2; lg.gain.value = 4.5;
      l.connect(lg).connect(o.detune);
      l.start(t); l.stop(t + d + .08);
      F.forEach(b => o.connect(b));
      o.start(t); o.stop(t + d + .08);
    }
  }

  score(m) {
    if (this.mood !== m) {
      this.mood = m; this.step = 0;
      if (this.on) this.next = Math.max(this.next, this.ctx.currentTime + .15);
    }
  }

  tick() {
    const C = this.ctx; if (C.state !== 'running') return;
    if (this.next < C.currentTime - .5) this.next = C.currentTime + .05;
    const bpm = { forge: 9.6, green: 8.6, village: 9.3 }[this.mood] || 4.2;
    while (this.next < C.currentTime + .18) {
      // Subtle organic human micro-timing swing on off-beats
      const swing = (this.step % 2 === 1 ? .007 : 0) + (Math.random() - .5) * .005;
      this.play(this.mood, this.step++, this.next + Math.max(0, swing));
      this.next += 1 / bpm;
    }
  }

  play(m, s, t) {
    const b = s % 12, bar = s / 12 | 0, R = Math.random;
    // D-based pentatonic scale common across Igbo melodies (D E G A C D E G)
    const P = [62, 64, 67, 69, 72, 74, 76, 79];

    const drums = (k) => {
      if (BELL[b]) this.ogene(t, .042 * k, b === 0 || b === 7, b === 2 || b === 9);
      if (b % 3 === 0) this.udu(t, (b === 0 ? .45 : .28) * k, b === 6 || b === 9 ? 1 : 0);
      if ([2, 5, 8, 10, 11].includes(b) && R() < .72) this.udu(t, .17 * k, 1);
      if ([1, 4, 5, 7, 10].includes(b) && bar % 4 > 0) this.ekwe(t, .082 * k, b % 2);
      this.ichaka(t, (b % 3 === 0 ? .024 : .011) * k, b === 0 || b === 6);
    };

    const flute = (every, prob, oct = 12, v = .052) => {
      if (s % every === 0 && R() < prob) {
        let i = 2 + (R() * 4 | 0), tt = t;
        const n = 3 + (R() * 3 | 0);
        for (let k = 0; k < n; k++) {
          const d = [.26, .40, .54, 1.05][R() * 4 | 0] * (k === n - 1 ? 1.55 : 1);
          this.oja(P[i] + oct, tt, d, v, P[clamp(i + (R() < .5 ? -1 : 1), 0, 7)] + oct);
          tt += d * .92;
          i = clamp(i + [-2, -1, -1, 1, 1, 2][R() * 6 | 0], 0, 7);
        }
      }
    };

    const uboPattern = (k, oct = 0) => {
      // Interlocking Igbo thumb-piano ostinato
      const pat = [0, -1, 2, 4, -1, 3, 1, -1, 4, 2, -1, 5];
      const idx = pat[b];
      if (idx >= 0) {
        const shift = (bar % 4 === 2 ? 1 : 0);
        this.ubo(P[clamp(idx + shift, 0, 7)] + oct, t, (.058 + (b === 0 ? .018 : 0)) * k, b % 2 ? .24 : -.24);
      }
    };

    const pad = (every, ch, v) => {
      if (s % every === 0) ch[(s / every | 0) % ch.length].forEach((n, i) => this.voice(n, t + i * .14, every / 4 * 1.28, v));
    };

    if (m === 'sky') {
      pad(24, [[50, 57, 62], [48, 55, 64], [45, 57, 60], [43, 55, 62]], .032);
      flute(24, .75, 12, .044);
      if (s % 4 === 0 && R() < .65) this.ubo(P[(s / 4 | 0) % 6], t, .042, (R() - .5) * .6);
    }
    if (m === 'marsh') {
      pad(36, [[38, 50], [38, 45], [36, 48]], .036);
      flute(32, .78, 0, .048);
      if (s % 36 === 18) this.udu(t, .24, 0);
      if (s % 6 === 0 && R() < .55) this.ubo(P[(s / 6 | 0) % 5] - 12, t, .048, (R() - .5) * .5);
    }
    if (m === 'forge') {
      drums(1.0);
      uboPattern(.55, -12);
      if (s % 48 === 0) pad(48, [[50, 57], [48, 55]], .028);
    }
    if (m === 'green') {
      drums(.74);
      uboPattern(.95, 0);
      if (s % 24 === 0) [[50, 57, 62, 66], [55, 59, 62, 67], [47, 57, 62, 66], [45, 57, 61, 64]][bar / 2 % 4 | 0].forEach((n, i) => this.voice(n, t + i * .04, 3.0, .028));
      flute(24, .85, 12, .056);
    }
    if (m === 'grief') {
      pad(36, [[38, 45, 50], [36, 43, 51], [38, 45, 53]], .038);
      flute(30, .68, 0, .046);
      if (s % 8 === 0) this.ubo(P[(s / 8 | 0) % 4] - 12, t, .044, -.2);
    }
    if (m === 'village') {
      drums(.90);
      uboPattern(.82, 0);
      flute(24, .82, 12, .050);
      // Warm call-and-response Igbo vocal refrain around the fire
      if (s % 48 === 24) {
        [62, 64, 67, 64, 62].forEach((n, i) => {
          this.voice(n, t + i * .33, .54, .044);
          this.voice(n - 5, t + i * .33, .54, .030);
        });
      }
    }
  }
}
