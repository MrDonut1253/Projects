/* =========================================================
   Figuren: Modelle mit Gelenken und prozedurale Animation
   ---------------------------------------------------------
   Aufbau (Höhe ≈ 1,78 m):
     root (Position, Blickrichtung)
       body (Fallen/Liegen, Wippen)        – Ursprung an den Füßen
         hips (y 0,93)
           torso (Vorbeugen/Drehen)  → Rumpf-Mesh, neck → head
             shL/shR (Schultern) → elL/elR (Ellbogen, Unterarm + Hand [+ Waffe])
           thL/thR (Hüftgelenke) → knL/knR (Knie, Unterschenkel + Stiefel)
   Alle Teile sind zusammengefügte Low-Poly-Quader mit Vertexfarben.
   ========================================================= */
let HUMAN_MAT = null, EYE_MAT = null, SELF_MAT = null;
const HGEO = {};
// Teil einmal bauen und für gleich aussehende Figuren wiederverwenden
function hPart(key, fn) { return HGEO[key] || (HGEO[key] = fn(new GB()).build()); }
// deterministischer Zufall pro Figur (Aussehen)
const hrand = seed => { const R = makeRng(seed >>> 0); return R; };

function charMaterials() {
  if (HUMAN_MAT) return;
  HUMAN_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Spieler: eigene Farben schwach selbstleuchtend, damit man sich im Dunkeln sieht
  SELF_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
  SELF_MAT.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.22;'); };
  EYE_MAT = new THREE.MeshBasicMaterial({ vertexColors: true });
}

