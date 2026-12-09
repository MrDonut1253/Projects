/* =========================================================
   Spiellogik (Simulation)
   ---------------------------------------------------------
   Spieler, Pistole, Zombie-KI, Kollision, Geräusche, Sicht.
   Kein three.js: Grafik & Ton lesen nur G und die Ereignisse
   in G.ev. Koordinaten: x/y in Metern (y = Welt-z in 3D).
   ========================================================= */
const PISTOL = { name: 'Pistole', dmg: 34, mag: 12, cd: 0.19, reload: 1.25, range: 24, noise: 18,
  spreadMax: 0.05, spreadMove: 0.075, spreadMin: 0.006,      // Streuung: unruhig / im Gehen / ruhige Hand
  headMin: 0.08, headMax: 0.4 };                              // Kopfschuss-Chance ohne / mit ruhiger Hand
const STEADY_TIME = 0.5;   // so lange stillstehen und zielen, bis die Hand ganz ruhig ist
const ZT = {
  walker: { hp: 100, speed: 1.3, wander: 0.45, dmg: 12, r: 0.3, sight: 7.5, scale: 1 },
  runner: { hp: 65, speed: 2.65, wander: 0.6, dmg: 8, r: 0.28, sight: 9, scale: 0.95 },
  brute: { hp: 340, speed: 1.05, wander: 0.35, dmg: 26, r: 0.42, sight: 6.5, scale: 1.3 }
};
const P_SPEED = 2.7, P_R = 0.28, MAX_RESERVE = 120, MAX_BANDAGES = 5, BANDAGE_HEAL = 35;

const G = {
  L: null, levelNo: 1, p: null, zs: [], loot: [], ev: [], t: 0, state: 'idle',
  flow: null, flowCell: -1, flowT: 0, q: null, seen: null, seenT: 0,
  view: null, alarm: false, stats: null, zid: 1, trickleT: 0, lockedT: 0
};

function simStartLevel(levelNo, seed, carry) {
  const L = generateLevel(seed, levelNo);
  G.L = L; G.levelNo = levelNo; G.t = 0; G.ev.length = 0; G.alarm = false; G.state = 'play'; G.lockedT = 0;
  const c = carry || { hp: 100, mag: PISTOL.mag, reserve: 24, bandages: 1 };
  G.p = {
    x: L.start.x + 0.5, y: L.start.y + 0.5, vx: 0, vy: 0, ang: -Math.PI * 0.75, hp: c.hp, maxHp: 100,
    mag: c.mag, reserve: c.reserve, bandages: c.bandages, reloadT: 0, fireCd: 0, bloom: 0, steady: 0, focus: 0, fireBuf: 0, fireAng: 0, aimHold: 0, hasKey: false,
    hurtT: 0, shotT: 9, aiming: false, dead: false
  };
  G.zid = 1;
  G.zs = L.zombies.map(s => makeZombie(s.type, s.x, s.y, s.lying ? 'lying' : 'idle'));
  G.loot = L.loot.map((l, i) => ({ ...l, id: i, taken: false, seen: false }));
  G.flow = new Int16Array(L.W * L.H); G.q = new Int32Array(L.W * L.H); G.flowCell = -1;
  computeFlow();
  G.seen = new Uint8Array(L.W * L.H); G.seenT = 0;
  G.view = { cone: new Float32Array((VIEW_RAYS + 1) * 2), near: new Float32Array(NEAR_RAYS * 2), x: 0, y: 0 };
  computeView(); updateSeen();
  G.stats = { kills: 0, shots: 0, hits: 0, heads: 0, dmgTaken: 0 };
  G.trickleT = 40;
  G.ev.push({ t: 'levelStart' });
}

function makeZombie(type, x, y, state) {
  const d = ZT[type];
  return {
    id: G.zid++, type, def: d, x, y, hp: d.hp, maxHp: d.hp, r: d.r, ang: Math.random() * TAU, state,
    alertT: 0, percT: Math.random() * 0.2, sees: false, inView: false, everSeen: false,
    atkT: 0, stagger: 0, wx: null, wy: null, wT: rnd(1, 4), groanT: rnd(3, 12), dead: false, deadT: 0,
    riseT: 0, spd: 0, speedMul: rnd(0.85, 1.15), hitT: 0, lie: Math.random() < 0.5 ? 1 : -1
  };
}

