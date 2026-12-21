/* =========================================================
   Umgebung: Böden, Wände, Fenster, Türen, Wanddetails
   ---------------------------------------------------------
   Alles zusammengefügte Low-Poly-Geometrie mit Vertexfarben.
   Lampenlicht (auch Mondlicht durch Fenster) wird vorberechnet
   und wirkt nur im eigenen Raum.
   ========================================================= */
const FLOOR_STYLE = {
  flur: 'lino', buero: 'carpet', besprechung: 'planks', lager: 'concrete', kueche: 'tiles', wc: 'tiles', halle: 'concrete',
  patient: 'lino', op: 'tiles', wohnen: 'planks', schlafen: 'planks', bad: 'tiles', bunker: 'concrete'
};
const WALL_TINT = {
  flur: '#cdbf9f', buero: '#c9bea6', besprechung: '#bfae92', lager: '#a39b8c', kueche: '#c4bba4', wc: '#b3b8ad', halle: '#9d968a',
  patient: '#c4c6ba', op: '#b8bdb4', wohnen: '#c2ad8e', schlafen: '#b8a48c', bad: '#b0b6ad', bunker: '#8a8a80'
};
// untere Wandhälfte (Sockel) in manchen Räumen andersfarbig
const WAINSCOT = { flur: '#9c8664', buero: '#8f7f66', patient: '#7d9da0', op: '#7d9da0', kueche: '#8c8373', bad: '#6d8a93', wc: '#6d8a93', wohnen: '#6b5744', schlafen: '#6b5744', bunker: '#565c57' };
const DOOR_COL = { buero: '#9a663a', lager: '#596064', klinik: '#c6cfd2', wohnblock: '#6b4a30', bunker: '#4d5550' };

const _c = new THREE.Color();
const shade = (hex, k) => col(hex).clone().multiplyScalar(k);
// Viereck (p0..p3 gegen den Uhrzeigersinn von außen gesehen)
function quad(g, p0, p1, p2, p3, n, c) {
  for (const p of [p0, p1, p2, p0, p2, p3]) g._push(p[0], p[1], p[2], n[0], n[1], n[2], c);
}
// senkrechtes Rechteck auf einer Wandfläche: Mitte der Fläche (cx,cz), Normale n, Breite entlang der Wand u0..u1, Höhe y0..y1, Abstand off
function wallRect(g, cx, cz, n, u0, u1, y0, y1, off, c) {
  const tx = n[2], tz = -n[0];                       // Tangente, so dass die Wicklung zur Normale passt
  const ox = cx + n[0] * off, oz = cz + n[2] * off;
  quad(g, [ox + tx * u0, y0, oz + tz * u0], [ox + tx * u1, y0, oz + tz * u1], [ox + tx * u1, y1, oz + tz * u1], [ox + tx * u0, y1, oz + tz * u0], n, c);
}

