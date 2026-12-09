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
  uiSet('obj', 'obj', p.hasKey ? '🚪 Lauf zum Ausgang!' : '🔑 Finde die Schlüsselkarte', (e, v) => { e.textContent = v; e.classList.toggle('urgent', p.hasKey); });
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
  // Waffe auf dem Boden: Aufheben-Knopf mit Vergleich
  const nw = p.nearWeapon;
  uiSet('bPick', 'pick', nw ? nw.weapon + nw.id : '', (e, v) => {
    e.classList.toggle('hidden', !v);
    if (!nw) return;
    const w = WEAPONS[nw.weapon], dmg = w.pellets > 1 ? `${w.pellets}×${w.dmg}` : w.dmg;
    const swapOut = p.slots[WCLASS[w.cls].slot];
    e.innerHTML = `<b>${TOUCH_DEVICE ? '' : '[E] '}Aufheben: ${w.name}</b><small>${WCLASS[w.cls].name} · Schaden ${dmg} · Magazin ${w.mag} · ${AMMO[w.ammo].short}` +
      (swapOut ? `<br>legt ${WEAPONS[swapOut.id].name} ab` : '') + '</small>';
  });
  uiSet('bKnife', 'knife', p.knife ? 1 : 0, (e, v) => e.classList.toggle('hidden', !v));
  uiSet('bMelee', 'shoveCd', p.shoveCd > 0 ? 1 : 0, (e, v) => e.classList.toggle('cool', !!v));
  uiSet('bKnife', 'knifeCd', p.knifeCd > 0 ? 1 : 0, (e, v) => e.classList.toggle('cool', !!v));
  uiSet('bandN', 'band', p.bandages, (e, v) => e.textContent = v);
  uiSet('bHeal', 'bandOff', p.bandages > 0 ? 0 : 1, (e, v) => e.classList.toggle('off', !!v));
  uiSet('keyIc', 'key', p.hasKey ? 1 : 0, (e, v) => e.classList.toggle('on', !!v));
  // Schaden: roter Rand, bei wenig Leben pulsierend
  UI.hurt = Math.max(0, UI.hurt - dt * 2.2);
  const low = p.hp < 30 && !p.dead ? 0.25 + 0.15 * Math.sin(performance.now() / 180) : 0;
  uiSet('vignette', 'vig', Math.min(1, UI.hurt + low).toFixed(2), (e, v) => e.style.opacity = v);
  // Nachlade-Ring
  const rf = p.reloadT > 0 ? 1 - p.reloadT / curW().reload : 0;
  uiSet('reloadRing', 'ring', Math.round(rf * 40), (e, v) => e.style.setProperty('--p', (v / 40 * 100) + '%'));
  UI.miniT = (UI.miniT || 0) - dt;
  if (UI.miniT <= 0) { UI.miniT = 0.12; uiMinimap(); }
  uiTexts(dt);
  if (UI.bannerT > 0) { UI.bannerT -= dt; if (UI.bannerT <= 0) $('banner').classList.remove('on'); }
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
   Wände als feine Linien (Kanten zwischen Boden und Wand), Böden als eine
   zusammenhängende Fläche, runder Ausschnitt mit weichem Rand. Nur Erkundetes. */