/* ---------- Raster-Helfer ---------- */
function cellBlocked(cx, cy) {
  const L = G.L;
  if (cx < 0 || cy < 0 || cx >= L.W || cy >= L.H) return true;
  return L.block[cy * L.W + cx] !== B_FREE;
}
function cellOpaque(cx, cy) {
  const L = G.L;
  if (cx < 0 || cy < 0 || cx >= L.W || cy >= L.H) return true;
  return L.block[cy * L.W + cx] === B_TALL;
}
// Strahl durchs Raster (Amanatides-Woo): Abstand bis zur ersten undurchsichtigen Zelle
function rayDist(x0, y0, dx, dy, maxD, mark) {
  let cx = Math.floor(x0), cy = Math.floor(y0);
  const stepX = dx > 0 ? 1 : -1, stepY = dy > 0 ? 1 : -1;
  const tDX = dx !== 0 ? Math.abs(1 / dx) : 1e9, tDY = dy !== 0 ? Math.abs(1 / dy) : 1e9;
  let tMX = dx !== 0 ? (dx > 0 ? cx + 1 - x0 : x0 - cx) * tDX : 1e9;
  let tMY = dy !== 0 ? (dy > 0 ? cy + 1 - y0 : y0 - cy) * tDY : 1e9;
  const W = G.L.W;
  if (mark) mark[cy * W + cx] = 1;
  for (let guard = 0; guard < 400; guard++) {
    let t;
    if (tMX < tMY) { cx += stepX; t = tMX; tMX += tDX; } else { cy += stepY; t = tMY; tMY += tDY; }
    if (t > maxD) return maxD;
    if (mark && cx >= 0 && cy >= 0 && cx < W && cy < G.L.H) mark[cy * W + cx] = 1;
    if (cellOpaque(cx, cy)) return t;
  }
  return maxD;
}
function los(x0, y0, x1, y1) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-4) return true;
  return rayDist(x0, y0, dx / d, dy / d, d) >= d - 0.05;
}

// Kreis gegen blockierte Zellen schieben
function collide(e, r) {
  for (let it = 0; it < 2; it++) {
    const x0 = Math.floor(e.x - r), x1 = Math.floor(e.x + r), y0 = Math.floor(e.y - r), y1 = Math.floor(e.y + r);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      if (!cellBlocked(cx, cy)) continue;
      const nx = clamp(e.x, cx, cx + 1), ny = clamp(e.y, cy, cy + 1);
      const dx = e.x - nx, dy = e.y - ny, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (r - d) / d; e.x += dx * k; e.y += dy * k; }
      else {
        // Mittelpunkt steckt in der Zelle: auf kürzestem Weg hinaus
        const l = e.x - cx, rr = cx + 1 - e.x, t = e.y - cy, b = cy + 1 - e.y, m = Math.min(l, rr, t, b);
        if (m === l) e.x = cx - r; else if (m === rr) e.x = cx + 1 + r; else if (m === t) e.y = cy - r; else e.y = cy + 1 + r;
      }
    }
  }
}
function moveEnt(e, vx, vy, dt, r) {
  const steps = Math.max(1, Math.ceil(Math.hypot(vx, vy) * dt / (r * 0.8)));
  for (let s = 0; s < steps; s++) { e.x += vx * dt / steps; e.y += vy * dt / steps; collide(e, r); }
}

