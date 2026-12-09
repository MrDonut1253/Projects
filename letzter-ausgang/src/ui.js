/* =========================================================
   Oberfläche: HUD, Minikarte, Meldungen, Menüs
   ========================================================= */
const $ = id => document.getElementById(id);
const UI = { last: {}, bannerT: 0, miniT: 0, texts: [], hurt: 0 };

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
  uiSet('ammo', 'ammo', `${p.mag}/${p.reserve}`, (e, v) => e.innerHTML = `<b>${p.mag}</b><small>/${p.reserve}</small>`);
  uiSet('bReload', 'rl', p.reloadT > 0 ? 1 : 0, (e, v) => e.classList.toggle('busy', !!v));
  uiSet('bReload', 'rlw', p.mag === 0 && p.reloadT <= 0 ? 1 : 0, (e, v) => e.classList.toggle('warn', !!v));
  uiSet('bandN', 'band', p.bandages, (e, v) => e.textContent = v);
  uiSet('bHeal', 'bandOff', p.bandages > 0 ? 0 : 1, (e, v) => e.classList.toggle('off', !!v));
  uiSet('keyIc', 'key', p.hasKey ? 1 : 0, (e, v) => e.classList.toggle('on', !!v));
  // Schaden: roter Rand, bei wenig Leben pulsierend
  UI.hurt = Math.max(0, UI.hurt - dt * 2.2);
  const low = p.hp < 30 && !p.dead ? 0.25 + 0.15 * Math.sin(performance.now() / 180) : 0;
  uiSet('vignette', 'vig', Math.min(1, UI.hurt + low).toFixed(2), (e, v) => e.style.opacity = v);
  // Nachlade-Ring
  const rf = p.reloadT > 0 ? 1 - p.reloadT / PISTOL.reload : 0;
  uiSet('reloadRing', 'ring', Math.round(rf * 40), (e, v) => e.style.setProperty('--p', (v / 40 * 100) + '%'));
  UI.miniT -= dt;
  if (UI.miniT <= 0) { UI.miniT = 0.2; uiMinimap(); }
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

// Minikarte: nur Erkundetes, gedreht wie die Kamera (oben = Bildschirm oben)
function uiMinimap() {
  const cv = $('mini'), x = cv.getContext('2d'), L = G.L, p = G.p;
  const S = cv.width, sc = S / 34;     // 34 m Ausschnitt
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, S, S);
  x.save();
  x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 2, 0, TAU); x.clip();
  x.fillStyle = 'rgba(8,10,14,0.82)'; x.fillRect(0, 0, S, S);
  x.translate(S / 2, S / 2);
  x.rotate(R3.az);   // gleiche Ausrichtung wie die Kamera
  x.scale(sc, sc);
  x.translate(-p.x, -p.y);
  const r = 26, x0 = Math.max(0, Math.floor(p.x - r)), x1 = Math.min(L.W, Math.ceil(p.x + r)), y0 = Math.max(0, Math.floor(p.y - r)), y1 = Math.min(L.H, Math.ceil(p.y + r));
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
    const i = yy * L.W + xx;
    if (!G.seen[i]) continue;
    const g = L.grid[i];
    x.fillStyle = g === C_WALL ? '#9aa3ad' : g === C_EXIT ? '#2ee06a' : L.block[i] ? '#3d434b' : '#2a2f36';
    x.fillRect(xx, yy, 1.04, 1.04);
  }
  const ex = L.exit;
  if (p.hasKey || G.seen[ex.y * L.W + ex.x]) {
    x.fillStyle = p.hasKey ? '#2ee06a' : '#d03030';
    x.fillRect(ex.x - 0.3, ex.y - 0.3, 1.6, 1.6);
  }
  for (const l of G.loot) {
    if (l.taken || !l.seen) continue;
    x.fillStyle = l.type === 'key' ? '#ffd21a' : l.type === 'ammo' ? '#e0a040' : '#ff6a6a';
    x.beginPath(); x.arc(l.x, l.y, l.type === 'key' ? 0.8 : 0.45, 0, TAU); x.fill();
  }
  // Spieler mit Blickrichtung
  x.translate(p.x, p.y); x.rotate(p.ang);
  x.fillStyle = 'rgba(255,240,200,0.18)';
  x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 7, -viewHalf(), viewHalf()); x.closePath(); x.fill();
  x.fillStyle = '#fff';
  x.beginPath(); x.moveTo(1.1, 0); x.lineTo(-0.7, 0.7); x.lineTo(-0.7, -0.7); x.closePath(); x.fill();
  x.restore();
  x.strokeStyle = 'rgba(255,255,255,0.25)'; x.lineWidth = 2;
  x.beginPath(); x.arc(S / 2, S / 2, S / 2 - 2, 0, TAU); x.stroke();
}

function uiShow(id) {
  for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden');
  if (id) $(id).classList.remove('hidden');
  $('hud').classList.toggle('hidden', !!id && id !== 'pauseBox');
}