/* ---------- Kleidung & Körper ---------- */
// o: { skin, shirt, pants, boots, hair, hairStyle, vest, pack, w (Breite), seed, zombie, gown }
function buildTorso(o) {
  const g = new GB(), w = o.w, R = hrand(o.seed);
  // Becken, Bauch, Brust – leicht verjüngt
  g.box(0, 0.03, 0, 0.36 * w, 0.18, 0.23, o.pants);
  g.box(0, 0.06, 0, 0.37 * w, 0.05, 0.235, o.belt || '#2a2420');                       // Gürtel
  g.box(0, 0.22, 0, 0.38 * w, 0.22, 0.22, o.shirt);
  g.box(0, 0.42, 0, 0.46 * w, 0.26, 0.26, o.shirt);
  g.box(0, 0.53, 0, 0.36 * w, 0.06, 0.22, o.shirt);                                  // Schulteransatz
  if (o.collar) g.box(0, 0.555, 0.02, 0.18, 0.05, 0.2, o.collar);
  if (o.vest) {
    g.box(0, 0.36, 0.005, 0.44 * w, 0.32, 0.275, o.vest);
    for (const sx of [-0.12, 0, 0.12]) g.box(sx * w, 0.27, 0.15, 0.1, 0.1, 0.04, o.pouch || '#3a4136');
    g.box(0.12 * w, 0.44, 0.15, 0.06, 0.08, 0.03, '#1a1c1a');                             // Funkgerät
  }
  if (o.pack) { g.box(0, 0.38, -0.2, 0.34 * w, 0.4, 0.14, o.pack); g.box(0, 0.22, -0.2, 0.3 * w, 0.08, 0.16, '#3a3024'); for (const sx of [-0.1, 0.1]) g.box(sx * w, 0.42, 0.132, 0.04, 0.32, 0.01, '#2a2218'); }
  if (o.gown) { g.box(0, 0.02, 0, 0.4 * w, 0.3, 0.25, o.shirt); g.box(0, -0.18, 0, 0.42 * w, 0.2, 0.26, o.shirt); }
  if (o.zombie) {
    // zerrissene, blutige Kleidung
    const n = R.int(2, 4);
    for (let k = 0; k < n; k++) {
      const side = R.chance(0.7) ? 1 : -1, x = R.float(-0.16, 0.16) * w, y = R.float(0.12, 0.5);
      g.box(x, y, side * 0.137, R.float(0.06, 0.16), R.float(0.05, 0.14), 0.006, R.pick(['#4a0b0b', '#5e1212', '#2e0707']));
    }
    if (R.chance(0.35)) { g.box(R.float(-0.1, 0.1), 0.34, 0.135, 0.12, 0.12, 0.008, o.skin); for (let k = 0; k < 3; k++) g.box(0, 0.3 + k * 0.035, 0.142, 0.1, 0.012, 0.006, '#c9b49a'); }   // Rippen
    if (R.chance(0.4)) g.box(R.float(-0.12, 0.12) * w, 0.6, R.float(-0.08, 0.08), 0.1, 0.04, 0.1, o.shirt);       // Fetzen
  }
  return g.build();
}
function buildHead(o) {
  const g = new GB(), R = hrand(o.seed + 7);
  g.box(0, 0.03, 0, 0.1, 0.1, 0.1, o.skin);                       // Hals
  g.box(0, 0.2, 0, 0.25, 0.27, 0.26, o.skin);                     // Kopf
  g.box(0, 0.18, 0.13, 0.05, 0.06, 0.03, o.skin);                 // Nase
  g.box(0, 0.115, 0.125, 0.14, 0.05, 0.03, o.jaw || o.skin);      // Kinn
  for (const sx of [-1, 1]) g.box(sx * 0.13, 0.2, 0, 0.025, 0.07, 0.05, o.skin);   // Ohren
  if (o.zombie) {
    g.box(0, 0.11, 0.137, 0.1, 0.035, 0.012, '#240707');           // offener Mund
    if (R.chance(0.5)) g.box(R.float(-0.08, 0.08), R.float(0.17, 0.27), 0.131, R.float(0.04, 0.09), R.float(0.03, 0.07), 0.006, '#5a1010');   // Wunde
    g.box(0, 0.245, 0.129, 0.17, 0.03, 0.008, '#3a2a2a');           // dunkle Augenhöhlen
  } else {
    for (const sx of [-0.055, 0.055]) g.box(sx, 0.225, 0.131, 0.04, 0.025, 0.006, '#20180f');   // Augen
    g.box(0, 0.115, 0.131, 0.08, 0.015, 0.006, '#7a4a3a');           // Mund
  }
  const h = o.hair;
  if (h) {
    const st = o.hairStyle || 'short';
    if (st === 'short') { g.box(0, 0.345, -0.005, 0.27, 0.06, 0.28, h); g.box(0, 0.25, -0.12, 0.27, 0.2, 0.05, h); for (const sx of [-1, 1]) g.box(sx * 0.13, 0.28, -0.02, 0.025, 0.1, 0.2, h); }
    else if (st === 'long') { g.box(0, 0.345, -0.005, 0.27, 0.06, 0.28, h); g.box(0, 0.2, -0.12, 0.28, 0.34, 0.06, h); for (const sx of [-1, 1]) g.box(sx * 0.135, 0.22, -0.02, 0.03, 0.26, 0.22, h); }
    else if (st === 'bald') { for (const sx of [-1, 1]) g.box(sx * 0.128, 0.25, -0.04, 0.02, 0.1, 0.18, h); g.box(0, 0.24, -0.128, 0.24, 0.1, 0.02, h); }
    else if (st === 'helmet') {                                     // Einsatzhelm mit Visier
      g.box(0, 0.35, -0.01, 0.3, 0.1, 0.31, h).box(0, 0.27, -0.13, 0.3, 0.16, 0.06, h);
      for (const sx of [-1, 1]) g.box(sx * 0.148, 0.27, -0.01, 0.03, 0.16, 0.28, h);
      g.box(0, 0.285, 0.15, 0.27, 0.07, 0.02, '#1a2a33');
    }
    else if (st === 'cap') { g.box(0, 0.35, -0.01, 0.28, 0.07, 0.29, h); g.box(0, 0.33, 0.17, 0.24, 0.02, 0.1, h); }
  }
  return g.build();
}
function buildEyes(col) { return hPart('eyes' + col, g => g.box(-0.055, 0.225, 0.132, 0.045, 0.03, 0.01, col).box(0.055, 0.225, 0.132, 0.045, 0.03, 0.01, col)); }
function buildUpperArm(o) { return hPart(['ua', o.shirt, o.sleeve, o.w].join(), g => g.box(0, -0.13, 0, 0.13, 0.3, 0.14, o.sleeve || o.shirt).box(0, 0.0, 0, 0.15, 0.08, 0.16, o.sleeve || o.shirt)); }
function buildForearm(o, look) {
  return hPart(['fa', o.skin, o.cuff, o.glove, look].join(), g => {
    g.box(0, -0.1, 0, 0.115, 0.22, 0.125, o.cuff || o.skin);
    g.box(0, -0.25, 0, 0.1, 0.1, 0.11, o.glove || o.skin);           // Hand
    if (look) { g.at(0, 0, 0, 0.3); gunParts(g, look); g.at(0, 0, 0, 0); }
    return g;
  });
}
function buildThigh(o) { return hPart(['th', o.pants, o.w].join(), g => g.box(0, -0.215, 0, 0.165 * o.w, 0.44, 0.19, o.pants)); }
function buildShin(o) {
  return hPart(['sh', o.pants, o.boots, o.w].join(), g =>
    g.box(0, -0.2, 0, 0.145 * o.w, 0.4, 0.165, o.pants).box(0, -0.38, 0.01, 0.155 * o.w, 0.12, 0.18, o.boots).box(0, -0.455, 0.05, 0.155 * o.w, 0.07, 0.27, o.boots));
}

