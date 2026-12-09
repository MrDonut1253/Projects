// Stresstest der Spiellogik ohne Grafik: ein einfacher Bot läuft durch viele Level.
// Aufruf: node letzter-ausgang/test/sim.test.js
const fs = require('fs'), path = require('path'), vm = require('vm');
const src = ['rng.js', 'weapons.js', 'levelgen.js', 'sim.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'src', f), 'utf8')).join('\n');
const ctx = { module: { exports: {} }, console, Math, Date };
vm.createContext(ctx);
vm.runInContext(src + '\n;globalThis.G = G; globalThis.simStartLevel = simStartLevel; globalThis.simUpdate = simUpdate; globalThis.triggerAlarm = triggerAlarm; globalThis.makeZombie = makeZombie;', ctx);
const { G } = ctx;
let wins = 0, deaths = 0, timeouts = 0, totalFrames = 0;
const t0 = Date.now();
for (let run = 0; run < 40; run++) {
  const lvl = 1 + (run % 10);
  ctx.simStartLevel(lvl, 1000 + run * 7919, { hp: 100, mag: 12, reserve: 60, bandages: 2 });
  const L = G.L;
  // Bot: folgt dem Wegfeld zur Schlüsselkarte bzw. zum Ausgang, schießt auf sichtbare Zombies
  // Ziele der Reihe nach: erreichbare Türschlüssel, dann Schlüsselkarte, dann Ausgang
  const targets = () => {
    const out = G.loot.filter(l => l.type === 'dkey' && !l.taken).map(l => ({ x: l.x, y: l.y }));
    const key = G.loot.find(l => l.type === 'key' && !l.taken);
    out.push(key ? { x: key.x, y: key.y } : { x: L.exit.x + 0.5, y: L.exit.y + 0.5 });
    return out;
  };
  const pass = j => {
    if (L.block[j] === 0) return true;
    const di = L.doorIdx[j]; if (di < 0) return false;
    const d = G.doors[di]; return d.open || d.kind !== 'locked' || !!G.keys[d.color];
  };
  // eigenes BFS-Feld zum Ziel
  const W = L.W, distTo = new Int32Array(W * L.H);
  let tgtCell = -1;
  const bfs = (tx, ty) => {
    distTo.fill(-1); const s = Math.floor(ty) * W + Math.floor(tx); distTo[s] = 0; const q = [s];
    for (let k = 0; k < q.length; k++) { const i = q[k]; for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < distTo.length && distTo[j] < 0 && pass(j)) { distTo[j] = distTo[i] + 1; q.push(j); } }
    tgtCell = s;
  };
  let frames = 0, cur = null;
  while (G.state === 'play' && frames < 60 * 240) {
    const p = G.p, cx = Math.floor(p.x), cy = Math.floor(p.y);
    let tg = null;
    if (frames % 30 === 0 || !cur) {
      for (const c of targets()) { bfs(c.x, c.y); if (distTo[cy * W + cx] >= 0) { tg = c; break; } }
      cur = tg || targets().pop();
    }
    tg = cur;
    let best = distTo[cy * W + cx], mx = tg.x - p.x, my = tg.y - p.y;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const v = distTo[(cy + dy) * W + cx + dx];
      if (v >= 0 && v < best) { best = v; mx = cx + dx + 0.5 - p.x; my = cy + dy + 0.5 - p.y; }
    }
    let aim = null, fire = false;
    let near = null, nd = 9;
    for (const z of G.zs) { if (z.dead || !z.inView) continue; const d = Math.hypot(z.x - p.x, z.y - p.y); if (d < nd) { nd = d; near = z; } }
    if (near) { const dx = near.x - p.x, dy = near.y - p.y, d = Math.hypot(dx, dy); aim = [dx / d, dy / d]; fire = true; }
    // wie ein Mensch: vor schweren Gegnern zurückweichen statt hineinzulaufen
    if (near && near.def.heavy && nd < 3.2) { mx = -aim[0] + (mx / (Math.hypot(mx, my) || 1)) * 0.3; my = -aim[1] + (my / (Math.hypot(mx, my) || 1)) * 0.3; }
    const m = Math.hypot(mx, my) || 1;
    ctx.simUpdate(1 / 60, { mx: mx / m, my: my / m, aim, fire, reload: false, heal: p.hp < 50, pickup: !!p.nearWeapon || (!!p.nearDoor && !p.nearDoor.open && frames % 20 === 0), swap: frames % 420 === 0, shove: nd < 1.0, knife: nd < 1.3 });
    // Ereignisse prüfen
    for (const e of G.ev) { if (Number.isNaN(e.x)) throw new Error('NaN in Ereignis ' + e.t); }
    G.ev.length = 0;
    for (const z of G.zs) if (!Number.isFinite(z.x) || !Number.isFinite(z.y)) throw new Error('Zombie-Position kaputt');
    if (!Number.isFinite(p.x)) throw new Error('Spieler-Position kaputt');
    // nicht in Wänden stecken
    const bi = Math.floor(p.y) * W + Math.floor(p.x);
    if (L.grid[bi] === 1) throw new Error(`Spieler steckt in einer Wand bei ${p.x},${p.y}`);
    for (const r of L.rects) if (p.x > r.x0 + 0.01 && p.x < r.x1 - 0.01 && p.y > r.y0 + 0.01 && p.y < r.y1 - 0.01) throw new Error(`Spieler steckt in einem Möbel bei ${p.x},${p.y}`);
    frames++;
  }
  totalFrames += frames;
  if (G.state === 'won') wins++; else if (G.state === 'dead') deaths++; else timeouts++;
  console.log(`Level ${lvl} [${L.keyMode}${L.treasure.length ? ' +Schatz' : ''}]: ${G.state.padEnd(5)} nach ${(frames / 60).toFixed(0)} s · Kills ${G.stats.kills} · Schüsse ${G.stats.shots} · Leben ${Math.round(G.p.hp)} · Zombies ${G.zs.length} · ${G.p.slots.filter(Boolean).map(w => w.id).join('+')} · Türen ${G.doors.filter(d => d.open).length}/${G.doors.length} offen · Schlüssel ${Object.keys(G.keys).join(',') || '-'}`);
}
console.log(`\nBot: ${wins} entkommen, ${deaths} gestorben, ${timeouts} Zeitlimit · ${(totalFrames / ((Date.now() - t0) / 1000)).toFixed(0)} Sim-Schritte/s`);
