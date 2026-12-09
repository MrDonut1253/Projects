/* =========================================================
   Oberfläche: HUD, Minikarte, Meldungen, Menüs
   ========================================================= */
const $ = id => document.getElementById(id);
const TOUCH_DEVICE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
const UI = { last: {}, bannerT: 0, texts: [], hurt: 0 };

function uiSet(id, key, val, fn) {
  if (UI.last[key] === val) return;
  UI.last[key] = val;
  fn($(id), val);
}
function uiHud(dt) {
  const p = G.p, L = G.L;
  if (!p) return;
  uiSet('lvl', 'lvl', `Level ${G.levelNo} · ${L.theme.name}`, (e, v) => e.textContent = v);
  uiSet('obj', 'obj', uiObjective(), (e, v) => { e.textContent = v; e.classList.toggle('urgent', p.hasKey); });
  const hp = Math.max(0, Math.round(p.hp));
  uiSet('hpfill', 'hp', hp, (e, v) => { e.style.width = v + '%'; e.style.background = v > 50 ? '#4fc65a' : v > 25 ? '#e0a030' : '#e04040'; });
  uiSet('hptxt', 'hpt', hp, (e, v) => e.textContent = v);
  const W = curW(), slot = curSlot(), res = p.ammo[W.ammo];
  uiSet('ammo', 'ammo', `${slot.mag}/${res}`, (e, v) => e.innerHTML = `<b>${slot.mag}</b><small>/${res}</small>`);
  uiSet('wName', 'wname', W.name, (e, v) => e.textContent = v);
  uiSet('bReload', 'rl', p.reloadT > 0 ? 1 : 0, (e, v) => e.classList.toggle('busy', !!v));
  uiSet('bReload', 'rlw', slot.mag === 0 && p.reloadT <= 0 ? 1 : 0, (e, v) => e.classList.toggle('warn', !!v));
  // zweite Waffe zum Wechseln
  const other = p.slots[1 - p.cur];
  uiSet('bSwap', 'swap', other ? WEAPONS[other.id].name : '', (e, v) => { e.classList.toggle('hidden', !v); e.querySelector('span').textContent = v; });
  // Kontextknopf: Waffe aufheben oder Tür benutzen (das Nähere gewinnt, wie in der Simulation)
  const nw = p.nearWeapon && !p.nearWeapon.taken ? p.nearWeapon : null, nd = p.nearDoor;
  const dw = nw ? Math.hypot(nw.x - p.x, nw.y - p.y) : 9, dd = nd ? Math.hypot(nd.cx - p.x, nd.cy - p.y) : 9;
  const useW = nw && dw <= dd;
  const ctx = useW ? 'w' + nw.weapon + nw.id : nd ? 'd' + nd.id + doorActionLabel(nd) : '';
  uiSet('bPick', 'pick', ctx, (e, v) => {
    e.classList.toggle('hidden', !v);
    e.classList.remove('door', 'lockedNo');
    if (!v) return;
    const kb = TOUCH_DEVICE ? '' : '[E] ';
    if (useW) {
      const w = WEAPONS[nw.weapon], dmg = w.pellets > 1 ? `${w.pellets}×${w.dmg}` : w.dmg;
      const swapOut = p.slots[WCLASS[w.cls].slot];
      e.innerHTML = `<b>${kb}Aufheben: ${w.name}</b><small>${WCLASS[w.cls].name} · Schaden ${dmg} · Magazin ${w.mag} · ${AMMO[w.ammo].short}` +
        (swapOut ? `<br>legt ${WEAPONS[swapOut.id].name} ab` : '') + '</small>';
    } else {
      const ic = nd.kind === 'locked' && !nd.open ? (G.keys[nd.color] ? '🗝' : '🔒') : nd.kind === 'jammed' && !nd.open ? '🦶' : '🚪';
      const sub = nd.kind === 'jammed' && !nd.open ? 'klemmt – laut, lockt Zombies an' : nd.kind === 'locked' && !nd.open && !G.keys[nd.color] ? 'Schlüssel irgendwo im Level' : '';
      e.innerHTML = `<b>${kb}${ic} ${doorActionLabel(nd)}</b>` + (sub ? `<small>${sub}</small>` : '');
      e.classList.add('door');
      if (nd.kind === 'locked' && !nd.open && !G.keys[nd.color]) e.classList.add('lockedNo');
    }
  });
  uiSet('bKnife', 'knife', p.knife ? 1 : 0, (e, v) => e.classList.toggle('hidden', !v));
  uiSet('bMelee', 'shoveCd', p.shoveCd > 0 ? 1 : 0, (e, v) => e.classList.toggle('cool', !!v));
  uiSet('bKnife', 'knifeCd', p.knifeCd > 0 ? 1 : 0, (e, v) => e.classList.toggle('cool', !!v));
  uiSet('bandN', 'band', p.bandages, (e, v) => e.textContent = v);
  uiSet('bHeal', 'bandOff', p.bandages > 0 ? 0 : 1, (e, v) => e.classList.toggle('off', !!v));
  uiSet('keyIc', 'key', p.hasKey ? 1 : 0, (e, v) => e.classList.toggle('on', !!v));
  uiSet('dkeys', 'dkeys', Object.keys(G.keys).sort().join(','), (e, v) => {
    e.innerHTML = v ? v.split(',').map(c => `<i style="background:${KEY_COL[c]}"></i>`).join('') : '';
  });
  // Schaden: roter Rand, bei wenig Leben pulsierend
  UI.hurt = Math.max(0, UI.hurt - dt * 2.2);
  const low = p.hp < 30 && !p.dead ? 0.25 + 0.15 * Math.sin(performance.now() / 180) : 0;
  const vig = Math.min(1, UI.hurt + low);
  POST.hurtV = vig;                                   // mit Nachbearbeitung: rote Vignette im Bild
  uiSet('vignette', 'vig', POST.on ? '0' : vig.toFixed(2), (e, v) => e.style.opacity = v);
  // Nachlade-Ring
  const rf = p.reloadT > 0 ? 1 - p.reloadT / curW().reload : 0;
  uiSet('reloadRing', 'ring', Math.round(rf * 40), (e, v) => e.style.setProperty('--p', (v / 40 * 100) + '%'));
  uiMinimap(dt);
  uiTexts(dt);
  if (UI.bannerT > 0) { UI.bannerT -= dt; if (UI.bannerT <= 0) $('banner').classList.remove('on'); }
}