/* ---------- Wegfeld: Abstand jeder Zelle zum Spieler (BFS) ---------- */
function computeFlow() {
  const L = G.L, W = L.W, f = G.flow, q = G.q;
  f.fill(-1);
  const pc = Math.floor(G.p.y) * W + Math.floor(G.p.x);
  G.flowCell = pc;
  let h = 0, t = 0;
  f[pc] = 0; q[t++] = pc;
  while (h < t) {
    const i = q[h++], d = f[i] + 1;
    const a = i - 1, b = i + 1, c = i - W, e = i + W;
    if (f[a] < 0 && L.block[a] === B_FREE) { f[a] = d; q[t++] = a; }
    if (f[b] < 0 && L.block[b] === B_FREE) { f[b] = d; q[t++] = b; }
    if (c >= 0 && f[c] < 0 && L.block[c] === B_FREE) { f[c] = d; q[t++] = c; }
    if (e < f.length && f[e] < 0 && L.block[e] === B_FREE) { f[e] = d; q[t++] = e; }
  }
}
function flowAt(x, y) { const L = G.L; return G.flow[Math.floor(y) * L.W + Math.floor(x)]; }
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
function flowDir(z) {
  const L = G.L, W = L.W, cx = Math.floor(z.x), cy = Math.floor(z.y);
  const here = G.flow[cy * W + cx];
  if (here < 0) return null;
  let best = here, bx = 0, by = 0;
  for (const [dx, dy] of DIRS8) {
    if (dx && dy && (cellBlocked(cx + dx, cy) || cellBlocked(cx, cy + dy))) continue;
    const nx = cx + dx, ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= L.H) continue;
    const v = G.flow[ny * W + nx];
    if (v >= 0 && v < best) { best = v; bx = dx; by = dy; }
  }
  if (best === here) return null;
  const tx = cx + bx + 0.5 - z.x, ty = cy + by + 0.5 - z.y, d = Math.hypot(tx, ty) || 1;
  return [tx / d, ty / d];
}

/* ---------- Sichtkegel ----------
   Man sieht nur nach vorne (Kegel) plus einen kleinen Kreis um sich herum.
   Wände verdecken alles dahinter. G.view enthält die Strahlen-Endpunkte
   für die Grafik (Sichtmaske), G.seen merkt sich erkundete Zellen. */
const VIEW_R = 17, VIEW_HALF = 0.95, NEAR_R = 2.3, VIEW_RAYS = 150, NEAR_RAYS = 40;
// Beim Zielen bündelt sich die Lampe: schmaler, aber weiter (p.focus 0..1)
const FOCUS_HALF = 0.46, FOCUS_R = 23;
const viewHalf = () => lerp(VIEW_HALF, FOCUS_HALF, G.p.focus || 0);
const viewR = () => lerp(VIEW_R, FOCUS_R, G.p.focus || 0);
function simCanSee(x, y) {
  const p = G.p, dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy);
  if (d > viewR()) return false;
  if (d > NEAR_R && Math.abs(angDiff(p.ang, Math.atan2(dy, dx))) > viewHalf()) return false;
  return los(p.x, p.y, x, y);
}
function computeView() {
  const p = G.p, v = G.view, VH = viewHalf(), VR = viewR();
  for (let k = 0; k <= VIEW_RAYS; k++) {
    const a = p.ang - VH + k / VIEW_RAYS * VH * 2, dx = Math.cos(a), dy = Math.sin(a);
    const d = rayDist(p.x, p.y, dx, dy, VR, G.seen);
    // etwas in die Wand hinein, damit die Wandfläche selbst sichtbar ist
    const e = d < VR ? d + 0.45 : d;
    v.cone[k * 2] = p.x + dx * e; v.cone[k * 2 + 1] = p.y + dy * e;
  }
  for (let k = 0; k < NEAR_RAYS; k++) {
    const a = k / NEAR_RAYS * TAU, dx = Math.cos(a), dy = Math.sin(a);
    const d = rayDist(p.x, p.y, dx, dy, NEAR_R, G.seen);
    const e = d < NEAR_R ? d + 0.45 : d;
    v.near[k * 2] = p.x + dx * e; v.near[k * 2 + 1] = p.y + dy * e;
  }
  v.x = p.x; v.y = p.y;
}
function updateSeen() {
  const p = G.p;
  for (const l of G.loot) if (!l.seen && simCanSee(l.x, l.y)) l.seen = true;
}

