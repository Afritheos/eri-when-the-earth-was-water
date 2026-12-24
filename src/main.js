import * as THREE from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { U, bakeHeights, bakeNoise3, heightAt, PLACE, V, clamp, lerp } from './shared.js';
import { Sky } from './sky.js';
import { buildTerrain } from './terrain.js';
import { Water } from './water.js';
import { buildFlora } from './flora.js';
import { Post } from './post.js';
import { FX } from './fx.js';
import { initMaterials } from './props.js';
import { sculptAll } from './figure.js';
import { Player } from './player.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { Story, CHAPTERS, CAST } from './story.js';

const $ = (s) => document.querySelector(s), canvas = $('canvas'), ui = new UI(), debug = new URLSearchParams(location.search).has('debug');
Object.assign(ui, {
  cinema: (on) => $('#bars').classList.toggle('on', on),
  heat: (v) => { $('#heat i').style.transform = `scaleX(${v.toFixed(3)})`; },
  day: (n, d) => { $('#day small').textContent = `Day ${n} of 12`; $('#day b').textContent = d; },
  rhythm: (since, side, heat, prog) => { const [a, d] = document.querySelectorAll('#rhythm kbd'), go = since > .42; a.classList.toggle('on', go && side > 0); d.classList.toggle('on', go && side < 0); $('#rhythm .h').style.strokeDasharray = `${heat * 251} 400`; $('#rhythm .p').style.strokeDasharray = `${prog * 195} 400`; },
});
const step = (p, t) => { $('#load i').style.width = p + '%'; if (t) $('#load span').textContent = t; return new Promise(r => { let d = 0; const f = () => { if (!d) { d = 1; r(); } }; requestAnimationFrame(() => setTimeout(f, 0)); setTimeout(f, 120); }); };