function uiObjective() {
  const p = G.p, k = G.loot[0], h = G.horde;
  if (p.hasKey) return '🚪 Lauf zum Ausgang!';
  if (k && !k.hidden) return k.holder ? '🔑 Heb die Schlüsselkarte auf!' : '🔑 Finde die Schlüsselkarte';
  if (h && h.state === 'on') return `🧟 Horde: ${h.left} übrig – einer trägt die Karte`;
  if (G.bossSeen) return '☠ Der Wachmann trägt die Karte';
  return '🔑 Finde die Schlüsselkarte';
}
function uiBanner(text, kind = '', dur = 2.6) {
  const b = $('banner');
  b.innerHTML = text; b.className = 'on ' + kind; UI.bannerT = dur;
}
function uiFloat(x, y, h, text, color) {
  const el = document.createElement('div');
  el.className = 'ftext'; el.textContent = text; el.style.color = color;
  $('ftexts').appendChild(el);
  UI.texts.push({ el, x, y, h, t: 1.1 });
}
function uiTexts(dt) {
  for (let i = UI.texts.length - 1; i >= 0; i--) {
    const f = UI.texts[i];
    f.t -= dt; f.h += dt * 0.9;
    if (f.t <= 0) { f.el.remove(); UI.texts.splice(i, 1); continue; }
    const s = r3Project(f.x, f.y, f.h);
    f.el.style.transform = `translate(${s.x}px, ${s.y}px) translate(-50%, -50%)`;
    f.el.style.opacity = Math.min(1, f.t * 2.5);
  }
}
function uiClearTexts() { for (const f of UI.texts) f.el.remove(); UI.texts.length = 0; }

/* ---------- Minikarte im Bauplan-Stil ----------
   Wände als feine Linien, Böden als eine Fläche, runder Ausschnitt mit weichem Rand.
   Schnell: Das Erkundete wird einmalig in zwei Hintergrundbilder (Boden, Wände)
   gezeichnet und nur um neu entdeckte Zellen ergänzt. Pro Bild wird nur noch
   dieses fertige Bild gedreht/verschoben – dadurch läuft die Karte flüssig mit. */