/* ---------- Geräusche ---------- */
// Lärm breitet sich entlang der Wege aus (durch Türen, nicht durch Wände)
function makeNoise(radius, alertTime) {
  for (const z of G.zs) {
    if (z.dead) continue;
    const f = flowAt(z.x, z.y);
    if ((f >= 0 && f <= radius) || Math.hypot(z.x - G.p.x, z.y - G.p.y) < radius * 0.3) alertZombie(z, alertTime);
  }
}
function alertZombie(z, time) {
  if (z.dead) return;
  if (z.state === 'lying') { z.state = 'rise'; z.riseT = 0.9; G.ev.push({ t: 'rise', z }); }
  const was = z.alertT > 0;
  z.alertT = Math.max(z.alertT, time);
  if (!was && z.state !== 'rise') { z.state = 'chase'; G.ev.push({ t: 'alert', z }); }
}

/* ---------- Schießen ---------- */
// Treffer entlang eines Strahls: nächster Zombie vor der nächsten Wand
function rayHit(x, y, dx, dy, maxD) {
  const wd = rayDist(x, y, dx, dy, maxD);
  let best = null, bd = wd;
  for (const z of G.zs) {
    if (z.dead) continue;
    const rr = z.r + 0.1, ox = z.x - x, oy = z.y - y, t = ox * dx + oy * dy;
    if (t < 0 || t > bd + rr) continue;
    const p2 = ox * ox + oy * oy - t * t;
    if (p2 > rr * rr) continue;
    const th = t - Math.sqrt(rr * rr - p2);
    if (th < bd) { bd = Math.max(0, th); best = z; }
  }
  return { d: bd, z: best, wall: wd < maxD && !best };
}
function muzzle() {
  const p = G.p, c = Math.cos(p.ang), s = Math.sin(p.ang);
  // Pistole sitzt rechts vor dem Körper
  return { x: p.x + c * 0.5 - s * 0.12, y: p.y + s * 0.5 + c * 0.12 };
}
function shoot() {
  const p = G.p;
  p.mag--; p.fireCd = PISTOL.cd; p.shotT = 0;
  const moving = Math.hypot(p.vx, p.vy) > 0.5, st = p.steady || 0;
  const spread = lerp(moving ? PISTOL.spreadMove : PISTOL.spreadMax, PISTOL.spreadMin, st) + p.bloom;
  const headChance = lerp(PISTOL.headMin, PISTOL.headMax, st);
  p.bloom = Math.min(p.bloom + 0.02, 0.08);
  p.steady = st * 0.5;                                     // Rückstoß: Hand muss sich neu beruhigen
  const a = p.ang + (Math.random() + Math.random() - 1) * spread;
  const dx = Math.cos(a), dy = Math.sin(a);
  const m = muzzle();
  // Mündung steckt nicht in der Wand
  const start = los(p.x, p.y, m.x, m.y) ? m : { x: p.x, y: p.y };
  const h = rayHit(start.x, start.y, dx, dy, PISTOL.range);
  G.stats.shots++;
  G.ev.push({ t: 'shot', x: start.x, y: start.y, ex: start.x + dx * h.d, ey: start.y + dy * h.d, hit: !!h.z, wall: h.wall, dx, dy });
  if (h.z) {
    const z = h.z;
    G.stats.hits++;
    const head = Math.random() < headChance;
    let dmg = PISTOL.dmg * rnd(0.88, 1.12) * (head ? 2.6 : 1);
    if (z.state === 'lying' || z.state === 'rise') dmg *= 1.3;
    damageZombie(z, dmg, dx, dy, head);
  }
  makeNoise(PISTOL.noise, 9);
  if (p.mag === 0 && p.reserve > 0) startReload();
}
function damageZombie(z, dmg, dx, dy, head) {
  z.hp -= dmg; z.hitT = 0.15;
  z.stagger = z.type === 'brute' ? 0.08 : 0.22;
  z.x += dx * 0.12; z.y += dy * 0.12; collide(z, z.r);
  if (head) G.stats.heads++;
  G.ev.push({ t: 'hit', x: z.x, y: z.y, z, head, dx, dy });
  if (z.hp <= 0) {
    z.dead = true; z.deadT = 0; z.everSeen = true;
    G.stats.kills++;
    G.ev.push({ t: 'kill', x: z.x, y: z.y, z, dx, dy });
  } else alertZombie(z, 12);
}
function startReload() {
  const p = G.p;
  if (p.reloadT > 0 || p.mag >= PISTOL.mag || p.reserve <= 0) return;
  p.reloadT = PISTOL.reload;
  G.ev.push({ t: 'reload' });
}