/* ---------- Figur zusammensetzen ---------- */
function makeHuman(o) {
  charMaterials();
  o.w = o.w || 1; o.seed = o.seed || 1;
  const mat = o.self ? SELF_MAT : (o.ownMat ? HUMAN_MAT.clone() : HUMAN_MAT);
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  body.scale.setScalar(o.scale || 1);
  const meshes = [], disposable = [];
  const grp = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  const mk = (geo, parent, m = mat, own = false) => { const me = new THREE.Mesh(geo, m); me.castShadow = !!o.shadow; parent.add(me); meshes.push(me); if (own) disposable.push(geo); return me; };
  const hips = grp(body, 0, 0.93, 0);
  const torso = grp(hips, 0, 0, 0);
  mk(buildTorso(o), torso, mat, true);
  const neck = grp(torso, 0, 0.56, 0);
  const head = grp(neck, 0, 0, 0);
  mk(buildHead(o), head, mat, true);
  let eyes = null;
  if (o.eyes) { eyes = mk(buildEyes(o.eyes), head, EYE_MAT); eyes.userData.noGhost = true; }
  const shL = grp(torso, -0.27 * o.w, 0.5, 0), shR = grp(torso, 0.27 * o.w, 0.5, 0);
  mk(buildUpperArm(o), shL); mk(buildUpperArm(o), shR);
  const elL = grp(shL, 0, -0.29, 0), elR = grp(shR, 0, -0.29, 0);
  mk(buildForearm(o, ''), elL);
  const armRMesh = mk(buildForearm(o, o.gun ? 'pistol' : ''), elR);
  const thL = grp(hips, -0.1 * o.w, -0.02, 0), thR = grp(hips, 0.1 * o.w, -0.02, 0);
  mk(buildThigh(o), thL); mk(buildThigh(o), thR);
  const knL = grp(thL, 0, -0.43, 0), knR = grp(thR, 0, -0.43, 0);
  mk(buildShin(o), knL); mk(buildShin(o), knR);
  // Umriss durch Wände (nur Spieler): zuerst gezeichnet, nur wo etwas davor ist
  const ghosts = [];
  if (o.ghost) {
    const gm = GHOST_MATS[o.ghost] || (GHOST_MATS[o.ghost] = new THREE.MeshBasicMaterial({ color: o.ghost, depthFunc: THREE.GreaterDepth, depthWrite: false }));
    for (const c of meshes) {
      c.renderOrder = 2;
      if (c.userData.noGhost) continue;
      const g = new THREE.Mesh(c.geometry, gm);
      g.renderOrder = 1; c.parent.add(g); ghosts.push(g);
      if (c === armRMesh) c.userData.ghost = g;
    }
  }
  // Langwaffen liegen an der Schulter (am Torso befestigt), Pistolen hält die Hand
  let shoulderGun = null;
  if (o.gun) { shoulderGun = new THREE.Mesh(new THREE.BufferGeometry(), mat); shoulderGun.visible = false; shoulderGun.renderOrder = 2; torso.add(shoulderGun); }   // nach dem Umriss zeichnen
  const setGun = look => {
    const long = !!LONG_HOLD[look];
    armRMesh.geometry = buildForearm(o, long ? '' : look);
    if (armRMesh.userData.ghost) armRMesh.userData.ghost.geometry = armRMesh.geometry;
    if (shoulderGun) { shoulderGun.visible = long; if (long) shoulderGun.geometry = longGunGeo(look); }
  };
  return {
    root, body, hips, torso, neck, head, shL, shR, elL, elR, thL, thR, knL, knR, ghosts, setGun, mat, disposable, get gun() { return shoulderGun; }, eyes,
    look: o.gun ? 'pistol' : '', phase: Math.random() * 10, bar: null, o
  };
}
function disposeHuman(m) { for (const g of m.disposable) g.dispose(); if (m.mat !== HUMAN_MAT && m.mat !== SELF_MAT) m.mat.dispose(); }

/* ---------- Spieler ---------- */
function makePlayerModel() {
  const m = makeHuman({
    seed: 11, skin: '#d9a982', shirt: '#3d4a36', sleeve: '#3d4a36', pants: '#2c3038', boots: '#17181a', belt: '#1e1b18',
    vest: '#262b24', pouch: '#353c31', pack: '#4a3e2c', hair: '#3a2a1e', hairStyle: 'short', collar: '#2a3326',
    cuff: '#3d4a36', glove: '#1e1f1c', gun: true, self: true, ghost: '#d8c9a0'
  });
  // Messer in der linken Hand (nur beim Stechen sichtbar)
  const kg = new GB(); kg.box(0, -0.42, 0.0, 0.025, 0.24, 0.05, '#c9ced4').box(0, -0.27, 0.0, 0.04, 0.1, 0.05, '#2a1e14');
  m.knife = new THREE.Mesh(kg.build(), SELF_MAT); m.knife.visible = false; m.elL.add(m.knife);
  return m;
}

