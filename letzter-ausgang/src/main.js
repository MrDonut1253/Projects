/* =========================================================
   Hauptschleife, Spielablauf, Speichern
   ========================================================= */
const SAVE_KEY = 'la-run', BEST_KEY = 'la-best';
const M = { mode: 'menu', run: null, levelT: 0, deadT: 0 };
// Einstellungen (bleiben gespeichert)
const SET = { manual: true };
try { const v = localStorage.getItem('la-manual'); if (v !== null) SET.manual = v === '1'; } catch (e) { }
function manualLabel() { return 'Manuell schießen: ' + (SET.manual ? 'An' : 'Aus'); }
function toggleManual() {
  SET.manual = !SET.manual;
  try { localStorage.setItem('la-manual', SET.manual ? '1' : '0'); } catch (e) { }
  for (const id of ['bManual', 'bManual2']) $(id).textContent = manualLabel();
  $('hintR').textContent = SET.manual ? 'rechts ziehen: zielen · loslassen: Schuss ▶' : 'rechts ziehen: zielen · schießt automatisch ▶';
}

function loadRun() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { return null; } }
function saveRun() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(M.run)); } catch (e) { } }
function clearRun() { try { localStorage.removeItem(SAVE_KEY); } catch (e) { } }
function bestLevel() { try { return +localStorage.getItem(BEST_KEY) || 0; } catch (e) { return 0; } }
function setBest(n) { try { if (n > bestLevel()) localStorage.setItem(BEST_KEY, String(n)); } catch (e) { } }

