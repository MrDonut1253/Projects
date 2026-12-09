/* =========================================================
   Prozeduraler Levelgenerator
   ---------------------------------------------------------
   Erzeugt aus (Seed, Levelnummer) ein komplettes Gebäude:
   Räume per BSP-Teilung, Flure, Türen (Spannbaum + Schleifen),
   Start, Schlüsselkarte, Ausgang, Möbel, Beute, Zombies, Lampen.
   Reine Daten, kein three.js – Vorlage für den Godot-Port.
   Ein Rasterfeld = 1 Meter.
   ========================================================= */
const C_FLOOR = 0, C_WALL = 1, C_EXIT = 2;     // grid
const B_FREE = 0, B_LOW = 1, B_TALL = 2;       // block: LOW hält Laufen auf, TALL zusätzlich Sicht & Kugeln

const THEMES = {
  buero: {
    name: 'Bürokomplex', minRoom: 4, maxRoom: 9, corridor: 0.8, corridorW: 3, corridorDepth: 1, stop: 0.3,
    loops: 0.18, wide: 0.08, lamp: 0.55, lampColor: '#ffe6bf', wall: '#a3a7ad',
    kinds: ['buero', 'buero', 'buero', 'besprechung', 'lager', 'kueche', 'wc']
  },
  lager: {
    name: 'Lagerhalle', minRoom: 5, maxRoom: 15, corridor: 0.45, corridorW: 3, corridorDepth: 0, stop: 0.45,
    loops: 0.35, wide: 0.6, lamp: 0.5, lampColor: '#fff0d0', wall: '#9a9184',
    kinds: ['halle', 'halle', 'halle', 'lager', 'lager', 'buero', 'wc']
  },
  klinik: {
    name: 'Klinik', minRoom: 4, maxRoom: 8, corridor: 0.9, corridorW: 3, corridorDepth: 1, stop: 0.25,
    loops: 0.15, wide: 0.15, lamp: 0.5, lampColor: '#d8ecff', wall: '#b9c3c4',
    kinds: ['patient', 'patient', 'patient', 'op', 'lager', 'wc', 'buero']
  },
  wohnblock: {
    name: 'Wohnblock', minRoom: 4, maxRoom: 8, corridor: 0.7, corridorW: 3, corridorDepth: 1, stop: 0.35,
    loops: 0.25, wide: 0.05, lamp: 0.45, lampColor: '#ffd9a0', wall: '#a8998a',
    kinds: ['wohnen', 'wohnen', 'schlafen', 'schlafen', 'kueche', 'bad']
  },
  bunker: {
    name: 'Bunker', minRoom: 4, maxRoom: 10, corridor: 0.85, corridorW: 3, corridorDepth: 1, stop: 0.3,
    loops: 0.3, wide: 0.1, lamp: 0.35, lampColor: '#ffcf8a', wall: '#7f8580',
    kinds: ['bunker', 'bunker', 'lager', 'lager', 'wc']
  }
};
const THEME_ORDER = ['buero', 'lager', 'klinik', 'wohnblock', 'bunker'];

// w = Länge an der Wand entlang, h = Tiefe in den Raum
// col = Hitboxen passend zum Modell (lokal: x entlang der Länge, z in die Tiefe, Rückseite bei -z,
//       Ursprung in der Mitte der Grundfläche) – Stühle haben absichtlich keine
const PROP_DEFS = {
  desk: { w: 2, h: 1, tall: false, col: [[-0.92, -0.43, 0.92, 0.31]] },
  table: { w: 2, h: 2, tall: false, col: [[-0.88, -0.58, 0.88, 0.58]] },
  shelf: { w: 2, h: 1, tall: true, col: [[-1, -0.47, 1, 0.06]] },
  rack: { w: 3, h: 1, tall: true, col: [[-1.5, -0.45, 1.5, 0.42]] },
  locker: { w: 1, h: 1, tall: true, col: [[-0.43, -0.48, 0.43, 0.12]] },
  cabinet: { w: 1, h: 1, tall: false, col: [[-0.43, -0.46, 0.43, 0.16]] },
  crate: { w: 1, h: 1, tall: false, col: [[-0.44, -0.44, 0.44, 0.44]] },
  crates: { w: 1, h: 1, tall: true, col: [[-0.44, -0.44, 0.44, 0.44]] },
  pallet: { w: 2, h: 2, tall: false, col: [[-0.9, -0.9, 0.9, 0.9]] },
  bed: { w: 2, h: 1, tall: false, col: [[-0.94, -0.45, 0.94, 0.45]] },
  sofa: { w: 2, h: 1, tall: false, col: [[-0.95, -0.4, 0.95, 0.45]] },
  counter: { w: 2, h: 1, tall: false, col: [[-1, -0.46, 1, 0.26]] },
  fridge: { w: 1, h: 1, tall: true, col: [[-0.4, -0.49, 0.4, 0.19]] },
  toilet: { w: 1, h: 1, tall: false, col: [[-0.22, -0.45, 0.22, 0.22], [0.44, -0.5, 0.5, 0.4]] },
  barrel: { w: 1, h: 1, tall: false, col: [[-0.31, -0.31, 0.31, 0.31]] },
  plant: { w: 1, h: 1, tall: false, col: [], walkable: true },   // Topfpflanzen/Vasen: man läuft durch
  optable: { w: 2, h: 1, tall: false, col: [[-0.85, -0.35, 0.85, 0.35]] },
  bunk: { w: 2, h: 1, tall: true, col: [[-0.96, -0.41, 0.96, 0.41]] }
};

