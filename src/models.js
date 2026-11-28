// Low-poly modellen voor eenheden en bonussen, opgebouwd uit primitieven.
import * as THREE from 'three';

const geo = {};
const g = (k, f) => (geo[k] ||= f());
const matCache = new Map();
function mat(color, opts = {}) {
  const k = color + JSON.stringify(opts);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, flatShading: true, ...opts }));
  return matCache.get(k);
}
const DARK = '#2a2f36', METAL = '#5b636e', CONCRETE = '#a8a49a', SKIN = '#d9b48f';

function mesh(geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function soldier(color, withRocket) {
  const grp = new THREE.Group();
  const body = mesh(g('body', () => new THREE.CapsuleGeometry(0.07, 0.16, 3, 6)), mat(color), 0, 0.17, 0);
  const head = mesh(g('head', () => new THREE.SphereGeometry(0.055, 8, 6)), mat(SKIN), 0, 0.33, 0);
  const helmet = mesh(g('helmet', () => new THREE.SphereGeometry(0.065, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2)), mat(DARK), 0, 0.345, 0);
  grp.add(body, head, helmet);
  if (withRocket) {
    const tube = mesh(g('tube', () => new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8)), mat('#4d5a3a'), 0.08, 0.3, 0);
    tube.rotation.z = Math.PI / 2.4;
    const tip = mesh(g('tip', () => new THREE.ConeGeometry(0.045, 0.08, 8)), mat('#c0392b'), 0.24, 0.37, 0);
    tip.rotation.z = -Math.PI / 2 + Math.PI / 2.4 - Math.PI / 2;
    grp.add(tube, tip);
  } else {
    const rifle = mesh(g('rifle', () => new THREE.BoxGeometry(0.03, 0.03, 0.26)), mat(DARK), 0.08, 0.2, 0.06);
    rifle.rotation.x = -0.3;
    grp.add(rifle);
  }
  return grp;
}

function tank(color) {
  const grp = new THREE.Group();
  grp.add(mesh(g('track', () => new THREE.BoxGeometry(0.1, 0.1, 0.5)), mat(DARK), -0.15, 0.06, 0));
  grp.add(mesh(g('track', () => new THREE.BoxGeometry(0.1, 0.1, 0.5)), mat(DARK), 0.15, 0.06, 0));
  grp.add(mesh(g('hull', () => new THREE.BoxGeometry(0.3, 0.1, 0.44)), mat(color), 0, 0.14, 0));
  const turret = mesh(g('turret', () => new THREE.CylinderGeometry(0.1, 0.12, 0.09, 8)), mat(color), 0, 0.23, -0.03);
  const barrel = mesh(g('barrel', () => new THREE.CylinderGeometry(0.02, 0.02, 0.32, 6)), mat(METAL), 0, 0.24, 0.17);
  barrel.rotation.x = Math.PI / 2;
  grp.add(turret, barrel);
  return grp;
}

function bunker(color) {
  const grp = new THREE.Group();
  grp.add(mesh(g('bunker', () => new THREE.CylinderGeometry(0.2, 0.26, 0.18, 8)), mat(CONCRETE), 0, 0.09, 0));
  grp.add(mesh(g('bunkertop', () => new THREE.CylinderGeometry(0.16, 0.2, 0.06, 8)), mat(color), 0, 0.21, 0));
  const slit = mesh(g('slit', () => new THREE.BoxGeometry(0.2, 0.03, 0.05)), mat('#111'), 0, 0.13, 0.22);
  const gun = mesh(g('mg', () => new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5)), mat(METAL), 0.03, 0.13, 0.28);
  gun.rotation.x = Math.PI / 2;
  grp.add(slit, gun);
  return grp;
}

