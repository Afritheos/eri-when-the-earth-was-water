const $ = (s) => document.querySelector(s);
export class UI {
  constructor() { this.prev = {}; this.el = Object.fromEntries(['title', 'sub', 'card', 'obj', 'prompt', 'fade', 'rhythm', 'heat', 'marks', 'pause', 'end', 'free', 'day', 'load', 'note', 'actb'].map(k => [k, $('#' + k)])); }
  show(k, on) { if (this.prev[k] === on) return; this.prev[k] = on; this.el[k].classList.toggle('on', on); }
  say(t) { this.el.sub.innerHTML = t || this.el.sub.innerHTML; this.show('sub', !!t); }
  objective(t, n = '') { const s = t ? `<span>${t}</span>${n ? `<b>${n}</b>` : ''}` : ''; if (this.os !== s) { if (t) this.el.obj.innerHTML = s; this.os = s; } this.show('obj', !!t); }
  prompt(t, p = 0, key = 'E') { if (t) { const s = `<i style="--p:${p.toFixed(3)}"><em>${key}</em></i><span>${t}</span>`; if (s !== this.ps) { this.el.prompt.innerHTML = s; this.ps = s; } } this.show('prompt', !!t); this.show('actb', !!t && key === 'E'); }
  card(n, igbo, en) { this.el.card.innerHTML = `<small>${n}</small><h2 lang="ig">${igbo}</h2><p>${en}</p>`; this.show('card', true); }
  marks(list, cam, V) { // on-screen direction to where the story goes next
    const w = innerWidth, h = innerHeight; while (this.el.marks.children.length < list.length) { const d = document.createElement('div'); d.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 22 12 12 22 2 12Z"/></svg><span></span>'; this.el.marks.append(d); }
    [...this.el.marks.children].forEach((d, i) => { const m = list[i]; if (!m) { d.style.opacity = 0; return; } const p = V(m.x, m.y, m.z).project(cam), back = p.z > 1; let x = (p.x * .5 + .5) * w, y = (.5 - p.y * .5) * h; if (back) { x = w - x; y = h * .8; } const px = 48; x = Math.min(w - px, Math.max(px, x)); y = Math.min(h - 170, Math.max(96, y)); d.style.opacity = m.d < 2.4 || this.prev.prompt ? 0 : .95; d.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; const s = Math.round(m.d) + ' m'; if (d.lastChild.textContent !== s) d.lastChild.textContent = s; });
  }
}