async function boot() {
  ui.show('title', true);
  let renderer; try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch { $('#load span').textContent = 'This needs WebGL 2. Please open it in a current desktop browser with hardware acceleration on.'; return; }
  renderer.toneMapping = THREE.NoToneMapping; renderer.shadowMap.enabled = true; renderer.setClearColor(0, 1);
  const scene = new THREE.Scene(), fxs = new THREE.Scene(), camera = new THREE.PerspectiveCamera(66, 1, .08, 4200); camera.layers.enable(1);
  await step(6, 'Waking the river'); bakeHeights(renderer); bakeNoise3();
  [PLACE.forge, ...PLACE.hearths].forEach((p, i) => U.uHearth.value[i].set(p.x, p.z, 0, 0));
  const sky = new Sky(renderer); scene.add(sky.dome, sky.domeReflect); await step(20, 'Laying down the mud'); scene.add(buildTerrain(renderer));
  const water = new Water(); scene.add(water.mesh); await step(34, 'Hiding seeds in it'); const flora = buildFlora(); scene.add(flora.group);
  await step(52, 'Shaping the people'); initMaterials(); await sculptAll(Object.values(CAST).concat([{ ...CAST.eri }]));
  await step(76, 'Lighting the forge');
  const sun = new SunLight(0xffffff, 1); sun.castShadow = true; sun.shadow.normalBias = .035; sun.shadow.bias = -.0004; sun.shadow.radius = 1.6; scene.add(sun);
  const la = new THREE.PointLight(0xff9450, 0, 26, 2), lb = new THREE.PointLight(0xff9450, 0, 20, 2); la.castShadow = true; la.shadow.mapSize.set(512, 512); la.shadow.camera.near = .12; la.shadow.bias = -.002; la.shadow.normalBias = .04; la.shadow.radius = 2.5; la.shadow.autoUpdate = false; scene.add(la, lb);
  const post = new Post(renderer), fx = new FX(fxs, post), audio = new Audio(), pl = new Player(camera, canvas, audio); flora.trees?.forEach(t => pl.colliders.push(t));
  const story = new Story({ scene, camera, ui, pl, audio, post, look: post.look, fx }); sky.setHour(6.5);

  // ---- quality -------------------------------------------------------------------
  let q = 2, ratio = 1, mode = 'title', W = 0, H = 0, shadowDue = true; const seen = V(); sun.shadow.autoUpdate = false;
  const setQ = (n) => { q = n; $('#s-q').value = n; shadowDue = true; const s = [1024, 2048, 3072][q]; sun.shadow.mapSize.set(s, s); sun.shadow.normalBias = [.10, .06, .035][q]; sun.shadow.radius = [2.6, 2.2, 1.6][q]; sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.camera.far = [60, 95, 130][q]; flora.grass.forEach(g => g.geometry.instanceCount = g.userData.full * [.3, .62, 1][q] | 0); ratio = Math.min(devicePixelRatio, [.75, 1, 1.35][q]); size(); };
  const size = () => { W = innerWidth; H = innerHeight; const w = Math.max(2, W * ratio | 0), h = Math.max(2, H * ratio | 0); renderer.setSize(w, h, false); post.setSize(w, h); water.setSize(w, h, [.35, .5, .6][q]); camera.aspect = W / H; };
  addEventListener('resize', size); setQ(2);
  let slow = 0, fast = 0; const adapt = (dt) => { if (document.hidden || debug) return; if (dt > 1 / 38) { slow += dt; fast = 0; } else { slow = Math.max(0, slow - dt * .5); fast += dt; } if (slow > 2.5 && (ratio > .55 || q)) { slow = 0; if (ratio < .8 && q) { const r = ratio; setQ(q - 1); ratio = Math.min(ratio, r); size(); } else { ratio *= .86; size(); } } };
  // Times real frames at start-up and settles on what this machine can hold at 60 a second.
  const fit = () => {
    const gl = renderer.getContext(), px = new Uint8Array(4), sync = () => { renderer.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    // Overlapped, as in play: a run of frames, then one wait for the GPU.
    const cost = () => { let best = 1e3; for (let i = 0; i < 6; i++) frame(.001); sync(); for (let k = 0; k < 4 && best > 13; k++) { const a = performance.now(); for (let i = 0; i < 6; i++) frame(.001); sync(); best = Math.min(best, (performance.now() - a) / 6); } return best; };
    for (const [n, r] of [[2, 1.35], [2, 1], [1, 1], [0, .75], [0, .55]]) { if (n !== q) setQ(n); ratio = Math.min(devicePixelRatio, r); size(); fitted = [n, ratio, +cost().toFixed(1)]; if (fitted[2] < 14.5) break; }
  }; let fitted = null;

  // ---- frame ----------------------------------------------------------------------------
  let ct = 0, lightTick = 0;
  function frame(dt, draw = true) {
    U.uTime.value += dt; ct += dt;
    if (mode !== 'pause') {
      if (mode === 'title') { const t = U.uTime.value * .02; camera.position.set(5.6 + Math.sin(t) * 1.5, 2.1, 9.5); camera.lookAt(-9 + Math.sin(t * .7) * 2, 2.5, -14); story.fov = 52; }
      story.update(dt); if (mode === 'play') { if (pl.free) { pl.pos.y = pl.free.y; pl.moved = 0; } else pl.update(dt); if (story.cine) { story.cine.t += dt; story.cine.fn(story.cine.t); if (pl.shake > 0) { pl.shake = Math.max(0, pl.shake - dt * .5); const s = pl.shake ** 2 * .012, k = U.uTime.value * 31; camera.rotation.x += Math.sin(k) * s; camera.rotation.y += Math.sin(k * 1.3) * s; } } else { story.fov = null; pl.apply(dt); } }
    }
    const fov = (story.fov ?? 66) * (W < H ? 1.25 : 1); if (Math.abs(camera.fov - fov) > .01 || camera.userData.a !== camera.aspect) { camera.fov = fov; camera.userData.a = camera.aspect; camera.updateProjectionMatrix(); }
    camera.updateMatrixWorld(); story.late(); for (const m of story.marks) m.d = Math.hypot(m.x - pl.pos.x, m.z - pl.pos.z); ui.marks(mode === 'play' && !story.cine ? story.marks : [], camera, V);
    sky.uCloudTime.value = ct; sky.setHour(((story.E.hour % 24) + 24) % 24); sky.update(scene, dt); sun.position.copy(U.uLightDir.value); const lc = U.uLightCol.value, ov = lerp(1, .22, clamp((story.E.cover - .62) / .3)) ; sun.color.setRGB(lc.x * ov, lc.y * ov, lc.z * ov);
    fx.update(dt, renderer.domElement.width, renderer.domElement.height);
    const lit = U.uFire.value.filter((f, i) => f.w > 0 && i < fx.fires.length).map(f => [f, Math.hypot(f.x - camera.position.x, f.y - camera.position.y, f.z - camera.position.z)]).sort((a, b) => a[1] / Math.sqrt(a[0].w) - b[1] / Math.sqrt(b[0].w)).slice(0, 2).sort((a, b) => b[0].w - a[0].w);
    [la, lb].forEach((l, i) => { const f = lit[i]?.[0]; l.intensity = f ? f.w * 3.4 : 0; if (f) l.position.set(f.x, f.y + .18 + .03 * Math.sin(U.uTime.value * 17), f.z); }); if (la.intensity > 0 && lit[0][1] < 45 && lightTick++ % 2 === 0) la.shadow.needsUpdate = true;
    water.uRip.value.set(pl.pos.x, pl.pos.z, 0, mode === 'play' && !pl.free ? clamp(pl.wet * 3) * clamp((pl.moved || 0) * .8 + .15) : 0); flora.grass.forEach(g => g.userData.uCam.value.copy(camera.position));
    const alt = camera.position.y - U.uLevel.value; audio.ambience({ alt, wet: clamp(1 - story.E.dry0 / 60), fire: clamp(lit.reduce((a, [f, d]) => a + f.w / 9 / (1 + d * d * .05), 0)), day: 1 - U.uNight.value, green: clamp(story.E.grn0 / 200) });
    if (!draw) return;
    // The sun hardly moves, so its shadows are redrawn on alternate frames and after any cut.
    if (sun.shadow.needsUpdate = shadowDue || seen.distanceToSquared(camera.position) > 4) seen.copy(camera.position); shadowDue = !sun.shadow.needsUpdate;
    if (camera.position.y < 420) water.reflect(renderer, scene, camera, sky); post.render(scene, fxs, camera, dt, ct);
  }

  // Warm every shader and texture up behind the title, so nothing hitches later.
  await step(84, 'Lighting the forge'); story.reset(5); story.gravesG.visible = story.fieldG.visible = story.forgeG.visible = story.rope.visible = story.bowl.visible = story.ofo.visible = story.eri.root.visible = story.nri.root.visible = true; for (const f of fx.fires) f.k.value = 1; pl.apply(0); camera.position.set(-30, 5, 40); camera.lookAt(-42, 1, 24); await renderer.compileAsync?.(scene, camera).catch(() => {}); frame(.016); await step(95); frame(.016); fit();
  const title = () => { story.reset(0); Object.assign(story.E, { hour: 6.95, cover: .48, mist: 1.1, wind: .35 }); story.look.fade.value = 0; mode = 'title'; ui.show('title', true); audio.score('marsh'); }; title(); frame(.016);

  // ---- menus ------------------------------------------------------------------------------
  const play = (i) => { audio.start(); mode = 'play'; pl.wantLock = true; ui.show('title', false); ui.show('pause', false); ui.show('end', false); canvas.focus(); pl.lock(); story.go(i); };
  for (const id of ['#chapters', '#chapters2']) CHAPTERS.forEach(([, ig, en], i) => { const b = document.createElement('button'); b.type = 'button'; b.innerHTML = `<b lang="ig">${ig}</b><span>${en}</span>`; b.onclick = () => play(i); $(id).append(b); });
  const pause = (on) => { if (on && mode === 'play' && !(story.ended && !story.roam)) { mode = 'pause'; ui.show('pause', true); document.exitPointerLock?.(); if (audio.ctx?.state === 'running') audio.ctx.suspend().catch(() => {}); $('#resume').focus(); } else if (!on && mode === 'pause') { mode = 'play'; ui.show('pause', false); audio.start(); canvas.focus(); pl.lock(); } };
  $('#begin').onclick = () => play(0); $('#resume').onclick = () => pause(false); addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') pause(mode === 'play'); });
  let locked = false; document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === canvas; if (locked && !l && mode === 'play' && !story.ended && !story.freeing) pause(true); locked = l; }); document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  $('#roam').onclick = () => { story.ended = false; ui.show('end', false); pl.wantLock = false; story.freeing = true; story.freeRoam(); }; $('#again').onclick = () => { story.ended = false; ui.show('end', false); title(); };
  const orig = story.onChapter; story.onChapter = (i) => { story.freeing = i === 6; pl.wantLock = i !== 6; orig?.(i); }; const endWatch = setInterval(() => { if (story.ended && document.pointerLockElement) document.exitPointerLock(); }, 300);
  for (const [id, k] of [['hour', 'hour'], ['cover', 'cover'], ['rain', 'rain'], ['mist', 'mist']]) $('#f-' + id).oninput = (e) => { story.E[k] = +e.target.value; };
  const getLS = (k, d) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } };
  const setLS = (k, v) => { try { localStorage.setItem(k, String(v)); } catch {} };
  const setVoiceLang = (lang) => { const v = lang === 'ig' || lang === 'off' ? lang : 'en'; const changed = audio.voiceLang !== v; audio.setVoiceLang(v); if (changed && v !== 'off') audio.stopVoice(); $('#s-vl').value = v; $('#t-vl').value = v; setLS('eri_vlang', v); };
  const setSubLang = (lang) => { const v = lang === 'ig' || lang === 'both' ? lang : 'en'; ui.setSubLang(v); $('#s-sl').value = v; $('#t-sl').value = v; setLS('eri_slang', v); };
  const setVoiceVol = (v) => { const n = clamp(+v, 0, 1); audio.setVoiceVolume(n); $('#s-vv').value = n; setLS('eri_vvol', n); };
  setVoiceLang(getLS('eri_vlang', 'en'));
  setSubLang(getLS('eri_slang', 'en'));
  const savedVVol = parseFloat(getLS('eri_vvol', '1'));
  setVoiceVol(Number.isFinite(savedVVol) ? savedVVol : 1);
  $('#s-q').onchange = (e) => setQ(+e.target.value); $('#s-v').oninput = (e) => audio.volume(+e.target.value); $('#s-vv').oninput = (e) => setVoiceVol(e.target.value); $('#s-vl').onchange = (e) => setVoiceLang(e.target.value); $('#t-vl').onchange = (e) => setVoiceLang(e.target.value); $('#s-sl').onchange = (e) => setSubLang(e.target.value); $('#t-sl').onchange = (e) => setSubLang(e.target.value); $('#s-s').oninput = (e) => { pl.sens = +e.target.value; }; const ab = $('#actb'); for (const [ev, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false], ['pointerleave', false]]) ab.addEventListener(ev, () => { if (v && !pl.keys.Act) pl.hit.Act = true; pl.keys.Act = v; });
  await step(100); $('#title').classList.add('ready'); $('#begin').focus();

  let last = performance.now(); if (!debug) renderer.setAnimationLoop((now) => { const raw = Math.max(0, (now - last) / 1000), dt = Math.min(.05, raw); last = now; if (mode === 'play' && raw < .2) adapt(raw); frame(dt); });
  if (debug) { // deterministic stepping for tests: G.run(seconds, perFrame)
    window.G = { get fitted() { return fitted; }, setQ, setVoiceLang, setSubLang, setVoiceVol, sun, story, pl, camera, renderer, post, scene, U, THREE, V, frame, sky, fx, ui, audio, heightAt, PLACE, play: (i) => { mode = 'play'; ui.show('title', false); story.go(i); }, get mode() { return mode; },
      async run(sec, fn, dt = 1 / 30) { const n = Math.ceil(sec / dt); for (let i = 0; i < n; i++) { if (fn && fn(i * dt) === false) break; frame(dt, false); await null; await null; await null; } frame(1e-4); frame(1e-4); } }; if (import.meta.env.DEV) window.A = (await import('./autoplay.js')).autoplay(window.G);
  }
}
boot();
