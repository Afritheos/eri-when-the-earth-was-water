// Test driver (loaded only with ?debug): walks the player to each goal using the
// same key state a person would produce, and records what happened.
export function autoplay(G) {
  const { pl, story, ui } = G, log = []; const goal = () => story.marks.length ? story.marks.reduce((a, b) => (b.d < a.d ? b : a)) : null; let lastSub = '', lastObj = '', press = 0, side = 0, cd = 0, stuck = 0;
  const drive = (o = {}) => () => {
    const dt = 1 / 30, sub = ui.prev.sub ? ui.el.sub.textContent : '', obj = ui.prev.obj ? ui.el.obj.textContent : ''; if (sub !== lastSub && sub) log.push('SAY ' + sub.slice(0, 70)); if (obj !== lastObj && obj) log.push('OBJ ' + obj); lastSub = sub; lastObj = obj;
    pl.keys = {}; cd -= dt; const m = o.to || goal() || (obj.startsWith('Plant') ? story.crops.filter(c => !c.done).map(c => ({ x: c.x, z: c.z, y: 0, d: Math.hypot(c.x - pl.pos.x, c.z - pl.pos.z) })).sort((a, b) => a.d - b.d)[0] : null);
    if (pl.enabled && m && !pl.free) { const d = Math.hypot(m.x - pl.pos.x, m.z - pl.pos.z); if (d > (o.stop ?? 1.3)) { pl.face(m.x, pl.pos.y + 1.4, m.z); if (pl.moved < .15) stuck += dt; else stuck = Math.max(0, stuck - dt); if (stuck > .6) { pl.yaw += 1.1; if (stuck > 1.8) stuck = 0; } pl.keys.KeyW = true; pl.keys.ShiftLeft = true; } }
    if (story.chapter === 0 && pl.free) pl.keys.Space = true;
    if (story.chapter === 1 && obj.startsWith('Step down')) { pl.face(12, 1.4, 6); pl.keys.KeyW = true; }
    if (ui.prev.rhythm) { if (cd <= 0) { cd = .62; side = side === 1 ? 0 : 1; pl.hit[side ? 'KeyD' : 'KeyA'] = true; } } else if (ui.prev.prompt && !o.noAct) { const hold = /Hold/.test(ui.el.prompt.textContent); pl.keys.KeyE = true; if (!hold && cd <= 0) { pl.hit.KeyE = true; cd = .4; } }
    return o.until ? !o.until(sub, obj) : true;
  };
  return { log, async go(sec, o) { const t0 = performance.now(); await G.run(sec, drive(o)); return { ch: story.chapter, t: +story.t.toFixed(0), pos: pl.pos.toArray().map(x => +x.toFixed(1)).join(), ms: performance.now() - t0 | 0, log: log.splice(0) }; } };
}