// Raumarten: Möbel [typ, gewicht, platzierung], Dichte (Möbel pro m²), Beute-Faktor, Bodenfarbe
const ROOM_KINDS = {
  flur: { props: [['crate', 1, 'free'], ['barrel', 1, 'free'], ['plant', 2, 'wall'], ['cabinet', 1, 'wall']], density: 0.025, loot: 0.4, floor: '#4b5058' },
  buero: { props: [['desk', 4, 'wall'], ['desk', 2, 'free'], ['shelf', 2, 'wall'], ['cabinet', 2, 'wall'], ['plant', 1, 'wall'], ['locker', 1, 'wall']], density: 0.09, loot: 1, floor: '#5d6573' },
  besprechung: { props: [['table', 4, 'center'], ['cabinet', 1, 'wall'], ['plant', 2, 'wall'], ['shelf', 1, 'wall']], density: 0.05, loot: 0.8, floor: '#6b5f50' },
  lager: { props: [['shelf', 3, 'wall'], ['crates', 3, 'free'], ['crate', 3, 'free'], ['barrel', 2, 'free'], ['rack', 2, 'wall']], density: 0.13, loot: 1.6, floor: '#57534b' },
  kueche: { props: [['counter', 5, 'wall'], ['fridge', 2, 'wall'], ['table', 1, 'center'], ['cabinet', 1, 'wall']], density: 0.1, loot: 1.1, floor: '#6f6b62', tiles: true },
  wc: { props: [['toilet', 5, 'wall'], ['cabinet', 1, 'wall']], density: 0.12, loot: 0.9, floor: '#77808a', tiles: true },
  halle: { props: [['rack', 4, 'free'], ['pallet', 3, 'free'], ['crates', 3, 'free'], ['crate', 3, 'free'], ['barrel', 2, 'free']], density: 0.07, loot: 1.3, floor: '#55554f' },
  patient: { props: [['bed', 5, 'wall'], ['cabinet', 2, 'wall'], ['plant', 1, 'wall']], density: 0.1, loot: 1, floor: '#6c7a7c' },
  op: { props: [['optable', 3, 'center'], ['cabinet', 3, 'wall'], ['shelf', 1, 'wall']], density: 0.08, loot: 1.4, floor: '#74888a', tiles: true },
  wohnen: { props: [['sofa', 3, 'wall'], ['table', 2, 'center'], ['shelf', 2, 'wall'], ['plant', 2, 'wall']], density: 0.08, loot: 1, floor: '#6a5543' },
  schlafen: { props: [['bed', 4, 'wall'], ['locker', 2, 'wall'], ['cabinet', 1, 'wall']], density: 0.1, loot: 1, floor: '#5f5048' },
  bad: { props: [['toilet', 2, 'wall'], ['cabinet', 2, 'wall']], density: 0.1, loot: 0.9, floor: '#7a8288', tiles: true },
  bunker: { props: [['bunk', 3, 'wall'], ['locker', 3, 'wall'], ['crates', 2, 'free'], ['barrel', 2, 'free']], density: 0.1, loot: 1.3, floor: '#4f544f' }
};

// Schwierigkeit je Level (auch für das Balancing in sim.js genutzt)
function levelZombieCount(levelNo) { return Math.min(9 + levelNo * 4, 60); }

