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
    if (problems.length) { fails++; console.log(`Level ${levelNo} Seed ${seed}:`, problems.join(', ')); }
    stats.rooms += L.rooms.length; stats.props += L.props.length; stats.zombies += L.zombies.length;
    stats.ammo += L.loot.filter(l => l.type === 'ammo').reduce((a, l) => a + l.n, 0);
    stats.weapons = (stats.weapons || 0) + L.loot.filter(l => l.type === 'weapon').length;
  }
}
console.log(`${total - fails}/${total} Level ok · Ø ${(stats.rooms / total).toFixed(1)} Räume, ${(stats.props / total).toFixed(1)} Möbel, ${(stats.zombies / total).toFixed(1)} Zombies, ${(stats.ammo / total).toFixed(0)} Schuss, ${(stats.weapons / total).toFixed(1)} Waffen · Ø ${(stats.ms / total).toFixed(1)} ms`);
process.exit(fails ? 1 : 0);