function pak(color) {
  const grp = new THREE.Group();
  const wheel = g('wheel', () => new THREE.CylinderGeometry(0.07, 0.07, 0.04, 10));
  const w1 = mesh(wheel, mat(DARK), -0.13, 0.07, 0); w1.rotation.z = Math.PI / 2;
  const w2 = mesh(wheel, mat(DARK), 0.13, 0.07, 0); w2.rotation.z = Math.PI / 2;
  const shield = mesh(g('shield', () => new THREE.BoxGeometry(0.28, 0.16, 0.03)), mat(color), 0, 0.16, 0.04);
  const barrel = mesh(g('atbarrel', () => new THREE.CylinderGeometry(0.022, 0.03, 0.4, 6)), mat(METAL), 0, 0.16, 0.2);
  barrel.rotation.x = Math.PI / 2;
  const trail = mesh(g('trail', () => new THREE.BoxGeometry(0.04, 0.03, 0.3)), mat(METAL), 0, 0.05, -0.16);
  const sand = mesh(g('sand', () => new THREE.TorusGeometry(0.24, 0.05, 4, 10, Math.PI * 1.2)), mat('#b9a37a'), 0, 0.03, 0.02);
  sand.rotation.x = -Math.PI / 2; sand.rotation.z = -Math.PI * 0.1 + Math.PI * 0.0;
  grp.add(w1, w2, shield, barrel, trail, sand);
  return grp;
}

export function createUnitModel(type, color) {
  switch (type) {
    case 'soldaat': return soldier(color, false);
    case 'raket': return soldier(color, true);
    case 'tank': return tank(color);
    case 'bunker': return bunker(color);
    case 'pak': return pak(color);
  }
  return new THREE.Group();
}