const MAP_PX = 10;   // Pixel pro Meter in den Hintergrundbildern
function uiMapBuild(L) {
  const W = L.W, H = L.H, floor = i => L.grid[i] !== C_WALL;
  const cellEdges = new Map();                 // Bodenzelle -> Wandkanten [x1,y1,x2,y2]
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!floor(i)) continue;
    const e = [];
    if (y === 0 || !floor(i - W)) e.push([x, y, x + 1, y]);
    if (y === H - 1 || !floor(i + W)) e.push([x, y + 1, x + 1, y + 1]);
    if (x === 0 || !floor(i - 1)) e.push([x, y, x, y + 1]);
    if (x === W - 1 || !floor(i + 1)) e.push([x + 1, y, x + 1, y + 1]);
    if (e.length) cellEdges.set(i, e);
  }
  const mk = () => { const c = document.createElement('canvas'); c.width = W * MAP_PX; c.height = H * MAP_PX; return c; };
  const floorC = mk(), wallC = mk();
  const wx = wallC.getContext('2d');
  wx.lineCap = 'round'; wx.lineJoin = 'round'; wx.strokeStyle = '#c4dbf2'; wx.lineWidth = 2.2;
  // runde Maske für den weichen Rand und Hintergrund – einmal vorbereiten
  const cv = $('mini'), S = cv.width, R = S / 2;
  const fade = document.createElement('canvas'); fade.width = fade.height = S;
  { const f = fade.getContext('2d'), g = f.createRadialGradient(R, R, R * 0.72, R, R, R);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); f.fillStyle = g; f.fillRect(0, 0, S, S); }
  const bg = document.createElement('canvas'); bg.width = bg.height = S;
  { const b = bg.getContext('2d'), g = b.createRadialGradient(R, R, R * 0.2, R, R, R);
    g.addColorStop(0, 'rgba(10,16,26,0.78)'); g.addColorStop(1, 'rgba(10,16,26,0.35)');
    b.beginPath(); b.arc(R, R, R - 3, 0, TAU); b.fillStyle = g; b.fill(); }
  UI.map = { L, cellEdges, floorC, wallC, fx: floorC.getContext('2d'), wx, drawn: new Uint8Array(W * H), fade, bg, scanT: 0 };
}
// neu entdeckte Zellen in die Hintergrundbilder eintragen
function uiMapUpdate() {
  const M = UI.map, L = M.L, seen = G.seen, P = MAP_PX;
  M.fx.fillStyle = '#2c3f5c';
  M.wx.beginPath();
  let any = false;
  for (let i = 0; i < seen.length; i++) {
    if (!seen[i] || M.drawn[i] || L.grid[i] === C_WALL) continue;
    M.drawn[i] = 1; any = true;
    const x = i % L.W, y = (i / L.W) | 0;
    M.fx.fillRect(x * P, y * P, P, P);
    const e = M.cellEdges.get(i);
    if (e) for (const q of e) { M.wx.moveTo(q[0] * P, q[1] * P); M.wx.lineTo(q[2] * P, q[3] * P); }
  }
  if (any) M.wx.stroke();
}
function uiMinimap(dt) {
  const cv = $('mini'), x = cv.getContext('2d'), L = G.L, p = G.p;
  if (!L || !p) return;
  if (!UI.map || UI.map.L !== L) uiMapBuild(L);
  const M = UI.map;
  M.scanT -= dt;
  if (M.scanT <= 0) { M.scanT = 0.2; uiMapUpdate(); }
  const S = cv.width, R = S / 2, sc = S / 24;          // 24 m Ausschnitt
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, S, S);
  x.drawImage(M.bg, 0, 0);
  x.save();
  x.beginPath(); x.arc(R, R, R - 3, 0, TAU); x.clip();
  // Welt -> Karte (gleiche Drehung wie die Kamera)
  x.translate(R, R); x.rotate(R3.az); x.scale(sc, sc); x.translate(-p.x, -p.y);
  x.globalAlpha = 0.75; x.drawImage(M.floorC, 0, 0, L.W, L.H);
  x.globalAlpha = 0.95; x.drawImage(M.wallC, 0, 0, L.W, L.H);
  x.globalAlpha = 1;
  uiMapMarks(x, 16);
  // Spieler mit Sichtkegel
  x.translate(p.x, p.y); x.rotate(p.ang);
  x.fillStyle = 'rgba(255,240,200,0.22)'; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 8, -viewHalf(), viewHalf()); x.closePath(); x.fill();
  x.fillStyle = '#ffffff';
  x.beginPath(); x.moveTo(0.9, 0); x.lineTo(-0.6, 0.6); x.lineTo(-0.3, 0); x.lineTo(-0.6, -0.6); x.closePath(); x.fill();
  x.restore();
  // weicher Rand (vorbereitete Maske)
  x.globalCompositeOperation = 'destination-out';
  x.drawImage(M.fade, 0, 0);
  x.globalCompositeOperation = 'source-over';
}