/* ---------- Spieler ---------- */
function damagePlayer(dmg, z) {
  const p = G.p;
  if (p.dead) return;
  p.hp -= dmg; p.hurtT = 0.35; G.stats.dmgTaken += dmg;
  const dx = p.x - z.x, dy = p.y - z.y, d = Math.hypot(dx, dy) || 1;
  moveEnt(p, dx / d * 6, dy / d * 6, 0.05, P_R);
  G.ev.push({ t: 'hurt', dmg, x: p.x, y: p.y });
  if (p.hp <= 0) {
    p.hp = 0; p.dead = true; G.state = 'dead';
    G.ev.push({ t: 'dead' });
  }
}
function updatePlayer(dt, inp) {
  const p = G.p;
  p.fireCd -= dt; p.hurtT -= dt; p.shotT += dt;
  p.bloom = Math.max(0, p.bloom - dt * 0.22);
  // Bewegung (beim Nachladen etwas langsamer)
  // rückwärts (gegen die Blickrichtung) langsamer
  const mvl = Math.hypot(inp.mx, inp.my);
  const fwd = mvl > 0.01 ? (inp.mx * Math.cos(p.ang) + inp.my * Math.sin(p.ang)) / mvl : 1;
  const sp = P_SPEED * (p.reloadT > 0 ? 0.85 : 1) * (0.72 + 0.28 * Math.max(0, fwd));
  const tvx = inp.mx * sp, tvy = inp.my * sp, k = Math.min(1, dt * 14);
  p.vx += (tvx - p.vx) * k; p.vy += (tvy - p.vy) * k;
  moveEnt(p, p.vx, p.vy, dt, P_R);
  // Blickrichtung (= Waffe, Sichtkegel): Figur hält die Waffe immer im Anschlag.
  // Ziel: rechter Stick / Maus, sonst Laufrichtung. Gedreht wird sofort, aber mit begrenzter
  // Geschwindigkeit (halbe Umdrehung ≈ 0,4 s), kleine Korrekturen fast ohne Verzögerung.
  // Ein Schuss (beim Loslassen) dreht erst fertig in die Zielrichtung und feuert dann.
  const moving = Math.hypot(inp.mx, inp.my) > 0.2;
  p.aimHold = Math.max(0, (p.aimHold || 0) - dt);
  if (inp.fire) { p.fireBuf = 0.35; p.fireAng = inp.aim ? Math.atan2(inp.aim[1], inp.aim[0]) : p.ang; }
  p.fireBuf = (p.fireBuf || 0) - dt;
  const aimAng = inp.aim ? Math.atan2(inp.aim[1], inp.aim[0]) : p.fireBuf > 0 ? p.fireAng : null;
  p.aiming = aimAng !== null;
  if (p.aiming) p.aimHold = 0.6;                       // nach dem Zielen/Schießen nicht sofort wegdrehen
  const target = aimAng !== null ? aimAng : (moving && p.aimHold <= 0 ? Math.atan2(inp.my, inp.mx) : null);
  const ang0 = p.ang;
  if (target !== null) {
    const err = angDiff(p.ang, target), a = Math.abs(err);
    if (inp.aim && !inp.aimSoft) p.ang = target;                 // Maus: exakt
    else if (a > (inp.aimSoft ? 0.04 : 0.01)) {                   // winziges Daumenzittern ignorieren
      const rate = Math.min(8, 3 + a * 10);
      p.ang += Math.sign(err) * Math.min(a, rate * dt);
    }
  }
  p.ang = Math.atan2(Math.sin(p.ang), Math.cos(p.ang));
  // Ruhige Hand: stillstehen und zielen beruhigt die Waffe, Bewegen und Drehen macht sie unruhig
  const turnRate = Math.abs(angDiff(ang0, p.ang)) / Math.max(dt, 1e-4);
  const still = Math.hypot(p.vx, p.vy) < 0.35 && turnRate < 0.8;
  if (p.aiming && still) p.steady = Math.min(1, (p.steady || 0) + dt / STEADY_TIME);
  else p.steady = Math.max(0, (p.steady || 0) - dt * (moving ? 3 : 1.5));
  // Lampe bündeln beim Zielen
  p.focus = (p.focus || 0) + ((p.aiming ? 1 : 0) - (p.focus || 0)) * Math.min(1, dt * 7);
  // Nachladen
  if (p.reloadT > 0) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) {
      const take = Math.min(PISTOL.mag - p.mag, p.reserve);
      p.mag += take; p.reserve -= take; p.reloadT = 0;
      G.ev.push({ t: 'reloadDone' });
    }
  }
  if (inp.reload) startReload();
  // Schießen (erst wenn die Figur in Zielrichtung schaut, spätestens kurz bevor der Puffer abläuft)
  if (p.fireBuf > 0 && p.fireCd <= 0 && p.reloadT <= 0 && (Math.abs(angDiff(p.ang, p.fireAng)) < 0.06 || p.fireBuf < 0.05)) {
    p.fireBuf = 0;
    if (p.mag > 0) shoot();
    else if (p.reserve > 0) startReload();
    else { p.fireCd = 0.4; G.ev.push({ t: 'empty' }); }
  }
  // Verband
  if (inp.heal) {
    if (p.bandages > 0 && p.hp < p.maxHp) {
      p.bandages--; p.hp = Math.min(p.maxHp, p.hp + BANDAGE_HEAL);
      G.ev.push({ t: 'heal' });
    } else G.ev.push({ t: p.bandages > 0 ? 'fullHp' : 'noBandage' });
  }
}

