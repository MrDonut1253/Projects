/* =========================================================
   Spiellogik (Simulation)
   ---------------------------------------------------------
   Spieler, Waffen, Zombie-KI, Kollision, Geräusche, Sicht.
   Kein three.js: Grafik & Ton lesen nur G und die Ereignisse
   in G.ev. Koordinaten: x/y in Metern (y = Welt-z in 3D).
   ========================================================= */
const ZT = {
  walker: { hp: 100, speed: 1.3, wander: 0.45, dmg: 12, r: 0.3, sight: 7.5, scale: 1 },
  // Boss: Wachmann mit Helm, trägt die Schlüsselkarte (hp wächst mit dem Level, siehe makeZombie)
  boss: { hp: 700, speed: 1.0, wander: 0.2, dmg: 24, r: 0.46, sight: 9, scale: 1.42, heavy: true },
  runner: { hp: 65, speed: 2.65, wander: 0.6, dmg: 8, r: 0.28, sight: 9, scale: 0.95 },
  brute: { hp: 340, speed: 1.05, wander: 0.35, dmg: 26, r: 0.42, sight: 6.5, scale: 1.3, heavy: true }
};
const P_SPEED = 2.7, P_R = 0.28, MAX_BANDAGES = 5, BANDAGE_HEAL = 35, SWAP_TIME = 0.45;
// Schubsen (immer verfügbar): wirft alle Zombies im Umkreis weg – auch hinter einem. Kaum Schaden, sie fallen hin.
const SHOVE = { radius: 1.7, dmg: 4, throw: 2.2, bruteThrow: 0.7, downT: 1.25, cd: 1.3, anim: 0.3, noise: 3 };
// Messer (muss gefunden werden): Stich nach vorne, viel Schaden, lautlos
const KNIFE = { range: 1.35, arc: 0.7, dmg: 55, push: 0.2, cd: 0.5, anim: 0.25 };
// Automatisch schießen, sobald der Laser einen sichtbaren Zombie trifft (nur beim Zielen per Touch)
const AUTO_REACT = 0.1, AUTO_MIN_CD = 0.26;

const G = {
  L: null, levelNo: 1, p: null, zs: [], loot: [], ev: [], t: 0, state: 'idle',
  flow: null, flowCell: -1, flowT: 0, q: null, seen: null, seenT: 0,
  view: null, doors: [], keys: {}, alarm: false, stats: null, zid: 1, trickleT: 0, lockedT: 0
};

function simStartLevel(levelNo, seed, carry) {
  const L = generateLevel(seed, levelNo);
  G.L = L; G.levelNo = levelNo; G.t = 0; G.ev.length = 0; G.alarm = false; G.state = 'play'; G.lockedT = 0;
  const c = normCarry(carry);
  G.p = {
    x: L.start.x + 0.5, y: L.start.y + 0.5, vx: 0, vy: 0, ang: -Math.PI * 0.75, hp: c.hp, maxHp: 100,
    slots: c.slots.map(w => w && { ...w }), cur: c.cur, ammo: { ...c.ammo }, bandages: c.bandages, knife: !!c.knife,
    burstLeft: 0, switchT: 0, nearWeapon: null, shoveCd: 0, shoveT: 0, knifeCd: 0, knifeT: 0, autoT: 0, autoCd: 0, reloadT: 0, fireCd: 0, bloom: 0, steady: 0, focus: 0, fireBuf: 0, fireAng: 0, aimHold: 0, hasKey: false,
    hurtT: 0, shotT: 9, aiming: false, dead: false
  };
  G.zid = 1;
  G.loot = L.loot.map((l, i) => ({ ...l, id: i, taken: false, seen: false, hidden: !!l.holder }));
  G.zs = L.zombies.map(s => {
    const z = makeZombie(s.type, s.x, s.y, s.lying ? 'lying' : 'idle');
    if (s.carry != null) z.carry = G.loot[s.carry];
    if (s.type === 'boss') { z.hp = z.maxHp = 480 + 55 * levelNo; }
    return z;
  });
  G.horde = L.horde ? { ...L.horde, state: 'wait', left: L.horde.n, loot: G.loot[0] } : null;
  G.bossSeen = false;
  // Türen: normal (öffnen/schließen), klemmend (eintreten), verschlossen (Schlüssel)
  L.doorIdx = new Int16Array(L.W * L.H).fill(-1);
  G.doors = L.doors.filter(d => d.kind !== 'none').map((d, i) => {
    const D = { ...d, id: i, open: false, broken: false, hp: d.kind === 'jammed' ? 3 : 1, zhp: d.kind === 'jammed' ? 10 : 6, shake: 0, cx: d.x + 0.5, cy: d.y + 0.5 };
    L.doorIdx[d.y * L.W + d.x] = i;
    L.block[d.y * L.W + d.x] = B_TALL;
    return D;
  });
  G.keys = {};
  G.flow = new Int16Array(L.W * L.H); G.q = new Int32Array(L.W * L.H); G.flowCell = -1;
  computeFlow();
  G.seen = new Uint8Array(L.W * L.H); G.seenT = 0;
  G.view = { cone: new Float32Array((VIEW_RAYS + 1) * 2), near: new Float32Array(NEAR_RAYS * 2), x: 0, y: 0 };
  computeView(); updateSeen();
  G.stats = { kills: 0, shots: 0, hits: 0, heads: 0, dmgTaken: 0 };
  G.trickleT = 40;
  G.ev.push({ t: 'levelStart' });
}