/* ---------- Böden ---------- */
function buildFloor(L, fg, PR, roomAt) {
  const { W, H, grid, room } = L;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (grid[i] === C_WALL) continue;
    const rid = roomAt(x + 0.5, y + 0.5), rm = rid >= 0 ? L.rooms[rid] : null, kind = rm ? rm.kind : 'flur';
    const base = col(ROOM_KINDS[kind].floor).clone().multiplyScalar(1.35), style = FLOOR_STYLE[kind] || 'lino', door = room[i] === -2 || grid[i] === C_EXIT;
    fg.tag = rid;
    const cx = x + 0.5, cz = y + 0.5;
    if (door) { fg.flat(cx, 0, cz, 1, 1, shade('#3a3530', 1)); continue; }
    if (style === 'planks') {
      const along = rm && rm.x1 - rm.x0 >= rm.y1 - rm.y0;          // Dielen entlang der längeren Raumseite
      for (let k = 0; k < 4; k++) {
        const o = -0.375 + k * 0.25, kk = 0.86 + PR.next() * 0.24;
        const c = base.clone().multiplyScalar(kk);
        if (along) fg.flat(cx, 0, cz + o, 1, 0.235, c); else fg.flat(cx + o, 0, cz, 0.235, 1, c);
        // Stoßfugen versetzt
        const sj = ((x * 7 + y * 3 + k * 5) % 3) === 0;
        if (sj) { if (along) fg.flat(cx + 0.2, 0.006, cz + o, 0.015, 0.235, shade('#1e1812', 1)); else fg.flat(cx + o, 0.006, cz + 0.2, 0.235, 0.015, shade('#1e1812', 1)); }
      }
      fg.flat(cx, -0.01, cz, 1, 1, shade('#1e1812', 1));   // Fugen darunter (muss unter den Dielen liegen, sonst ist der Boden schwarz)
    } else if (style === 'tiles') {
      fg.flat(cx, -0.01, cz, 1, 1, shade('#2e3236', 1));            // Fugenmasse (darunter)
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
        const chk = (x * 2 + a + y * 2 + b) % 2, c = base.clone().multiplyScalar((chk ? 1.1 : 0.86) * (0.96 + PR.next() * 0.08));
        fg.flat(x + 0.25 + a * 0.5, 0, y + 0.25 + b * 0.5, 0.47, 0.47, c);
      }
    } else if (style === 'carpet') {
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) fg.flat(x + 0.25 + a * 0.5, 0, y + 0.25 + b * 0.5, 0.5, 0.5, base.clone().multiplyScalar(0.95 + PR.next() * 0.09));
      if (PR.chance(0.04)) fg.flat(cx + PR.float(-0.2, 0.2), 0.006, cz + PR.float(-0.2, 0.2), PR.float(0.3, 0.6), PR.float(0.2, 0.5), shade('#2a2622', 1), PR.float(0, 3));
    } else if (style === 'concrete') {
      for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) fg.flat(x + 0.25 + a * 0.5, 0, y + 0.25 + b * 0.5, 0.5, 0.5, base.clone().multiplyScalar(0.88 + PR.next() * 0.16));
      if (x % 4 === 0) fg.flat(x + 0.01, 0.006, cz, 0.02, 1, shade('#26282a', 1));        // Dehnungsfugen
      if (y % 4 === 0) fg.flat(cx, 0.006, y + 0.01, 1, 0.02, shade('#26282a', 1));
      if (PR.chance(0.05)) { const r = PR.float(0, 3); fg.flat(cx, 0.01, cz, 0.9, 0.018, shade('#1f2022', 1), r); fg.flat(cx + 0.25, 0.01, cz + 0.1, 0.4, 0.015, shade('#1f2022', 1), r + 0.6); }   // Riss
      if (PR.chance(0.04)) fg.flat(cx, 0.006, cz, PR.float(0.4, 0.8), PR.float(0.3, 0.6), shade('#1c1a17', 1), PR.float(0, 3));                                                // Ölfleck
    } else {
      fg.flat(cx, 0, cz, 1, 1, base.clone().multiplyScalar(0.96 + PR.next() * 0.06));
      if (PR.chance(0.08)) fg.flat(cx + PR.float(-0.3, 0.3), 0.006, cz + PR.float(-0.3, 0.3), PR.float(0.2, 0.5), 0.03, shade('#2a2c30', 1), PR.float(0, 3));   // Schrammen
    }
  }
  // Deko auf dem Boden
  for (const d of L.decor) {
    fg.tag = roomAt(d.x, d.y);
    const s = d.s;
    if (d.type === 'blood') {
      fg.flat(d.x, 0.016, d.y, 0.6 * s, 0.42 * s, '#3f0606', d.rot); fg.flat(d.x + 0.2 * s, 0.021, d.y + 0.1, 0.3 * s, 0.25 * s, '#560909', d.rot + 0.7);
      for (let k = 0; k < 4; k++) fg.flat(d.x + PR.float(-0.5, 0.5) * s, 0.026, d.y + PR.float(-0.5, 0.5) * s, 0.07, 0.07, '#4a0707', PR.float(0, 3));   // Spritzer
      if (PR.chance(0.4)) for (let k = 1; k < 5; k++) fg.flat(d.x + Math.cos(d.rot) * k * 0.35, 0.016, d.y + Math.sin(d.rot) * k * 0.35, 0.16, 0.1, '#3a0606', d.rot);   // Schleifspur
    } else if (d.type === 'stain') fg.flat(d.x, 0.014, d.y, 0.9 * s, 0.7 * s, '#2a251e', d.rot);
    else if (d.type === 'paper') { for (let k = 0; k < 3; k++) fg.flat(d.x + PR.float(-0.3, 0.3), 0.018 + k * 0.005, d.y + PR.float(-0.3, 0.3), 0.21, 0.29, PR.pick(['#d9d6cc', '#cfccc2', '#e6e2d6']), PR.float(0, 3)); }
    else {
      const r = PR.next();
      if (r < 0.3) fg.cyl(d.x, 0.06, d.y, 0.035, 0.12, PR.pick(['#a33', '#3a6ea5', '#c9a23a', '#bbb']), 6);                          // Dose
      else if (r < 0.5) { fg.cyl(d.x, 0.03, d.y, 0.04, 0.06, '#2d5a3a', 6); fg.box(d.x + 0.1, 0.03, d.y, 0.16, 0.05, 0.05, '#2d5a3a', d.rot); }   // umgekippte Flasche
      else if (r < 0.7) fg.box(d.x, 0.02, d.y, 0.4 * s, 0.03, 0.3 * s, '#9a7a52', d.rot);                                                   // Pappe
      else for (let k = 0; k < 4; k++) fg.box(d.x + PR.float(-0.2, 0.2), 0.02, d.y + PR.float(-0.2, 0.2), PR.float(0.04, 0.12), 0.04, PR.float(0.04, 0.1), PR.pick(['#6a6a66', '#55504a', '#7a7468']), PR.float(0, 3));   // Schutt
    }
  }
}

