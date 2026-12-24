import { shape } from './sculpt.js';
onmessage = (e) => { const r = shape(e.data), b = []; for (const g of [r.body, r.cloth]) for (const a of Object.values(g)) b.push(a.buffer); postMessage(r, b); };