// Ausrüstung, die ins nächste Level mitgenommen wird (auch alte Spielstände umwandeln)
function normCarry(c) {
  if (!c) return { hp: 100, bandages: 1, slots: [{ id: 'dienst', mag: 12 }, null], cur: 0, ammo: { p: 24, s: 0, r: 0 } };
  if (!c.slots) return { hp: c.hp ?? 100, bandages: c.bandages ?? 1, slots: [{ id: 'dienst', mag: c.mag ?? 12 }, null], cur: 0, ammo: { p: c.reserve ?? 24, s: 0, r: 0 } };
  return c;
}
function simCarry() {
  const p = G.p;
  return { hp: p.hp, bandages: p.bandages, slots: p.slots.map(w => w && { ...w }), cur: p.cur, ammo: { ...p.ammo }, knife: p.knife };
}
const curSlot = () => G.p.slots[G.p.cur];
const curW = () => WEAPONS[curSlot().id];

function makeZombie(type, x, y, state) {
  const d = ZT[type];
  return {
    id: G.zid++, type, def: d, x, y, hp: d.hp, maxHp: d.hp, r: d.r, ang: Math.random() * TAU, state,
    alertT: 0, percT: Math.random() * 0.2, sees: false, inView: false, everSeen: false,
    atkT: 0, stagger: 0, wx: null, wy: null, wT: rnd(1, 4), groanT: rnd(3, 12), dead: false, deadT: 0,
    riseT: 0, spd: 0, vx: 0, vy: 0, navT: 0, navX: 0, navY: 0, direct: false, stuckT: 0, lastX: x, lastY: y, dodgeT: 0, dodge: 1, speedMul: rnd(0.85, 1.15), hitT: 0, lie: Math.random() < 0.5 ? 1 : -1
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
// Wand (oder verschlossener Ausgang): ganze Zelle massiv. Möbel haben eigene, kleinere Hitboxen.
function cellWall(cx, cy) {
  const L = G.L;
  if (cx < 0 || cy < 0 || cx >= L.W || cy >= L.H) return true;
  const i = cy * L.W + cx;
  return L.grid[i] === C_WALL || (L.grid[i] === C_EXIT && L.block[i] !== B_FREE) || (L.doorIdx && L.doorIdx[i] >= 0 && L.block[i] !== B_FREE);
}
// Strahl gegen Rechteck (Slab-Test): Eintrittsabstand oder -1
function rayRect(x0, y0, dx, dy, r) {
  let t0 = -1e9, t1 = 1e9;
  if (Math.abs(dx) < 1e-9) { if (x0 < r.x0 || x0 > r.x1) return -1; }
  else { let a = (r.x0 - x0) / dx, b = (r.x1 - x0) / dx; if (a > b) { const q = a; a = b; b = q; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
  if (Math.abs(dy) < 1e-9) { if (y0 < r.y0 || y0 > r.y1) return -1; }
  else { let a = (r.y0 - y0) / dy, b = (r.y1 - y0) / dy; if (a > b) { const q = a; a = b; b = q; } t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
  return t1 >= Math.max(t0, 0) ? Math.max(t0, 0) : -1;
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
    if (cellWall(cx, cy)) return t;
    if (cellOpaque(cx, cy)) {
      // hohes Möbelstück: nur wo es wirklich steht
      const list = G.L.cellRects.get(cy * W + cx);
      if (list) {
        let best = 1e9;
        for (const ri of list) { const r = G.L.rects[ri]; if (!r.tall) continue; const h = rayRect(x0, y0, dx, dy, r); if (h >= 0 && h < best) best = h; }
        if (best <= maxD && best < 1e8) return best;
      }
    }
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
      if (!cellWall(cx, cy)) {
        // Möbel: gegen ihre Hitboxen schieben
        const list = G.L.cellRects.get(cy * G.L.W + cx);
        if (list) for (const ri of list) pushOutRect(e, r, G.L.rects[ri]);
        continue;
      }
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
function pushOutRect(e, r, b) {
  const nx = clamp(e.x, b.x0, b.x1), ny = clamp(e.y, b.y0, b.y1);
  const dx = e.x - nx, dy = e.y - ny, d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return;
  if (d2 > 1e-10) { const d = Math.sqrt(d2), k = (r - d) / d; e.x += dx * k; e.y += dy * k; }
  else {
    const l = e.x - b.x0, rr = b.x1 - e.x, t = e.y - b.y0, bb = b.y1 - e.y, m = Math.min(l, rr, t, bb);
    if (m === l) e.x = b.x0 - r; else if (m === rr) e.x = b.x1 + r; else if (m === t) e.y = b.y0 - r; else e.y = b.y1 + r;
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
  const di = L.doorIdx, ds = G.doors;
  // passierbar: frei, oder geschlossene Tür, die nicht verschlossen ist (Zombies hämmern sie auf; zählt wie 4 Felder)
  const pass = j => L.block[j] === B_FREE || (di[j] >= 0 && ds[di[j]].kind !== 'locked');
  while (h < t) {
    const i = q[h++], d = f[i] + (di[i] >= 0 && L.block[i] !== B_FREE ? 4 : 1);
    const a = i - 1, b = i + 1, c = i - W, e = i + W;
    if (f[a] < 0 && pass(a)) { f[a] = d; q[t++] = a; }
    if (f[b] < 0 && pass(b)) { f[b] = d; q[t++] = b; }
    if (c >= 0 && f[c] < 0 && pass(c)) { f[c] = d; q[t++] = c; }
    if (e < f.length && f[e] < 0 && pass(e)) { f[e] = d; q[t++] = e; }
  }
}
function flowAt(x, y) { const L = G.L; return G.flow[Math.floor(y) * L.W + Math.floor(x)]; }
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const FLOW_DIR = [0, 0], CHASE_DIR = [0, 0];
/* ---------- Wegfinder ----------
   1) Direkt auf den Spieler nur, wenn die Bahn mit Körperbreite frei ist (keine Möbel/Wände).
   2) Sonst dem Wegfeld folgen: mehrere Felder vorausschauen und den am weitesten entfernten Punkt
      ansteuern, der direkt erreichbar ist (glatte Wege statt Rasterzickzack).
   3) Steht der Zombie in einem Möbelfeld, startet er vom besten freien Nachbarfeld.
   4) Feststecken erkennen und neu planen/ausweichen. */
// freie Bahn von (x0,y0) nach (x1,y1) mit Breite r (prüft das Raster inkl. Möbelfelder)
function walkable(x0, y0, x1, y1, r) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-3) return true;
  const n = Math.ceil(d / 0.25), nx = -dy / d * r, ny = dx / d * r;
  for (let i = 1; i <= n; i++) {
    const t = i / n, px = x0 + dx * t, py = y0 + dy * t;
    if (cellBlocked(Math.floor(px), Math.floor(py)) || cellBlocked(Math.floor(px + nx), Math.floor(py + ny)) || cellBlocked(Math.floor(px - nx), Math.floor(py - ny))) return false;
  }
  return true;
}
const NAV_PTS = new Float32Array(20);
// Zielpunkt entlang des Wegfelds; schreibt z.navX/z.navY, false wenn kein Weg
function planNav(z) {
  const L = G.L, W = L.W, f = G.flow;
  let cx = Math.floor(z.x), cy = Math.floor(z.y);
  if (f[cy * W + cx] < 0) {                      // im Möbel-/Sperrfeld: bestes freies Nachbarfeld
    let best = 1e9, bx = 0, by = 0;
    for (const [dx, dy] of DIRS8) { const v = f[(cy + dy) * W + cx + dx]; if (v >= 0 && v < best) { best = v; bx = dx; by = dy; } }
    if (best === 1e9) return false;
    cx += bx; cy += by;
  }
  let px = cx, py = cy, n = 0;
  NAV_PTS[n++] = px + 0.5; NAV_PTS[n++] = py + 0.5;
  for (let k = 0; k < 8; k++) {
    const here = f[py * W + px];
    if (here <= 0) break;
    let best = here, bx = 0, by = 0;
    for (const [dx, dy] of DIRS8) {
      if (dx && dy && (cellBlocked(px + dx, py) || cellBlocked(px, py + dy))) continue;
      const v = f[(py + dy) * W + px + dx];
      if (v >= 0 && v < best) { best = v; bx = dx; by = dy; }
    }
    if (best === here) break;
    px += bx; py += by;
    NAV_PTS[n++] = px + 0.5; NAV_PTS[n++] = py + 0.5;
    const dj = L.doorIdx[py * W + px];
    if (dj >= 0 && L.block[py * W + px] !== B_FREE) {        // geschlossene Tür im Weg: hingehen und aufhämmern
      z.bashDoor = G.doors[dj];
      if (n <= 4 || walkable(z.x, z.y, NAV_PTS[n - 4], NAV_PTS[n - 3], z.r * 0.95)) { z.navX = px + 0.5; z.navY = py + 0.5; return true; }
      n -= 2; break;
    }
  }
  z.bashDoor = null;
  for (let i = n - 2; i >= 0; i -= 2) {
    if (i === 0 || walkable(z.x, z.y, NAV_PTS[i], NAV_PTS[i + 1], z.r * 0.95)) { z.navX = NAV_PTS[i]; z.navY = NAV_PTS[i + 1]; return true; }
  }
  return false;
}
// weiche Bewegung: Geschwindigkeit nähert sich der Zielrichtung an (kein Zickzack an Rasterkanten)
function zMove(z, dx, dy, s, dt) {
  const k = Math.min(1, dt * (z.type === 'runner' ? 5 : 7));
  z.vx += (dx * s - z.vx) * k; z.vy += (dy * s - z.vy) * k;
  moveEnt(z, z.vx, z.vy, dt, z.r);
  const v = Math.hypot(z.vx, z.vy);
  z.spd = v;
  if (v > 0.05) z.ang += angDiff(z.ang, Math.atan2(z.vy, z.vx)) * Math.min(1, dt * 7);
}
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
  FLOW_DIR[0] = tx / d; FLOW_DIR[1] = ty / d;          // wiederverwendetes Array (kein Speicher-Müll)
  return FLOW_DIR;
}

/* ---------- Sichtkegel ----------
   Man sieht nur nach vorne (Kegel) plus einen kleinen Kreis um sich herum.
   Wände verdecken alles dahinter. G.view enthält die Strahlen-Endpunkte
   für die Grafik (Sichtmaske), G.seen merkt sich erkundete Zellen. */
const VIEW_R = 17, VIEW_HALF = 0.62, NEAR_R = 2.3, VIEW_RAYS = 150, NEAR_RAYS = 40;
// Beim Zielen bündelt sich die Lampe: schmaler, aber weiter (p.focus 0..1)
const FOCUS_HALF = 0.34, FOCUS_R = 23;
const viewHalf = () => lerp(VIEW_HALF, FOCUS_HALF, G.p.focus || 0);
const viewR = () => lerp(VIEW_R, (G.p.slots ? curW().focusR : 0) || FOCUS_R, G.p.focus || 0);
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
  for (const l of G.loot) if (!l.seen && !l.hidden && simCanSee(l.x, l.y)) l.seen = true;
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
  if (!was && z.state !== 'rise' && z.state !== 'down') { z.state = 'chase'; G.ev.push({ t: 'alert', z }); }
}

/* ---------- Schießen ---------- */
// Treffer entlang eines Strahls: nächster Zombie vor der nächsten Wand
function rayHit(x, y, dx, dy, maxD) {
  const wd = rayDist(x, y, dx, dy, maxD);
  let best = null, bd = wd;
  for (const z of G.zs) {
    if (z.dead) continue;
    const rr = z.r + 0.1, ox = z.x - x, oy = z.y - y, t = ox * dx + oy * dy;
    if (t < -rr || t > bd + rr) continue;
    const p2 = ox * ox + oy * oy - t * t;
    if (p2 > rr * rr) continue;
    const th = t - Math.sqrt(rr * rr - p2);
    if (th < bd) { bd = Math.max(0, th); best = z; }
  }
  return { d: bd, z: best, wall: wd < maxD && !best };
}
function muzzle() {
  const p = G.p, c = Math.cos(p.ang), s = Math.sin(p.ang), len = curW().len;
  // Waffe sitzt rechts vor dem Körper
  return { x: p.x + c * len - s * 0.12, y: p.y + s * len + c * 0.12 };
}
// alle Zombies entlang eines Strahls bis zur Wand, sortiert nach Abstand (für Durchschlag)
function rayHitAll(x, y, dx, dy, maxD) {
  const wd = rayDist(x, y, dx, dy, maxD), hits = [];
  for (const z of G.zs) {
    if (z.dead) continue;
    const rr = z.r + 0.1, ox = z.x - x, oy = z.y - y, t = ox * dx + oy * dy;
    if (t < -rr || t > wd + rr) continue;                       // auch Zombies, die an der Figur kleben
    const p2 = ox * ox + oy * oy - t * t;
    if (p2 > rr * rr) continue;
    const th = Math.max(0, t - Math.sqrt(rr * rr - p2));
    if (th < wd) hits.push({ z, d: th });
  }
  hits.sort((a, b) => a.d - b.d);
  return { wd, hits };
}
// Streuung: Abweichung nach Gauß (σ = halber Radius), mit harter Grenze am Rand r
function scatter(r) {
  if (r <= 0) return 0;
  for (;;) {
    const g = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random()) * r / 2;
    if (Math.abs(g) <= r) return g;
  }
}
function shoot() {
  const p = G.p, W = curW(), slot = curSlot();
  slot.mag--; p.fireCd = W.cd; p.shotT = 0;
  const moving = Math.hypot(p.vx, p.vy) > 0.5, st = p.steady || 0;
  const spread = lerp(moving ? W.spreadMove : W.spreadMax, W.spreadMin, st) + p.bloom;
  const headChance = lerp(W.headMin, W.headMax, st);
  p.bloom = Math.min(p.bloom + (W.pellets > 1 ? 0.01 : 0.02), 0.08);
  p.steady = st * W.recoil;                                 // Rückstoß: Hand muss sich neu beruhigen
  // Die Kugel startet in der Körpermitte (sonst flöge sie bei langen Waffen an nahen Zombies vorbei);
  // die Leuchtspur beginnt sichtbar an der Mündung.
  const start = { x: p.x, y: p.y }, mLen = W.len;
  G.stats.shots++;
  // Rückstoß: kurzer Schub nach hinten, klingt über die Laufglättung von selbst ab
  p.vx -= Math.cos(p.ang) * W.push; p.vy -= Math.sin(p.ang) * W.push;
  // erst die Schussrichtung streuen, dann jede Schrotkugel in ihrer Garbe darum
  const base = p.ang + scatter(spread);
  let anyHit = false;
  for (let k = 0; k < W.pellets; k++) {
    const a = base + scatter(W.pelletSpread);
    const dx = Math.cos(a), dy = Math.sin(a);
    const { wd, hits } = rayHitAll(start.x, start.y, dx, dy, W.range);
    const n = Math.min(hits.length, 1 + W.pierce);
    const stopped = n === 1 + W.pierce;                       // Kugel steckt im letzten Zombie
    const endD = stopped ? hits[n - 1].d : wd;
    const vis0 = Math.min(mLen, endD * 0.6);                    // Spur ab der Mündung (oder kürzer, wenn das Ziel näher ist)
    G.ev.push({ t: 'shot', first: k === 0, snd: W.sound, x: start.x + dx * vis0, y: start.y + dy * vis0, ex: start.x + dx * endD, ey: start.y + dy * endD, hit: n > 0, wall: !stopped && wd < W.range, dx, dy });
    for (let i = 0; i < n; i++) {
      const z = hits[i].z;
      anyHit = true;
      const head = Math.random() < headChance;
      let dmg = W.dmg * rnd(0.88, 1.12) * (head ? 2.6 : 1) * Math.pow(0.75, i);
      if (z.state === 'lying' || z.state === 'rise' || z.state === 'down') dmg *= 1.3;
      // Schrot verliert auf Distanz an Wucht
      if (W.pellets > 1) dmg *= clamp(1.25 - hits[i].d / W.range, 0.35, 1);
      damageZombie(z, dmg, dx, dy, head, W.knock);
    }
  }
  if (anyHit) G.stats.hits++;
  makeNoise(W.noise, 9);
  if (slot.mag === 0) { p.burstLeft = 0; if (p.ammo[W.ammo] > 0) startReload(); }
}
function damageZombie(z, dmg, dx, dy, head, knock = 0.12) {
  z.hp -= dmg; z.hitT = 0.15;
  z.stagger = z.def.heavy ? (z.type === 'boss' ? 0.03 : 0.08) : 0.22 + knock * 0.4;
  const kb = z.def.heavy ? knock * (z.type === 'boss' ? 0.15 : 0.4) : knock;
  z.x += dx * kb; z.y += dy * kb; collide(z, z.r);
  if (head) G.stats.heads++;
  G.ev.push({ t: 'hit', x: z.x, y: z.y, z, head, dx, dy });
  if (z.hp <= 0) {
    z.dead = true; z.deadT = 0; z.everSeen = true;
    // fällt in Schussrichtung: von hinten getroffen nach vorne, sonst nach hinten
    z.lie = (Math.cos(z.ang) * dx + Math.sin(z.ang) * dy) > 0 ? 1 : -1;
    startRagdoll(z, dx, dy, knock);
    G.stats.kills++;
    G.ev.push({ t: 'kill', x: z.x, y: z.y, z, dx, dy });
    zombieDied(z);
  } else alertZombie(z, 12);
}
/* ---------- Ragdoll (sehr einfach) ----------
   Die Leiche kippt als starrer Stab um die Füße in Schussrichtung (umgekehrtes Pendel),
   federt beim Aufschlag kurz zurück und rutscht mit dem Stoß ein Stück über den Boden.
   Steht eine Wand im Weg, lehnt sie sich an. Arme und Beine schlackern nur im Bild (chars.js).
   z.fall: Kippwinkel (0 stehend … π/2 liegend), z.fallW: Winkelgeschwindigkeit, z.fallX/Y: Richtung. */
const RAG = { len: 1.7, grav: 14, bounce: 0.3, fricAir: 2, fricGround: 9 };
function startRagdoll(z, dx, dy, knock) {
  const imp = z.def.heavy ? 0.45 : 1;
  z.fallX = dx; z.fallY = dy; z.fall = 0.06; z.fallW = (1.2 + knock * 7) * imp;
  z.rvx = dx * (0.4 + knock * 4) * imp; z.rvy = dy * (0.4 + knock * 4) * imp;
  const wd = rayDist(z.x, z.y, dx, dy, RAG.len);
  z.fallMax = wd < RAG.len ? Math.max(0.35, Math.asin(Math.min(1, wd / RAG.len))) : Math.PI / 2;
  z.rest = false;
}
function stepRagdoll(z, dt) {
  if (z.rest || z.fall === undefined) return;
  z.fallW += RAG.grav * Math.sin(z.fall) * dt;
  z.fall += z.fallW * dt;
  if (z.fall >= z.fallMax) {
    z.fall = z.fallMax;
    if (z.fallW > 0.8) { z.fallW *= -RAG.bounce; G.ev.push({ t: 'thud', x: z.x, y: z.y }); } else z.fallW = 0;
  }
  const down = z.fall >= z.fallMax - 0.01, f = Math.exp(-(down ? RAG.fricGround : RAG.fricAir) * dt);
  z.rvx *= f; z.rvy *= f;
  if (Math.hypot(z.rvx, z.rvy) > 0.02) moveEnt(z, z.rvx, z.rvy, dt, z.r);
  if (down && z.fallW === 0 && Math.hypot(z.rvx, z.rvy) <= 0.02) z.rest = true;
}
function startReload() {
  const p = G.p, W = curW(), slot = curSlot();
  if (p.reloadT > 0 || p.switchT > 0 || slot.mag >= W.mag || p.ammo[W.ammo] <= 0) return;
  p.reloadT = W.reload; p.burstLeft = 0;
  G.ev.push({ t: 'reload', w: W.id });
}
// Schubsen: alle Zombies im Umkreis (auch hinter einem) werden weggeworfen und fallen hin
function shove() {
  const p = G.p;
  p.shoveCd = SHOVE.cd; p.shoveT = SHOVE.anim; p.reloadT = 0; p.burstLeft = 0;
  let hits = 0;
  for (const z of G.zs) {
    if (z.dead || z.state === 'lying' || z.state === 'down') continue;
    const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy);
    if (d > SHOVE.radius + z.r || !los(p.x, p.y, z.x, z.y)) continue;
    hits++;
    const nx = d > 0.01 ? dx / d : Math.cos(p.ang), ny = d > 0.01 ? dy / d : Math.sin(p.ang), heavy = !!z.def.heavy;
    damageZombie(z, SHOVE.dmg, nx, ny, false, 0);
    if (z.dead) continue;
    const dist = heavy ? SHOVE.bruteThrow : SHOVE.throw;
    moveEnt(z, nx * dist / 0.12, ny * dist / 0.12, 0.12, z.r);   // geworfen (Wände halten auf)
    z.atkT = -0.8;
    if (heavy) z.stagger = 0.5;
    else { z.state = 'down'; z.downT = SHOVE.downT; z.ang = Math.atan2(-ny, -nx); z.lie = -1; }   // fällt rückwärts um
  }
  makeNoise(SHOVE.noise, 4);
  G.ev.push({ t: 'shove', hits });
}
// Messerstich nach vorne
function stab() {
  const p = G.p;
  p.knifeCd = KNIFE.cd; p.knifeT = KNIFE.anim; p.reloadT = 0; p.burstLeft = 0;
  let best = null, bd = 9;
  for (const z of G.zs) {
    if (z.dead || z.state === 'lying') continue;
    const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy);
    if (d > KNIFE.range + z.r || Math.abs(angDiff(p.ang, Math.atan2(dy, dx))) > KNIFE.arc || !los(p.x, p.y, z.x, z.y)) continue;
    if (d < bd) { bd = d; best = z; }
  }
  if (best) {
    const dx = best.x - p.x, dy = best.y - p.y, d = Math.hypot(dx, dy) || 1;
    // am Boden liegende Zombies sind ein leichtes Ziel
    const dmg = KNIFE.dmg * rnd(0.9, 1.1) * (best.state === 'down' ? 2 : 1);
    damageZombie(best, dmg, dx / d, dy / d, false, KNIFE.push);
  }
  G.ev.push({ t: 'stab', hit: !!best });
}
/* ---------- Türen ---------- */
function setDoorOpen(d, open) {
  const L = G.L;
  d.open = open;
  L.block[d.y * L.W + d.x] = open ? B_FREE : B_TALL;
  computeFlow();
  for (const z of G.zs) { if (z.bashDoor === d) z.bashDoor = null; z.navT = 0; }
}
function breakDoor(d) {
  d.broken = true; setDoorOpen(d, true);
  makeNoise(10, 8);
  G.ev.push({ t: 'doorBreak', door: d, x: d.cx, y: d.cy });
}
// Text für den Aktionsknopf an einer Tür
function doorActionLabel(d) {
  if (d.kind === 'locked' && !d.open) return G.keys[d.color] ? `Aufschließen (${KEY_NAMES[d.color]} Schlüssel)` : `Verschlossen – ${KEY_NAMES[d.color]} Schlüssel nötig`;
  if (d.kind === 'jammed' && !d.open) return `Eintreten (${d.hp}×)`;
  return d.open ? 'Tür schließen' : 'Tür öffnen';
}
const KEY_NAMES = { rot: 'roter', blau: 'blauer', gelb: 'gelber' };
function doorAction(d) {
  const p = G.p;
  if (d.kind === 'locked' && !d.open) {
    if (G.keys[d.color]) { setDoorOpen(d, true); G.ev.push({ t: 'unlock', door: d }); }
    else G.ev.push({ t: 'needKey', color: d.color });
    return;
  }
  if (d.kind === 'jammed' && !d.open) {
    if (p.kickCd > 0) return;
    p.kickCd = 0.6; p.kickT = 0.35; d.hp--; d.shake = 0.35;
    makeNoise(13, 9);
    G.ev.push({ t: 'kick', door: d });
    if (d.hp <= 0) breakDoor(d);
    return;
  }
  if (!d.open) { setDoorOpen(d, true); makeNoise(3, 4); G.ev.push({ t: 'doorOpen', door: d }); return; }
  if (d.broken) return;
  // schließen nur, wenn niemand in der Tür steht
  const blockedBy = [p, ...G.zs.filter(z => !z.dead)].some(e => Math.abs(e.x - d.cx) < 0.5 + 0.25 && Math.abs(e.y - d.cy) < 0.5 + 0.25);
  if (blockedBy) { G.ev.push({ t: 'doorBlocked' }); return; }
  setDoorOpen(d, false); G.ev.push({ t: 'doorClose', door: d });
}
// nächste Tür in Reichweite der Figur
function nearestDoor() {
  const p = G.p;
  let best = null, bd = 1.35;
  for (const d of G.doors) {
    if (d.broken) continue;
    const dist = Math.hypot(d.cx - p.x, d.cy - p.y);
    if (dist < bd) { bd = dist; best = d; }
  }
  return best;
}