/* ---------- Zombies ---------- */
function updateZombies(dt) {
  const p = G.p, lvlMul = 1 + Math.min(0.25, 0.025 * (G.levelNo - 1));
  for (const z of G.zs) {
    if (z.dead) { z.deadT += dt; continue; }
    z.hitT -= dt; z.stagger -= dt; z.spd = 0;
    const dx = p.x - z.x, dy = p.y - z.y, d = Math.hypot(dx, dy);
    // Wahrnehmung (gestaffelt, nicht jedes Bild)
    z.percT -= dt;
    if (z.percT <= 0) {
      z.percT = 0.15 + Math.random() * 0.05;
      const vis = d < 24 && los(z.x, z.y, p.x, p.y);
      z.inView = vis && d < viewR() + 1 && (d < NEAR_R || Math.abs(angDiff(p.ang, Math.atan2(-dy, -dx))) < viewHalf());
      if (z.inView) z.everSeen = true;
      let range = z.def.sight;
      if (Math.abs(angDiff(p.ang, Math.atan2(-dy, -dx))) < viewHalf() * 0.6 && d < viewR()) range *= 1.75;   // im Lichtkegel
      z.sees = vis && d < range && !p.dead;
      const f = flowAt(z.x, z.y);
      if (z.state !== 'lying' && f >= 0 && f <= 2) z.sees = true;   // hört Schritte direkt nebenan
      if (z.sees && z.state !== 'lying') alertZombie(z, 7);
    }
    if (z.state === 'lying') {
      if (d < 2.6 && !p.dead) alertZombie(z, 8);
      continue;
    }
    if (z.state === 'rise') {
      z.riseT -= dt;
      if (z.riseT <= 0) { z.state = 'chase'; z.alertT = Math.max(z.alertT, 8); }
      continue;
    }
    if (z.alertT > 0 && !p.dead) {
      if (!z.sees) z.alertT -= dt;
      // Angriff
      const reach = z.r + P_R + 0.28;
      if (z.atkT < 0) z.atkT = Math.min(0, z.atkT + dt);
      if (d < reach + 0.1 && z.atkT >= 0) {
        z.atkT += dt;
        z.ang += angDiff(z.ang, Math.atan2(dy, dx)) * Math.min(1, dt * 8);
        if (z.atkT >= 0.5) {
          z.atkT = -0.75;
          if (d < reach + 0.35) damagePlayer(z.def.dmg * rnd(0.85, 1.15), z);
        }
        continue;
      }
      if (z.atkT > 0) z.atkT = 0;
      // Verfolgung: direkt bei Sichtkontakt, sonst über das Wegfeld
      let dir = null;
      if (z.sees || (d < 1.5)) dir = [dx / d, dy / d];
      else dir = flowDir(z) || (z.inView ? [dx / d, dy / d] : null);
      if (dir) {
        let s = z.def.speed * z.speedMul * lvlMul * (z.stagger > 0 ? 0.25 : 1);
        if (z.type === 'runner' && !z.sees) s *= 0.75;
        moveEnt(z, dir[0] * s, dir[1] * s, dt, z.r);
        z.spd = s;
        z.ang += angDiff(z.ang, Math.atan2(dir[1], dir[0])) * Math.min(1, dt * 6);
      }
      if (z.alertT <= 0) { z.state = 'idle'; z.wT = rnd(1, 3); }
    } else {
      // Herumschlurfen
      z.state = 'idle';
      z.wT -= dt;
      if (z.wT <= 0) {
        z.wT = rnd(2, 7); z.wx = null;
        if (Math.random() < 0.6) for (let k = 0; k < 6; k++) {
          const tx = z.x + rnd(-3.5, 3.5), ty = z.y + rnd(-3.5, 3.5);
          if (!cellBlocked(Math.floor(tx), Math.floor(ty)) && los(z.x, z.y, tx, ty)) { z.wx = tx; z.wy = ty; break; }
        }
      }
      if (z.wx !== null) {
        const wx = z.wx - z.x, wy = z.wy - z.y, wd = Math.hypot(wx, wy);
        if (wd < 0.2) z.wx = null;
        else {
          const s = z.def.wander * z.speedMul;
          moveEnt(z, wx / wd * s, wy / wd * s, dt, z.r);
          z.spd = s;
          z.ang += angDiff(z.ang, Math.atan2(wy, wx)) * Math.min(1, dt * 3);
        }
      }
    }
    z.groanT -= dt;
    if (z.groanT <= 0) {
      z.groanT = z.alertT > 0 ? rnd(2.5, 6) : rnd(6, 16);
      if (d < 14) G.ev.push({ t: 'groan', z, d });
    }
  }
  // Abstand halten: Zombies untereinander und zum Spieler
  const zs = G.zs;
  for (let i = 0; i < zs.length; i++) {
    const a = zs[i];
    if (a.dead || a.state === 'lying') continue;
    for (let j = i + 1; j < zs.length; j++) {
      const b = zs[j];
      if (b.dead || b.state === 'lying') continue;
      const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
      if (Math.abs(dx) > rr || Math.abs(dy) > rr) continue;
      const d = Math.hypot(dx, dy);
      if (d >= rr || d < 1e-5) continue;
      const push = (rr - d) / d * 0.5;
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
    }
    const dx = p.x - a.x, dy = p.y - a.y, rr = a.r + P_R, d = Math.hypot(dx, dy);
    if (d < rr && d > 1e-5) {
      const push = (rr - d) / d;
      a.x -= dx * push * 0.75; a.y -= dy * push * 0.75; p.x += dx * push * 0.25; p.y += dy * push * 0.25;
      collide(p, P_R);
    }
    collide(a, a.r);
  }
}