/* ---------- Zombies: jeder sieht anders aus ---------- */
const Z_SKIN = ['#cfcac0', '#c4c0b6', '#d6d1c6', '#bdb9ae', '#c9c3b4', '#b9b7ad', '#d0c8bb'];   // blass, grau-weiß (Konzeptbild)
const Z_SHIRT = ['#6b4b3e', '#3e5468', '#5a5a5a', '#7a3b3b', '#4f6a4a', '#8a7a5a', '#2f3b52', '#9a9a8a', '#5e4a6e', '#a8a091', '#3a3a3a'];
const Z_PANTS = ['#2e3440', '#3b3a36', '#4a4238', '#283a4a', '#3a3f2f', '#55524a'];
const Z_HAIR = ['#2a221c', '#4a3a2a', '#777068', '#1a1a1a', '#6a4a2a', '#9a9a90'];
function zombieModel(z) {
  const R = makeRng(z.id * 2654435761 + 17), pk = a => R.pick(a), th = G.L.themeId;
  let o;
  if (z.type === 'boss') o = { skin: '#7f8a78', shirt: '#46546a', sleeve: '#46546a', pants: '#2a323e', boots: '#111', scale: 1.42, w: 1.45, eyes: '#ff3a1a', hair: '#3a4048', hairStyle: 'helmet',
    vest: '#c8b43a', pouch: '#3a3a30', belt: '#151515', collar: '#c8c2a0' };
  else if (z.type === 'brute') o = { skin: '#aaa59c', shirt: '#4a3a3a', sleeve: '#aaa59c', pants: '#2a2a2e', boots: '#1a1a1a', scale: 1.28, w: 1.35, eyes: '#ff6a2a', hair: null, belt: '#3a2a1a' };
  else if (z.type === 'runner') o = { skin: '#c6c0b2', shirt: '#7a2a2a', sleeve: '#c6c0b2', pants: pk(Z_PANTS), boots: '#2a2622', scale: 0.95, w: 0.85, eyes: '#ffdd44', hair: pk(Z_HAIR), hairStyle: pk(['short', 'long', 'bald']) };
  else {
    const gown = th === 'klinik' && R.chance(0.5), shirt = gown ? '#9fb3bf' : pk(Z_SHIRT), skin = pk(Z_SKIN);
    o = { skin, shirt, sleeve: R.chance(0.5) ? shirt : skin, pants: gown ? skin : pk(Z_PANTS), boots: R.pick(['#1d1f22', '#3a2a1e', '#4a4a4a', skin]), gown,
      eyes: '#ffcf6a', hair: R.chance(0.3) ? pk(Z_HAIR) : null, hairStyle: pk(['short', 'long', 'bald', 'bald']), collar: R.chance(0.3) ? '#d8d4c8' : null, belt: '#2a2420' };
  }
  Object.assign(o, { seed: z.id * 97 + 3, zombie: true, shadow: false, ownMat: true, cuff: o.sleeve === o.skin ? o.skin : null });
  const m = makeHuman(o);
  // Eigenheiten: Humpeln, Haltung, Kopfneigung, hängende Arme
  m.limp = R.chance(0.5) ? R.pick([-1, 1]) : 0;
  m.hunch = z.type === 'runner' ? 0.42 : z.type === 'boss' ? 0.12 : z.type === 'brute' ? 0.22 : R.float(0.18, 0.45);
  m.headTilt = R.float(-0.45, 0.45);
  m.armMode = z.type === 'runner' ? 2 : R.weighted([[0, 5], [1, 3], [2, 1]])[0];   // 0 greift, 1 ein Arm hängt, 2 beide hängen
  m.off = R.float(0, 10);
  return m;
}

/* ---------- Animation ---------- */
// Schrittfrequenz passend zum Tempo: Ein Schritt bewegt den Körper um die Schrittlänge
// 2·Beinlänge·sin(Ausschlag); ein ganzer Zyklus (2π) sind zwei Schritte.
const LEG_LEN = 0.89;
function stepRate(speed, amp) {
  if (speed < 0.03) return 0;
  const stride = Math.max(0.06, 2 * LEG_LEN * Math.sin(amp));
  return Math.PI * speed / stride;
}
// Gehzyklus mit Kniebeugung; a = Stärke 0..1 (abhängig vom Tempo)
function walkCycle(m, a, limp = 0) {
  const s = Math.sin(m.phase), c = Math.cos(m.phase);
  const aL = a * (limp === -1 ? 0.45 : 1), aR = a * (limp === 1 ? 0.45 : 1);
  m.thL.rotation.x = s * 0.6 * aL;
  m.thR.rotation.x = -s * 0.6 * aR;
  m.knL.rotation.x = Math.max(0, Math.sin(m.phase + 1.7)) * 1.0 * aL;
  m.knR.rotation.x = Math.max(0, Math.sin(m.phase + 1.7 + Math.PI)) * 1.0 * aR;
  m.body.position.y = Math.abs(c) * 0.04 * a - 0.015 * a;
  m.hips.rotation.z = s * 0.05 * a + limp * 0.06 * a;
  m.torso.rotation.y = -s * 0.12 * a;
}
function resetLimbs(m) {
  for (const j of [m.shL, m.shR, m.elL, m.elR, m.thL, m.thR, m.knL, m.knR, m.torso, m.head, m.neck, m.hips]) j.rotation.set(0, 0, 0);   // setzt auch das Quaternion zurück
  m.body.position.set(0, 0, 0); m.body.rotation.set(0, 0, 0);
}

// Langwaffen: Werte in den ursprünglichen Waffen-Koordinaten (Lauf entlang -y):
// butt = Kolbenende, grip = rechte Hand (Pistolengriff), fore = linke Hand (Handschutz/Pumpe)
const LONG_HOLD = {
  smg: { butt: -0.5, grip: -0.62, fore: -0.84 }, smgsd: { butt: -0.5, grip: -0.62, fore: -0.84 },
  shotgun: { butt: -0.37, grip: -0.6, fore: -0.95 }, double: { butt: -0.36, grip: -0.62, fore: -0.86 },
  rifle: { butt: -0.35, grip: -0.62, fore: -0.95 }, sniper: { butt: -0.48, grip: -0.64, fore: -0.98 }
};
// Lage an der Schulter (Torso-Koordinaten): rechts neben der Mitte, auf Schulterhöhe
const GUN_X = 0.12, GUN_Y = 0.4;
function longGunGeo(look) {
  return HGEO['lg-' + look] || (HGEO['lg-' + look] = (() => { const g = gunParts(new GB(), look).build(); g.rotateX(-Math.PI / 2); return g; })());   // Lauf nach vorne (+z), oben bleibt oben
}
// Punkt auf der Waffe (ursprüngliche Koordinaten y, z) -> Waffen-Mesh-Koordinaten
const gunPt = (v, y, z) => v.set(0, z, -y);