// Türen, Ausgang, Fundstücke in Weltkoordinaten (Transform ist bereits gesetzt)
const DOOR_MAPCOL = { normal: '#9fb0c4', jammed: '#c98a45' };
function uiMapMarks(x, range, big = false) {
  const L = G.L, p = G.p, seenAt = (cx, cy) => G.seen[(cy | 0) * L.W + (cx | 0)];
  const near = (ax, ay) => big || (Math.abs(ax - p.x) < range && Math.abs(ay - p.y) < range);
  // Türen
  x.lineCap = 'butt';
  for (const d of G.doors) {
    if (d.broken || !near(d.cx, d.cy) || !seenAt(d.cx, d.cy)) continue;
    const col = d.kind === 'locked' ? KEY_COL[d.color] : DOOR_MAPCOL[d.kind];
    x.strokeStyle = col; x.globalAlpha = d.open ? 0.45 : 1; x.lineWidth = d.open ? 0.14 : 0.32;
    x.beginPath();
    if (d.open) {                                           // offen: Blatt aufgeschwenkt
      if (d.o === 'v') { x.moveTo(d.x + 0.5, d.y + 0.04); x.lineTo(d.x + 1.4, d.y + 0.04); }
      else { x.moveTo(d.x + 0.04, d.y + 0.5); x.lineTo(d.x + 0.04, d.y + 1.4); }
    } else if (d.o === 'v') { x.moveTo(d.x + 0.5, d.y); x.lineTo(d.x + 0.5, d.y + 1); }
    else { x.moveTo(d.x, d.y + 0.5); x.lineTo(d.x + 1, d.y + 0.5); }
    x.stroke();
    if (d.kind === 'locked' && !d.open) { x.fillStyle = col; x.beginPath(); x.arc(d.cx, d.cy, big ? 0.45 : 0.32, 0, TAU); x.fill(); }
  }
  x.globalAlpha = 1;
  // Ausgang
  const ex = L.exit, exSeen = G.seen[ex.iy * L.W + ex.ix];
  if (p.hasKey || exSeen) {
    const er = big ? 1.0 : 0.75;                            // Ausgang als Quadrat (nicht mit Schlüsseln verwechseln)
    x.fillStyle = p.hasKey ? '#36ef78' : '#8a3a3a'; x.fillRect(ex.x + 0.5 - er, ex.y + 0.5 - er, er * 2, er * 2);
    x.strokeStyle = '#fff'; x.lineWidth = 0.12; x.strokeRect(ex.x + 0.5 - er, ex.y + 0.5 - er, er * 2, er * 2);
  }
  // Fundstücke
  for (const l of G.loot) {
    if (l.taken || l.hidden || !l.seen || !near(l.x, l.y)) continue;
    x.fillStyle = l.type === 'dkey' ? KEY_COL[l.color] : { key: '#ffd21a', weapon: '#8fd0ff', knife: '#cfe8ff', ammo: '#e0a040', bandage: '#ff6a6a' }[l.type];
    const r = (l.type === 'key' || l.type === 'dkey' ? 0.75 : 0.35) * (big ? 1.25 : 1);
    x.beginPath(); x.arc(l.x, l.y, r, 0, TAU); x.fill();
    if (l.type === 'dkey') { x.strokeStyle = '#fff'; x.lineWidth = 0.12; x.stroke(); }
  }
}