/* ---------- Nachschub: neue Zombies weit weg und außer Sicht ---------- */
function spawnFar(n, hunting) {
  const L = G.L, W = L.W, p = G.p;
  let made = 0;
  for (let tries = 0; tries < 400 && made < n; tries++) {
    const x = 1 + Math.floor(Math.random() * (W - 2)), y = 1 + Math.floor(Math.random() * (L.H - 2)), i = y * W + x;
    if (L.block[i] !== B_FREE || G.flow[i] < 14) continue;
    const cx = x + 0.5, cy = y + 0.5;
    if (Math.hypot(cx - p.x, cy - p.y) < 16 && los(cx, cy, p.x, p.y)) continue;
    const r = Math.random(), lv = G.levelNo;
    const type = lv >= 4 && r < 0.08 ? 'brute' : lv >= 2 && r < 0.3 ? 'runner' : 'walker';
    const z = makeZombie(type, cx, cy, 'idle');
    if (hunting) { z.state = 'chase'; z.alertT = 25; }
    G.zs.push(z); made++;
  }
  return made;
}

/* ---------- Beute, Schlüsselkarte, Ausgang ---------- */
function updatePickups(dt) {
  const p = G.p;
  for (const l of G.loot) {
    if (l.taken || Math.hypot(l.x - p.x, l.y - p.y) > 0.7) continue;
    if (l.type === 'ammo') {
      if (p.reserve >= MAX_RESERVE) continue;
      const n = Math.min(l.n, MAX_RESERVE - p.reserve);
      p.reserve += n; l.taken = true;
      G.ev.push({ t: 'pickup', kind: 'ammo', n, x: l.x, y: l.y });
      if (p.mag === 0) startReload();
    } else if (l.type === 'bandage') {
      if (p.bandages >= MAX_BANDAGES) continue;
      p.bandages++; l.taken = true;
      G.ev.push({ t: 'pickup', kind: 'bandage', n: 1, x: l.x, y: l.y });
    } else if (l.type === 'key') {
      l.taken = true; p.hasKey = true;
      triggerAlarm();
      G.ev.push({ t: 'pickup', kind: 'key', n: 1, x: l.x, y: l.y });
    }
  }
  const L = G.L, ex = L.exit.x + 0.5, ey = L.exit.y + 0.5, de = Math.hypot(ex - p.x, ey - p.y);
  G.lockedT -= dt;
  if (p.hasKey && de < 0.8) {
    G.state = 'won';
    G.ev.push({ t: 'win' });
  } else if (!p.hasKey && de < 1.35 && G.lockedT <= 0) {
    G.lockedT = 4;
    G.ev.push({ t: 'locked' });
  }
}
function triggerAlarm() {
  const L = G.L;
  G.alarm = true;
  L.block[L.exit.y * L.W + L.exit.x] = B_FREE;     // Ausgang entriegelt
  computeFlow();
  const n = Math.min(3 + G.levelNo * 2, 18);
  spawnFar(n, true);
  makeNoise(32, 18);
  G.ev.push({ t: 'alarm' });
}