// Griffpunkt der linken Hand an der Pistole (Abstand vor der rechten Hand, Unterarm-Koordinaten)
const GRIP = { pistol: [-0.07, -0.3, -0.02], magnum: [-0.07, -0.33, -0.02], smg: [-0.02, -0.52, -0.04], smgsd: [-0.02, -0.52, -0.04],
  shotgun: [-0.02, -0.66, 0.0], double: [-0.02, -0.56, 0.0], rifle: [-0.02, -0.68, 0.0], sniper: [-0.02, -0.72, 0.0] };
const _ik = { t: new THREE.Vector3(), v: new THREE.Vector3(), u: new THREE.Vector3(), f: new THREE.Vector3(), w: new THREE.Vector3(), x: new THREE.Vector3(),
  pole: new THREE.Vector3(), m: new THREE.Matrix4(), e: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() };
// Zwei-Gelenk-IK: Schulter sh + Ellbogen el so drehen, dass die Hand (Unterarm-y -0.25) den Punkt (Torso-Koordinaten) erreicht
function armIK(sh, el, target, side) {
  const A = 0.29, B = 0.25;
  const v = _ik.v.copy(target).sub(sh.position);
  let d = v.length();
  d = clamp(d, Math.abs(A - B) + 0.02, A + B - 0.005);
  const dir = v.normalize();
  // Ellbogen zeigt nach außen-unten
  const pole = _ik.pole.set(side * 0.8, -1, -0.25).normalize();
  const perp = _ik.w.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  const alpha = Math.acos(clamp((A * A + d * d - B * B) / (2 * A * d), -1, 1));
  const u = _ik.u.copy(dir).multiplyScalar(Math.cos(alpha)).addScaledVector(perp, Math.sin(alpha));   // Oberarm-Richtung
  // Unterarm-Richtung vom Ellbogen zum Ziel
  const elbow = _ik.e.copy(u).multiplyScalar(A);
  const f = _ik.f.copy(dir).multiplyScalar(d).sub(elbow).normalize();
  // Basis der Schulter: lokale -y = Oberarm, lokale +z = Richtung, in die der Unterarm abknickt
  const yAx = _ik.y.copy(u).negate();
  const zAx = _ik.z.copy(f).addScaledVector(u, -f.dot(u)).normalize();
  const xAx = _ik.x.copy(yAx).cross(zAx).normalize();
  _ik.m.makeBasis(xAx, yAx, zAx);
  sh.quaternion.setFromRotationMatrix(_ik.m);
  const inner = Math.acos(clamp((A * A + B * B - d * d) / (2 * A * B), -1, 1));
  el.rotation.set(-(Math.PI - inner), 0, 0);
}

