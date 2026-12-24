import { SUBS_IG, UI_IG, NOTE_HTML, stripHtml } from './i18n.js';

const $ = (s) => document.querySelector(s);
export class UI {
  constructor() {
    this.prev = {};
    this._subLang = 'en';
    this._subRaw = '';
    this._objRaw = { t: '', n: '' };
    this._promptRaw = { t: '', p: 0, key: 'E' };
    this.el = Object.fromEntries(['title', 'sub', 'card', 'obj', 'prompt', 'fade', 'rhythm', 'heat', 'marks', 'pause', 'end', 'free', 'day', 'load', 'note', 'actb'].map(k => [k, $('#' + k)]));
    this._renderNote();
  }
  get subLang() { return this._subLang; }
  set subLang(lang) { this.setSubLang(lang); }
  setSubLang(lang) {
    this._subLang = lang === 'ig' || lang === 'both' ? lang : 'en';
    this._renderNote();
    if (this._subRaw) this._renderSub();
    if (this._objRaw.t) this._renderObj();
    if (this._promptRaw.t) this._renderPrompt();
  }
  _fmtUi(t) {
    const ig = UI_IG[t];
    if (this._subLang === 'ig' && ig) return `<span lang="ig">${ig}</span>`;
    if (this._subLang === 'both' && ig) return `<span class="bi"><span class="bi-ig" lang="ig">${ig}</span><span class="bi-en">${t}</span></span>`;
    return `<span>${t}</span>`;
  }
  _renderSub() {
    const t = this._subRaw;
    if (!t) return;
    const ig = SUBS_IG[stripHtml(t)];
    if (this._subLang === 'ig' && ig) this.el.sub.innerHTML = `<span lang="ig">${ig}</span>`;
    else if (this._subLang === 'both' && ig) this.el.sub.innerHTML = `<span class="sub-ig" lang="ig">${ig}</span><span class="sub-en">${t}</span>`;
    else this.el.sub.innerHTML = t;
  }
  _renderObj() {
    const { t, n } = this._objRaw;
    const s = t ? `${this._fmtUi(t)}${n ? `<b>${n}</b>` : ''}` : '';
    if (this.os !== s) { if (t) this.el.obj.innerHTML = s; this.os = s; }
  }
  _renderPrompt() {
    const { t, p, key } = this._promptRaw;
    if (!t) return;
    const s = `<i style="--p:${p.toFixed(3)}"><em>${key}</em></i>${this._fmtUi(t)}`;
    if (s !== this.ps) { this.el.prompt.innerHTML = s; this.ps = s; }
  }
  _renderNote() {
    if (!this.el.note) return;
    if (this._subLang === 'ig') {
      this.el.note.innerHTML = NOTE_HTML.ig;
      this.el.note.classList.remove('both');
    } else if (this._subLang === 'both') {
      this.el.note.innerHTML = `<div class="note-sec">${NOTE_HTML.ig}</div><div class="note-sec note-en">${NOTE_HTML.en}</div>`;
      this.el.note.classList.add('both');
    } else {
      this.el.note.innerHTML = NOTE_HTML.en;
      this.el.note.classList.remove('both');
    }
  }
  show(k, on) { if (this.prev[k] === on) return; this.prev[k] = on; this.el[k].classList.toggle('on', on); }
  say(t) { this._subRaw = t || ''; if (t) this._renderSub(); this.show('sub', !!t); }
  objective(t, n = '') { this._objRaw = { t: t || '', n: n || '' }; this._renderObj(); this.show('obj', !!t); }
  prompt(t, p = 0, key = 'E') { this._promptRaw = { t: t || '', p, key }; this._renderPrompt(); this.show('prompt', !!t); this.show('actb', !!t && key === 'E'); }
  card(n, igbo, en) { this.el.card.innerHTML = `<small>${n}</small><h2 lang="ig">${igbo}</h2><p>${en}</p>`; this.show('card', true); }
  marks(list, cam, V) { // on-screen direction to where the story goes next
    const w = innerWidth, h = innerHeight; while (this.el.marks.children.length < list.length) { const d = document.createElement('div'); d.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 22 12 12 22 2 12Z"/></svg><span></span>'; this.el.marks.append(d); }
    [...this.el.marks.children].forEach((d, i) => { const m = list[i]; if (!m) { d.style.opacity = 0; return; } const p = V(m.x, m.y, m.z).project(cam), back = p.z > 1; let x = (p.x * .5 + .5) * w, y = (.5 - p.y * .5) * h; if (back) { x = w - x; y = h * .8; } const px = 48; x = Math.min(w - px, Math.max(px, x)); y = Math.min(h - 170, Math.max(96, y)); d.style.opacity = m.d < 2.4 || this.prev.prompt ? 0 : .95; d.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; const s = Math.round(m.d) + ' m'; if (d.lastChild.textContent !== s) d.lastChild.textContent = s; });
  }
}