/* ---------- Wände, Fenster, Türen, Wanddetails ---------- */
// liefert zusätzliche Lichtquellen (Mondlicht an Fenstern) für den Licht-Bäcker
function buildWalls(L, wg, PR, roomAt) {
  const { W, H, grid } = L;
  const isWall = (x, y) => x < 0 || y < 0 || x >= W || y >= H || grid[y * W + x] === C_WALL;
  const top = col('#1a1d22'), outer = shade(L.theme.wall, 0.55);
  const moon = [];
  const doorAt = new Set(L.doors.map(d => d.y * W + d.x));
  const ex = L.exit;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[y * W + x] !== C_WALL) continue;
    const cx = x + 0.5, cz = y + 0.5, vary = 1 + PR.float(-0.04, 0.04);
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ax = x + nx, ay = y + nz;
      const fx = cx + nx * 0.5, fz = cz + nz * 0.5, n = [nx, 0, nz];
      if (ax < 0 || ay < 0 || ax >= W || ay >= H) { wg.tag = -1; wallRect(wg, fx, fz, n, -0.5, 0.5, 0, WALL_H, 0, outer); continue; }
      if (isWall(ax, ay)) continue;
      const rid = roomAt(ax + 0.5, ay + 0.5), kind = rid >= 0 ? L.rooms[rid].kind : 'flur';
      wg.tag = rid;
      const upper = shade(WALL_TINT[kind] || L.theme.wall, vary), lowerHex = WAINSCOT[kind];
      wallRect(wg, fx, fz, n, -0.5, 0.5, 0, 0.12, 0.012, shade('#2a2724', 1));          // Fußleiste
      if (lowerHex) {
        wallRect(wg, fx, fz, n, -0.5, 0.5, 0.12, 0.95, 0, shade(lowerHex, vary));
        wallRect(wg, fx, fz, n, -0.5, 0.5, 0.95, 1.0, 0.008, shade(lowerHex, 0.75));   // Abschlussleiste
        wallRect(wg, fx, fz, n, -0.5, 0.5, 1.0, WALL_H, 0, upper);
      } else wallRect(wg, fx, fz, n, -0.5, 0.5, 0.12, WALL_H, 0, upper);
      // Fenster in der Außenwand (nur echte Räume, nicht neben dem Ausgang)
      const border = x === 0 || y === 0 || x === W - 1 || y === H - 1;
      const alongWall = nx !== 0 ? [[x, y - 1], [x, y + 1]] : [[x - 1, y], [x + 1, y]];
      const solidAlong = alongWall.every(([qx, qy]) => isWall(qx, qy));
      if (border && kind !== 'flur' && solidAlong && Math.hypot(x - ex.x, y - ex.y) > 2 && PR.chance(0.32)) {
        wg.tag = rid;
        wallRect(wg, fx, fz, n, -0.38, 0.38, 0.85, 2.0, 0.015, shade('#2b2f36', 1));      // Rahmen
        wg.tag = -4;                                                                      // Glas: Mondlicht
        wallRect(wg, fx, fz, n, -0.32, 0.32, 0.91, 1.94, 0.02, shade('#2c3a58', 1));
        wg.tag = rid;
        wallRect(wg, fx, fz, n, -0.02, 0.02, 0.91, 1.94, 0.025, shade('#2b2f36', 1));    // Sprosse
        wallRect(wg, fx, fz, n, -0.32, 0.32, 1.4, 1.44, 0.025, shade('#2b2f36', 1));
        wallRect(wg, fx, fz, n, -0.42, 0.42, 0.8, 0.86, 0.05, shade('#3a3e45', 1));      // Fensterbank
        moon.push({ room: rid, x: fx + nx * 1.0, y: 1.3, z: fz + nz * 1.0, hex: '#6a86c8', I: 0.9 });
        continue;
      }
      // Wanddetails
      const r = PR.next();
      if (r < 0.05) {          // Blutschmiere
        wg.tag = rid;
        const u = PR.float(-0.3, 0.2), y0 = PR.float(0.3, 0.9);
        wallRect(wg, fx, fz, n, u, u + PR.float(0.15, 0.35), y0, y0 + PR.float(0.4, 0.9), 0.006, shade('#4a0808', 1));
        wallRect(wg, fx, fz, n, u + 0.05, u + 0.1, y0 - 0.25, y0, 0.006, shade('#3a0606', 1));
      } else if (r < 0.09 && (kind === 'buero' || kind === 'wohnen' || kind === 'schlafen' || kind === 'besprechung' || kind === 'flur')) {   // Bild / Poster
        wg.tag = rid;
        wallRect(wg, fx, fz, n, -0.24, 0.24, 1.2, 1.62, 0.01, shade('#2a2420', 1));
        wallRect(wg, fx, fz, n, -0.2, 0.2, 1.24, 1.58, 0.014, shade(PR.pick(['#6a8a9a', '#a07a4a', '#5a7a4a', '#8a5a5a', '#c9c0a0']), 1));
        wallRect(wg, fx, fz, n, -0.12, 0.08, 1.3, 1.45, 0.016, shade(PR.pick(['#d9d0b0', '#3a4a5a', '#7a3a2a']), 1));
      } else if (r < 0.11 && (kind === 'flur' || kind === 'lager' || kind === 'halle')) {   // Feuerlöscher
        wg.tag = rid;
        const px = fx + nx * 0.1, pz = fz + nz * 0.1;
        wg.cyl(px, 0.55, pz, 0.08, 0.5, '#a0201a', 8, '#1a1a1a');
        wg.box(px, 0.85, pz, 0.05, 0.1, 0.05, '#222');
      }
    }
    // Wandkrone (oben, dunkel)
    wg.tag = -1;
    quad(wg, [x, WALL_H, y], [x, WALL_H, y + 1], [x + 1, WALL_H, y + 1], [x + 1, WALL_H, y], [0, 1, 0], top);
  }
  // Türrahmen und offene Türblätter
  const dcol = DOOR_COL[L.themeId] || '#6b5038';
  for (const d of L.doors) {
    const x = d.x, y = d.y;
    wg.tag = d.a;
    const fr = shade(dcol, 0.6);
    if (d.o === 'v') {
      if (isWall(x, y - 1)) wg.box(x + 0.5, 1.05, y + 0.035, 1.05, 2.1, 0.07, fr);
      if (isWall(x, y + 1)) wg.box(x + 0.5, 1.05, y + 0.965, 1.05, 2.1, 0.07, fr);
    } else {
      if (isWall(x - 1, y)) wg.box(x + 0.035, 1.05, y + 0.5, 0.07, 2.1, 1.05, fr);
      if (isWall(x + 1, y)) wg.box(x + 0.965, 1.05, y + 0.5, 0.07, 2.1, 1.05, fr);
    }
    // offenes Türblatt an der Wand (nur bei einfachen Türen)
    const wide = doorAt.has((y - 1) * W + x) || doorAt.has((y + 1) * W + x) || doorAt.has(y * W + x - 1) || doorAt.has(y * W + x + 1);
    if (wide || d.kind !== 'none' || !PR.chance(0.5)) continue;   // echte Türen werden beweglich gebaut (render.js)
    const side = PR.chance(0.5) ? 1 : -1, c = shade(dcol, 0.95 + PR.next() * 0.1);
    if (d.o === 'v') {
      const px = side > 0 ? x + 1 + 0.03 : x - 0.03;
      wg.tag = side > 0 ? d.b : d.a;
      if (isWall(x, y - 1)) { wg.box(px, 1.02, y - 0.45, 0.05, 2.04, 0.88, c); wg.box(px + side * 0.04, 1.0, y - 0.8, 0.03, 0.05, 0.1, '#c9c2a6'); }
      else if (isWall(x, y + 1)) { wg.box(px, 1.02, y + 1.45, 0.05, 2.04, 0.88, c); wg.box(px + side * 0.04, 1.0, y + 1.8, 0.03, 0.05, 0.1, '#c9c2a6'); }
    } else {
      const pz = side > 0 ? y + 1 + 0.03 : y - 0.03;
      wg.tag = side > 0 ? d.b : d.a;
      if (isWall(x - 1, y)) { wg.box(x - 0.45, 1.02, pz, 0.88, 2.04, 0.05, c); wg.box(x - 0.8, 1.0, pz + side * 0.04, 0.1, 0.05, 0.03, '#c9c2a6'); }
      else if (isWall(x + 1, y)) { wg.box(x + 1.45, 1.02, pz, 0.88, 2.04, 0.05, c); wg.box(x + 1.8, 1.0, pz + side * 0.04, 0.1, 0.05, 0.03, '#c9c2a6'); }
    }
  }
  // Leuchtkörper der Lampen
  L.lamps.forEach((l, li) => {
    wg.tag = -1;
    if (l.side === 'n') { wg.box(l.x, 2.02, l.y + 0.02, 0.8, 0.12, 0.04, '#3a3d42'); wg.tag = -100 - li; wg.box(l.x, 2.02, l.y + 0.05, 0.74, 0.08, 0.06, l.color); }
    else { wg.box(l.x + 0.02, 2.02, l.y, 0.04, 0.12, 0.8, '#3a3d42'); wg.tag = -100 - li; wg.box(l.x + 0.05, 2.02, l.y, 0.06, 0.08, 0.74, l.color); }
  });
  wg.tag = -1;
  return moon;
}
