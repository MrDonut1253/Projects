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

function uiShow(id) {
  for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden');
  if (id) $(id).classList.remove('hidden');
  $('hud').classList.toggle('hidden', !!id && id !== 'pauseBox');
}
