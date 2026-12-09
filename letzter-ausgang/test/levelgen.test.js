// Prüft viele Seeds: Level wird fehlerfrei erzeugt, alles Wichtige ist vom Start aus erreichbar.
// Aufruf: node letzter-ausgang/test/levelgen.test.js
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const src = ['rng.js', 'weapons.js', 'levelgen.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8')).join('\n');
const ctx = { module: { exports: {} }, console };
vm.createContext(ctx);
vm.runInContext(src, ctx);
const { generateLevel, C_FLOOR, C_EXIT, B_FREE } = ctx.module.exports;
const WEAPONS = vm.runInContext('WEAPONS', ctx);

let fails = 0, total = 0;
const stats = { rooms: 0, props: 0, zombies: 0, ammo: 0, ms: 0 };
for (let levelNo = 1; levelNo <= 12; levelNo++) {
  for (let s = 0; s < 60; s++) {
    total++;
    const seed = (s * 2654435761 + levelNo * 97) >>> 0;
    const t0 = Date.now();
    let L;
    try { L = generateLevel(seed, levelNo); } catch (e) { fails++; console.log('Absturz', levelNo, seed, e.stack); continue; }
    stats.ms += Date.now() - t0;
    const { W, H, grid, block } = L;
    const dist = new Int32Array(W * H).fill(-1);
    const si = L.start.y * W + L.start.x;
    const q = [si]; dist[si] = 0;
    for (let k = 0; k < q.length; k++) {
      const i = q[k];
      for (const j of [i - 1, i + 1, i - W, i + W]) {
        if (dist[j] >= 0) continue;
        if ((grid[j] === C_FLOOR && block[j] === B_FREE) || grid[j] === C_EXIT) { dist[j] = dist[i] + 1; if (grid[j] !== C_EXIT) q.push(j); }
      }
    }
    const reach = (x, y) => dist[Math.floor(y) * W + Math.floor(x)] >= 0;
    const problems = [];
    if (!reach(L.exit.x, L.exit.y)) problems.push('Ausgang unerreichbar');
    for (const l of L.loot) if (!reach(l.x, l.y)) problems.push('Beute unerreichbar: ' + l.type);
    for (const z of L.zombies) if (!reach(z.x, z.y)) problems.push('Zombie unerreichbar');
    if (!L.loot.some(l => l.type === 'key')) problems.push('keine Schlüsselkarte');
    if (L.zombies.length < L.zCount * 0.7) problems.push(`zu wenige Zombies ${L.zombies.length}/${L.zCount}`);
    const zs = L.zombies.filter(z => Math.hypot(z.x - L.start.x, z.y - L.start.y) < 5);
    if (zs.length) problems.push('Zombie zu nah am Start');
    for (const l of L.loot) if (l.type === 'weapon' && !WEAPONS[l.weapon]) problems.push('unbekannte Waffe ' + l.weapon);
    // Lösbarkeit mit Schlüsseln: einsammeln, aufschließen, bis nichts mehr dazukommt
    {
      const doorAt = new Map(L.doors.filter(d => d.kind === 'locked').map(d => [d.y * W + d.x, d.color]));
      const keys = new Set(), got = new Int8Array(W * H);
      for (let changed = true; changed;) {
        changed = false;
        got.fill(0); const q = [si]; got[si] = 1;
        for (let k = 0; k < q.length; k++) {
          const i = q[k];
          for (const j of [i - 1, i + 1, i - W, i + W]) {
            if (got[j] || grid[j] !== C_FLOOR || block[j] !== B_FREE) continue;
            const lc = doorAt.get(j); if (lc && !keys.has(lc)) continue;
            got[j] = 1; q.push(j);
          }
        }
        for (const l of L.loot) if (l.type === 'dkey' && !keys.has(l.color) && got[Math.floor(l.y) * W + Math.floor(l.x)]) { keys.add(l.color); changed = true; }
      }
      const kc = L.loot.find(l => l.type === 'key');
      if (!got[Math.floor(kc.y) * W + Math.floor(kc.x)]) problems.push('Schlüsselkarte hinter verschlossener Tür ohne erreichbaren Schlüssel');
      const ex = L.exit; if (!got[ex.iy * W + ex.ix]) problems.push('Ausgang nicht erreichbar (Schlüssel)');
      for (const l of L.loot) if (!got[Math.floor(l.y) * W + Math.floor(l.x)]) problems.push('Beute nur hinter Schloss ohne Schlüssel: ' + l.type + (l.color || ''));
      for (const z of L.zombies) if (z.carry != null && !got[Math.floor(z.y) * W + Math.floor(z.x)]) problems.push('Schlüsselträger unerreichbar');
      for (const id of L.treasure) {
        const td = L.doors.filter(d => d.a === id || d.b === id);
        if (td.length !== 1 || (td[0].kind !== 'jammed' && td[0].kind !== 'locked')) problems.push('Schatzraum-Tür falsch');
        if (!L.loot.some(l => l.treasure && L.room[Math.floor(l.y) * W + Math.floor(l.x)] === id)) stats.emptyT = (stats.emptyT || 0) + 1;
      }
      stats.modes = stats.modes || {}; stats.modes[L.keyMode] = (stats.modes[L.keyMode] || 0) + 1;
      stats.treasure = (stats.treasure || 0) + L.treasure.length;
      stats.carriers = (stats.carriers || 0) + L.zombies.filter(z => z.carry != null && z.type !== 'boss').length;
      for (const d of L.doors) if (d.kind === 'locked' && !L.loot.some(l => l.type === 'dkey' && l.color === d.color)) problems.push('Schloss ohne Schlüssel');
      stats.locks = (stats.locks || 0) + new Set(L.doors.filter(d => d.kind === 'locked').map(d => d.color)).size;
      stats.doorsN = (stats.doorsN || 0) + L.doors.filter(d => d.kind === 'normal').length;
      stats.doorsJ = (stats.doorsJ || 0) + L.doors.filter(d => d.kind === 'jammed').length;
    }
    if (problems.length) { fails++; console.log(`Level ${levelNo} Seed ${seed}:`, problems.join(', ')); }
    stats.rooms += L.rooms.length; stats.props += L.props.length; stats.zombies += L.zombies.length;
    stats.ammo += L.loot.filter(l => l.type === 'ammo').reduce((a, l) => a + l.n, 0);
    stats.weapons = (stats.weapons || 0) + L.loot.filter(l => l.type === 'weapon').length;
  }
}
console.log(`${total - fails}/${total} Level ok · Ø ${(stats.rooms / total).toFixed(1)} Räume, ${(stats.props / total).toFixed(1)} Möbel, ${(stats.zombies / total).toFixed(1)} Zombies, ${(stats.ammo / total).toFixed(0)} Schuss, ${(stats.weapons / total).toFixed(1)} Waffen, Türen ${(stats.doorsN / total).toFixed(1)} normal / ${(stats.doorsJ / total).toFixed(1)} klemmend / ${(stats.locks / total).toFixed(1)} Schlösser · Ø ${(stats.ms / total).toFixed(1)} ms`);
console.log(`Kartenmodus ${JSON.stringify(stats.modes)} · Schatzräume Ø ${(stats.treasure / total).toFixed(2)} (leer ${stats.emptyT || 0}) · Schlüsselträger ${stats.carriers}`);
process.exit(fails ? 1 : 0);