function uiMapBuild(L) {
  const W = L.W, edges = [];                 // [x1, y1, x2, y2, Bodenzelle]
  const floor = i => L.grid[i] !== C_WALL;
  for (let y = 0; y < L.H; y++) for (let x = 0; x < L.W; x++) {
    const i = y * W + x;
    if (!floor(i)) continue;
    if (y === 0 || !floor(i - W)) edges.push([x, y, x + 1, y, i]);
    if (y === L.H - 1 || !floor(i + W)) edges.push([x, y + 1, x + 1, y + 1, i]);
    if (x === 0 || !floor(i - 1)) edges.push([x, y, x, y + 1, i]);
    if (x === L.W - 1 || !floor(i + 1)) edges.push([x + 1, y, x + 1, y + 1, i]);
  }
  UI.map = { L, edges };
}
function uiMinimap() {
  const cv = $('mini'), x = cv.getContext('2d'), L = G.L, p = G.p;
  if (!L || !p) return;
  if (!UI.map || UI.map.L !== L) uiMapBuild(L);
  const S = cv.width, R = S / 2, sc = S / 24;          // 24 m Ausschnitt
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, S, S);
  x.save();
  x.beginPath(); x.arc(R, R, R - 3, 0, TAU); x.clip();
  const bg = x.createRadialGradient(R, R, R * 0.2, R, R, R);
  bg.addColorStop(0, 'rgba(10,16,26,0.78)'); bg.addColorStop(1, 'rgba(10,16,26,0.35)');
  x.fillStyle = bg; x.fillRect(0, 0, S, S);
  // Welt -> Karte (gleiche Drehung wie die Kamera)
  x.translate(R, R); x.rotate(R3.az); x.scale(sc, sc); x.translate(-p.x, -p.y);
  const seen = G.seen, near = (i) => { const cx = i % L.W, cy = (i / L.W) | 0; return Math.abs(cx - p.x) < 24 && Math.abs(cy - p.y) < 24; };
  // Böden: eine Fläche
  x.beginPath();
  for (let y = Math.max(0, Math.floor(p.y - 24)); y < Math.min(L.H, p.y + 24); y++) for (let xx = Math.max(0, Math.floor(p.x - 24)); xx < Math.min(L.W, p.x + 24); xx++) {
    const i = y * L.W + xx;
    if (seen[i] && L.grid[i] !== C_WALL) x.rect(xx - 0.02, y - 0.02, 1.04, 1.04);
  }
  x.fillStyle = 'rgba(120,150,190,0.22)'; x.fill();
  // Wände: feine durchgehende Linien
  x.beginPath();
  for (const e of UI.map.edges) { if (!seen[e[4]] || !near(e[4])) continue; x.moveTo(e[0], e[1]); x.lineTo(e[2], e[3]); }
  x.lineCap = 'round'; x.lineJoin = 'round';
  x.strokeStyle = 'rgba(190,215,240,0.9)'; x.lineWidth = 0.22; x.stroke();
  // Ausgang
  const ex = L.exit, exSeen = seen[ex.iy * L.W + ex.ix];
  if (p.hasKey || exSeen) {
    x.fillStyle = p.hasKey ? '#36ef78' : '#e04a3a';
    x.beginPath(); x.arc(ex.x + 0.5, ex.y + 0.5, 0.8, 0, TAU); x.fill();
  }
  // Fundstücke
  for (const l of G.loot) {
    if (l.taken || !l.seen) continue;
    const col = { key: '#ffd21a', weapon: '#8fd0ff', knife: '#cfe8ff', ammo: '#e0a040', bandage: '#ff6a6a' }[l.type];
    x.fillStyle = col; x.beginPath(); x.arc(l.x, l.y, l.type === 'key' ? 0.75 : 0.35, 0, TAU); x.fill();
  }
  // Spieler mit Sichtkegel
  x.translate(p.x, p.y); x.rotate(p.ang);
  const cone = x.createRadialGradient(0, 0, 0, 0, 0, 9);
  cone.addColorStop(0, 'rgba(255,240,200,0.35)'); cone.addColorStop(1, 'rgba(255,240,200,0)');
  x.fillStyle = cone; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 9, -viewHalf(), viewHalf()); x.closePath(); x.fill();
  x.fillStyle = '#ffffff';
  x.beginPath(); x.moveTo(0.9, 0); x.lineTo(-0.6, 0.6); x.lineTo(-0.3, 0); x.lineTo(-0.6, -0.6); x.closePath(); x.fill();
  x.restore();
  // weicher Rand
  x.save();
  const fade = x.createRadialGradient(R, R, R * 0.72, R, R, R);
  fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = fade; x.fillRect(0, 0, S, S);
  x.restore();
}

function uiShow(id) {
  for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden');
  if (id) $(id).classList.remove('hidden');
  $('hud').classList.toggle('hidden', !!id && id !== 'pauseBox');
}