function newRun() {
  M.run = { seed: (Math.random() * 4294967296) >>> 0, level: 1, carry: null, kills: 0, time: 0 };
  saveRun();
  startLevel();
}
// Handy im Browser: Vollbild (Adressleiste weg) und quer festhalten. Geht nur aus einem Tipp heraus;
// als App vom Home-Bildschirm und am PC nicht nötig. Fehler (z. B. iPhone-Safari kann es nicht) still übergehen.
function goFullscreen() {
  const d = document.documentElement, req = d.requestFullscreen || d.webkitRequestFullscreen;
  if (!req || document.fullscreenElement || document.webkitFullscreenElement) return;
  if (!matchMedia('(pointer: coarse)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone) return;
  try {
    const pr = req.call(d, { navigationUI: 'hide' });
    const lock = () => { try { const o = screen.orientation; if (o && o.lock) o.lock('landscape').catch(() => { }); } catch (e) { } };
    if (pr && pr.then) pr.then(lock, () => { }); else lock();
  } catch (e) { }
}
function startLevel() {
  goFullscreen();
  const r = M.run;
  simStartLevel(r.level, hashSeed(r.seed, r.level), r.carry);
  r3BuildLevel(G.L);
  uiClearTexts(); UI.last = {};
  inReleaseSticks();
  M.mode = 'play'; M.levelT = 0;
  uiShow(null);
  uiBanner(`<b>Level ${r.level} · ${G.L.theme.name}</b><br><span>Finde die 🔑 Schlüsselkarte und entkomme durch den Ausgang</span>`, 'info', 4.5);
}
function menu() {
  M.mode = 'menu';
  const r = loadRun();
  $('bContinue').classList.toggle('hidden', !r);
  if (r) $('bContinue').textContent = `▶ Weiter: Level ${r.level}`;
  const b = bestLevel();
  $('best').textContent = b ? `Rekord: Level ${b} erreicht` : '';
  $('bQuality').textContent = 'Grafik: ' + (R3.quality === 'high' ? 'Hoch' : 'Niedrig');
  uiShow('menuBox');
  // Hintergrund: ein Level, in dem die Figur steht und sich umsieht
  if (!G.L) { simStartLevel(1, (Math.random() * 1e9) >>> 0, null); r3BuildLevel(G.L); G.state = 'idle'; }
}
function pause(on) {
  if (on && M.mode === 'play') { M.mode = 'pause'; inReleaseSticks(); $('seedInfo').textContent = `Lauf-Seed ${M.run.seed} · Level ${M.run.level}`; uiShow('pauseBox'); }
  else if (!on && M.mode === 'pause') { M.mode = 'play'; uiShow(null); }
}

// Zielhilfe für Touch: Richtung wird sanft zu nahen, sichtbaren Zombies gezogen
function aimAssist(dir) {
  const p = G.p, a0 = Math.atan2(dir[1], dir[0]);
  let best = null, bd = 0.16;
  for (const z of G.zs) {
    if (z.dead || z.state === 'lying' || !z.inView) continue;
    const d = Math.hypot(z.x - p.x, z.y - p.y);
    if (d > 13) continue;
    const da = Math.abs(angDiff(a0, Math.atan2(z.y - p.y, z.x - p.x)));
    if (da < bd) { bd = da; best = z; }
  }
  if (!best) return dir;
  const a1 = Math.atan2(best.y - p.y, best.x - p.x), a = a0 + angDiff(a0, a1) * 0.45;
  return [Math.cos(a), Math.sin(a)];
}
function buildInput(edges) {
  const mv = inMove(), w = r3ScreenDir(mv.x, mv.y);
  let aim = null, fire = false;
  const st = inAimStick();
  let soft = !!st;
  if (st) aim = aimAssist(r3ScreenDir(st.x, st.y));
  if (edges.fire && SET.manual) {
    // Schuss beim Loslassen: Zielrichtung dieses Moments halten, damit die Figur nicht wegdreht
    fire = true; soft = true;
    if (edges.fire === 'aim' && edges.lastAim) { const d = Math.hypot(edges.lastAim.x, edges.lastAim.y); aim = aimAssist(r3ScreenDir(edges.lastAim.x / d, edges.lastAim.y / d)); }
    else aim = aimAssist([Math.cos(G.p.ang), Math.sin(G.p.ang)]);
  } else if (!st && IN.mouse.active) {
    const gp = r3MouseGround(IN.mouse.x, IN.mouse.y);
    if (gp) { const dx = gp.x - G.p.x, dy = gp.y - G.p.y, d = Math.hypot(dx, dy); if (d > 0.3) aim = [dx / d, dy / d]; }
    fire = SET.manual && (IN.mouse.down || !!IN.keys[' ']);
  }
  return { mx: w[0], my: w[1], aim, aimSoft: soft, fire, reload: edges.reload, heal: edges.heal, swap: edges.swap, pickup: edges.pickup, shove: edges.shove, knife: edges.knife, autoFire: !!st || (!SET.manual && !!aim) };
}

function handleEvent(e) {
  const p = G.p;
  const near = (x, y, r = 16) => clamp(1 - Math.hypot(x - p.x, y - p.y) / r, 0, 1);
  r3Event(e);
  switch (e.t) {
    case 'shot': if (e.first) sfx('shot_' + e.snd); break;
    case 'empty': sfx('empty'); uiBanner('Keine Munition!', '', 1.2); break;
    case 'reload': sfx('reload'); break;
    case 'shove': sfx('shove'); if (e.hits) sfx('shoveHit'); break;
    case 'stab': sfx('stab'); if (e.hit) sfx('stabHit'); break;
    case 'swap': sfx('swap'); uiFloat(p.x, p.y, 2.2, WEAPONS[e.w].name, '#cfe3ff'); break;
    case 'noSwap': uiBanner('Keine zweite Waffe – such eine im Level', '', 1.6); break;
    case 'reloadDone': sfx('reloadDone'); break;
    case 'hit': sfx(e.head ? 'head' : 'hit', 0.9); if (e.head) uiFloat(e.x, e.y, 2.1, 'Kopfschuss!', '#ffd24a'); break;
    case 'kill': sfx('kill', 0.8); break;
    case 'hurt': sfx('hurt'); UI.hurt = 0.7; if (navigator.vibrate) navigator.vibrate(40); break;
    case 'alert': sfx(e.z.def.heavy ? 'brute' : 'alert', near(e.z.x, e.z.y)); break;
    case 'groan': sfx(e.z.def.heavy ? 'brute' : 'groan', near(e.z.x, e.z.y, 14) * 0.8); break;
    case 'rise': sfx('rise', near(e.z.x, e.z.y)); break;
    case 'pickup':
      if (e.kind === 'ammo') { sfx('ammo'); uiFloat(e.x, e.y, 0.8, `+${e.n} ${AMMO[e.ammo].short}`, '#ffc060'); }
      else if (e.kind === 'weapon') { sfx('swap'); uiBanner(`<b>${WEAPONS[e.w].name}</b><br><span>${WCLASS[WEAPONS[e.w].cls].name}</span>`, 'info', 1.8); }
      else if (e.kind === 'knife') { sfx('knife'); uiBanner('<b>🔪 Messer gefunden</b><br><span>Stich nach vorne · lautlos · viel Schaden</span>', 'info', 2.4); }
      else if (e.kind === 'bandage') { sfx('pickup'); uiFloat(e.x, e.y, 0.8, '+1 Verband', '#ff8a8a'); }
      else if (e.kind === 'dkey') { sfx('dkey'); uiBanner(`<b>🗝 ${KEY_NAMES[e.color][0].toUpperCase() + KEY_NAMES[e.color].slice(1)} Schlüssel</b><br><span>öffnet die ${e.color === 'gelb' ? 'gelbe' : e.color === 'rot' ? 'rote' : 'blaue'} Tür</span>`, 'info', 2.2); }
      else { sfx('key'); }
      break;
    case 'alarm':
      sfx('alarm');
      uiBanner('<b>🔑 Schlüsselkarte!</b><br><span>ALARM – der Ausgang ist offen. Lauf!</span>', 'alarm', 4);
      break;
    case 'heal': sfx('heal'); uiFloat(p.x, p.y, 2.0, `+${BANDAGE_HEAL} ❤`, '#7dff8a'); break;
    case 'fullHp': uiBanner('Du bist nicht verletzt', '', 1.2); break;
    case 'noBandage': uiBanner('Kein Verband', '', 1.2); break;
    case 'locked': sfx('locked'); uiBanner('🔒 Verschlossen – finde zuerst die Schlüsselkarte', '', 2.4); break;
    case 'horde': sfx('alarm'); sfx('brute'); uiBanner(`<b>🧟 Eine Horde!</b><br><span>${e.n} Zombies – einer von ihnen trägt die Schlüsselkarte</span>`, 'alarm', 3.2); break;
    case 'boss': sfx('brute'); uiBanner('<b>☠ Der Wachmann</b><br><span>Er trägt die Schlüsselkarte am Gürtel. Schalte ihn aus.</span>', 'alarm', 3.2); break;
    case 'keyDrop':
      sfx('dkey');
      if (e.kind === 'key') uiBanner('<b>🔑 Die Schlüsselkarte ist gefallen!</b><br><span>Heb sie auf</span>', 'info', 2.4);
      else uiFloat(e.x, e.y, 1.6, `${KEY_NAMES[e.color]} Schlüssel!`, KEY_COL[e.color]);
      break;
    case 'doorOpen': sfx('doorOpen'); break;
    case 'doorClose': sfx('doorClose'); break;
    case 'kick': sfx('kick'); break;
    case 'thump': sfx('thump', near(e.x, e.y, 18)); break;
    case 'thud': sfx('thump', near(e.x, e.y, 14) * 0.35); break;
    case 'doorBreak': sfx('doorBreak', Math.max(0.3, near(e.x, e.y, 20))); break;
    case 'unlock': sfx('unlock'); break;
    case 'needKey': sfx('locked'); uiBanner(`🔒 Verschlossen – du brauchst den <b>${KEY_NAMES[e.color]} Schlüssel</b>`, '', 2.2); break;
    case 'doorBlocked': uiBanner('Etwas steht in der Tür', '', 1.2); break;
    case 'win': sfx('win'); levelWon(); break;
    case 'dead': sfx('dead'); M.deadT = 1.6; break;
  }
}

function levelWon() {
  const r = M.run, s = G.stats, p = G.p;
  r.kills += s.kills; r.time += G.t;
  const acc = s.shots ? Math.round(s.hits / s.shots * 100) : 0;
  const m = Math.floor(G.t / 60), sec = Math.floor(G.t % 60);
  $('winStats').innerHTML = `
    <span>Zeit</span><b>${m}:${String(sec).padStart(2, '0')}</b>
    <span>Zombies erledigt</span><b>${s.kills}</b>
    <span>Treffsicherheit</span><b>${acc} %</b>
    <span>Kopfschüsse</span><b>${s.heads}</b>
    <span>Schaden erlitten</span><b>${Math.round(s.dmgTaken)}</b>`;
  $('winTitle').textContent = `Level ${r.level} geschafft!`;
  r.carry = simCarry(); r.carry.hp = Math.min(p.maxHp, Math.round(p.hp) + 25);
  r.level++;
  $('winNext').textContent = `+25 Leben · weiter in Level ${r.level}`;
  saveRun(); setBest(r.level - 1);
  M.mode = 'won'; inReleaseSticks();
  setTimeout(() => uiShow('winBox'), 500);
}
function died() {
  const r = M.run;
  setBest(r.level);
  clearRun();
  $('deadStats').innerHTML = `
    <span>Erreicht</span><b>Level ${r.level}</b>
    <span>Zombies insgesamt</span><b>${r.kills + G.stats.kills}</b>
    <span>Rekord</span><b>Level ${bestLevel()}</b>`;
  uiShow('deadBox');
}

let last = performance.now();
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(0.05, raw);
  last = now;
  if (M.mode === 'play') r3AdaptResolution(raw);
  const edges = inTakeEdges();
  if (edges.pause) pause(M.mode === 'play');
  if (M.mode === 'play') {
    simUpdate(dt, buildInput(edges));
    for (const e of G.ev) handleEvent(e);
    G.ev.length = 0;
    if (M.deadT > 0) { M.deadT -= dt; if (M.deadT <= 0) { M.mode = 'dead'; died(); } }
  } else if (M.mode === 'menu' && G.p) {
    // Menü-Hintergrund: langsam umsehen
    G.p.ang += dt * 0.35; computeView();
    G.ev.length = 0;
  }
  r3Frame(dt, M.mode);
  if (M.mode !== 'menu') uiHud(dt);
  requestAnimationFrame(frame);
}

// Update-Prüfung: Safari hält die Seite bis zu 10 min im Speicher. Ist online eine neuere Version,
// erscheint im Menü ein Knopf, der sie unter einer neuen Adresse (…?v=Nummer) frisch lädt.
function checkUpdate() {
  if (location.protocol === 'file:') return;
  fetch('LetzterAusgang.version.txt?t=' + Date.now(), { cache: 'no-store' })
    .then(r => r.ok ? r.text() : '')
    .then(t => {
      const v = parseInt(t, 10);
      if (!(v > GAME_VERSION)) return;
      const b = $('bUpdate');
      b.textContent = `⬆ Neue Version ${v} laden`;
      b.classList.remove('hidden');
      b.onclick = () => location.replace(location.pathname + '?v=' + v);
    })
    .catch(() => { });
}
function boot() {
  const cv = $('c');
  SET.manual = !SET.manual; toggleManual();   // Beschriftungen setzen
  r3Init(cv);
  inInit(cv);
  const tap = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); auInit(); sfx('click'); fn(); });
  tap('bNew', newRun);
  tap('bContinue', () => { M.run = loadRun(); if (M.run) startLevel(); else newRun(); });
  tap('bQuality', () => { R3.quality = R3.quality === 'high' ? 'low' : 'high'; try { localStorage.setItem('la-quality', R3.quality); } catch (e) { } r3ApplyQuality(); $('bQuality').textContent = 'Grafik: ' + (R3.quality === 'high' ? 'Hoch' : 'Niedrig'); });
  tap('bResume', () => pause(false));
  tap('bManual', toggleManual);
  tap('bManual2', toggleManual);
  tap('bMenu', () => { saveRun(); menu(); });
  tap('bPause', () => pause(true));
  tap('bNext', startLevel);
  tap('bRetry', newRun);
  tap('bDeadMenu', menu);
  tap('bMute', () => { auMute(!AU.muted); $('bMute').textContent = AU.muted ? '🔇' : '🔊'; });
  const hold = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); auInit(); fn(); });
  hold('bReload', () => IN.reload = true);
  hold('bHeal', () => IN.heal = true);
  hold('bSwap', () => IN.swap = true);
  hold('bMelee', () => IN.shove = true);
  hold('bKnife', () => IN.knife = true);
  hold('bPick', () => IN.pickup = true);
  $('mini').addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); uiBigMap(true); });
  $('bigMap').addEventListener('pointerdown', e => { e.preventDefault(); uiBigMap(false); });
  window.addEventListener('keydown', e => { if ((e.key === 'm' || e.key === 'M' || e.key === 'Tab') && !e.repeat) { e.preventDefault(); uiBigMap(M.mode !== 'map'); } else if (e.key === 'Escape' && M.mode === 'map') uiBigMap(false); });
  window.addEventListener('resize', r3Resize);
  window.addEventListener('orientationchange', () => setTimeout(r3Resize, 300));
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
  menu();
  checkUpdate();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
  requestAnimationFrame(t => { last = t; frame(t); });
}
boot();
