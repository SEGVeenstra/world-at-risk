// Procedurele hex-kaart in Risk-stijl: continenten van verschillende grootte.
// Sommige continenten hangen via een landbrug aan elkaar (zoals Europa en Azië),
// andere zijn alleen via zeeroutes bereikbaar.
import { mulberry32, shuffle } from './rng.js';
import { TERRITORY_NAMES, BONUS_COUNTS } from './config.js';

const SQ3 = Math.sqrt(3);
export const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export const hexKey = (q, r) => q + ',' + r;
export function hexToWorld(q, r) {
  return { x: SQ3 * (q + r / 2), z: 1.5 * r };
}

const CONTINENT_NAMES = ['Noordrijk', 'Zuiderland', 'Oostmark', 'Westerzee', 'Hoogland', 'Zonnekust', 'IJsrijk', 'Middenrijk'];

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

function makeNoise(rng, size = 64) {
  const v = Float32Array.from({ length: size * size }, () => rng());
  const at = (x, y) => v[((y % size + size) % size) * size + ((x % size + size) % size)];
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = sm(x - xi), fy = sm(y - yi);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

export function generateMap(seed, opts = {}) {
  const rng = mulberry32(seed);
  const noise = makeNoise(rng);
  const fbm = (x, y) => noise(x, y) * 0.65 + noise(x * 2.3, y * 2.3) * 0.35;
  const W = opts.width ?? 44, H = opts.height ?? 30;
  const target = opts.territories ?? 28;

  // --- Hexraster ---
  const hexes = new Map();
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const q = c - Math.floor(r / 2);
    const { x, z } = hexToWorld(q, r);
    hexes.set(hexKey(q, r), { q, r, x, z, land: false, cont: -1, tid: -1, h: 0 });
  }
  const all = [...hexes.values()];
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const h of all) { minX = Math.min(minX, h.x); maxX = Math.max(maxX, h.x); minZ = Math.min(minZ, h.z); maxZ = Math.max(maxZ, h.z); }
  const neighborsOf = (h) => {
    const out = [];
    for (const [dq, dr] of DIRS) { const n = hexes.get(hexKey(h.q + dq, h.r + dr)); if (n) out.push(n); }
    return out;
  };
  const hexDist = (a, b) => (Math.abs(a.q - b.q) + Math.abs(a.r - b.r) + Math.abs(a.q + a.r - b.q - b.r)) / 2;

  // --- Continenten: jitter-raster van 3x2, verschillende groottes ---
  const cols = 3, rows = 2;
  const cw = (maxX - minX) / cols, ch = (maxZ - minZ) / rows;
  const slots = shuffle([...Array(cols * rows).keys()], rng);
  const continents = [];
  const nCont = opts.continents ?? 6;
  for (let k = 0; k < nCont; k++) {
    const s = slots[k], gx = s % cols, gy = Math.floor(s / cols);
    continents.push({
      id: k, gx, gy,
      x: minX + (gx + 0.5) * cw + (rng() - 0.5) * cw * 0.25,
      z: minZ + (gy + 0.5) * ch + (rng() - 0.5) * ch * 0.25,
      r: Math.min(cw, ch) * (0.3 + rng() * 0.16),
      stretch: 0.75 + rng() * 0.5, rot: rng() * Math.PI,
      harm: Array.from({ length: 3 }, (_, i) => ({ k: i + 2, a: (0.08 + rng() * 0.1) / (i + 1) * 1.6, p: rng() * Math.PI * 2 })),
      name: CONTINENT_NAMES[k % CONTINENT_NAMES.length],
    });
  }
  const contField = (c, x, z) => {
    const dx = x - c.x, dz = z - c.z;
    const cr = Math.cos(c.rot), sr = Math.sin(c.rot);
    const lx = (dx * cr - dz * sr) / c.stretch, lz = (dx * sr + dz * cr) * c.stretch;
    const th = Math.atan2(lz, lx);
    let rr = c.r;
    for (const hm of c.harm) rr *= 1 + hm.a * Math.sin(hm.k * th + hm.p);
    rr *= 0.8 + fbm(x * 0.15 + c.id * 5, z * 0.15) * 0.4;
    return 1 - Math.hypot(lx, lz) / rr;
  };
  for (const h of all) {
    let best = -1, bv = -Infinity, second = -Infinity;
    for (const c of continents) {
      const v = contField(c, h.x, h.z);
      if (v > bv) { second = bv; bv = v; best = c.id; } else if (v > second) second = v;
    }
    if (bv > 0 && second < -0.1) { h.land = true; h.cont = best; }
  }
  // per continent alleen de grootste samenhangende massa
  for (const c of continents) {
    const seen = new Set(); let bestComp = [];
    for (const h of all) {
      if (h.cont !== c.id || seen.has(h)) continue;
      const comp = [h]; seen.add(h);
      for (let i = 0; i < comp.length; i++) for (const n of neighborsOf(comp[i])) if (n.cont === c.id && !seen.has(n)) { seen.add(n); comp.push(n); }
      if (comp.length > bestComp.length) bestComp = comp;
    }
    const keep = new Set(bestComp);
    for (const h of all) if (h.cont === c.id && !keep.has(h)) { h.cont = -1; h.land = false; }
  }

  // --- Dichtstbijzijnde kustpunten tussen continenten ---
  const coastOf = (cid) => all.filter((h) => h.cont === cid && neighborsOf(h).some((n) => !n.land));
  const coasts = continents.map((c) => coastOf(c.id));
  const pairs = [];
  for (let a = 0; a < nCont; a++) for (let b = a + 1; b < nCont; b++) {
    let best = null;
    for (const ha of coasts[a]) for (const hb of coasts[b]) {
      const d = hexDist(ha, hb);
      if (!best || d < best.d) best = { d, ha, hb };
    }
    if (best) pairs.push({ a, b, ...best });
  }
  pairs.sort((x, y) => x.d - y.d);

  // --- Landbruggen: 2 tot 3 korte verbindingen worden land (zoals Europa–Azië) ---
  const nBridges = opts.bridges ?? (2 + (rng() < 0.5 ? 1 : 0));
  const bridged = [];
  for (const p of pairs) {
    if (bridged.length >= nBridges) break;
    if (p.d > 9) continue;
    // niet alle continenten aan één cluster hangen: max. 3 continenten per landmassa
    const sizeOf = (id) => { const set = new Set([id]); let grow = true; while (grow) { grow = false; for (const q of bridged) { if (set.has(q.a) !== set.has(q.b)) { set.add(q.a); set.add(q.b); grow = true; } } } return set; };
    const sa = sizeOf(p.a), sb = sizeOf(p.b);
    if (sa.has(p.b) || sa.size + sb.size > 3) continue;
    // trek een lijn van hexen tussen beide kustpunten
    const steps = Math.max(1, p.d);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const fq = p.ha.q + (p.hb.q - p.ha.q) * t, fr = p.ha.r + (p.hb.r - p.ha.r) * t;
      // afronden in kubuscoördinaten
      let rq = Math.round(fq), rr = Math.round(fr), rs = Math.round(-fq - fr);
      const dq = Math.abs(rq - fq), dr = Math.abs(rr - fr), ds = Math.abs(rs + fq + fr);
      if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
      const line = [hexes.get(hexKey(rq, rr))];
      // brug iets breder maken
      if (i > 0 && i < steps && rng() < 0.6) line.push(neighborsOf(line[0])[Math.floor(rng() * 6)]);
      for (const h of line) {
        if (!h || h.land) continue;
        h.land = true;
        h.cont = t < 0.5 ? p.a : p.b;
      }
    }
    bridged.push(p);
  }

  const land = all.filter((h) => h.land);

  // --- Gebieden per continent ---
  let totalLand = land.length;
  const groups = [];
  for (const c of continents) {
    const cells = land.filter((h) => h.cont === c.id);
    c.size = cells.length;
    if (cells.length < 6) { for (const h of cells) { h.land = false; h.cont = -1; } continue; }
    const n = Math.max(2, Math.round((cells.length / totalLand) * target));
    const seeds = [cells[Math.floor(rng() * cells.length)]];
    while (seeds.length < n) {
      let bestH = null, bestD = -1;
      for (const h of cells) {
        let md = Infinity;
        for (const s of seeds) md = Math.min(md, (h.x - s.x) ** 2 + (h.z - s.z) ** 2);
        md *= 0.7 + rng() * 0.6;
        if (md > bestD) { bestD = md; bestH = h; }
      }
      seeds.push(bestH);
    }
    const base = groups.length;
    const speed = seeds.map(() => 0.6 + rng() * 0.9);
    const heap = new MinHeap();
    seeds.forEach((s, i) => { groups.push({ cont: c.id, hexes: [] }); heap.push({ h: s, t: base + i }, 0); });
    while (heap.size) {
      const { item, p } = heap.pop();
      if (item.h.tid !== -1) continue;
      item.h.tid = item.t;
      for (const nb of neighborsOf(item.h)) {
        if (nb.cont !== c.id || nb.tid !== -1) continue;
        heap.push({ h: nb, t: item.t }, p + (0.6 + rng() * 1.4) / speed[item.t - base]);
      }
    }
  }
  // losse hexen (bijv. een brug die door een ander continent liep) bij een buurgebied voegen
  for (let pass = 0; pass < 20; pass++) {
    let open = false;
    for (const h of land) {
      if (!h.land || h.tid !== -1) continue;
      const nb = neighborsOf(h).find((n) => n.land && n.tid >= 0);
      if (nb) { h.tid = nb.tid; h.cont = groups[nb.tid].cont; } else open = true;
    }
    if (!open) break;
  }
  for (const h of land) if (h.land && h.tid === -1) { h.land = false; h.cont = -1; }
  for (let i = land.length - 1; i >= 0; i--) if (!land[i].land) land.splice(i, 1);
  for (const h of land) groups[h.tid].hexes.push(h);

  // kleine gebieden samenvoegen binnen hetzelfde continent
  const avg = totalLand / groups.length;
  let changed = true;
  while (changed) {
    changed = false;
    for (let g = 0; g < groups.length; g++) {
      const G = groups[g];
      if (!G || G.hexes.length >= Math.max(5, avg * 0.45)) continue;
      const nb = new Map();
      for (const h of G.hexes) for (const n of neighborsOf(h)) if (n.land && n.tid !== g && groups[n.tid].cont === G.cont) nb.set(n.tid, groups[n.tid].hexes.length);
      if (!nb.size) continue;
      const into = [...nb.entries()].sort((x, y) => x[1] - y[1])[0][0];
      for (const h of G.hexes) { h.tid = into; groups[into].hexes.push(h); }
      groups[g] = null; changed = true;
    }
  }
  const remap = new Map(); const final = [];
  groups.forEach((G, g) => { if (G) { remap.set(g, final.length); final.push(G); } });
  for (const h of land) h.tid = remap.get(h.tid);

  // --- Gebied-objecten ---
  const names = shuffle([...TERRITORY_NAMES], rng);
  const territories = final.map((G, id) => {
    // afstand tot de rand (BFS) om het middelpunt diep in het gebied te leggen
    const depth = new Map();
    const queue = [];
    for (const h of G.hexes) if (neighborsOf(h).length < 6 || neighborsOf(h).some((n) => n.tid !== id)) { depth.set(h, 1); queue.push(h); }
    for (let i = 0; i < queue.length; i++) for (const n of neighborsOf(queue[i])) if (n.tid === id && !depth.has(n)) { depth.set(n, depth.get(queue[i]) + 1); queue.push(n); }
    let sx = 0, sz = 0;
    for (const h of G.hexes) { sx += h.x; sz += h.z; }
    sx /= G.hexes.length; sz /= G.hexes.length;
    const score = (h) => (depth.get(h) || 1) * 1.2 - Math.hypot(h.x - sx, h.z - sz) * 0.25;
    const center = [...G.hexes].sort((a, b) => score(b) - score(a))[0];
    const bonusHex = [...G.hexes]
      .filter((h) => hexDist(h, center) >= 2)
      .sort((a, b) => (Math.abs(hexDist(a, center) - 2.5) - (depth.get(a) || 1) * 0.5) - (Math.abs(hexDist(b, center) - 2.5) - (depth.get(b) || 1) * 0.5))[0] || G.hexes.find((h) => h !== center) || center;
    return { id, name: names[id % names.length], continent: G.cont, hexes: G.hexes, center, bonusHex, cx: sx, cz: sz, neighbors: new Set(), capacity: 0, bonus: null };
  });
  for (const t of territories) for (const h of t.hexes) for (const n of neighborsOf(h)) if (n.land && n.tid !== t.id) t.neighbors.add(n.tid);

  // --- Zeeroutes: verbind de landmassa's (MST), plus een paar extra ---
  const comp = new Map(); // continent -> landmassa
  const parent = continents.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (const b of bridged) parent[find(b.a)] = find(b.b);
  const chosen = [], rest = [];
  for (const p of pairs) {
    if (bridged.includes(p)) continue;
    const ra = find(p.a), rb = find(p.b);
    if (ra !== rb) { parent[ra] = rb; chosen.push(p); } else rest.push(p);
  }
  const maxD = Math.max(...chosen.map((p) => p.d), 1);
  for (const p of rest.slice(0, opts.extraLinks ?? 2)) if (p.d <= maxD * 1.4) chosen.push(p);
  const links = chosen.map((p) => {
    const ta = p.ha.tid, tb = p.hb.tid;
    territories[ta].neighbors.add(tb); territories[tb].neighbors.add(ta);
    return { a: ta, b: tb, pa: { x: p.ha.x, z: p.ha.z }, pb: { x: p.hb.x, z: p.hb.z } };
  });
  for (const c of continents) comp.set(c.id, find(c.id));

  // --- Capaciteit en bonussen ---
  const sizes = territories.map((t) => t.hexes.length);
  const minS = Math.min(...sizes), maxS = Math.max(...sizes);
  for (const t of territories) {
    const f = maxS === minS ? 0.5 : (t.hexes.length - minS) / (maxS - minS);
    t.capacity = Math.round(8 + f * 12);
  }
  const order = shuffle(territories.map((t) => t.id), rng);
  let oi = 0;
  for (const [key, count] of BONUS_COUNTS) for (let k = 0; k < count && oi < order.length; k++) territories[order[oi++]].bonus = key;

  for (const h of land) h.h = 0.45 + rng() * 0.12;
  for (const t of territories) t.neighbors = [...t.neighbors];
  for (const c of continents) c.territories = territories.filter((t) => t.continent === c.id).map((t) => t.id);
  const usedContinents = continents.filter((c) => c.territories.length);

  return {
    seed, hexes: all, territories, continents: usedContinents, links, bridges: bridged.length,
    bounds: { minX: minX - 1, maxX: maxX + 1, minZ: minZ - 1, maxZ: maxZ + 1 },
  };
}
