/* =========================================================
   Waffen: Klassen, Munition, Werte (reine Daten)
   ---------------------------------------------------------
   dmg        Schaden pro Kugel/Schrotkugel
   pellets    Kugeln pro Schuss (Schrot)
   pelletSpread  Garbe (rad): erst wird die Schussrichtung gestreut, dann jede Schrotkugel darum
   reloadOne  Patrone für Patrone nachladen (reload = Zeit je Patrone), ein Schuss bricht ab
   push       Rückstoß: schiebt den Spieler kurz zurück (m/s)
   mag        Magazingröße          cd      Zeit zwischen Schüssen (s)
   burst      Schüsse pro Abzug (Loslassen) – Maus gedrückt halten = Dauerfeuer
   reload     Nachladezeit (s)      range   Reichweite (m)
   noise      Lautstärke (m Weg, über den Zombies es hören)
   pierce     wie viele Zombies die Kugel zusätzlich durchschlägt
   spreadMax/spreadMove/spreadMin   Streuung (rad): unruhig / im Gehen / ruhige Hand
   headMin/headMax                  Kopfschuss-Chance ohne / mit ruhiger Hand
   steadyTime Zeit bis zur ruhigen Hand   recoil  wie viel Ruhe nach dem Schuss bleibt (0..1)
   speed      Laufgeschwindigkeit (Faktor)   len  Länge bis zur Mündung (m)
   minLevel / weight                Fundort: ab welchem Level, wie häufig
   ========================================================= */
