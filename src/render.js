// Three.js weergave van de kaart, eenheden en effecten.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DIRS, hexKey } from './map.js';
import { UNITS, UNIT_ORDER } from './config.js';
import { createUnitModel, createParachute } from './models.js';

const NEUTRAL = new THREE.Color('#8a8f98');
// Eén gedeelde vlag-geometrie; de golfbeweging wordt per frame bijgewerkt
const FLAG_W = 1.4, FLAG_H = 0.85;
const flagGeo = new THREE.PlaneGeometry(FLAG_W, FLAG_H, 12, 2).translate(FLAG_W / 2, 0, 0);
const flagBase = Float32Array.from(flagGeo.attributes.position.array);
const poleGeo = new THREE.CylinderGeometry(0.035, 0.045, 3, 6).translate(0, 1.5, 0);
const poleMat = new THREE.MeshStandardMaterial({ color: '#d9d4c7', roughness: 0.5, metalness: 0.4 });
const knobGeo = new THREE.SphereGeometry(0.08, 8, 6);
const plinthGeo = new THREE.CylinderGeometry(0.28, 0.36, 0.14, 10);
// Vlagtextuur per spelerskleur: kleur met donkere rand en wit embleem
const flagTextures = new Map();
function flagTexture(color) {
  if (flagTextures.has(color)) return flagTextures.get(color);
  const c = document.createElement('canvas'); c.width = 168; c.height = 102;
  const g = c.getContext('2d');
  const base = new THREE.Color(color);
  g.fillStyle = '#' + base.clone().multiplyScalar(0.45).getHexString(); g.fillRect(0, 0, 168, 102);
  g.fillStyle = color; g.fillRect(8, 8, 152, 86);
  g.fillStyle = '#' + base.clone().lerp(new THREE.Color('#fff'), 0.35).getHexString(); g.fillRect(8, 40, 152, 22);
  g.fillStyle = '#ffffff'; g.strokeStyle = '#' + base.clone().multiplyScalar(0.45).getHexString(); g.lineWidth = 5;
  g.beginPath(); g.arc(84, 51, 25, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#' + base.clone().multiplyScalar(0.6).getHexString();
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 7.5 : 18; g.lineTo(84 + Math.cos(a) * r, 52 + Math.sin(a) * r); }
  g.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  flagTextures.set(color, tex);
  return tex;
}
const plinthMat = new THREE.MeshStandardMaterial({ color: '#8c877a', roughness: 0.9, flatShading: true });

