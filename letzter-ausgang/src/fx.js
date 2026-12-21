/* =========================================================
   Effekte: Patronenhülsen, Blutspritzer, Staub im Lichtkegel,
   Mündungsfeuer
   ========================================================= */
const FX = { casings: [], casIM: null, dust: null, dustP: [], flash: null };
const MAX_CAS = 140, N_DUST = 60;

// Blutspritzer-Textur: unregelmäßige Kleckse mit Ausläufern (prozedural)
function splatTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  const blob = (cx, cy, r) => { x.beginPath(); x.arc(cx, cy, r, 0, TAU); x.fill(); };
  blob(64, 64, 26);
  for (let k = 0; k < 14; k++) { const a = Math.random() * TAU, d = 18 + Math.random() * 26; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 4 + Math.random() * 12); }
  for (let k = 0; k < 18; k++) { const a = Math.random() * TAU, d = 34 + Math.random() * 26; blob(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 1.5 + Math.random() * 3.5); }
  for (let k = 0; k < 4; k++) {                    // Schlieren
    const a = Math.random() * TAU; x.lineWidth = 3 + Math.random() * 4; x.strokeStyle = '#fff';
    x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.cos(a) * 58, 64 + Math.sin(a) * 58); x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  return t;
}

function fxInit(scene) {
  // Blut am Boden: Spritzer-Textur statt Kreisen
  const dg = new THREE.PlaneGeometry(1, 1); dg.rotateX(-Math.PI / 2);
  const dm = new THREE.MeshLambertMaterial({ color: '#4e0707', alphaMap: splatTex(), alphaTest: 0.5, transparent: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  scene.remove(R3.decals);
  R3.decals = new THREE.InstancedMesh(dg, dm, 260);
  R3.decals.count = 0; R3.decals.frustumCulled = false; scene.add(R3.decals);
  // Patronenhülsen
  const cg = new GB().box(0, 0, 0, 0.022, 0.022, 0.055, '#ffffff').build();
  FX.casIM = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial({ color: '#d8a640', emissive: '#2a1c06' }), MAX_CAS);
  FX.casIM.count = 0; FX.casIM.frustumCulled = false; scene.add(FX.casIM);
  // Staub, der im Lichtkegel tanzt
  const pos = new Float32Array(N_DUST * 3), colA = new Float32Array(N_DUST * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('color', new THREE.BufferAttribute(colA, 3).setUsage(THREE.DynamicDrawUsage));
  FX.dust = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.045, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true }));
  FX.dust.frustumCulled = false; scene.add(FX.dust);
  for (let i = 0; i < N_DUST; i++) FX.dustP.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ph: Math.random() * TAU, init: false });
  // Mündungsfeuer: zwei gekreuzte, sternförmige Flächen
  const fc = document.createElement('canvas'); fc.width = fc.height = 64;
  const fx = fc.getContext('2d'), gr = fx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,190,90,0.9)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
  fx.fillStyle = gr; fx.beginPath();
  for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, r = k % 2 ? 10 : 32; fx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
  fx.closePath(); fx.fill();
  const fm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(fc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, color: new THREE.Color(3, 2.4, 1.6) });
  FX.flash = new THREE.Group();
  const q1 = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), fm), q2 = q1.clone(); q2.rotation.x = Math.PI / 2;
  FX.flash.add(q1, q2); FX.flash.visible = false; scene.add(FX.flash);
}
function fxClear() { FX.casings.length = 0; if (FX.casIM) FX.casIM.count = 0; for (const d of FX.dustP) d.init = false; }

// Schuss: Hülse auswerfen (rechts), Mündungsfeuer ausrichten
function fxShot(e) {
  const p = G.p, c = Math.cos(p.ang), s = Math.sin(p.ang);
  const W = curW();
  if (W.sound !== 'shotgun' || W.id !== 'doppel') {
    if (FX.casings.length >= MAX_CAS) FX.casings.shift();
    const side = 1.6 + Math.random() * 0.8;
    FX.casings.push({ x: p.x + c * 0.35 - s * 0.15, y: 1.35, z: p.y + s * 0.35 + c * 0.15,
      vx: -s * side + c * rnd(-0.5, 0.3), vy: rnd(1.6, 2.4), vz: c * side + s * rnd(-0.5, 0.3),
      rx: Math.random() * TAU, ry: Math.random() * TAU, sx: rnd(-14, 14), sy: rnd(-14, 14), rest: false, big: W.ammo === 's' });
  }
  const sz = { shotgun: 1.5, sniper: 1.4, magnum: 1.2, rifle: 1.1, silenced: 0.35 }[e.snd] || 0.85;
  FX.flash.position.set(e.x + e.dx * 0.12, 1.33, e.y + e.dy * 0.12);
  FX.flash.rotation.set(0, Math.atan2(e.dx, e.dy) + Math.PI / 2, Math.random() * TAU);
  FX.flash.scale.setScalar(sz * rnd(0.85, 1.2));
  FX.flashT = 0.05;
}