/* ---------- Vollbild-Karte (Minikarte antippen) ---------- */
function uiBigMap(open) {
  const box = $('bigMap');
  if (!open) { box.classList.add('hidden'); if (M.mode === 'map') { M.mode = 'play'; } return; }
  if (M.mode !== 'play' || !G.L) return;
  M.mode = 'map'; inReleaseSticks();
  box.classList.remove('hidden');
  uiBigMapDraw();
}
function uiBigMapDraw() {
  const cv = $('bigMapC'), L = G.L, p = G.p;
  const dpr = Math.min(2, window.devicePixelRatio || 1), cw = innerWidth, ch = innerHeight;
  cv.width = cw * dpr; cv.height = ch * dpr; cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
  if (!UI.map || UI.map.L !== L) uiMapBuild(L);
  uiMapUpdate();
  const M2 = UI.map, x = cv.getContext('2d');
  // Ausschnitt: alle entdeckten Zellen (gedreht wie die Kamera) einpassen
  const ca = Math.cos(R3.az), sa = Math.sin(R3.az);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  const add = (wx, wy) => { const u = wx * ca - wy * sa, v = wx * sa + wy * ca; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); };
  for (let i = 0; i < G.seen.length; i += 1) if (G.seen[i] && L.grid[i] !== C_WALL) { const cx = i % L.W, cy = (i / L.W) | 0; add(cx, cy); add(cx + 1, cy + 1); }
  add(p.x - 6, p.y - 6); add(p.x + 6, p.y + 6);
  const pad = 60 * dpr, sc = Math.min((cv.width - pad * 2) / (x1 - x0), (cv.height - pad * 2) / (y1 - y0), 34 * dpr);
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = '#0b1420'; x.fillRect(0, 0, cv.width, cv.height);
  // Blaupausen-Raster
  x.strokeStyle = 'rgba(120,170,230,0.07)'; x.lineWidth = 1;
  const gs = 40 * dpr;
  x.beginPath(); for (let gx = 0; gx < cv.width; gx += gs) { x.moveTo(gx, 0); x.lineTo(gx, cv.height); } for (let gy = 0; gy < cv.height; gy += gs) { x.moveTo(0, gy); x.lineTo(cv.width, gy); } x.stroke();
  x.save();
  x.translate(cv.width / 2, cv.height / 2); x.scale(sc, sc); x.translate(-(x0 + x1) / 2, -(y0 + y1) / 2); x.rotate(R3.az);
  x.globalAlpha = 0.8; x.drawImage(M2.floorC, 0, 0, L.W, L.H);
  x.globalAlpha = 1; x.drawImage(M2.wallC, 0, 0, L.W, L.H);
  uiMapMarks(x, 0, true);
  x.translate(p.x, p.y); x.rotate(p.ang);
  x.fillStyle = 'rgba(255,240,200,0.18)'; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 6, -viewHalf(), viewHalf()); x.closePath(); x.fill();
  x.fillStyle = '#fff'; x.beginPath(); x.moveTo(1.1, 0); x.lineTo(-0.7, 0.75); x.lineTo(-0.35, 0); x.lineTo(-0.7, -0.75); x.closePath(); x.fill();
  x.restore();
  // Legende
  const items = [['#ffffff', 'Du'], [p.hasKey ? '#36ef78' : '#8a3a3a', 'Ausgang (Quadrat)'], ['#ffd21a', 'Schlüsselkarte'],
    ['#9fb0c4', 'Tür'], ['#c98a45', 'klemmt (eintreten)'], [KEY_COL.rot, 'rote Tür / Schlüssel'], [KEY_COL.blau, 'blaue Tür / Schlüssel'], [KEY_COL.gelb, 'gelbe Tür / Schlüssel'],
    ['#8fd0ff', 'Waffe'], ['#e0a040', 'Munition'], ['#ff6a6a', 'Verband']];
  const keys = Object.keys(G.keys);
  $('bigMapInfo').innerHTML = `<b>Level ${G.levelNo} · ${L.theme.name}</b><span>${uiObjective()}</span>` +
    (keys.length ? `<span>Schlüssel: ${keys.map(k => `<i style="background:${KEY_COL[k]}"></i>`).join('')}</span>` : '') +
    `<div class="leg">${items.map(([c, t]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div><small>Antippen zum Schließen</small>`;
}

function uiShow(id) {
  for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden');
  if (id) $(id).classList.remove('hidden');
  $('hud').classList.toggle('hidden', !!id && id !== 'pauseBox');
}