export function createBonusModel(key) {
  const grp = new THREE.Group();
  if (key === 'olie') {
    const legGeo = g('derrickleg', () => new THREE.CylinderGeometry(0.015, 0.025, 0.8, 4));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const leg = mesh(legGeo, mat('#3a3a3a'), Math.cos(a) * 0.09, 0.4, Math.sin(a) * 0.09);
      leg.rotation.z = -Math.cos(a) * 0.15; leg.rotation.x = Math.sin(a) * 0.15;
      grp.add(leg);
    }
    grp.add(mesh(g('derricktop', () => new THREE.BoxGeometry(0.08, 0.06, 0.08)), mat('#f5c518'), 0, 0.82, 0));
    const tank1 = mesh(g('oiltank', () => new THREE.CylinderGeometry(0.13, 0.13, 0.18, 12)), mat('#d6d3cc'), 0.32, 0.09, 0.1);
    grp.add(tank1);
    const pump = mesh(g('pumpbeam', () => new THREE.BoxGeometry(0.34, 0.04, 0.05)), mat('#222'), -0.3, 0.25, -0.05);
    pump.rotation.z = 0.25;
    grp.add(pump, mesh(g('pumppost', () => new THREE.BoxGeometry(0.05, 0.24, 0.05)), mat('#555'), -0.3, 0.12, -0.05));
  } else if (key === 'stad') {
    const rnd = (s) => { const x = Math.sin(s * 99.7) * 43758.5; return x - Math.floor(x); };
    for (let i = 0; i < 7; i++) {
      const h = 0.15 + rnd(i + 1) * 0.55;
      const b = mesh(g('bld', () => new THREE.BoxGeometry(0.16, 1, 0.16)), mat(i % 3 ? '#cfd5dd' : '#9aa5b1'), 0, h / 2, 0);
      b.scale.y = h;
      const a = i * 2.1, r = i === 0 ? 0 : 0.2 + rnd(i + 10) * 0.12;
      b.position.x = Math.cos(a) * r; b.position.z = Math.sin(a) * r;
      grp.add(b);
    }
  } else if (key === 'fort') {
    const wallGeo = g('wall', () => new THREE.BoxGeometry(0.5, 0.16, 0.06));
    const towerGeo = g('tower', () => new THREE.CylinderGeometry(0.07, 0.08, 0.28, 8));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const w = mesh(wallGeo, mat('#8d8778'), Math.cos(a) * 0.25, 0.08, Math.sin(a) * 0.25);
      w.rotation.y = -a + Math.PI / 2;
      grp.add(w);
      const ta = a + Math.PI / 4;
      grp.add(mesh(towerGeo, mat('#77715f'), Math.cos(ta) * 0.35, 0.14, Math.sin(ta) * 0.35));
    }
    const flag = mesh(g('flagpole', () => new THREE.CylinderGeometry(0.01, 0.01, 0.4, 4)), mat('#333'), 0, 0.2, 0);
    grp.add(flag, mesh(g('flag', () => new THREE.BoxGeometry(0.14, 0.08, 0.01)), mat('#c0392b'), 0.07, 0.36, 0));
  } else if (key === 'kazerne') {
    // barakken: lange gebouwen met puntdak + vlaggenmast
    const bodyGeo = g('barrack', () => new THREE.BoxGeometry(0.22, 0.14, 0.6));
    const roofGeo = g('barrackroof', () => {
      const r = new THREE.CylinderGeometry(0.15, 0.15, 0.62, 3); r.rotateX(Math.PI / 2); r.rotateZ(Math.PI / 2 * 0 ); return r;
    });
    for (let i = 0; i < 2; i++) {
      const x = (i - 0.5) * 0.34;
      grp.add(mesh(bodyGeo, mat('#7d8a5a'), x, 0.07, 0));
      const roof = mesh(roofGeo, mat('#5b4a3a'), x, 0.19, 0);
      roof.rotation.z = Math.PI; roof.rotation.y = 0;
      roof.scale.set(0.85, 1, 0.45);
      grp.add(roof);
    }
    grp.add(mesh(g('flagpole', () => new THREE.CylinderGeometry(0.01, 0.01, 0.4, 4)), mat('#333'), 0, 0.2, 0.42));
    grp.add(mesh(g('flaggreen', () => new THREE.BoxGeometry(0.14, 0.08, 0.01)), mat('#4f6b2f'), 0.07, 0.36, 0.42));
  } else if (key === 'fabriek') {
    grp.add(mesh(g('factory', () => new THREE.BoxGeometry(0.55, 0.22, 0.38)), mat('#8a5a44'), 0, 0.11, 0));
    const sawGeo = g('saw', () => { const r = new THREE.CylinderGeometry(0.1, 0.1, 0.38, 3); r.rotateX(Math.PI / 2); return r; });
    for (let i = 0; i < 3; i++) grp.add(mesh(sawGeo, mat('#6d6d6d'), -0.18 + i * 0.18, 0.25, 0));
    const chim = g('chimney', () => new THREE.CylinderGeometry(0.04, 0.05, 0.5, 8));
    grp.add(mesh(chim, mat('#5a3b2e'), 0.2, 0.3, 0.12), mesh(chim, mat('#5a3b2e'), 0.2, 0.3, -0.06));
    const smoke = g('smoke', () => new THREE.SphereGeometry(0.06, 6, 4));
    for (let i = 0; i < 3; i++) {
      const sm = mesh(smoke, mat('#cfcfcf', { transparent: true, opacity: 0.7 }), 0.2 + i * 0.05, 0.6 + i * 0.1, 0.12);
      sm.scale.setScalar(1 + i * 0.4); sm.castShadow = false;
      grp.add(sm);
    }
  }
  return grp;
}

/** Parachute (koepel + lijnen) boven de oorsprong. */
export function createParachute(color) {
  const grp = new THREE.Group();
  const canopy = mesh(g('canopy', () => new THREE.SphereGeometry(0.55, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2.3)),
    mat('#f1efe8', { side: THREE.DoubleSide }), 0, 1.1, 0);
  const stripe = mesh(g('canopystripe', () => new THREE.SphereGeometry(0.565, 10, 2, 0, Math.PI * 2, Math.PI / 4.2, Math.PI / 10)),
    mat(color, { side: THREE.DoubleSide }), 0, 1.1, 0);
  grp.add(canopy, stripe);
  const lineGeo = g('chuteline', () => new THREE.CylinderGeometry(0.006, 0.006, 1, 3));
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const top = new THREE.Vector3(Math.cos(a) * 0.48, 1.32, Math.sin(a) * 0.48);
    const bottom = new THREE.Vector3(0, 0.35, 0);
    const l = new THREE.Mesh(lineGeo, mat('#555'));
    l.position.copy(top).add(bottom).multiplyScalar(0.5);
    l.scale.y = top.distanceTo(bottom);
    l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bottom).normalize());
    grp.add(l);
  }
  return grp;
}