function fxFrame(dt, t) {
  // Mündungsfeuer
  FX.flashT = (FX.flashT || 0) - dt;
  FX.flash.visible = FX.flashT > 0;
  // Hülsen: fliegen, springen auf dem Boden, bleiben liegen
  let n = 0;
  for (const c of FX.casings) {
    if (!c.rest) {
      c.vy -= 9.8 * dt; c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
      c.rx += c.sx * dt; c.ry += c.sy * dt;
      if (c.y < 0.012) {
        c.y = 0.012;
        if (Math.abs(c.vy) < 0.8) { c.rest = true; c.rx = Math.PI / 2; }
        else { c.vy = -c.vy * 0.35; c.vx *= 0.5; c.vz *= 0.5; c.sx *= 0.5; c.sy *= 0.5; if (Math.random() < 0.5) sfxTink(); }
      }
      // nicht in Wände fliegen
      const cx = Math.floor(c.x), cz = Math.floor(c.z);
      if (cellWall(cx, cz)) { c.vx = -c.vx * 0.3; c.vz = -c.vz * 0.3; c.x += c.vx * dt * 2; c.z += c.vz * dt * 2; }
    }
    _q.setFromEuler(_eu.set(c.rx, c.ry, 0));
    const k = c.big ? 1.6 : 1;
    _m4.compose(_p3.set(c.x, c.y, c.z), _q, _s3.set(k, k, k));
    FX.casIM.setMatrixAt(n++, _m4);
  }
  FX.casIM.count = n;
  if (n) FX.casIM.instanceMatrix.needsUpdate = true;
  // Staub: schwebt um die Figur, leuchtet nur im Lichtkegel
  const p = G.p, pos = FX.dust.geometry.attributes.position.array, cl = FX.dust.geometry.attributes.color.array;
  const ca = Math.cos(p.ang), sa = Math.sin(p.ang), half = viewHalf(), R = viewR() * 0.55;
  for (let i = 0; i < N_DUST; i++) {
    const d = FX.dustP[i];
    const dx = d.x - p.x, dz = d.z - p.y, dist = Math.hypot(dx, dz);
    if (!d.init || dist > R + 1) {         // neu verteilen, bevorzugt vor der Figur
      const a = p.ang + rnd(-half, half) * 1.1, r = Math.sqrt(Math.random()) * R;
      d.x = p.x + Math.cos(a) * r; d.z = p.y + Math.sin(a) * r; d.y = rnd(0.2, 2.1);
      d.vx = rnd(-0.06, 0.06); d.vy = rnd(-0.03, 0.03); d.vz = rnd(-0.06, 0.06); d.init = true;
    }
    d.x += (d.vx + Math.sin(t * 0.7 + d.ph) * 0.03) * dt; d.y += (d.vy + Math.cos(t * 0.5 + d.ph) * 0.02) * dt; d.z += d.vz * dt;
    pos[i * 3] = d.x; pos[i * 3 + 1] = d.y; pos[i * 3 + 2] = d.z;
    // Helligkeit: im Lichtkegel und nicht hinter einer Wand
    let b = 0;
    if (dist > 0.4) {
      const ang = Math.abs(angDiff(p.ang, Math.atan2(dz, dx)));
      b = clamp(1 - ang / half, 0, 1) * clamp(1 - dist / R, 0, 1) * (0.6 + 0.4 * Math.sin(t * 2 + d.ph));
      if (b > 0.02 && (i + Math.floor(t * 10)) % 8 === 0 && !los(p.x, p.y, d.x, d.z)) d.init = false;   // hinter Wand: neu setzen
    }
    b *= 0.45;                               // dezent: helle Pünktchen flimmern auf kleinen Bildschirmen
    cl[i * 3] = b * 0.9; cl[i * 3 + 1] = b * 0.85; cl[i * 3 + 2] = b * 0.75;
  }
  FX.dust.geometry.attributes.position.needsUpdate = true;
  FX.dust.geometry.attributes.color.needsUpdate = true;
}
const _eu = new THREE.Euler();
let _tinkT = 0;
function sfxTink() { const now = performance.now(); if (now - _tinkT < 60) return; _tinkT = now; sfx('tink', 0.5); }