function animPlayer(pm, p, dt, t) {
  const spd = Math.hypot(p.vx, p.vy), a = Math.min(1, spd / 2.4);
  resetLimbs(pm);
  // Bewegungsrichtung relativ zum Blick: vorwärts / seitwärts / rückwärts
  let rel = 0;
  if (spd > 0.15) rel = angDiff(p.ang, Math.atan2(p.vy, p.vx));
  const back = Math.abs(rel) > Math.PI / 2 + 0.2;
  let legYaw = back ? rel - Math.sign(rel) * Math.PI : rel;            // Beine zeigen entlang der Laufachse
  legYaw = clamp(legYaw, -1.0, 1.0) * Math.min(1, spd / 0.6);
  pm.hipYaw = (pm.hipYaw || 0) + (legYaw - (pm.hipYaw || 0)) * Math.min(1, dt * 10);
  const fwd = Math.cos(rel) * a, side = Math.sin(rel) * a;
  // Schritte: ruhig und gleitend
  const amp = 0.55 * Math.pow(a, 0.7);                              // Beinausschlag (rad)
  pm.phase += dt * stepRate(spd, amp) * (back ? -1 : 1);           // Füße rutschen nicht
  const s = Math.sin(pm.phase), c = Math.cos(pm.phase);
  pm.thL.rotation.x = s * amp; pm.thR.rotation.x = -s * amp;
  pm.knL.rotation.x = Math.max(0, Math.sin(pm.phase + (back ? -1.7 : 1.7))) * 0.85 * a + 0.08 * a;
  pm.knR.rotation.x = Math.max(0, Math.sin(pm.phase + (back ? -1.7 : 1.7) + Math.PI)) * 0.85 * a + 0.08 * a;
  pm.body.position.y = Math.abs(c) * 0.018 * a;                           // leichtes Federn (Füße bleiben über dem Boden)
  pm.hips.rotation.y = -pm.hipYaw;                                       // Becken dreht in Laufrichtung
  pm.hips.rotation.z = s * 0.015 * a + Math.sin(t * 0.7) * 0.01 * (1 - a);
  // Oberkörper: bleibt auf das Ziel ausgerichtet, lehnt sich in die Bewegung, atmet
  pm.torso.rotation.y = pm.hipYaw - s * 0.04 * a;
  pm.torso.rotation.x = 0.1 * Math.max(0, fwd) - 0.05 * Math.max(0, -fwd) + Math.sin(t * 1.8) * 0.018 * (1 - a) + 0.05;
  pm.torso.rotation.z = -side * 0.09;
  pm.neck.rotation.x = -pm.torso.rotation.x * 0.7;                       // Kopf bleibt ruhig
  pm.neck.rotation.z = -pm.torso.rotation.z * 0.6;
  // Waffe im Anschlag mit Rückstoß und leichtem Schritt-Wippen
  const W = curW(), look = W.look, heavy = W.cls !== 'pistol';
  const kick = p.shotT < 0.12 ? (0.12 - p.shotT) / 0.12 : 0;
  const bob = Math.sin(pm.phase * 2) * 0.025 * a, sway = (1 - (p.steady || 0)) * Math.sin(t * 2.3) * 0.015;
  const hold = LONG_HOLD[look];
  const busy = p.reloadT > 0 || p.switchT > 0 || p.shoveT > 0 || p.knifeT > 0 || p.dead;
  pm.torso.rotation.x -= kick * 0.06;
  if (hold) {
    // Langwaffe: Kolben in der rechten Schulter, Lauf waagrecht nach vorne; Rückstoß drückt in die Schulter
    const g = pm.gun;
    g.position.set(GUN_X, GUN_Y + bob * 0.4, hold.butt - kick * 0.06);   // Kolbenende liegt bei Torso-z ≈ 0
    g.rotation.set(-kick * 0.12 + sway * 0.5, sway, 0);
    if (p.switchT > 0) g.rotation.x = (p.switchT / SWAP_TIME) * 0.9;     // beim Wechseln nach unten
    if (p.reloadT > 0) { const k = Math.sin((1 - p.reloadT / W.reload) * Math.PI); g.rotation.x = 0.35 * k; g.rotation.z = 0.4 * k; }
    pm.torso.updateMatrixWorld(true);
    // rechte Hand am Griff, linke Hand am Handschutz – beide per IK
    const tR = _ik.t; gunPt(tR, hold.grip, -0.09); g.updateMatrix(); tR.applyMatrix4(g.matrix);
    armIK(pm.shR, pm.elR, tR, 1);
    if (!busy) { const tL = _ik.t; gunPt(tL, hold.fore, -0.05); tL.applyMatrix4(g.matrix); armIK(pm.shL, pm.elL, tL, -1); }
  } else {
    // Pistole: beide Arme nach vorne, linke Hand stützt den Griff
    pm.shR.rotation.set(-Math.PI / 2 - kick * 0.4 + bob, sway, -0.12);
    pm.elR.rotation.x = -0.06;
    if (!busy) {
      pm.root.updateMatrixWorld(true);
      const g = GRIP[look] || GRIP.pistol;
      const tgt = _ik.t.set(g[0], g[1], g[2]);
      pm.elR.localToWorld(tgt);
      pm.torso.worldToLocal(tgt);
      armIK(pm.shL, pm.elL, tgt, -1);
    }
  }
  // Nachladen: linke Hand holt neues Magazin, Waffe kippt
  if (p.reloadT > 0) {
    const f = 1 - p.reloadT / W.reload, k = Math.sin(f * Math.PI);
    pm.shL.rotation.set(-0.5 - (1 - k) * 0.6, 0, 0.3); pm.elL.rotation.x = -1.2 * k;
    if (!hold) { pm.shR.rotation.set(-1.05, 0, -0.4); pm.elR.rotation.x = -0.55; }
    pm.torso.rotation.x += 0.08 * k;
  }
  // Waffe wechseln: kurz nach unten
  if (p.switchT > 0) { const k = p.switchT / SWAP_TIME; if (!hold) pm.shR.rotation.x = -Math.PI / 2 + k * 1.2; pm.shL.rotation.set(-0.4, 0, 0.1); }
  // Schubsen: Arme ausbreiten, Drehung
  if (p.shoveT > 0) {
    const f = 1 - p.shoveT / SHOVE.anim, sw = Math.sin(f * Math.PI);
    pm.shL.rotation.set(-1.3, 0, -0.3 - sw * 1.0); pm.shR.rotation.set(-1.3, 0, 0.3 + sw * 1.0);
    pm.elL.rotation.x = pm.elR.rotation.x = -0.2;
    pm.body.rotation.y = Math.sin(f * Math.PI * 2) * 0.6;
    pm.torso.rotation.x = 0.2 * sw;
  }
  // Messerstich mit links
  if (p.knifeT > 0) {
    const f = 1 - p.knifeT / KNIFE.anim, sw = Math.sin(f * Math.PI);
    pm.shL.rotation.set(-1.0 - sw * 0.7, 0, 0.4); pm.elL.rotation.x = -0.9 + sw * 0.9;
    pm.torso.rotation.y = -0.45 * sw; pm.torso.rotation.x = 0.15 * sw;
  }
  if (pm.knife) pm.knife.visible = !!p.knife && p.knifeT > 0;
  // Tod: nach hinten umfallen
  if (p.dead) {
    pm.deadT = Math.min(1, (pm.deadT || 0) + dt * 2.5);
    const f = pm.deadT * pm.deadT * (3 - 2 * pm.deadT);
    pm.body.rotation.x = -f * Math.PI / 2; pm.body.position.y = f * 0.14;
    pm.shL.rotation.set(-0.4 * f, 0, -1.2 * f); pm.shR.rotation.set(-0.4 * f, 0, 1.2 * f);
  } else pm.deadT = 0;
}