export class Renderer {
  constructor(container, map) {
    this.container = container;
    this.map = map;
    this.terr = []; // per gebied: { mesh, border, unitGroup, label, top }
    this.hover = -1;
    this.selected = -1;
    this.targets = new Set();
    this.targetColor = '#ff4d4d';
    this.effects = [];
    this.clock = new THREE.Clock();

    const w = container.clientWidth, h = container.clientHeight;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0d1b2a');
    this.scene.fog = new THREE.Fog('#0d1b2a', 80, 170);

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 500);
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(this.renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.className = 'label-layer';
    container.appendChild(this.labelRenderer.domElement);

    this.buildLights();
    this.buildMap();

    const { cx, cz, span } = this.bounds;
    // camera zo plaatsen dat de hele kaart in beeld is
    const b = this.map.bounds;
    const vf = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const hf = Math.atan(Math.tan(vf) * this.camera.aspect);
    const dist = Math.max(((b.maxX - b.minX) / 2) / Math.tan(hf), ((b.maxZ - b.minZ) / 2) * 0.85 / Math.tan(vf)) * 1.18;
    const tilt = THREE.MathUtils.degToRad(38);
    this.camera.position.set(cx, Math.cos(tilt) * dist, cz + Math.sin(tilt) * dist);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(cx, 0, cz);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.42;
    this.controls.minDistance = 12;
    this.controls.maxDistance = Math.max(span * 1.5, this.camera.position.distanceTo(new THREE.Vector3(cx, 0, cz)) * 1.2);
    this.controls.screenSpacePanning = false;
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    this.controls.rotateSpeed = 0.6;
    this.controls.update();
    // linkermuis: slepen = draaien, klikken = selecteren
    this.setupPointer();

    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.frame());
  }

  buildLights() {
    this.scene.add(new THREE.HemisphereLight('#cfe3ff', '#2b2a22', 1.1));
    const sun = new THREE.DirectionalLight('#fff3dd', 2.2);
    sun.position.set(-30, 50, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    const s = 60;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 150 });
    sun.shadow.bias = -0.0005;
    this.sun = sun;
    this.scene.add(sun, sun.target);
  }

  buildMap() {
    const { hexes, territories, continents, links, bounds } = this.map;
    const land = hexes.filter((h) => h.land);
    const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
    this.bounds = { cx, cz, span: Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) };
    this.sun.position.set(cx - 30, 50, cz + 25);
    this.sun.target.position.set(cx, 0, cz);

    // Water
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: '#1d4e6e', roughness: 0.35, metalness: 0.1 }),
    );
    water.rotation.x = -Math.PI / 2; water.position.set(cx, 0.05, cz);
    water.receiveShadow = true;
    this.scene.add(water);
    this.water = water;

    // Ondiep water / zeebodem rondom de kust
    const shallowGeos = [];
    const landSet = new Set(land.map((h) => hexKey(h.q, h.r)));
    for (const h of hexes) {
      if (h.land) continue;
      const near = DIRS.some(([dq, dr]) => landSet.has(hexKey(h.q + dq, h.r + dr)));
      if (!near) continue;
      const gg = new THREE.CylinderGeometry(1, 1, 0.1, 6);
      gg.translate(h.x, 0.02, h.z);
      shallowGeos.push(gg);
    }
    if (shallowGeos.length) {
      const sm = new THREE.Mesh(mergeGeometries(shallowGeos), new THREE.MeshStandardMaterial({ color: '#2f7a8f', roughness: 0.5, transparent: true, opacity: 0.6 }));
      this.scene.add(sm);
    }

    const hexByKey = new Map(hexes.map((h) => [hexKey(h.q, h.r), h]));

    // Zeeroutes: gestippelde lijnen over het water met een boei aan elk uiteinde
    const dashGeos = [];
    for (const l of links) {
      const p0 = new THREE.Vector3(l.pa.x, 0.1, l.pa.z), p2 = new THREE.Vector3(l.pb.x, 0.1, l.pb.z);
      const dir = p2.clone().sub(p0);
      const mid = p0.clone().lerp(p2, 0.5).add(new THREE.Vector3(-dir.z, 0, dir.x).normalize().multiplyScalar(dir.length() * 0.12));
      const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
      const n = Math.max(3, Math.floor(curve.getLength() / 0.7));
      for (let k = 2; k < n - 1; k++) {
        const p = curve.getPoint(k / n), tan = curve.getTangent(k / n);
        const g = new THREE.BoxGeometry(0.38, 0.05, 0.14);
        g.rotateY(-Math.atan2(tan.z, tan.x));
        g.translate(p.x, 0.12, p.z);
        dashGeos.push(g);
      }
      for (const e of [curve.getPoint(1.2 / n), curve.getPoint(1 - 1.2 / n)]) {
        const g = new THREE.CylinderGeometry(0.17, 0.22, 0.32, 10); g.translate(e.x, 0.16, e.z); dashGeos.push(g);
      }
    }
    if (dashGeos.length) {
      this.scene.add(new THREE.Mesh(mergeGeometries(dashGeos), new THREE.MeshStandardMaterial({ color: '#f4ecd6', roughness: 0.6, emissive: '#3a3422' })));
    }

    // Continentnamen boven elk continent in het water
    for (const c of continents) {
      const hs = c.territories.flatMap((id) => territories[id].hexes);
      let minZc = Infinity, sx = 0;
      for (const h of hs) { minZc = Math.min(minZc, h.z); sx += h.x; }
      const div = document.createElement('div');
      div.className = 'clabel';
      this.contLabels ||= {};
      this.contLabels[c.id] = div;
      const lbl = new CSS2DObject(div);
      lbl.position.set(sx / hs.length, 0.2, minZc - 1.6);
      this.scene.add(lbl);
    }
    const treeMatrices = [];
    const dummy = new THREE.Object3D();
    let seed = this.map.seed;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

    for (const t of territories) {
      const geos = [];
      const borderGeos = [];
      for (const h of t.hexes) {
        const gg = new THREE.CylinderGeometry(1, 1, h.h, 6, 1);
        gg.translate(h.x, h.h / 2, h.z);
        const shade = 0.82 + rnd() * 0.18;
        const colors = new Float32Array(gg.attributes.position.count * 3).fill(shade);
        // zijkanten wat donkerder
        const pos = gg.attributes.position;
        for (let i = 0; i < pos.count; i++) if (pos.getY(i) < h.h - 0.001) { colors[i * 3] = colors[i * 3 + 1] = colors[i * 3 + 2] = shade * 0.6; }
        gg.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geos.push(gg);

        for (const [dq, dr] of DIRS) {
          const n = hexByKey.get(hexKey(h.q + dq, h.r + dr));
          if (n && n.land && n.tid === t.id) continue;
          const dx = (n ? n.x : h.x + Math.sqrt(3) * (dq + dr / 2)) - h.x;
          const dz = (n ? n.z : h.z + 1.5 * dr) - h.z;
          const len = Math.hypot(dx, dz);
          const ux = dx / len, uz = dz / len;
          const coast = !n || !n.land;
          const contEdge = !coast && n.cont !== h.cont;
          const bw = coast ? 0.08 : contEdge ? 0.22 : 0.12;
          const b = new THREE.BoxGeometry(1.02, 0.05, bw);
          b.rotateY(-Math.atan2(uz, ux) + Math.PI / 2);
          const off = 0.866 - bw / 2;
          b.translate(h.x + ux * off, h.h + 0.03, h.z + uz * off);
          borderGeos.push(b);
        }
        const nearCenter = Math.hypot(h.x - t.center.x, h.z - t.center.z) < 2.2;
        if (!nearCenter && rnd() < 0.12) {
          const s = 0.6 + rnd() * 0.5;
          dummy.position.set(h.x + (rnd() - 0.5) * 0.8, h.h, h.z + (rnd() - 0.5) * 0.8);
          dummy.scale.set(s, s, s);
          dummy.rotation.y = rnd() * 6;
          dummy.updateMatrix();
          treeMatrices.push(dummy.matrix.clone());
        }
      }
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, color: NEUTRAL.clone(), roughness: 0.85, flatShading: true });
      const meshT = new THREE.Mesh(mergeGeometries(geos), material);
      meshT.receiveShadow = true; meshT.castShadow = true;
      meshT.userData.tid = t.id;
      this.scene.add(meshT);

      const borderMat = new THREE.MeshBasicMaterial({ color: '#11161c' });
      const border = new THREE.Mesh(mergeGeometries(borderGeos), borderMat);
      this.scene.add(border);

      const top = t.center.h;
      const unitGroup = new THREE.Group();
      unitGroup.position.set(t.center.x, top, t.center.z);
      this.scene.add(unitGroup);

      // grote vlag in het midden, het leger staat eromheen
      const flagGroup = new THREE.Group();
      flagGroup.position.set(t.center.x, top, t.center.z);
      const plinth = new THREE.Mesh(plinthGeo, plinthMat); plinth.position.y = 0.07; plinth.castShadow = true;
      const pole = new THREE.Mesh(poleGeo, poleMat); pole.castShadow = true;
      const knob = new THREE.Mesh(knobGeo, poleMat); knob.position.y = 3.02;
      const flagMat = new THREE.MeshStandardMaterial({ color: '#999', side: THREE.DoubleSide, roughness: 0.7 });
      const cloth = new THREE.Mesh(flagGeo, flagMat); cloth.position.y = 3 - FLAG_H / 2 - 0.05; cloth.castShadow = true;
      flagGroup.add(plinth, pole, knob, cloth);
      flagGroup.rotation.y = -0.5;
      this.scene.add(flagGroup);

      const div = document.createElement('div');
      div.className = 'tlabel';
      const label = new CSS2DObject(div);
      label.position.set(t.center.x, top + 3.7, t.center.z);
      this.scene.add(label);

      this.terr[t.id] = { mesh: meshT, border, unitGroup, flagGroup, flagMat, label, div, top, baseY: 0, targetColor: NEUTRAL.clone(), ownerColor: NEUTRAL.clone(), sig: '' };
    }

    // Bomen
    if (treeMatrices.length) {
      const trunk = new THREE.CylinderGeometry(0.04, 0.05, 0.15, 5).translate(0, 0.075, 0);
      const crown = new THREE.ConeGeometry(0.22, 0.5, 6).translate(0, 0.4, 0);
      const tm = new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: '#5a4030', flatShading: true }), treeMatrices.length);
      const cm = new THREE.InstancedMesh(crown, new THREE.MeshStandardMaterial({ color: '#2f5d3a', flatShading: true }), treeMatrices.length);
      treeMatrices.forEach((m, i) => { tm.setMatrixAt(i, m); cm.setMatrixAt(i, m); });
      cm.castShadow = true;
      this.scene.add(tm, cm);
    }
  }

  setupPointer() {
    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const meshes = () => this.terr.map((t) => t.mesh);
    const pick = (e) => {
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(meshes(), false)[0];
      return hit ? hit.object.userData.tid : -1;
    };
    let down = null;
    el.addEventListener('pointerdown', (e) => { if (e.button === 0) down = { x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointermove', (e) => {
      if (down) return;
      const tid = pick(e);
      if (tid !== this.hover) {
        this.hover = tid;
        this.onHover?.(tid);
        el.style.cursor = tid >= 0 ? 'pointer' : 'default';
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y);
      down = null;
      if (moved < 6) this.onClick?.(pick(e));
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); });
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h); this.labelRenderer.setSize(w, h);
  }

  /** Synchroniseer eigenaarskleuren, eenheden en labels met de spelstatus. */
  sync(game, tids = null) {
    this.game = game;
    const list = tids ? tids.map((id) => game.t(id)) : game.territories;
    for (const t of list) {
      const r = this.terr[t.id];
      const owner = game.players[t.owner];
      r.ownerColor = owner ? new THREE.Color(owner.color) : NEUTRAL.clone();
      r.targetColor = r.ownerColor.clone();
      const fc = owner ? owner.color : '#8a8f98';
      if (r.flagColor !== fc) { r.flagColor = fc; r.flagMat.map = flagTexture(fc); r.flagMat.color.set('#ffffff'); r.flagMat.needsUpdate = true; }
      const counts = {};
      for (const u of t.units) counts[u.type] = (counts[u.type] || 0) + 1;
      // eenheden die nog aan hun parachute hangen tonen we pas na de landing
      const shown = { ...counts };
      for (const [k, n] of Object.entries(r.dropping || {})) shown[k] = Math.max(0, (shown[k] || 0) - n);
      const sig = (owner?.color || '') + JSON.stringify(shown);
      if (sig !== r.sig) {
        r.sig = sig;
        this.buildUnits(r, shown, owner ? owner.color : '#888');
      }
      const used = game.used(t);
      const badges = UNIT_ORDER.filter((k) => counts[k]).map((k) =>
        `<span class="ub ${UNITS[k].mobile ? '' : 'static'}" title="${UNITS[k].name}">${UNITS[k].short}<i>${counts[k]}</i></span>`).join('');
      r.div.innerHTML = `<div class="tn" style="border-color:${owner?.color || '#888'}">${t.name} <span class="cap ${used >= t.capacity ? 'full' : ''}">${used}/${t.capacity}</span></div><div class="ubs">${badges}</div>`;
    }
  }

  /** Leger als compacte formatie rond de vlag: verdedigingswerken buiten, mobiele eenheden binnen. */
  buildUnits(r, counts, color) {
    const grp = r.unitGroup;
    while (grp.children.length) grp.remove(grp.children[0]);
    const unitColor = '#' + new THREE.Color(color).offsetHSL(0, -0.05, -0.18).getHexString();
    const cap = { soldaat: 6, raket: 4, tank: 3, bunker: 3, pak: 3 };
    const mobile = [], fixed = [];
    for (const k of ['tank', 'raket', 'soldaat']) for (let n = 0; n < Math.min(cap[k], counts[k] || 0); n++) mobile.push(k);
    for (const k of ['bunker', 'pak']) for (let n = 0; n < Math.min(cap[k], counts[k] || 0); n++) fixed.push(k);
    // ringen rond de vlag, beginnend aan de voorkant (richting camera)
    const place = (list, radius, step) => {
      let ring = 0, inRing = 0, slots = Math.max(1, Math.floor((2 * Math.PI * radius) / step));
      list.forEach((type, k) => {
        if (inRing >= slots) { ring++; inRing = 0; slots = Math.max(1, Math.floor((2 * Math.PI * (radius + ring * step)) / step)); }
        const rr = radius + ring * step;
        const sgn = inRing % 2 ? -1 : 1;
        const a = Math.PI / 2 + sgn * Math.ceil(inRing / 2) * (2 * Math.PI / slots);
        const m = createUnitModel(type, unitColor);
        m.position.set(Math.cos(a) * rr, 0, Math.sin(a) * rr);
        m.rotation.y = -a + Math.PI / 2 + Math.PI; // naar buiten gericht
        m.scale.setScalar(type === 'tank' ? 1.8 : 2.1);
        grp.add(m);
        inRing++;
      });
    };
    place(mobile, 0.75, 0.62);
    const outer = 0.75 + Math.ceil(mobile.length / 7) * 0.62 + 0.45;
    place(fixed, outer, 0.95);
  }

  setSelection(selected, targets = [], color = '#ff4d4d') {
    this.selected = selected;
    this.targets = new Set(targets);
    this.targetColor = color;
  }

  /** Geanimeerde pijl van gebied a naar b. */
  arrow(a, b, color = '#ff3b3b', duration = 1.4) {
    const ta = this.map.territories[a], tb = this.map.territories[b];
    const p0 = new THREE.Vector3(ta.center.x, ta.center.h + 0.6, ta.center.z);
    const p2 = new THREE.Vector3(tb.center.x, tb.center.h + 0.6, tb.center.z);
    const p1 = p0.clone().lerp(p2, 0.5); p1.y += p0.distanceTo(p2) * 0.4 + 1;
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.09, 6), mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 8), mat);
    const end = curve.getPoint(1), before = curve.getPoint(0.95);
    head.position.copy(end);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().sub(before).normalize());
    const grp = new THREE.Group(); grp.add(tube, head);
    this.scene.add(grp);
    tube.geometry.setDrawRange(0, 0);
    const total = tube.geometry.index.count;
    this.effects.push({ t: 0, duration, update: (t) => {
      const grow = Math.min(1, t / 0.4);
      tube.geometry.setDrawRange(0, Math.floor(total * grow / 6) * 6);
      head.visible = grow >= 1;
      if (t > duration - 0.4) mat.opacity = Math.max(0, (duration - t) / 0.4) * 0.9;
    }, dispose: () => { this.scene.remove(grp); tube.geometry.dispose(); } });
  }

  /** Korte flits op een gebied (bijv. bij verovering). */
  flash(tid, color = '#ffffff') {
    const r = this.terr[tid];
    this.effects.push({ t: 0, duration: 0.8, update: (t) => { r.flash = { color: new THREE.Color(color), k: 1 - t / 0.8 }; }, dispose: () => { r.flash = null; } });
  }

  /** Eenheid die aan een parachute naar het gebied zweeft. */
  drop(tid, type, color, speed = 1) {
    const r = this.terr[tid];
    const t = this.map.territories[tid];
    r.dropping ||= {};
    r.dropping[type] = (r.dropping[type] || 0) + 1;
    r.dropQueue = (r.dropQueue || 0) + 1;
    const delay = (r.dropQueue - 1) * 0.18 * speed;
    const unitColor = '#' + new THREE.Color(color).offsetHSL(0, 0.05, -0.2).getHexString();
    const grp = new THREE.Group();
    const unit = createUnitModel(type, unitColor);
    unit.scale.setScalar(1.8);
    const chute = createParachute(color);
    chute.scale.setScalar(type === 'tank' || !UNITS[type].mobile ? 1.5 : 1.1);
    chute.position.y = 0.15;
    grp.add(unit, chute);
    const a = Math.random() * Math.PI * 2, rad = 0.3 + Math.random() * 0.5;
    const x = t.center.x + Math.cos(a) * rad, z = t.center.z + Math.sin(a) * rad;
    const ground = t.center.h, startH = 9;
    const fall = 1.5 * speed, total = delay + fall + 0.35 * speed;
    grp.visible = false;
    this.scene.add(grp);
    let landed = false;
    this.effects.push({ t: 0, duration: total, update: (time) => {
      const k = (time - delay) / fall;
      if (k < 0) return;
      grp.visible = true;
      if (k < 1) {
        const e = 1 - (1 - k) * (1 - k) * 0.6 - 0.4 * (1 - k);
        grp.position.set(x + Math.sin(time * 3 + a) * 0.25 * (1 - k), ground + startH * (1 - Math.min(1, e)), z);
        grp.rotation.z = Math.sin(time * 4 + a) * 0.18 * (1 - k);
      } else {
        // geland: parachute zakt in en verdwijnt
        if (!landed) { landed = true; grp.position.y = ground; grp.rotation.z = 0; this.dust(x, ground, z); }
        const f = Math.min(1, (time - delay - fall) / (0.35 * speed));
        chute.scale.y = Math.max(0.01, 1 - f);
        chute.position.x = f * 0.4;
      }
    }, dispose: () => {
      this.scene.remove(grp);
      r.dropping[type]--;
      r.dropQueue--;
      if (this.game) this.sync(this.game, [tid]);
    } });
  }

  /** Stofwolkje bij landing. */
  dust(x, y, z) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.35, 16), new THREE.MeshBasicMaterial({ color: '#d8cfbf', transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y + 0.05, z);
    this.scene.add(m);
    this.effects.push({ t: 0, duration: 0.5, update: (t) => { m.scale.setScalar(1 + t * 4); m.material.opacity = 0.8 * (1 - t / 0.5); },
      dispose: () => { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } });
  }

  /** Explosie van de bunker buster. */
  explode(tid) { const t = this.map.territories[tid]; this.explodeAt(new THREE.Vector3(t.center.x, t.center.h + 0.3, t.center.z)); this.flash(tid, '#ff8c00'); }

  /** Projectiel dat van `from` (standaard: recht van boven) naar p vliegt en ontploft. */
  explodeAt(p, { delay = 0, size = 1, from = null, color = '#333' } = {}) {
    const fire = new THREE.Mesh(new THREE.SphereGeometry(0.5 * size, 14, 10), new THREE.MeshBasicMaterial({ color: '#ffb347', transparent: true }));
    const bomb = new THREE.Mesh(new THREE.CapsuleGeometry(0.1 * size, 0.35 * size, 3, 8), new THREE.MeshStandardMaterial({ color }));
    const start = from ? from.clone() : p.clone().add(new THREE.Vector3(0, 10, 0));
    bomb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), start.clone().sub(p).normalize());
    fire.position.copy(p); fire.visible = false; bomb.visible = false;
    this.scene.add(fire, bomb);
    this.effects.push({ t: 0, duration: delay + 1.4, update: (time) => {
      const tt = time - delay;
      if (tt < 0) return;
      if (tt < 0.5) { bomb.visible = true; bomb.position.lerpVectors(start, p, (tt / 0.5) ** 1.5); return; }
      bomb.visible = false; fire.visible = true;
      const k = Math.min(1, (tt - 0.5) / 0.9);
      fire.scale.setScalar(0.3 + k * 3);
      fire.material.color.setHSL(0.08 - k * 0.08, 1, 0.6 - k * 0.4);
      fire.material.opacity = 1 - k;
    }, dispose: () => { this.scene.remove(fire, bomb); fire.geometry.dispose(); bomb.geometry.dispose(); } });
  }

  /** Visueel effect per type ondersteuning. */
  strike(tid, key) {
    const t = this.map.territories[tid];
    const c = new THREE.Vector3(t.center.x, t.center.h + 0.3, t.center.z);
    const spots = (n) => [...t.hexes].sort(() => Math.random() - 0.5).slice(0, n).map((h) => new THREE.Vector3(h.x, h.h + 0.2, h.z));
    if (key === 'buster') this.explodeAt(c, { size: 1.2 });
    if (key === 'atraket') this.explodeAt(c, { from: c.clone().add(new THREE.Vector3(-9, 4, 3)), color: '#4d5a3a' });
    if (key === 'luchtaanval') {
      this.plane(c);
      spots(2).forEach((p, i) => this.explodeAt(p, { delay: 0.6 + i * 0.25, size: 0.9 }));
    }
    if (key === 'tapijt') {
      this.plane(c, 1.3);
      spots(Math.min(9, t.hexes.length)).forEach((p, i) => this.explodeAt(p, { delay: 0.4 + i * 0.12, size: 0.8 }));
    }
    this.flash(tid, '#ff8c00');
  }

  /** Vliegtuig dat over een punt heen vliegt. */
  plane(target, scale = 1) {
    const grp = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: '#59616b', flatShading: true });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.08, 1.4, 8).rotateZ(Math.PI / 2), m);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.04, 1.6), m);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.3, 0.04), m); tail.position.set(-0.6, 0.15, 0);
    grp.add(body, wing, tail);
    grp.scale.setScalar(1.4 * scale);
    const from = target.clone().add(new THREE.Vector3(-16, 6, 4)), to = target.clone().add(new THREE.Vector3(16, 6, -4));
    grp.lookAt(to); grp.rotateY(-Math.PI / 2);
    this.scene.add(grp);
    this.effects.push({ t: 0, duration: 1.8, update: (time) => { grp.position.lerpVectors(from, to, time / 1.8); },
      dispose: () => { this.scene.remove(grp); } });
  }

  /** Continentnamen met bonus; gekleurd als één speler het hele continent bezit. */
  syncContinents(game) {
    for (const c of game.continents) {
      const div = this.contLabels?.[c.id];
      if (!div) continue;
      const o = game.continentOwner(c.id);
      div.innerHTML = `${c.name} <span class="cb">+${c.bonus}</span>`;
      div.style.color = o >= 0 ? game.players[o].color : '';
      div.classList.toggle('held', o >= 0);
    }
  }

  focus(tid) {
    const t = this.map.territories[tid];
    const target = new THREE.Vector3(t.center.x, 0, t.center.z);
    const delta = target.clone().sub(this.controls.target);
    this.effects.push({ t: 0, duration: 0.6, last: 0, update: (t, eff) => {
      const k = Math.min(1, t / 0.6); const e = k * (2 - k);
      const step = delta.clone().multiplyScalar(e - eff.last); eff.last = e;
      this.controls.target.add(step); this.camera.position.add(step);
    }, dispose: () => {} });
  }

  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const time = this.clock.elapsedTime;
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i]; e.t += dt;
      e.update(Math.min(e.t, e.duration), e);
      if (e.t >= e.duration) { e.dispose(); this.effects.splice(i, 1); }
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * 5);
    // wapperende vlaggen (gedeelde geometrie)
    const fp = flagGeo.attributes.position;
    for (let v = 0; v < fp.count; v++) {
      const x = flagBase[v * 3];
      fp.setZ(v, Math.sin(x * 3.6 - time * 4.5) * 0.11 * (x / FLAG_W) + Math.sin(x * 7 - time * 7) * 0.02 * (x / FLAG_W));
    }
    fp.needsUpdate = true;
    flagGeo.computeVertexNormals();

    this.terr.forEach((r, id) => {
      const m = r.mesh.material;
      m.color.lerp(r.targetColor, 0.08);
      let em = 0; let emColor = '#ffffff';
      let lift = 0;
      if (id === this.selected) { em = 0.1; lift = 0.15; }
      else if (this.targets.has(id)) { em = 0.1 + pulse * 0.22; emColor = this.targetColor; }
      else if (id === this.hover) em = 0.08;
      m.emissive.set(emColor).multiplyScalar(em);
      if (r.flash) m.emissive.lerp(r.flash.color, r.flash.k);
      const bm = r.border.material;
      if (id === this.selected) { bm.color.set('#ffffff'); bm.opacity = 1; }
      else if (this.targets.has(id)) { bm.color.set(this.targetColor); bm.opacity = 0.6 + pulse * 0.4; }
      else { bm.color.set('#11161c'); bm.opacity = 1; }
      r.mesh.position.y += (r.baseY + lift - r.mesh.position.y) * 0.2;
      const dy = r.mesh.position.y - r.baseY;
      r.border.position.y = dy;
      r.unitGroup.position.y = r.top + dy;
      r.flagGroup.position.y = r.top + dy;
    });
    this.water.material.color.setHSL(0.56, 0.45, 0.32 + Math.sin(time * 0.6) * 0.01);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }
}