/* ---------- Hauptschritt ---------- */
// inp: { mx, my (Laufrichtung, Länge ≤ 1), aim: [dx,dy] | null, fire, reload, heal }
function simUpdate(dt, inp) {
  if (G.state !== 'play') return;
  G.t += dt;
  updatePlayer(dt, inp);
  const pc = Math.floor(G.p.y) * G.L.W + Math.floor(G.p.x);
  G.flowT -= dt;
  if (pc !== G.flowCell || G.flowT <= 0) { computeFlow(); G.flowT = 0.5; }
  updateZombies(dt);
  updatePickups(dt);
  computeView();
  G.seenT -= dt;
  if (G.seenT <= 0) { G.seenT = 0.15; updateSeen(); }
  // ständiger Nachschub, damit man nicht ewig campen kann
  G.trickleT -= dt;
  if (G.trickleT <= 0) {
    G.trickleT = Math.max(12, 34 - G.levelNo * 2) * rnd(0.8, 1.2);
    const alive = G.zs.reduce((a, z) => a + (z.dead ? 0 : 1), 0);
    if (alive < G.L.zCount + 12) spawnFar(Math.random() < 0.4 ? 2 : 1, Math.random() < 0.5);
  }
}

// Abstand bis zum Ziel in Blickrichtung (Laserlinie)
function simAimDist() {
  const p = G.p, m = muzzle();
  return rayHit(m.x, m.y, Math.cos(p.ang), Math.sin(p.ang), 14);
}