// Arme der Zombies (ohne Hilfsobjekte pro Bild)
function zReach(sh, el, sgn, zr, sway) { sh.rotation.set(-1.25 + sgn * sway, 0, zr); el.rotation.x = -0.3 - Math.abs(sway); }
function zDangle(m, sh, el, zr, ph, runner, a) { sh.rotation.set(Math.sin(m.phase + ph) * (runner ? 0.9 : 0.3) * Math.max(0.3, a), 0, zr * 1.5); el.rotation.x = runner ? -0.9 : -0.15; }

// Ragdoll im Bild: Körper kippt um die Achse quer zur Fallrichtung (Winkel aus sim.js),
// Gliedmaßen hängen an einer gedämpften Feder und schlackern beim Kippen und Aufschlag nach.
const _ragAxis = new THREE.Vector3();
function animRagdoll(m, z, dt) {
  if (!m.rag) {
    // Fallrichtung in Figur-Koordinaten (vorne = +z, rechts = +x)
    const s = Math.sin(z.ang), c = Math.cos(z.ang);
    const lx = z.fallX * s - z.fallY * c, lz = z.fallX * c + z.fallY * s;
    m.rag = { ax: lz, az: -lx, fwd: lz, side: lx, s: 0, v: 0, w: z.fallW };
  }
  const r = m.rag, h = Math.min(dt, 1 / 30);
  // Feder: zieht zur Ruhe, wird von der Änderung der Kippgeschwindigkeit angestoßen
  const acc = (z.fallW - r.w) / Math.max(h, 1e-4); r.w = z.fallW;
  r.v += (-90 * r.s - 7 * r.v - acc * 0.12) * h; r.s += r.v * h;
  r.s = clamp(r.s, -1.2, 1.2);
  m.body.quaternion.setFromAxisAngle(_ragAxis.set(r.ax, 0, r.az).normalize(), z.fall);
  const e = z.fall / (Math.PI / 2), off = m.off, k = r.s;
  m.body.position.y = e * 0.13;
  // Grundhaltung liegend, dazu das Schlackern (Arme und Kopf am stärksten)
  m.shL.rotation.set(-0.3 * e * r.fwd - k * r.fwd, 0, -1.1 * e - 0.2 * Math.sin(off) + k * r.side);
  m.shR.rotation.set(-0.2 * e * r.fwd - k * r.fwd, 0, 1.0 * e + 0.2 * Math.cos(off) + k * r.side);
  m.elL.rotation.x = -0.5 * e - Math.abs(k) * 0.6; m.elR.rotation.x = -0.3 * e - Math.abs(k) * 0.5;
  m.thL.rotation.x = 0.2 * e + k * 0.4 * r.fwd; m.thR.rotation.x = -0.15 * e + k * 0.3 * r.fwd;
  m.knR.rotation.x = 0.5 * e + Math.abs(k) * 0.4;
  m.neck.rotation.x = -k * 0.8 * r.fwd; m.neck.rotation.z = k * 0.6 * r.side;
  m.head.rotation.y = 0.6 * e * Math.sin(off * 3);
  if (z.rest && Math.abs(r.s) < 0.01 && Math.abs(r.v) < 0.05) {
    m.settled = true; m.root.updateMatrixWorld(true); m.root.traverse(o => { o.matrixAutoUpdate = false; });
  }
}