const AMMO = {
  p: { name: 'Pistolenmunition', short: '9 mm', max: 150, pick: [8, 14] },
  s: { name: 'Schrot', short: 'Schrot', max: 40, pick: [4, 8] },
  r: { name: 'Gewehrmunition', short: 'Gewehr', max: 90, pick: [6, 12] }
};
const WCLASS = {
  pistol: { name: 'Pistole', slot: 0 },
  shotgun: { name: 'Schrotflinte', slot: 1 },
  smg: { name: 'Maschinenpistole', slot: 1 },
  rifle: { name: 'Sturmgewehr', slot: 1 },
  sniper: { name: 'Scharfschützengewehr', slot: 1 }
};
const WBASE = { pellets: 1, pelletSpread: 0, reloadOne: false, push: 0.05, burst: 1, pierce: 0, speed: 1, steadyTime: 0.5, recoil: 0.5, headMin: 0.08, headMax: 0.4, knock: 0.12, len: 0.5, minLevel: 1, weight: 0 };
const WEAPONS = {
  // ---- Pistolen ----
  dienst: { name: 'Dienstpistole', cls: 'pistol', ammo: 'p', dmg: 34, mag: 12, cd: 0.19, reload: 1.25, range: 24, noise: 18,
    spreadMax: 0.05, spreadMove: 0.075, spreadMin: 0.006, sound: 'pistol', look: 'pistol' },
  kompakt: { name: 'Kompaktpistole', cls: 'pistol', ammo: 'p', dmg: 25, mag: 17, cd: 0.12, reload: 1.0, range: 20, noise: 15,
    spreadMax: 0.065, spreadMove: 0.085, spreadMin: 0.012, headMax: 0.3, steadyTime: 0.35, recoil: 0.65, sound: 'pistol', look: 'pistol', weight: 3 },
  magnum: { name: 'Magnum-Revolver', cls: 'pistol', ammo: 'p', dmg: 85, mag: 6, cd: 0.55, reload: 2.3, range: 28, noise: 26, pierce: 1,
    spreadMax: 0.06, spreadMove: 0.1, spreadMin: 0.004, headMax: 0.5, steadyTime: 0.6, recoil: 0.1, knock: 0.3, sound: 'magnum', push: 0.3, look: 'magnum', minLevel: 2, weight: 2 },
  // ---- Schrotflinten ----
  pump: { name: 'Pumpgun', cls: 'shotgun', ammo: 's', dmg: 19, pellets: 8, mag: 6, cd: 0.85, reload: 0.5, reloadOne: true, range: 11, noise: 28,
    spreadMax: 0.065, spreadMove: 0.105, spreadMin: 0.005, pelletSpread: 0.085, push: 0.6, headMin: 0.05, headMax: 0.15, steadyTime: 0.4, recoil: 0.3, speed: 0.92, knock: 0.35, len: 1.0, sound: 'shotgun', look: 'shotgun', weight: 4 },
  doppel: { name: 'Doppelflinte', cls: 'shotgun', ammo: 's', dmg: 16, pellets: 10, mag: 2, cd: 0.22, reload: 1.9, range: 8, noise: 30,
    spreadMax: 0.07, spreadMove: 0.11, spreadMin: 0.005, pelletSpread: 0.13, push: 0.7, headMin: 0.05, headMax: 0.12, steadyTime: 0.3, recoil: 0.4, speed: 0.95, knock: 0.45, len: 0.95, sound: 'shotgun', look: 'double', minLevel: 2, weight: 3 },
  autoflinte: { name: 'Automatikflinte', cls: 'shotgun', ammo: 's', dmg: 16, pellets: 7, mag: 8, cd: 0.32, reload: 0.4, reloadOne: true, range: 10, noise: 28,
    spreadMax: 0.06, spreadMove: 0.1, spreadMin: 0.005, pelletSpread: 0.1, push: 0.45, headMin: 0.05, headMax: 0.12, steadyTime: 0.35, recoil: 0.5, speed: 0.9, knock: 0.3, len: 1.0, sound: 'shotgun', look: 'shotgun', minLevel: 4, weight: 2 },
  // ---- Maschinenpistolen ----
  mp: { name: 'Maschinenpistole', cls: 'smg', ammo: 'p', dmg: 19, mag: 30, cd: 0.075, burst: 4, reload: 1.7, range: 20, noise: 20,
    spreadMax: 0.06, spreadMove: 0.08, spreadMin: 0.025, headMax: 0.2, steadyTime: 0.3, recoil: 0.85, speed: 0.97, len: 0.5, sound: 'smg', push: 0.08, look: 'smg', minLevel: 2, weight: 4 },
  mpsd: { name: 'Schallgedämpfte MP', cls: 'smg', ammo: 'p', dmg: 20, mag: 25, cd: 0.085, burst: 3, reload: 1.8, range: 20, noise: 7,
    spreadMax: 0.055, spreadMove: 0.075, spreadMin: 0.02, headMax: 0.22, steadyTime: 0.3, recoil: 0.85, speed: 0.97, len: 0.75, sound: 'silenced', push: 0.08, look: 'smgsd', minLevel: 3, weight: 2 },
  // ---- Sturmgewehre ----
  stgw: { name: 'Sturmgewehr', cls: 'rifle', ammo: 'r', dmg: 36, mag: 30, cd: 0.1, burst: 3, reload: 2.1, range: 28, noise: 24,
    spreadMax: 0.045, spreadMove: 0.075, spreadMin: 0.008, headMax: 0.35, steadyTime: 0.45, recoil: 0.7, speed: 0.92, len: 0.95, sound: 'rifle', push: 0.15, look: 'rifle', minLevel: 3, weight: 3 },
  kampf: { name: 'Kampfgewehr', cls: 'rifle', ammo: 'r', dmg: 55, mag: 20, cd: 0.14, burst: 2, reload: 2.4, range: 30, noise: 26, pierce: 1,
    spreadMax: 0.05, spreadMove: 0.085, spreadMin: 0.005, headMax: 0.45, steadyTime: 0.5, recoil: 0.6, speed: 0.9, knock: 0.2, len: 0.98, sound: 'rifle', push: 0.25, look: 'rifle', minLevel: 5, weight: 2 },
  // ---- Scharfschützengewehre ----
  jagd: { name: 'Jagdgewehr', cls: 'sniper', ammo: 'r', dmg: 130, mag: 5, cd: 1.0, reload: 2.5, range: 40, noise: 30, pierce: 2,
    spreadMax: 0.09, spreadMove: 0.14, spreadMin: 0.0015, headMax: 0.6, steadyTime: 0.8, recoil: 0, speed: 0.86, knock: 0.35, len: 1.0, focusR: 30, sound: 'sniper', push: 0.5, look: 'sniper', minLevel: 3, weight: 2 },
  schwer: { name: 'Schweres Repetiergewehr', cls: 'sniper', ammo: 'r', dmg: 220, mag: 3, cd: 1.4, reload: 3.0, range: 45, noise: 34, pierce: 4,
    spreadMax: 0.11, spreadMove: 0.16, spreadMin: 0.001, headMax: 0.7, steadyTime: 1.0, recoil: 0, speed: 0.82, knock: 0.5, len: 1.05, focusR: 34, sound: 'sniper', push: 0.7, look: 'sniper', minLevel: 6, weight: 1 }
};
for (const id in WEAPONS) WEAPONS[id] = { id, ...WBASE, ...WEAPONS[id] };

// Zufällige Waffe für einen Fundort (je höher das Level, desto mehr Auswahl)
function pickWeaponDrop(R, levelNo, exclude) {
  const list = Object.values(WEAPONS).filter(w => w.weight > 0 && w.minLevel <= levelNo && w.id !== exclude).map(w => [w.id, w.weight + (w.minLevel >= levelNo - 1 ? 1 : 0)]);
  return list.length ? R.weighted(list)[0] : 'kompakt';
}

if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { AMMO, WCLASS, WEAPONS, pickWeaponDrop });