// zwischen Pistole und Langwaffe wechseln
function swapWeapon() {
  const p = G.p, o = 1 - p.cur;
  if (!p.slots[o]) { G.ev.push({ t: 'noSwap' }); return; }
  p.cur = o; p.switchT = SWAP_TIME; p.reloadT = 0; p.burstLeft = 0; p.fireBuf = 0; p.steady = 0;
  G.ev.push({ t: 'swap', w: curW().id });
}
// Waffe vom Boden nehmen; die alte Waffe derselben Klasse-Position wird hingelegt
function takeWeapon(l) {
  const p = G.p, W = WEAPONS[l.weapon], slotIdx = WCLASS[W.cls].slot, old = p.slots[slotIdx];
  l.taken = true;
  if (old) {
    G.loot.push({ type: 'weapon', weapon: old.id, n: old.mag, x: p.x, y: p.y, id: G.loot.length, taken: false, seen: true, dropped: true });
  }
  p.slots[slotIdx] = { id: W.id, mag: l.n };
  p.cur = slotIdx; p.switchT = SWAP_TIME; p.reloadT = 0; p.burstLeft = 0; p.steady = 0;
  G.ev.push({ t: 'pickup', kind: 'weapon', w: W.id, x: l.x, y: l.y });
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
  const sp = P_SPEED * curW().speed * (p.reloadT > 0 ? 0.85 : 1) * (0.72 + 0.28 * Math.max(0, fwd));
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
  if (p.aiming && still && p.switchT <= 0) p.steady = Math.min(1, (p.steady || 0) + dt / curW().steadyTime);
  else p.steady = Math.max(0, (p.steady || 0) - dt * (moving ? 3 : 1.5));
  // Lampe bündeln beim Zielen
  p.focus = (p.focus || 0) + ((p.aiming ? 1 : 0) - (p.focus || 0)) * Math.min(1, dt * 7);
  const W = curW(), slot = curSlot();
  // Waffe wechseln / aufheben
  if (p.switchT > 0) p.switchT -= dt;
  p.shoveCd -= dt; p.shoveT = Math.max(0, p.shoveT - dt); p.knifeCd -= dt; p.knifeT = Math.max(0, p.knifeT - dt); p.autoCd -= dt;
  if (inp.shove && p.shoveCd <= 0) shove();
  if (inp.knife && p.knife && p.knifeCd <= 0 && p.shoveT <= 0) stab();
  if (inp.swap) swapWeapon();
  p.kickCd = (p.kickCd || 0) - dt; p.kickT = Math.max(0, (p.kickT || 0) - dt);
  p.nearDoor = nearestDoor();
  if (inp.pickup) {
    const dw = p.nearWeapon ? Math.hypot(p.nearWeapon.x - p.x, p.nearWeapon.y - p.y) : 9;
    const dd = p.nearDoor ? Math.hypot(p.nearDoor.cx - p.x, p.nearDoor.cy - p.y) : 9;
    if (p.nearWeapon && !p.nearWeapon.taken && dw <= dd) takeWeapon(p.nearWeapon);
    else if (p.nearDoor) doorAction(p.nearDoor);
  }
  // Nachladen
  if (p.reloadT > 0) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) {
      const take = Math.min(W.reloadOne ? 1 : W.mag - slot.mag, p.ammo[W.ammo]);
      slot.mag += take; p.ammo[W.ammo] -= take; p.reloadT = 0;
      G.ev.push({ t: 'reloadDone', w: W.id });
      if (W.reloadOne && slot.mag < W.mag && p.ammo[W.ammo] > 0) p.reloadT = W.reload;   // nächste Patrone
    }
  }
  if (inp.reload) startReload();
  // Schießen (erst wenn die Figur in Zielrichtung schaut, spätestens kurz bevor der Puffer abläuft).
  // Ein Abzug feuert W.burst Schüsse (Feuerstoß).
  // Patrone für Patrone: ein Schuss bricht das Nachladen ab, wenn schon etwas drin ist
  if (W.reloadOne && p.reloadT > 0 && slot.mag > 0 && (p.fireBuf > 0 || (inp.autoFire && inp.aim))) p.reloadT = 0;
  const ready = p.fireCd <= 0 && p.reloadT <= 0 && p.switchT <= 0 && p.shoveT <= 0 && p.knifeT <= 0 && !(p.kickT > 0);
  // Automatik: trifft der Laser einen sichtbaren Zombie, wird nach kurzer Reaktionszeit geschossen
  let autoHit = false;
  if (inp.autoFire && inp.aim) {
    const h = rayHit(p.x, p.y, Math.cos(p.ang), Math.sin(p.ang), W.range);
    autoHit = !!(h.z && h.z.state !== 'lying' && simCanSee(h.z.x, h.z.y));
  }
  p.autoT = autoHit ? p.autoT + dt : 0;
  if (p.burstLeft > 0 && ready) { if (slot.mag > 0) { shoot(); p.burstLeft--; } else p.burstLeft = 0; }
  else if (autoHit && p.autoT >= AUTO_REACT && ready && p.autoCd <= 0 && slot.mag > 0) {
    shoot(); p.burstLeft = W.burst - 1;
    p.autoCd = W.burst > 1 ? W.cd * W.burst + 0.15 : Math.max(W.cd, AUTO_MIN_CD);
  }
  else if (p.fireBuf > 0 && ready && (Math.abs(angDiff(p.ang, p.fireAng)) < 0.06 || p.fireBuf < 0.05)) {
    p.fireBuf = 0;
    if (slot.mag > 0) { shoot(); p.burstLeft = W.burst - 1; }
    else if (p.ammo[W.ammo] > 0) startReload();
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
    if (z.dead) { z.deadT += dt; stepRagdoll(z, dt); continue; }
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
      z.direct = (z.sees || d < 2.5) && d < 12 && walkable(z.x, z.y, p.x, p.y, z.r * 0.95);
    }
    if (z.state === 'lying') {
      if (d < 2.6 && !p.dead) alertZombie(z, 8);
      continue;
    }
    if (z.state === 'down') {                       // umgeworfen: liegt kurz, steht dann wieder auf
      z.downT -= dt;
      if (z.downT <= 0) { z.state = 'rise'; z.riseT = 0.9; z.alertT = Math.max(z.alertT, 8); }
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
      if (z.direct || d < 0.9) { CHASE_DIR[0] = dx / d; CHASE_DIR[1] = dy / d; dir = CHASE_DIR; }
      else {
        z.navT -= dt;
        const nd = Math.hypot(z.navX - z.x, z.navY - z.y);
        if (z.navT <= 0 || nd < 0.35) { z.navT = 0.25; if (!planNav(z)) z.navX = NaN; }
        if (z.navX === z.navX) {
          const tx = z.navX - z.x, ty = z.navY - z.y, td = Math.hypot(tx, ty) || 1;
          CHASE_DIR[0] = tx / td; CHASE_DIR[1] = ty / td; dir = CHASE_DIR;
        }
      }
      // vor einer geschlossenen Tür: dagegen hämmern, bis sie aufbricht
      const bd = z.bashDoor;
      if (bd && !bd.open && Math.hypot(bd.cx - z.x, bd.cy - z.y) < 0.95 + z.r) {
        z.vx *= 0.5; z.vy *= 0.5; z.spd = 0; z.stuckT = 0; z.lastX = z.x; z.lastY = z.y;
        z.ang += angDiff(z.ang, Math.atan2(bd.cy - z.y, bd.cx - z.x)) * Math.min(1, dt * 6);
        z.bashT = (z.bashT || 0) + dt;
        if (z.atkT === 0) z.atkT = 0.01;                        // Ausholen zeigen
        if (z.bashT > 1.1) {
          z.bashT = 0; z.atkT = -0.75;
          bd.zhp -= z.type === 'brute' || z.type === 'boss' ? 3 : 1; bd.shake = 0.3;
          G.ev.push({ t: 'thump', door: bd, x: bd.cx, y: bd.cy });
          if (bd.zhp <= 0) breakDoor(bd);
        }
        continue;
      }
      // Feststecken: kaum Bewegung trotz Verfolgung → neu planen und seitlich ausweichen
      z.stuckT += dt;
      if (z.stuckT > 0.5) {
        if (Math.hypot(z.x - z.lastX, z.y - z.lastY) < 0.12 && d > 1.1) { z.dodgeT = 0.45; z.dodge = Math.random() < 0.5 ? 1 : -1; z.navT = 0; }
        z.stuckT = 0; z.lastX = z.x; z.lastY = z.y;
      }
      if (dir && z.dodgeT > 0) {
        z.dodgeT -= dt;
        const ox = -dir[1] * z.dodge, oy = dir[0] * z.dodge;
        CHASE_DIR[0] = dir[0] * 0.4 + ox * 0.9; CHASE_DIR[1] = dir[1] * 0.4 + oy * 0.9;
        const l = Math.hypot(CHASE_DIR[0], CHASE_DIR[1]); CHASE_DIR[0] /= l; CHASE_DIR[1] /= l; dir = CHASE_DIR;
      }
      if (dir) {
        let s = z.def.speed * z.speedMul * lvlMul * (z.stagger > 0 ? 0.25 : 1);
        if (z.type === 'runner' && !z.sees) s *= 0.75;
        zMove(z, dir[0], dir[1], s, dt);
      } else { z.vx *= 0.8; z.vy *= 0.8; }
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
          zMove(z, wx / wd, wy / wd, s, dt);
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
    if (a.dead || a.state === 'lying' || a.state === 'down') continue;
    for (let j = i + 1; j < zs.length; j++) {
      const b = zs[j];
      if (b.dead || b.state === 'lying' || b.state === 'down') continue;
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

/* ---------- Wer die Schlüssel trägt: Boss, Horde, Träger-Zombies ---------- */
function zombieDied(z) {
  if (z.carry) dropCarried(z.carry, z.x, z.y);
  const h = G.horde;
  if (z.horde && h && h.state === 'on') {
    h.left--;
    // der vorletzte Zombie der Horde lässt die Karte fallen
    if (h.left === 1 || (h.left <= 0 && h.loot.hidden)) dropCarried(h.loot, z.x, z.y);
    if (h.left <= 0) h.state = 'done';
  }
}
function dropCarried(l, x, y) {
  if (!l.hidden) return;
  // auf ein freies Feld legen (Leichen können halb in Möbeln liegen)
  const L = G.L;
  let bx = x, by = y;
  if (L.block[Math.floor(y) * L.W + Math.floor(x)] !== B_FREE) {
    let bd = 9;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = Math.floor(x) + dx, cy = Math.floor(y) + dy;
      if (L.block[cy * L.W + cx] !== B_FREE || L.grid[cy * L.W + cx] !== C_FLOOR) continue;
      const d = Math.hypot(cx + 0.5 - x, cy + 0.5 - y);
      if (d < bd) { bd = d; bx = cx + 0.5; by = cy + 0.5; }
    }
  }
  l.x = bx; l.y = by; l.hidden = false;
  G.ev.push({ t: 'keyDrop', kind: l.type, color: l.color, x: bx, y: by });
}
function updateKeyHolders() {
  const p = G.p, L = G.L, h = G.horde;
  if (h && h.state === 'wait') {
    const inRoom = L.room[Math.floor(p.y) * L.W + Math.floor(p.x)] === h.room;
    if (inRoom || Math.hypot(p.x - h.x, p.y - h.y) < 5) startHorde();
  }
  // Hordenzombies geben nie auf – sonst könnte die Karte unerreichbar bleiben
  if (h && h.state === 'on') for (const z of G.zs) if (z.horde && !z.dead && z.state !== 'down' && z.state !== 'rise') { z.alertT = Math.max(z.alertT, 5); if (z.state === 'idle') z.state = 'chase'; }
  if (!G.bossSeen) for (const z of G.zs) if (z.type === 'boss' && !z.dead && z.inView) { G.bossSeen = true; G.ev.push({ t: 'boss', z }); alertZombie(z, 30); }
}
// Horde: kommt aus allen Richtungen, außer Sicht, auf dem Weg erreichbar
function startHorde() {
  const h = G.horde, L = G.L, W = L.W, p = G.p;
  h.state = 'on';
  const cands = [];
  for (let i = 0; i < G.flow.length; i++) {
    const f = G.flow[i];
    if (f < 7 || f > 20 || L.block[i] !== B_FREE || L.grid[i] !== C_FLOOR) continue;
    const cx = i % W + 0.5, cy = Math.floor(i / W) + 0.5;
    if (simCanSee(cx, cy)) continue;
    cands.push(i);
  }
  let made = 0;
  for (let k = 0; k < h.n * 4 && made < h.n && cands.length; k++) {
    const i = cands.splice(Math.floor(Math.random() * cands.length), 1)[0];
    const lv = G.levelNo, r = Math.random();
    const type = lv >= 5 && r < 0.08 ? 'brute' : r < 0.25 ? 'runner' : 'walker';
    const z = makeZombie(type, i % W + 0.5 + rnd(-0.2, 0.2), Math.floor(i / W) + 0.5 + rnd(-0.2, 0.2), 'idle');
    z.horde = true; z.state = 'chase'; z.alertT = 40;
    G.zs.push(z); made++;
  }
  h.n = h.left = made;
  if (made < 2) dropCarried(h.loot, h.x, h.y);          // Notfall: kein Platz für eine Horde
  makeNoise(30, 20);
  G.ev.push({ t: 'horde', n: made });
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
  p.nearWeapon = null;
  for (const l of G.loot) {
    if (l.taken || l.hidden) continue;
    const d = Math.hypot(l.x - p.x, l.y - p.y);
    // Waffen hebt man per Knopf auf (man soll nicht ausversehen tauschen)
    if (l.type === 'weapon') {
      if (l.dropped && d > 1.2) l.dropped = false;               // gerade abgelegte Waffe erst nach Weggehen anbieten
      if (d < 0.9 && !l.dropped && (!p.nearWeapon || d < Math.hypot(p.nearWeapon.x - p.x, p.nearWeapon.y - p.y))) p.nearWeapon = l;
      continue;
    }
    if (d > 0.7) continue;
    if (l.type === 'ammo') {
      const k = l.ammo || 'p', max = AMMO[k].max;
      if (p.ammo[k] >= max) continue;
      const n = Math.min(l.n, max - p.ammo[k]);
      p.ammo[k] += n; l.taken = true;
      G.ev.push({ t: 'pickup', kind: 'ammo', ammo: k, n, x: l.x, y: l.y });
      if (curSlot().mag === 0 && curW().ammo === k) startReload();
    } else if (l.type === 'dkey') {
      G.keys[l.color] = true; l.taken = true;
      G.ev.push({ t: 'pickup', kind: 'dkey', color: l.color, n: 1, x: l.x, y: l.y });
    } else if (l.type === 'knife') {
      if (p.knife) continue;
      p.knife = true; l.taken = true;
      G.ev.push({ t: 'pickup', kind: 'knife', n: 1, x: l.x, y: l.y });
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
  updateKeyHolders();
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
  // aus der Körpermitte; d wird auf den Abstand ab der Mündung umgerechnet (für die Laserlinie)
  const p = G.p, W = curW(), h = rayHit(p.x, p.y, Math.cos(p.ang), Math.sin(p.ang), Math.min(W.range, 24));
  h.d = Math.max(0.05, h.d - W.len);
  return h;
}