function animZombie(m, z, dt, t) {
  // Leiche, die fertig umgefallen ist: Pose bleibt, nichts mehr rechnen
  if (z.dead && m.settled) return;
  if (z.dead && !m.deadInit) { m.deadInit = true; m.mat.emissive.setRGB(0, 0, 0); if (m.eyes) m.eyes.visible = false; }   // tot: kein Leuchten
  resetLimbs(m);
  const off = m.off;
  if (z.dead && z.fall !== undefined) { animRagdoll(m, z, dt); return; }
  // Liegen, Umfallen, Aufstehen, tot
  if (z.dead || z.state === 'lying' || z.state === 'rise' || z.state === 'down') {
    let f = 1;
    if (z.dead) f = Math.min(1, z.deadT / 0.45);
    else if (z.state === 'down') f = Math.min(1, (SHOVE.downT - z.downT) / 0.22);
    else if (z.state === 'rise') f = Math.max(0, z.riseT / 0.9);
    const e = f * f * (3 - 2 * f), dir = z.lie || 1;
    // kleiner Nachfederer beim Aufschlag
    const bounce = z.dead && z.deadT > 0.45 && z.deadT < 0.7 ? Math.sin((z.deadT - 0.45) / 0.25 * Math.PI) * 0.05 : 0;
    m.body.rotation.x = e * Math.PI / 2 * dir;
    m.body.position.y = e * 0.13 + bounce;
    m.body.rotation.z = e * 0.25 * Math.sin(off);
    // Gliedmaßen schlaff
    m.shL.rotation.set(-0.3 * e * dir, 0, -1.1 * e - 0.2 * Math.sin(off));
    m.shR.rotation.set(-0.2 * e * dir, 0, 1.0 * e + 0.2 * Math.cos(off));
    m.elL.rotation.x = -0.5 * e; m.elR.rotation.x = -0.3 * e;
    m.thL.rotation.x = 0.2 * e; m.thR.rotation.x = -0.15 * e; m.knR.rotation.x = 0.5 * e;
    m.head.rotation.y = 0.6 * e * Math.sin(off * 3);
    if (z.state === 'rise') { m.torso.rotation.x = (1 - e) * 0.5; m.shL.rotation.x = m.shR.rotation.x = -1.0 * (1 - e); }
    if (m.settleNext) { m.settled = true; if (m.mat.emissive.r) m.mat.emissive.setRGB(0, 0, 0); m.root.updateMatrixWorld(true); m.root.traverse(o => { o.matrixAutoUpdate = false; }); }
    return;
  }
  const spd = z.spd, runner = z.type === 'runner', brute = !!z.def.heavy;
  const a = Math.min(1, spd / (runner ? 2.4 : 1.2));
  const za = a * (runner ? 1 : 0.75);
  if (runner) {
    // Sprint: weite Schritte, hohe Knie, Arme pumpen gegengleich, Kopf nach vorne
    const amp = 0.72 * a;
    m.phase += dt * (stepRate(spd, amp) + 0.4);
    const sN = Math.sin(m.phase), cN = Math.cos(m.phase);
    m.thL.rotation.x = sN * amp; m.thR.rotation.x = -sN * amp;
    m.knL.rotation.x = (Math.max(0, Math.sin(m.phase + 1.9)) * 1.5 + 0.15) * a;
    m.knR.rotation.x = (Math.max(0, Math.sin(m.phase + 1.9 + Math.PI)) * 1.5 + 0.15) * a;
    m.body.position.y = Math.abs(cN) * 0.06 * a;
    m.torso.rotation.y = -sN * 0.16 * a;
    m.torso.rotation.x = 0.28 + 0.1 * a;
    m.neck.rotation.x = -0.25;
    m.neck.rotation.z = m.headTilt * 0.4;
    m.shL.rotation.set(-sN * 0.95 * a - 0.15, 0, 0.12); m.elL.rotation.x = -1.35;
    m.shR.rotation.set(sN * 0.95 * a - 0.15, 0, -0.12); m.elR.rotation.x = -1.35;
  } else {
  m.phase += dt * (stepRate(spd, 0.6 * za) + 0.4);           // +0,4: leichtes Schwanken auch im Stehen
  walkCycle(m, za, m.limp);
  // Haltung: gekrümmt, schwankend
  m.torso.rotation.x = m.hunch + Math.sin(m.phase * 0.5 + off) * 0.06;
  m.torso.rotation.z = Math.sin(m.phase * 0.5) * 0.08 + m.limp * 0.08;
  m.neck.rotation.z = m.headTilt + Math.sin(t * 1.3 + off) * 0.1;
  m.neck.rotation.x = -m.hunch * 0.6 + Math.sin(m.phase + off) * 0.08;
  // Arme
  const sway = Math.sin(m.phase * 0.5 + off) * 0.12;
  if (m.armMode === 2) zDangle(m, m.shL, m.elL, 0.12, 0, false, a); else zReach(m.shL, m.elL, 1, 0.12, sway);
  if (m.armMode === 0) zReach(m.shR, m.elR, -1, -0.12, sway); else zDangle(m, m.shR, m.elR, -0.12, Math.PI, false, a);
  }
  if (brute) { m.torso.rotation.x = 0.22; m.body.position.y *= 1.6; }
  // Angriff: ausholen (atkT > 0) und zuschlagen (atkT < 0)
  if (z.atkT > 0) {
    const k = Math.min(1, z.atkT / 0.5);
    m.shL.rotation.set(-1.3 - k * 1.0, 0, 0.2); m.shR.rotation.set(-1.3 - k * 1.0, 0, -0.2);
    m.elL.rotation.x = m.elR.rotation.x = -0.4 * k;
    m.torso.rotation.x = m.hunch - 0.25 * k;
  } else if (z.atkT < -0.45) {
    const k = (-z.atkT - 0.45) / 0.3;
    m.shL.rotation.x = m.shR.rotation.x = -0.9 - k * 0.6;
    m.torso.rotation.x = m.hunch + 0.35 * k;
  }
  // Treffer: zurückzucken, Kopf schnellt nach hinten, kurzes Aufleuchten
  if (z.hitT > 0) {
    const k = z.hitT / 0.15;
    m.torso.rotation.x -= 0.45 * k; m.neck.rotation.x -= 0.5 * k;
    m.shL.rotation.z += 0.3 * k; m.shR.rotation.z -= 0.3 * k;
    m.mat.emissive.setRGB(0.32 * k, 0.1 * k, 0.08 * k);
  } else if (m.mat.emissive.r) m.mat.emissive.setRGB(0, 0, 0);
  if (z.stagger > 0) m.body.rotation.z = Math.sin(t * 9) * 0.06;
}
