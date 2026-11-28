// Procedurele kaart: een hex-eiland dat wordt opgedeeld in gebieden.
import { mulberry32, shuffle } from './rng.js';
import { TERRITORY_NAMES, BONUSES } from './config.js';

const SQ3 = Math.sqrt(3);
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const hexKey = (q, r) => q + ',' + r;
export function hexToWorld(q, r) {
  return { x: SQ3 * (q + r / 2), z: 1.5 * r };
}

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(item, p) {
    const a = this.a; a.push({ item, p });
    let i = a.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (a[j].p <= a[i].p) break;
      [a[i], a[j]] = [a[j], a[i]]; i = j;
    }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l].p < a[m].p) m = l;
        if (r < a.length && a[r].p < a[m].p) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
}

export function generateMap(seed, opts = {}) {
  const W = opts.width ?? 32, H = opts.height ?? 22;
  const targetTerritories = opts.territories ?? 24;
  const rng = mulberry32(seed);

  // --- Land/zee masker ---
  const waves = Array.from({ length: 7 }, () => ({
    fx: (0.6 + rng() * 2.2) * (rng() < 0.5 ? -1 : 1),
    fz: (0.6 + rng() * 2.2) * (rng() < 0.5 ? -1 : 1),
    ph: rng() * Math.PI * 2,
    a: 0.4 + rng(),
  }));
  const sumA = waves.reduce((s, w) => s + w.a, 0);

  const hexes = new Map();
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const q = c - Math.floor(r / 2);
      const nx = (c / (W - 1)) * 2 - 1;
      const nz = (r / (H - 1)) * 2 - 1;
      const d = Math.sqrt(nx * nx * 0.9 + nz * nz * 1.1);
      let n = 0;
      for (const w of waves) n += w.a * Math.sin(w.fx * nx * Math.PI + w.fz * nz * Math.PI + w.ph);
      n /= sumA;
      const land = d + n * 0.42 < 0.8;
      const { x, z } = hexToWorld(q, r);
      hexes.set(hexKey(q, r), { q, r, x, z, land, tid: -1, h: 0 });
    }
  }
  const neighborsOf = (h) => {
    const out = [];
    for (const [dq, dr] of DIRS) {
      const n = hexes.get(hexKey(h.q + dq, h.r + dr));
      if (n) out.push(n);
    }
    return out;
  };

  // Grootste aaneengesloten landmassa houden
  const seen = new Set();
  let best = [];
  for (const h of hexes.values()) {
    if (!h.land || seen.has(h)) continue;
    const comp = []; const stack = [h]; seen.add(h);
    while (stack.length) {
      const cur = stack.pop(); comp.push(cur);
      for (const n of neighborsOf(cur)) if (n.land && !seen.has(n)) { seen.add(n); stack.push(n); }
    }
    if (comp.length > best.length) best = comp;
  }
  const bestSet = new Set(best);
  for (const h of hexes.values()) h.land = bestSet.has(h);
  const land = best;

  // --- Zaadpunten (farthest point sampling met ruis) ---
  const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
  const seeds = [land[Math.floor(rng() * land.length)]];
  while (seeds.length < targetTerritories) {
    let bestH = null, bestD = -1;
    for (const h of land) {
      let md = Infinity;
      for (const s of seeds) md = Math.min(md, dist2(h, s));
      md *= 0.75 + rng() * 0.5;
      if (md > bestD) { bestD = md; bestH = h; }
    }
    seeds.push(bestH);
  }

  // --- Groei via Dijkstra met willekeurige kosten en per-gebied snelheid ---
  const speed = seeds.map(() => 0.55 + rng() * 1.1);
  const cost = new Map();
  const heap = new MinHeap();
  seeds.forEach((s, i) => { heap.push({ h: s, t: i }, 0); });
  while (heap.size) {
    const { item, p } = heap.pop();
    const { h, t } = item;
    if (h.tid !== -1) continue;
    h.tid = t; cost.set(h, p);
    for (const n of neighborsOf(h)) {
      if (!n.land || n.tid !== -1) continue;
      heap.push({ h: n, t }, p + (0.6 + rng() * 1.4) / speed[t]);
    }
  }

  // --- Gebieden opbouwen, kleine samenvoegen ---
  let groups = new Map();
  for (const h of land) {
    if (!groups.has(h.tid)) groups.set(h.tid, []);
    groups.get(h.tid).push(h);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [tid, hs] of groups) {
      if (hs.length >= 6) continue;
      // voeg samen met kleinste buur
      const nb = new Map();
      for (const h of hs) for (const n of neighborsOf(h)) if (n.land && n.tid !== tid) nb.set(n.tid, groups.get(n.tid).length);
      if (!nb.size) continue;
      const target = [...nb.entries()].sort((a, b) => a[1] - b[1])[0][0];
      for (const h of hs) { h.tid = target; groups.get(target).push(h); }
      groups.delete(tid);
      changed = true;
      break;
    }
  }

  const names = shuffle([...TERRITORY_NAMES], rng);
  const territories = [];
  const remap = new Map();
  [...groups.entries()].forEach(([oldId, hs], i) => {
    remap.set(oldId, i);
    let cx = 0, cz = 0;
    for (const h of hs) { cx += h.x; cz += h.z; }
    cx /= hs.length; cz /= hs.length;
    // middelpunt: hex die het verst van de rand ligt, met voorkeur dicht bij zwaartepunt
    const inner = (h) => neighborsOf(h).filter((n) => n.land && n.tid === oldId).length;
    const sorted = [...hs].sort((a, b) => {
      const sa = dist2(a, { x: cx, z: cz }) - inner(a) * 0.8;
      const sb = dist2(b, { x: cx, z: cz }) - inner(b) * 0.8;
      return sa - sb;
    });
    const center = sorted[0];
    const bonusHex = sorted.find((h) => dist2(h, center) > 3.5 && dist2(h, center) < 12) || sorted[Math.min(1, sorted.length - 1)];
    territories.push({
      id: i, name: names[i % names.length], hexes: hs, center, bonusHex,
      cx, cz, neighbors: new Set(), capacity: 0, bonus: null,
    });
  });
  for (const h of land) h.tid = remap.get(h.tid);

  for (const t of territories) {
    for (const h of t.hexes) for (const n of neighborsOf(h)) {
      if (n.land && n.tid !== t.id) t.neighbors.add(n.tid);
    }
  }

  // Capaciteit: 8 (klein) .. 20 (groot) op basis van oppervlakte
  const sizes = territories.map((t) => t.hexes.length);
  const minS = Math.min(...sizes), maxS = Math.max(...sizes);
  for (const t of territories) {
    const f = maxS === minS ? 0.5 : (t.hexes.length - minS) / (maxS - minS);
    t.capacity = Math.round(8 + f * 12);
  }

  // Bonussen
  const order = shuffle(territories.map((t) => t.id), rng);
  const plan = [['olie', 4], ['stad', 4], ['fort', 3]];
  let idx = 0;
  for (const [key, count] of plan) {
    for (let k = 0; k < count && idx < order.length; k++) territories[order[idx++]].bonus = key;
  }

  // Hoogtes voor uiterlijk
  for (const h of land) h.h = 0.45 + rng() * 0.12;

  for (const t of territories) t.neighbors = [...t.neighbors];

  return { seed, hexes: [...hexes.values()], territories, neighborsOf, BONUSES };
}