function generateLevel(seed, levelNo) {
  const R = makeRng(seed);
  const themeId = levelNo <= THEME_ORDER.length ? THEME_ORDER[levelNo - 1] : R.pick(THEME_ORDER);
  const th = THEMES[themeId];
  const g = Math.min(levelNo - 1, 9);
  const W = 30 + g * 4 + R.int(0, 6), H = 24 + g * 3 + R.int(0, 5);
  const N = W * H;
  const idx = (x, y) => y * W + x;
  const grid = new Uint8Array(N), block = new Uint8Array(N), room = new Int16Array(N).fill(-1);
  for (let x = 0; x < W; x++) { grid[idx(x, 0)] = C_WALL; grid[idx(x, H - 1)] = C_WALL; }
  for (let y = 0; y < H; y++) { grid[idx(0, y)] = C_WALL; grid[idx(W - 1, y)] = C_WALL; }

  /* ---------- 1. Räume per BSP ---------- */
  const rooms = [];
  function addRoom(x0, y0, x1, y1, kind) {
    const id = rooms.length;
    rooms.push({ id, x0, y0, x1, y1, kind, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, area: (x1 - x0) * (y1 - y0), lit: false });
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) room[idx(x, y)] = id;
  }
  function wallLine(vertical, s, a0, a1) {
    for (let a = a0; a < a1; a++) grid[vertical ? idx(s, a) : idx(a, s)] = C_WALL;
  }
  function split(x0, y0, x1, y1, depth) {
    const w = x1 - x0, h = y1 - y0, mr = th.minRoom;
    const canV = w >= mr * 2 + 1, canH = h >= mr * 2 + 1;
    const big = w > th.maxRoom || h > th.maxRoom;
    if (!canV && !canH) return addRoom(x0, y0, x1, y1, null);
    if (!big && depth >= 2 && R.chance(th.stop)) return addRoom(x0, y0, x1, y1, null);
    const vert = canV && (!canH || w > h || (w === h && R.chance(0.5)));
    const a0 = vert ? x0 : y0, a1 = vert ? x1 : y1, len = a1 - a0, cw = th.corridorW;
    // Flur: zwei parallele Wände mit einem schmalen Gang dazwischen
    if (depth <= th.corridorDepth && len >= mr * 2 + cw + 2 && R.chance(th.corridor)) {
      const s = R.int(a0 + mr, a1 - mr - cw - 2);
      if (vert) {
        wallLine(true, s, y0, y1); wallLine(true, s + cw + 1, y0, y1);
        addRoom(s + 1, y0, s + cw + 1, y1, 'flur');
        split(x0, y0, s, y1, depth + 1); split(s + cw + 2, y0, x1, y1, depth + 1);
      } else {
        wallLine(false, s, x0, x1); wallLine(false, s + cw + 1, x0, x1);
        addRoom(x0, s + 1, x1, s + cw + 1, 'flur');
        split(x0, y0, x1, s, depth + 1); split(x0, s + cw + 2, x1, y1, depth + 1);
      }
      return;
    }
    const s = R.int(a0 + mr, a1 - mr - 1);
    if (vert) { wallLine(true, s, y0, y1); split(x0, y0, s, y1, depth + 1); split(s + 1, y0, x1, y1, depth + 1); }
    else { wallLine(false, s, x0, x1); split(x0, y0, x1, s, depth + 1); split(x0, s + 1, x1, y1, depth + 1); }
  }
  split(1, 1, W - 1, H - 1, 0);

  for (const r of rooms) {
    if (r.kind) continue;
    if (themeId === 'lager' && r.area >= 70) r.kind = 'halle';
    else if (r.area <= 20 && R.chance(0.45)) r.kind = th.kinds.includes('bad') ? 'bad' : th.kinds.includes('wc') ? 'wc' : 'lager';
    else {
      r.kind = R.pick(th.kinds);
      if (r.kind === 'halle' && r.area < 40) r.kind = 'lager';
    }
  }

  /* ---------- 2. Türen ---------- */
  const edgeMap = new Map();
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (grid[idx(x, y)] !== C_WALL) continue;
    let a = -1, b = -1, o = '';
    if (grid[idx(x - 1, y)] === C_FLOOR && grid[idx(x + 1, y)] === C_FLOOR) { a = room[idx(x - 1, y)]; b = room[idx(x + 1, y)]; o = 'v'; }
    else if (grid[idx(x, y - 1)] === C_FLOOR && grid[idx(x, y + 1)] === C_FLOOR) { a = room[idx(x, y - 1)]; b = room[idx(x, y + 1)]; o = 'h'; }
    if (a < 0 || b < 0 || a === b) continue;
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 4096 + hi;
    let e = edgeMap.get(key);
    if (!e) edgeMap.set(key, e = { a: lo, b: hi, cands: [] });
    e.cands.push({ x, y, o });
  }
  const isFlur = id => rooms[id].kind === 'flur';
  const edges = R.shuffle([...edgeMap.values()]);
  // Räume hängen bevorzugt am Flur – wie in echten Gebäuden
  edges.sort((p, q) => (isFlur(q.a) || isFlur(q.b) ? 1 : 0) - (isFlur(p.a) || isFlur(p.b) ? 1 : 0));
  const uf = rooms.map((_, i) => i);
  const find = i => { while (uf[i] !== i) { uf[i] = uf[uf[i]]; i = uf[i]; } return i; };
  const adj = rooms.map(() => []);
  const doors = [];
  let edgeCount = 0;
  function placeDoor(e) {
    const c = e.cands.slice().sort((p, q) => p.o === 'v' ? p.y - q.y : p.x - q.x);
    let picks;
    if (isFlur(e.a) && isFlur(e.b)) picks = c;              // Flur trifft Flur: offen
    else {
      const inner = c.length > 2 ? c.slice(1, -1) : c;
      const k = R.int(0, inner.length - 1);
      picks = [inner[k]];
      if (R.chance(th.wide) && inner.length > 2) picks.push(inner[k + 1 < inner.length ? k + 1 : k - 1]);
    }
    const edge = edgeCount++, single = picks.length === 1 && !(isFlur(e.a) && isFlur(e.b));
    for (const d of picks) {
      grid[idx(d.x, d.y)] = C_FLOOR; room[idx(d.x, d.y)] = -2;
      doors.push({ x: d.x, y: d.y, o: d.o, a: e.a, b: e.b, edge, single, kind: 'none', color: null });
    }
    adj[e.a].push(e.b); adj[e.b].push(e.a);
  }
  const extra = [];
  for (const e of edges) {
    const ra = find(e.a), rb = find(e.b);
    if (ra !== rb) { uf[ra] = rb; placeDoor(e); }
    else extra.push(e);
  }
  for (const e of extra) {
    const p = (isFlur(e.a) || isFlur(e.b)) ? th.loops + 0.25 : th.loops;
    if (R.chance(p)) placeDoor(e);
  }

  /* ---------- 3. Start, Ausgang, Schlüsselkarte ---------- */
  function roomBfs(from) {
    const d = new Array(rooms.length).fill(-1); d[from] = 0;
    const q = [from];
    for (let i = 0; i < q.length; i++) for (const n of adj[q[i]]) if (d[n] < 0) { d[n] = d[q[i]] + 1; q.push(n); }
    return d;
  }
  const argmax = (list, f) => { let best = list[0], bv = -Infinity; for (const r of list) { const v = f(r); if (v > bv) { bv = v; best = r; } } return best; };
  let normal = rooms.filter(r => r.kind !== 'flur');
  if (normal.length < 3) normal = rooms.slice();
  const touchN = r => r.y0 === 1, touchW = r => r.x0 === 1, touchS = r => r.y1 === H - 1, touchE = r => r.x1 === W - 1;
  const d0 = roomBfs(R.pick(normal).id);
  let exitCands = normal.filter(r => touchN(r) || touchW(r));
  if (!exitCands.length) exitCands = rooms.filter(r => touchN(r) || touchW(r) || touchS(r) || touchE(r));
  const exitRoom = argmax(exitCands, r => d0[r.id] + R.next());
  const dE = roomBfs(exitRoom.id);
  const startRoom = argmax(normal.filter(r => r !== exitRoom), r => dE[r.id] * 4 + Math.min(r.area, 40) / 10 + R.next());
  const dS = roomBfs(startRoom.id);
  let keyCands = normal.filter(r => r !== exitRoom && r !== startRoom);
  if (!keyCands.length) keyCands = rooms.filter(r => r !== exitRoom && r !== startRoom);
  const keyRoom = argmax(keyCands, r => Math.min(dS[r.id], dE[r.id]) * 10 + dS[r.id] + dE[r.id] + R.next() * 3);

  /* ---------- 3b. Türarten: offen, normal, klemmend (eintreten), verschlossen (Schlüssel) ---------- */
  for (const d of doors) {
    if (!d.single) continue;
    const r = R.next();
    d.kind = r < 0.42 ? 'none' : r < 0.88 ? 'normal' : 'jammed';
  }
  // Ausgangstür in der Außenwand (bevorzugt Nord/West – diese Wände zeigen zur Kamera)
  const exitOpts = [];
  if (touchN(exitRoom)) for (let x = exitRoom.x0 + 1; x < exitRoom.x1 - 1; x++) exitOpts.push({ x, y: 0, ix: x, iy: 1, side: 'n' });
  if (touchW(exitRoom)) for (let y = exitRoom.y0 + 1; y < exitRoom.y1 - 1; y++) exitOpts.push({ x: 0, y, ix: 1, iy: y, side: 'w' });
  if (!exitOpts.length) {
    if (touchS(exitRoom)) for (let x = exitRoom.x0 + 1; x < exitRoom.x1 - 1; x++) exitOpts.push({ x, y: H - 1, ix: x, iy: H - 2, side: 's' });
    if (touchE(exitRoom)) for (let y = exitRoom.y0 + 1; y < exitRoom.y1 - 1; y++) exitOpts.push({ x: W - 1, y, ix: W - 2, iy: y, side: 'e' });
  }
  const exit = R.pick(exitOpts);
  grid[idx(exit.x, exit.y)] = C_EXIT;
  for (let i = 0; i < N; i++) block[i] = grid[i] === C_FLOOR ? B_FREE : B_TALL;

  const reserved = new Uint8Array(N);
  const reserve = (x, y, r = 1) => { for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < W && yy < H) reserved[idx(xx, yy)] = 1; };
  for (const d of doors) { reserved[idx(d.x, d.y)] = 1; if (d.o === 'v') { reserved[idx(d.x - 1, d.y)] = 1; reserved[idx(d.x + 1, d.y)] = 1; } else { reserved[idx(d.x, d.y - 1)] = 1; reserved[idx(d.x, d.y + 1)] = 1; } }
  reserve(exit.ix, exit.iy, 1);
  const start = { x: Math.floor(startRoom.cx), y: Math.floor(startRoom.cy) };
  reserve(start.x, start.y, 1);
  const key = { x: R.int(keyRoom.x0 + 1, keyRoom.x1 - 2), y: R.int(keyRoom.y0 + 1, keyRoom.y1 - 2) };
  reserve(key.x, key.y, 0);

  /* ---------- 4. Möbel (ohne den Weg zu versperren) ---------- */
  let freeCount = 0;
  for (let i = 0; i < N; i++) if (grid[i] === C_FLOOR) freeCount++;
  const visit = new Int32Array(N), stack = new Int32Array(N);
  let stamp = 0;
  const startIdx = idx(start.x, start.y);
  function connected() {
    stamp++;
    let sp = 0, cnt = 0;
    stack[sp++] = startIdx; visit[startIdx] = stamp;
    while (sp) {
      const i = stack[--sp]; cnt++;
      const nb = [i - 1, i + 1, i - W, i + W];
      for (let k = 0; k < 4; k++) {
        const j = nb[k];
        if (visit[j] !== stamp && block[j] === B_FREE && grid[j] === C_FLOOR) { visit[j] = stamp; stack[sp++] = j; }
      }
    }
    return cnt === freeCount;
  }
  const props = [];
  function fits(rm, x, y, fw, fh) {
    if (x < rm.x0 || y < rm.y0 || x + fw > rm.x1 || y + fh > rm.y1) return false;
    for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) {
      const i = idx(xx, yy);
      if (grid[i] !== C_FLOOR || room[i] !== rm.id || block[i] !== B_FREE || reserved[i]) return false;
    }
    return true;
  }
  function tryProp(rm, type, mode) {
    const def = PROP_DEFS[type];
    for (let attempt = 0; attempt < 24; attempt++) {
      let rot, x, y, fw, fh;
      if (mode === 'wall') {
        const side = R.int(0, 3);             // 0 Nord, 1 Süd, 2 West, 3 Ost
        rot = [0, Math.PI, Math.PI / 2, -Math.PI / 2][side];
        const alongX = side < 2;
        fw = alongX ? def.w : def.h; fh = alongX ? def.h : def.w;
        if (rm.x1 - fw < rm.x0 || rm.y1 - fh < rm.y0) continue;
        if (side === 0) { y = rm.y0; x = R.int(rm.x0, rm.x1 - fw); }
        else if (side === 1) { y = rm.y1 - fh; x = R.int(rm.x0, rm.x1 - fw); }
        else if (side === 2) { x = rm.x0; y = R.int(rm.y0, rm.y1 - fh); }
        else { x = rm.x1 - fw; y = R.int(rm.y0, rm.y1 - fh); }
      } else {
        const r = R.int(0, 3);
        rot = r * Math.PI / 2;
        const swap = r % 2 === 1;
        fw = swap ? def.h : def.w; fh = swap ? def.w : def.h;
        if (mode === 'center') {
          x = Math.round(rm.cx - fw / 2 + R.float(-1, 1)); y = Math.round(rm.cy - fh / 2 + R.float(-1, 1));
        } else {
          if (rm.x1 - fw - 1 < rm.x0 + 1 || rm.y1 - fh - 1 < rm.y0 + 1) continue;
          x = R.int(rm.x0 + 1, rm.x1 - fw - 1); y = R.int(rm.y0 + 1, rm.y1 - fh - 1);
        }
      }
      if (!fits(rm, x, y, fw, fh)) continue;
      if (def.walkable) {
        // blockiert nichts – nur die Zelle für andere Möbel und Beute freihalten
        for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) reserved[idx(xx, yy)] = 1;
        props.push({ type, x, y, w: fw, h: fh, rot, tall: false, cx: x + fw / 2, cy: y + fh / 2, v: R.next(), room: rm.id });
        return true;
      }
      const b = def.tall ? B_TALL : B_LOW;
      for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) block[idx(xx, yy)] = b;
      freeCount -= fw * fh;
      if (!connected()) {
        for (let yy = y; yy < y + fh; yy++) for (let xx = x; xx < x + fw; xx++) block[idx(xx, yy)] = B_FREE;
        freeCount += fw * fh;
        continue;
      }
      props.push({ type, x, y, w: fw, h: fh, rot, tall: def.tall, cx: x + fw / 2, cy: y + fh / 2, v: R.next(), room: rm.id });
      return true;
    }
    return false;
  }
  for (const rm of rooms) {
    const K = ROOM_KINDS[rm.kind];
    const n = Math.round(rm.area * K.density * R.float(0.8, 1.3));
    for (let i = 0; i < n; i++) {
      const [type, , mode] = R.weighted(K.props);
      tryProp(rm, type, mode);
    }
  }

  /* ---------- 5. Lampen ---------- */
  const lamps = [];
  function lampAt(rm, flicker) {
    // an der Nord- oder Westwand – die sieht man aus der Kamera
    const opts = [];
    for (let x = rm.x0; x < rm.x1; x++) if (grid[idx(x, rm.y0 - 1)] === C_WALL) opts.push({ x: x + 0.5, y: rm.y0, side: 'n' });
    for (let y = rm.y0; y < rm.y1; y++) if (grid[idx(rm.x0 - 1, y)] === C_WALL) opts.push({ x: rm.x0, y: y + 0.5, side: 'w' });
    if (!opts.length) return;
    const nOpts = opts.filter(o => o.side === 'n' && Math.abs(o.x - rm.cx) < 1.6);
    const o = nOpts.length ? R.pick(nOpts) : R.pick(opts);
    lamps.push({ ...o, flicker, color: th.lampColor, room: rm.id });
  }
  for (const rm of rooms) {
    const special = rm === startRoom || rm === exitRoom || rm === keyRoom;
    if (rm.kind === 'flur') {
      const vertical = rm.y1 - rm.y0 > rm.x1 - rm.x0;
      const len = vertical ? rm.y1 - rm.y0 : rm.x1 - rm.x0;
      for (let a = R.int(2, 4); a < len - 1; a += R.int(5, 8)) {
        if (!R.chance(th.lamp + 0.25)) continue;
        if (vertical) { const y = rm.y0 + a; if (grid[idx(rm.x0 - 1, y)] === C_WALL) lamps.push({ x: rm.x0, y: y + 0.5, side: 'w', flicker: R.chance(0.2), color: th.lampColor, room: rm.id }); }
        else { const x = rm.x0 + a; if (grid[idx(x, rm.y0 - 1)] === C_WALL) lamps.push({ x: x + 0.5, y: rm.y0, side: 'n', flicker: R.chance(0.2), color: th.lampColor, room: rm.id }); }
      }
      rm.lit = true;
    } else if (special || R.chance(th.lamp)) {
      lampAt(rm, !special && R.chance(0.22));
      rm.lit = true;
      if (rm.area > 70) lampAt(rm, R.chance(0.3));
    }
  }

  /* ---------- 6. Zellen-Abstände vom Start ---------- */
  const distS = new Int16Array(N).fill(-1);
  {
    const q = new Int32Array(N); let h = 0, t = 0;
    q[t++] = startIdx; distS[startIdx] = 0;
    while (h < t) {
      const i = q[h++];
      for (const j of [i - 1, i + 1, i - W, i + W]) if (distS[j] < 0 && block[j] === B_FREE && grid[j] === C_FLOOR) { distS[j] = distS[i] + 1; q[t++] = j; }
    }
  }
  const used = new Uint8Array(N);
  for (const pr of props) if (PROP_DEFS[pr.type].walkable) used[idx(pr.x, pr.y)] = 1;   // keine Beute in Pflanzen
  const freeCell = (i) => grid[i] === C_FLOOR && block[i] === B_FREE && !used[i] && distS[i] >= 0;
  function randomCellIn(rm, tries = 30) {
    for (let k = 0; k < tries; k++) {
      const x = R.int(rm.x0, rm.x1 - 1), y = R.int(rm.y0, rm.y1 - 1), i = idx(x, y);
      if (freeCell(i) && !(x === key.x && y === key.y)) return { x, y, i };
    }
    return null;
  }

  /* ---------- 6b. Verschlossene Türen (Schlüssel) – Feld für Feld geprüft ----------
     Der Schlüssel liegt immer in einem Bereich, der ohne diese Tür erreichbar ist. Andere
     verschlossene Türen gelten nur als passierbar, wenn ihr Schlüssel selbst erreichbar ist. */
  const lockKeys = [], treasure = [];
  {
    const doorCell = new Map(doors.map(d => [idx(d.x, d.y), d]));
    const reach = new Uint8Array(N), q = new Int32Array(N);
    // erreichbare Felder, wenn 'blocked' zu bleibt; Schlüssel, die man erreicht, öffnen ihre Türen (bis nichts mehr dazukommt)
    const reachWith = blocked => {
      const have = new Set();
      for (let round = 0; round < 6; round++) {
        reach.fill(0); let h = 0, t = 0; reach[startIdx] = 1; q[t++] = startIdx;
        while (h < t) {
          const i = q[h++];
          for (const j of [i - 1, i + 1, i - W, i + W]) {
            if (reach[j] || grid[j] !== C_FLOOR || block[j] !== B_FREE) continue;
            const d = doorCell.get(j);
            if (d && (d === blocked || (d.kind === 'locked' && !have.has(d.color)))) continue;
            reach[j] = 1; q[t++] = j;
          }
        }
        let added = false;
        for (const k of lockKeys) if (!have.has(k.color) && reach[k.cell]) { have.add(k.color); added = true; }
        if (!added) break;
      }
      return reach;
    };
    const nLocks = levelNo === 1 ? (R.chance(0.5) ? 1 : 0) : levelNo < 4 ? 1 : 2;
    const colors = ['rot', 'blau'];
    for (let c = 0; c < nLocks; c++) {
      const cands = R.shuffle(doors.filter(d => d.single && d.kind !== 'locked' && d.a !== startRoom.id && d.b !== startRoom.id));
      for (const d of cands.slice(0, 30)) {
        const r = reachWith(d);
        let cuts = false;
        for (let i = 0; i < N && !cuts; i++) if (grid[i] === C_FLOOR && block[i] === B_FREE && !r[i]) cuts = true;
        if (!cuts && R.chance(0.7)) continue;                           // lohnt sich: dahinter liegt etwas
        // Schlüsselplatz: erreichbar, nicht im Startraum, eher weit weg
        let best = -1, bv = -1;
        for (let i = 0; i < N; i++) {
          if (!r[i] || room[i] < 0 || room[i] === startRoom.id || reserved[i] || doorCell.has(i)) continue;
          const v = distS[i] + R.next() * 6;
          if (v > bv) { bv = v; best = i; }
        }
        if (best < 0) continue;
        d.kind = 'locked'; d.color = colors[c];
        lockKeys.push({ color: colors[c], cell: best });
        break;
      }
    }

    /* ---------- 6c. Optionale Schatzräume ----------
       Sackgassen-Räume mit genau einer Tür: verbarrikadiert (eintreten) oder mit gelbem Schlüssel
       verschlossen. Drinnen gute Waffe und Vorräte – Erkunden lohnt sich, nötig ist es nie. */
    const doorsOf = id => doors.filter(d => d.a === id || d.b === id);
    const keyCellRoom = new Set(lockKeys.map(k => room[k.cell]));
    const tCands = R.shuffle(rooms.filter(r => r !== startRoom && r !== exitRoom && r !== keyRoom && r.kind !== 'flur' &&
      r.area >= 10 && !keyCellRoom.has(r.id) && doorsOf(r.id).length === 1 && doorsOf(r.id)[0].single && doorsOf(r.id)[0].kind !== 'locked'));
    const nTreasure = Math.min(tCands.length, levelNo === 1 ? (R.chance(0.5) ? 1 : 0) : levelNo < 5 ? 1 : R.int(1, 2));
    let yellowUsed = false;
    for (const rm of tCands.slice(0, nTreasure)) {
      const d = doorsOf(rm.id)[0];
      let lockIt = levelNo >= 3 && !yellowUsed && R.chance(0.55);
      if (lockIt) {
        const r = reachWith(d);
        let best = -1, bv = -1;
        for (let i = 0; i < N; i++) {
          if (!r[i] || room[i] < 0 || room[i] === startRoom.id || room[i] === rm.id || reserved[i] || doorCell.has(i)) continue;
          const v = distS[i] * 0.6 + R.next() * 10;
          if (v > bv) { bv = v; best = i; }
        }
        if (best < 0) lockIt = false;
        else { d.kind = 'locked'; d.color = 'gelb'; lockKeys.push({ color: 'gelb', cell: best }); yellowUsed = true; }
      }
      if (!lockIt) d.kind = 'jammed';
      treasure.push(rm);
    }
  }

  /* ---------- 7. Beute ---------- */
  const zCount = levelZombieCount(levelNo);
  const loot = [];
  // Wer hat die Schlüsselkarte? liegt herum · trägt ein Boss · fällt aus einer Horde (vorletzter Zombie)
  const keyFar = Math.hypot(key.x - start.x, key.y - start.y) >= 10;
  const keyMode = levelNo === 1 || !keyFar ? 'item' : R.weighted(levelNo === 2 ? [['item', 45], ['horde', 55]] : [['item', 34], ['horde', 33], ['boss', 33]])[0];
  loot.push({ type: 'key', x: key.x + 0.5, y: key.y + 0.5, n: 1, holder: keyMode === 'item' ? null : keyMode });
  used[idx(key.x, key.y)] = 1;
  const horde = keyMode === 'horde' ? { room: keyRoom.id, n: Math.min(4 + levelNo, 12), x: key.x + 0.5, y: key.y + 0.5 } : null;
  // Türschlüssel: liegen herum oder ein Zombie trägt sie (fällt beim Tod)
  for (const lk of lockKeys) {
    const carried = levelNo >= 2 && R.chance(0.35) && Math.hypot(lk.cell % W - start.x, Math.floor(lk.cell / W) - start.y) >= 8;
    loot.push({ type: 'dkey', color: lk.color, x: lk.cell % W + 0.5, y: Math.floor(lk.cell / W) + 0.5, n: 1, holder: carried ? 'carrier' : null });
    used[lk.cell] = 1;
  }
  // Schatzräume füllen: bessere Waffe, ihre Munition, Verband, etwas Extra
  for (const rm of treasure) {
    const c = randomCellIn(rm, 60);
    if (c) {
      const id = pickWeaponDrop(R, levelNo + 2, null), w = WEAPONS[id];
      loot.push({ type: 'weapon', weapon: id, x: c.x + 0.5, y: c.y + 0.5, n: w.mag, treasure: true }); used[c.i] = 1;
      for (let k = 0; k < 2; k++) {
        const c2 = randomCellIn(rm, 40);
        if (c2) { const pk = AMMO[w.ammo].pick; loot.push({ type: 'ammo', ammo: w.ammo, x: c2.x + 0.5, y: c2.y + 0.5, n: pk[1] }); used[c2.i] = 1; }
      }
    }
    for (const type of ['bandage', R.chance(0.5) ? 'bandage' : 'ammo']) {
      const c3 = randomCellIn(rm, 40);
      if (!c3) continue;
      if (type === 'ammo') { const k = R.pick(['p', 's', 'r']); loot.push({ type: 'ammo', ammo: k, x: c3.x + 0.5, y: c3.y + 0.5, n: AMMO[k].pick[1] }); }
      else loot.push({ type: 'bandage', x: c3.x + 0.5, y: c3.y + 0.5, n: 1 });
      used[c3.i] = 1;
    }
  }
  const lootRooms = rooms.filter(r => r !== startRoom).map(r => [r, r.area * ROOM_KINDS[r.kind].loot]);
  // Munition: Menge in "Pistolenschuss-Äquivalenten", verteilt auf die drei Sorten
  const ammoTotal = Math.round(zCount * 2.7 + 14);
  const ammoMix = levelNo === 1 ? [['p', 70], ['s', 30]] : [['p', 50], ['s', 25], ['r', 25]];
  const AMMO_WORTH = { p: 1, s: 2.2, r: 1.6 };       // ein Schrot-/Gewehrschuss zählt mehr
  let ammoLeft = ammoTotal;
  while (ammoLeft > 0) {
    const [rm] = R.weighted(lootRooms);
    const c = randomCellIn(rm);
    if (!c) { ammoLeft -= 4; continue; }
    const kind = R.weighted(ammoMix)[0], pk = AMMO[kind].pick;
    const n = R.int(pk[0], pk[1]);
    loot.push({ type: 'ammo', ammo: kind, x: c.x + 0.5, y: c.y + 0.5, n });
    used[c.i] = 1; ammoLeft -= n * AMMO_WORTH[kind];
  }
  // Waffen: weiter weg vom Start, mit passender Munition daneben
  const nWeapons = 1 + (levelNo >= 3 ? 1 : 0) + (levelNo >= 7 ? 1 : 0);
  const farRooms = lootRooms.filter(([r]) => distS[idx(Math.floor(r.cx), Math.floor(r.cy))] >= 8 || r.kind !== 'flur');
  let lastW = null;
  for (let k = 0; k < nWeapons; k++) {
    const [rm] = R.weighted(farRooms.length ? farRooms : lootRooms);
    const c = randomCellIn(rm);
    if (!c) continue;
    const id = pickWeaponDrop(R, levelNo, lastW); lastW = id;
    const w = WEAPONS[id];
    loot.push({ type: 'weapon', weapon: id, x: c.x + 0.5, y: c.y + 0.5, n: w.mag });
    used[c.i] = 1;
    const c2 = randomCellIn(rm);
    if (c2) { const pk = AMMO[w.ammo].pick; loot.push({ type: 'ammo', ammo: w.ammo, x: c2.x + 0.5, y: c2.y + 0.5, n: R.int(pk[0], pk[1]) }); used[c2.i] = 1; }
  }
  if (R.chance(0.6)) {
    const [rm] = R.weighted(lootRooms);
    const c = randomCellIn(rm);
    if (c) { loot.push({ type: 'knife', x: c.x + 0.5, y: c.y + 0.5, n: 1 }); used[c.i] = 1; }
  }
  const bandages = R.int(1, 2) + (levelNo >= 3 ? 1 : 0) + (levelNo >= 6 ? 1 : 0);
  for (let k = 0; k < bandages; k++) {
    const [rm] = R.weighted(lootRooms);
    const c = randomCellIn(rm);
    if (c) { loot.push({ type: 'bandage', x: c.x + 0.5, y: c.y + 0.5, n: 1 }); used[c.i] = 1; }
  }

  /* ---------- 8. Zombies ---------- */
  let maxD = 0;
  for (let i = 0; i < N; i++) if (distS[i] > maxD) maxD = distS[i];
  const minD = Math.min(11, Math.floor(maxD * 0.35));
  const spawnCells = [];
  for (let i = 0; i < N; i++) if (freeCell(i) && distS[i] >= minD && room[i] !== startRoom.id && Math.hypot(i % W - start.x, Math.floor(i / W) - start.y) >= 7) spawnCells.push(i);
  const zombies = [];
  const runnerP = levelNo >= 2 ? Math.min(0.06 + 0.03 * levelNo, 0.3) : 0;
  const bruteP = levelNo >= 4 ? Math.min(0.03 + 0.012 * levelNo, 0.12) : 0;
  const zType = () => { const r = R.next(); return r < bruteP ? 'brute' : r < bruteP + runnerP ? 'runner' : 'walker'; };
  function spawnAround(i0, n) {
    const x0 = i0 % W, y0 = Math.floor(i0 / W);
    for (let k = 0, placed = 0; k < n * 6 && placed < n; k++) {
      const x = x0 + R.int(-1, 1), y = y0 + R.int(-1, 1), i = idx(x, y);
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || !freeCell(i) || distS[i] < minD || Math.hypot(x - start.x, y - start.y) < 7) continue;
      zombies.push({ type: zType(), x: x + 0.5 + R.float(-0.2, 0.2), y: y + 0.5 + R.float(-0.2, 0.2), lying: R.chance(0.17) });
      used[i] = 1; placed++;
    }
  }
  // zwei Wächter bei der Schlüsselkarte
  if (keyMode === 'item') spawnAround(idx(key.x, key.y), Math.min(2, Math.floor(levelNo / 2) + 1));
  else if (keyMode === 'boss') zombies.push({ type: 'boss', x: key.x + 0.5, y: key.y + 0.5, lying: false, carry: 0 });
  loot.forEach((l, li) => { if (l.holder === 'carrier') zombies.push({ type: levelNo >= 4 && R.chance(0.4) ? 'brute' : 'walker', x: l.x, y: l.y, lying: false, carry: li }); });
  // in Schatzräumen lauert meist jemand
  for (const rm of treasure) { const c = randomCellIn(rm, 40); if (c && R.chance(0.7) && Math.hypot(c.x - start.x, c.y - start.y) >= 8) zombies.push({ type: zType(), x: c.x + 0.5, y: c.y + 0.5, lying: R.chance(0.3) }); }
  let guard = 0;
  while (zombies.length < zCount && spawnCells.length && guard++ < 400) {
    const i = R.pick(spawnCells);
    spawnAround(i, Math.min(zCount - zombies.length, R.int(1, 3)));
  }

  /* ---------- 9. Deko (ohne Kollision) ---------- */
  const decor = [];
  for (const rm of rooms) {
    const n = Math.round(rm.area * 0.05 * R.float(0.5, 1.5));
    for (let k = 0; k < n; k++) {
      const x = R.float(rm.x0 + 0.2, rm.x1 - 0.2), y = R.float(rm.y0 + 0.2, rm.y1 - 0.2);
      if (block[idx(Math.floor(x), Math.floor(y))] !== B_FREE) continue;
      const r = R.next();
      const type = r < 0.35 ? 'blood' : r < 0.6 ? (rm.kind === 'buero' || rm.kind === 'besprechung' ? 'paper' : 'trash') : r < 0.8 ? 'trash' : 'stain';
      decor.push({ type, x, y, rot: R.float(0, TAU), s: R.float(0.5, 1.3) });
    }
  }

  /* ---------- 10. Hitboxen der Möbel ---------- */
  // Welt: x wie Raster-x, y wie Raster-y. Drehung wie in der Grafik: (lx, lz) -> (lx·cos + lz·sin, -lx·sin + lz·cos)
  const rects = [], cellRects = new Map();
  for (const pr of props) {
    const c = Math.cos(pr.rot), sn = Math.sin(pr.rot);
    for (const [ax, az, bx, bz] of PROP_DEFS[pr.type].col) {
      const pts = [[ax, az], [bx, az], [bx, bz], [ax, bz]].map(([lx, lz]) => [pr.cx + lx * c + lz * sn, pr.cy - lx * sn + lz * c]);
      const r = { x0: Math.min(...pts.map(q => q[0])), y0: Math.min(...pts.map(q => q[1])), x1: Math.max(...pts.map(q => q[0])), y1: Math.max(...pts.map(q => q[1])), tall: pr.tall };
      const ri = rects.push(r) - 1;
      for (let y = Math.floor(r.y0); y <= Math.floor(r.y1 - 1e-6); y++) for (let x = Math.floor(r.x0); x <= Math.floor(r.x1 - 1e-6); x++) {
        const i = idx(x, y);
        if (!cellRects.has(i)) cellRects.set(i, []);
        cellRects.get(i).push(ri);
      }
    }
  }

  return {
    rects, cellRects,
    seed, levelNo, themeId, theme: th, W, H, grid, block, room, rooms, doors, props, lamps, loot, zombies, decor,
    start, exit, key, startRoom: startRoom.id, exitRoom: exitRoom.id, keyRoom: keyRoom.id, zCount,
    keyMode, horde, treasure: treasure.map(r => r.id)
  };
}

if (typeof module !== 'undefined') module.exports = { generateLevel, C_FLOOR, C_WALL, C_EXIT, B_FREE, B_LOW, B_TALL };
