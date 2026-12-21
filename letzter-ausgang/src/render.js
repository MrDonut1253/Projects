/* =========================================================
   Grafik (three.js) – liest nur G, verändert die Logik nicht
   ---------------------------------------------------------
   · Low-Poly: alles aus Quadern/Zylindern, zu wenigen Meshes verschmolzen
   · Sicht wie in Project Zomboid: Die Augen der Figur sind eine Lichtquelle mit
     Schatten (Kegel nach vorne). Nur was die Figur sehen kann, ist hell; alles
     andere ist fast dunkel, neutral statt blau (Vorlage: Konzeptbild).
     Lampenlicht (vorberechnet) erscheint nur dort, wo man gerade hinsieht.
   · Nur Wände zwischen Kamera und Figur werden abgesenkt
   ========================================================= */
const WALL_H = 2.3, WALL_LOW = 0.3;
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s3 = new THREE.Vector3(), _p3 = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const R3 = {
  renderer: null, scene: null, camera: null, quality: 'high',
  az: Math.PI / 4, pitch: 1.08, dist: 17, cam: { x: 0, z: 0, lx: 0, lz: 0 }, shake: 0,
  level: null, levelGroup: null, walls: null, wallCells: [], zm: new Map(), lootObj: new Map(),
  player: null, exitObj: null, tracers: [], parts: [], decals: null, decalN: 0,
  laser: null, flashT: 0, vis: null
};
const COLS = {};
const col = hex => typeof hex !== 'string' ? hex : COLS[hex] || (COLS[hex] = new THREE.Color(hex));
const MATS = {};

function visMat(m) { return m; }
// Lampenlicht ist pro Vertex vorberechnet (Attribut emis) und wirkt wie zusätzliches Licht auf die Oberflächenfarbe
// Durchblick: Wände (und hohe Möbelteile) zwischen Kamera und Figur werden in einem weichen
// Kreis um die Figur durchsichtig. Nichts bewegt sich; Licht und Schatten bleiben unverändert.
const CUT_U = {
  uP: { value: new THREE.Vector2() }, uCD: { value: new THREE.Vector2(Math.SQRT1_2, Math.SQRT1_2) },
  uPS: { value: new THREE.Vector2(-9999, -9999) }, uR: { value: 100 }, uTime: { value: 0 }
};
// mode: 'floor' | 'props' | 'walls'
function bakedMat(mode) {
  const cut = mode !== 'floor';
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute vec3 emis;\nattribute float fl;\nvarying vec3 vEmis;\nvarying float vFl;\nvarying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vEmis = emis; vFl = fl; vWP = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
    Object.assign(sh.uniforms, CUT_U);
    let f = 'varying vec3 vEmis;\nvarying float vFl;\nvarying vec3 vWP;\nuniform float uTime;\n' + (cut ? 'uniform vec2 uP;\nuniform vec2 uCD;\nuniform vec2 uPS;\nuniform float uR;\n' : '') +
      `// flackernde Lampe: unruhig, ab und zu kurz aus
      float laFlick( float ph ) { float t = uTime + ph * 13.0; float b = 0.78 + 0.22 * sin( t * 17.0 ) * sin( t * 3.1 );
        float d = step( 0.9, fract( sin( floor( t * 6.0 ) * 12.9898 + ph * 7.0 ) * 43758.5453 ) ); return mix( b, 0.06, d ); }\n` + sh.fragmentShader;
    if (cut) f = f.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      { vec2 rel = vWP.xz - uP;
        float front = smoothstep( 0.15, 0.7, dot( rel, uCD ) );          // nur was vor der Figur (Richtung Kamera) steht
        float a = front * ( 1.0 - smoothstep( uR * 0.8, uR, length( gl_FragCoord.xy - uPS ) ) );
        ${mode === 'props' ? 'a *= smoothstep( 0.9, 1.2, vWP.y );' : ''}   // bei Möbeln nur hohe Teile
        float n = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
        if ( a > n ) discard; }`);
    sh.fragmentShader = f.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { // sichtbar = wird von Sichtkegel/Nahbereich direkt beleuchtet
        float irr = dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) / max( dot( diffuseColor.rgb, vec3( 0.333 ) ), 0.03 );
        float fix = step( 8.0, vEmis.r + vEmis.g + vEmis.b );                        // Leuchtkörper / Fensterglas
        float seen = clamp( irr * mix( 6.0, 60.0, fix ), 0.0, 1.0 );                  // Leuchtkörper: schon bei wenig Licht
        float flk = vFl > 0.0 ? laFlick( vFl ) : 1.0;
        reflectedLight.indirectDiffuse += vEmis * diffuseColor.rgb * seen * flk; }`);
  };
  m.customProgramCacheKey = () => 'baked-' + mode;
  return m;
}
// Lampen eines Raums leuchten nur Flächen in diesem Raum an (kein Licht durch Wände)
function makeBaker(L, extra) {
  const byRoom = new Map(), flickRoom = new Map();
  const add = (room, x, y, z, hex, I) => { if (!byRoom.has(room)) byRoom.set(room, []); byRoom.get(room).push({ x, y, z, c: col(hex), I }); };
  L.lamps.forEach((l, li) => {
    add(l.room, l.side === 'n' ? l.x : l.x + 0.9, 2.15, l.side === 'n' ? l.y + 0.9 : l.y, l.color, 2.2);
    if (l.flicker) flickRoom.set(l.room, 1 + li * 0.37);
  });
  for (const m of extra || []) add(m.room, m.x, m.y, m.z, m.hex, m.I);
  const ex = L.exit;
  add(L.exitRoom, ex.ix + 0.5, 1.6, ex.iy + 0.5, '#3dff7a', 1.2);
  const glass = col('#8fa8d8');
  return gb => {
    const n = gb.tags.length, e = new Float32Array(n * 3), fl = new Float32Array(n), P = gb.pos, N = gb.nor;
    for (let i = 0; i < n; i++) {
      const tg = gb.tags[i];
      if (tg <= -100) {                                            // Leuchtkörper einer Lampe
        const l = L.lamps[-100 - tg];
        e[i * 3] = e[i * 3 + 1] = e[i * 3 + 2] = 6;
        if (l && l.flicker) fl[i] = 1 + (-100 - tg) * 0.37;
        continue;
      }
      if (tg === -3) { e[i * 3] = e[i * 3 + 1] = e[i * 3 + 2] = 6; continue; }
      if (tg === -4) { e[i * 3] = 0.35; e[i * 3 + 1] = 0.5; e[i * 3 + 2] = 0.9; continue; }   // Fensterglas: nur ein leichter Nachthimmel-Schimmer
      const ls = byRoom.get(tg);
      if (!ls) continue;
      if (flickRoom.has(tg)) fl[i] = flickRoom.get(tg);
      const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
      for (const l of ls) {
        const dx = l.x - x, dy = l.y - y, dz = l.z - z, d = Math.hypot(dx, dy, dz);
        if (d > 7.5) continue;
        const ndl = Math.max(0, (dx * N[i * 3] + dy * N[i * 3 + 1] + dz * N[i * 3 + 2]) / (d || 1));
        const t = clamp((d - 4.5) / 3, 0, 1), fade = 1 - t * t * (3 - 2 * t);
        const f = l.I * (0.25 + 0.75 * ndl) / (1 + (d / 2.0) ** 2) * fade;
        e[i * 3] += l.c.r * f; e[i * 3 + 1] += l.c.g * f; e[i * 3 + 2] += l.c.b * f;
      }
    }
    gb.emis = e; gb.fl = fl;
    return gb;
  };
}
function matL(hex) { return MATS['l' + hex] || (MATS['l' + hex] = visMat(new THREE.MeshLambertMaterial({ color: hex }))); }
function matB(hex) { return MATS['b' + hex] || (MATS['b' + hex] = visMat(new THREE.MeshBasicMaterial({ color: hex }))); }

/* ---------- Geometrie-Baukasten: Quader & Zylinder mit Vertexfarben ---------- */
const BOX_FACES = (() => {
  const F = [];
  for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3;
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const p = [0, 0, 0]; p[ax] = s; p[u] = a; p[v] = b; return p; });
    const n = [0, 0, 0]; n[ax] = s;
    const e1 = [cs[1][0] - cs[0][0], cs[1][1] - cs[0][1], cs[1][2] - cs[0][2]], e2 = [cs[2][0] - cs[0][0], cs[2][1] - cs[0][1], cs[2][2] - cs[0][2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) cs.reverse();
    F.push({ n, cs, top: ax === 1 && s === 1 });
  }
  return F;
})();
class GB {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.tags = []; this.tag = -1; this.wc = null; this.cwc = [0, 0]; this.emis = null; this.at(0, 0, 0); }
  at(ox, oz, rot = 0, oy = 0) { this.ox = ox; this.oz = oz; this.oy = oy; this.rc = Math.cos(rot); this.rs = Math.sin(rot); return this; }
  _push(lx, ly, lz, nx, ny, nz, c) {
    const C = this.rc, S = this.rs;
    this.pos.push(this.ox + lx * C + lz * S, this.oy + ly, this.oz - lx * S + lz * C);
    this.nor.push(nx * C + nz * S, ny, -nx * S + nz * C);
    this.col.push(c.r, c.g, c.b);
    this.tags.push(this.tag);
    if (this.wc) this.wc.push(this.cwc[0], this.cwc[1]);
  }
  // Wandblock einer Zelle: nur Flächen, die man sehen kann; tagFor(nx, nz) liefert den Raum vor der Fläche (oder null = weglassen)
  wallCell(x, z, h, c, ct, tagFor) {
    this.cwc[0] = x; this.cwc[1] = z;
    for (const f of BOX_FACES) {
      if (f.n[1] < 0) continue;
      const tg = f.top ? -1 : tagFor(f.n[0], f.n[2]);
      if (tg === null) continue;
      this.tag = tg;
      const P = f.cs.map(([a, b, d]) => [x + a * 0.5, h / 2 + b * h / 2, z + d * 0.5]);
      for (const k of [0, 1, 2, 0, 2, 3]) this._push(P[k][0], P[k][1], P[k][2], f.n[0], f.n[1], f.n[2], f.top ? ct : c);
    }
    this.tag = -1;
    return this;
  }
  // Quader: Mitte (x,y,z), Größe (sx,sy,sz), eigene Drehung yaw; optional andere Farbe oben
  box(x, y, z, sx, sy, sz, hex, yaw = 0, topHex = null) {
    const c = col(hex), ct = topHex ? col(topHex) : c, yc = Math.cos(yaw), ys = Math.sin(yaw);
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    for (const f of BOX_FACES) {
      const cc = f.top ? ct : c;
      const nx = f.n[0] * yc + f.n[2] * ys, nz = -f.n[0] * ys + f.n[2] * yc;
      const P = f.cs.map(([a, b, d]) => { const px = a * hx, pz = d * hz; return [x + px * yc + pz * ys, y + b * hy, z - px * ys + pz * yc]; });
      for (const k of [0, 1, 2, 0, 2, 3]) this._push(P[k][0], P[k][1], P[k][2], nx, f.n[1], nz, cc);
    }
    return this;
  }
  cyl(x, y, z, r, h, hex, seg = 10, topHex = null) {
    const c = col(hex), ct = topHex ? col(topHex) : c, y0 = y - h / 2, y1 = y + h / 2;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * TAU, a1 = (i + 1) / seg * TAU, am = (a0 + a1) / 2;
      const x0 = x + Math.cos(a0) * r, z0 = z + Math.sin(a0) * r, x1 = x + Math.cos(a1) * r, z1 = z + Math.sin(a1) * r;
      const nx = Math.cos(am), nz = Math.sin(am);
      for (const [px, py, pz] of [[x0, y0, z0], [x1, y1, z1], [x1, y0, z1], [x0, y0, z0], [x0, y1, z0], [x1, y1, z1]]) this._push(px, py, pz, nx, 0, nz, c);
      for (const [px, pz] of [[x, z], [x1, z1], [x0, z0]]) this._push(px, y1, pz, 0, 1, 0, ct);
    }
    return this;
  }
  // flaches Rechteck auf Höhe y (zeigt nach oben)
  flat(x, y, z, sx, sz, hex, yaw = 0) {
    const c = col(hex), yc = Math.cos(yaw), ys = Math.sin(yaw), hx = sx / 2, hz = sz / 2;
    const P = [[-hx, -hz], [-hx, hz], [hx, hz], [hx, -hz]].map(([a, d]) => [x + a * yc + d * ys, z - a * ys + d * yc]);
    for (const k of [0, 1, 2, 0, 2, 3]) this._push(P[k][0], y, P[k][1], 0, 1, 0, c);
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.emis) g.setAttribute('emis', new THREE.BufferAttribute(this.emis, 3));
    if (this.fl) g.setAttribute('fl', new THREE.BufferAttribute(this.fl, 1));
    if (this.wc) g.setAttribute('wc', new THREE.Float32BufferAttribute(this.wc, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/* ---------- Möbel (lokal: Länge entlang x, Tiefe entlang z, Rückseite bei -z) ---------- */
const PROP_BUILD = {
  desk(g, L, D, R) {
    const wood = R.pick(['#8a6a4a', '#6f5a46', '#9b8b72', '#c9c3b6']), metal = '#3a3d42';
    g.box(0, 0.74, -0.05, L * 0.92, 0.05, 0.72, wood);
    for (const sx of [-1, 1]) g.box(sx * (L * 0.46 - 0.05), 0.36, -0.05, 0.05, 0.72, 0.66, metal);
    g.box(0, 0.45, -0.38, L * 0.85, 0.48, 0.03, wood);
    g.box(-0.3, 0.97, -0.25, 0.56, 0.34, 0.04, '#1b1e23').box(-0.3, 0.81, -0.27, 0.07, 0.1, 0.07, '#1b1e23');
    g.box(-0.3, 0.775, 0.02, 0.42, 0.02, 0.14, '#2a2b2e');
    g.box(0.45, 0.772, -0.08, 0.24, 0.012, 0.32, '#e8e6df', R.float(-0.3, 0.3));
    if (R.chance(0.5)) g.box(0.6, 0.83, 0.12, 0.08, 0.1, 0.08, R.pick(['#c0392b', '#ecf0f1', '#2c3e50']));
    const cx = R.float(-0.3, 0.4), ry = R.float(-0.6, 0.6);
    if (R.chance(0.8)) {
      g.box(cx, 0.46, 0.42, 0.46, 0.07, 0.44, '#2b2e35', ry).box(cx, 0.23, 0.42, 0.05, 0.45, 0.05, '#222');
      const bx = cx + Math.sin(ry) * 0.22, bz = 0.42 + Math.cos(ry) * 0.22;
      g.box(bx, 0.78, bz, 0.44, 0.5, 0.06, '#2b2e35', ry);
    } else g.box(cx + 0.3, 0.2, 0.5, 0.46, 0.4, 0.44, '#2b2e35', 1.3);   // umgekippter Stuhl
  },
  table(g, L, D, R) {
    const wood = R.pick(['#7b5b3e', '#a08566', '#5e4b3a']);
    g.box(0, 0.74, 0, L * 0.88, 0.06, D * 0.58, wood);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(sx * L * 0.38, 0.36, sz * D * 0.22, 0.06, 0.72, 0.06, '#3a3d42');
    for (const sx of [-0.45, 0.45]) for (const sz of [-1, 1]) {
      if (R.chance(0.2)) continue;
      const ry = R.float(-0.3, 0.3);
      g.box(sx, 0.45, sz * 0.72, 0.42, 0.06, 0.4, '#3b3f47', ry).box(sx, 0.72, sz * 0.92, 0.42, 0.5, 0.06, '#3b3f47', ry).box(sx, 0.22, sz * 0.72, 0.05, 0.44, 0.05, '#222');
    }
  },
  shelf(g, L, D, R) {
    const m = R.pick(['#6c7178', '#7a6a55', '#4f5660']);
    for (const sx of [-1, 1]) g.box(sx * (L / 2 - 0.05), 0.95, -0.2, 0.05, 1.9, 0.52, m);
    for (const y of [0.08, 0.52, 0.96, 1.4, 1.86]) g.box(0, y, -0.2, L - 0.08, 0.04, 0.5, m);
    for (const y of [0.1, 0.54, 0.98, 1.42]) {
      let x = -L / 2 + 0.12;
      while (x < L / 2 - 0.25) {
        const w = R.float(0.12, 0.4), h = R.float(0.16, 0.36);
        if (R.chance(0.75)) g.box(x + w / 2, y + 0.02 + h / 2, -0.2, w - 0.03, h, R.float(0.25, 0.42), R.pick(['#a67c52', '#c0392b', '#2c5f8a', '#d8d2c0', '#3d6b3d', '#8a8a8a', '#e0b040']));
        x += w;
      }
    }
  },
  rack(g, L, D, R) {
    const up = R.pick(['#2f5fa0', '#c8742a', '#3b7a52']), beam = '#d0882f';
    for (const sx of [-1, 0, 1]) for (const sz of [-0.4, 0.38]) g.box(sx * (L / 2 - 0.06), 1.05, sz, 0.07, 2.1, 0.07, up);
    for (const y of [0.15, 1.0, 1.85]) for (const sz of [-0.4, 0.38]) g.box(0, y, sz, L - 0.1, 0.08, 0.06, beam);
    for (const y of [0.19, 1.04, 1.89]) {
      if (y > 1.5 && R.chance(0.4)) continue;
      for (let k = 0; k < 3; k++) {
        if (R.chance(0.25)) continue;
        const h = R.float(0.4, 0.75), w = R.float(0.6, 0.85);
        g.box(-L / 3 + k * L / 3 + R.float(-0.08, 0.08), y + 0.04 + h / 2, 0, w, h, 0.7, R.pick(['#a67c52', '#b58a5c', '#8f6a45', '#9d7b56']), R.float(-0.1, 0.1), '#c29a6a');
      }
    }
  },
  locker(g, L, D, R) {
    const c = R.pick(['#5b6e7f', '#6f7c5e', '#7f6a5b', '#8a8f96']);
    g.box(0, 0.95, -0.18, 0.86, 1.9, 0.6, c);
    g.box(0, 0.95, 0.125, 0.02, 1.78, 0.01, '#2a2d31');
    for (const sx of [-0.22, 0.22]) { g.box(sx, 1.62, 0.125, 0.24, 0.12, 0.01, '#2a2d31'); g.box(sx + (sx < 0 ? 0.16 : -0.16), 1.0, 0.13, 0.03, 0.1, 0.02, '#bbb'); }
  },
  cabinet(g, L, D, R) {
    const c = R.pick(['#8a8f96', '#a49b87', '#6b5b4a', '#d6d3cc']);
    g.box(0, 0.43, -0.15, 0.86, 0.86, 0.62, c);
    for (const y of [0.25, 0.55]) g.box(0, y, 0.165, 0.8, 0.015, 0.01, '#2e3135');
    if (R.chance(0.5)) g.box(R.float(-0.2, 0.2), 0.93, -0.15, 0.3, 0.12, 0.22, R.pick(['#d9d9d9', '#3a6ea5', '#a33']));
  },
  crate(g, L, D, R) {
    const w = R.pick(['#9a7448', '#8a6a42', '#a8875a']), yaw = R.float(-0.25, 0.25);
    g.box(0, 0.4, 0, 0.8, 0.8, 0.8, w, yaw, '#b8956a');
    g.box(0, 0.4, 0, 0.83, 0.1, 0.83, '#6f5434', yaw);
  },
  crates(g, L, D, R) {
    const w = R.pick(['#9a7448', '#8a6a42', '#a8875a']);
    g.box(0, 0.42, 0, 0.84, 0.84, 0.84, w, R.float(-0.1, 0.1), '#b8956a');
    g.box(R.float(-0.08, 0.08), 1.18, R.float(-0.08, 0.08), 0.68, 0.68, 0.68, w, R.float(-0.5, 0.5), '#b8956a');
    if (R.chance(0.5)) g.box(0, 1.7, 0, 0.42, 0.36, 0.42, '#a67c52', R.float(0, 1));
  },
  pallet(g, L, D, R) {
    g.box(0, 0.07, 0, L * 0.9, 0.14, D * 0.9, '#9b7a50');
    const lv = R.int(1, 2);
    for (let y = 0; y < lv; y++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      if (R.chance(0.15)) continue;
      g.box(sx * 0.42, 0.14 + 0.25 + y * 0.5, sz * 0.42, 0.8, 0.48, 0.8, R.pick(['#a67c52', '#b58a5c', '#8f6a45']), R.float(-0.05, 0.05), '#c29a6a');
    }
  },
  bed(g, L, D, R, th) {
    const hosp = th === 'klinik';
    g.box(0, 0.28, 0, L * 0.94, 0.3, 0.9, hosp ? '#c9ced2' : '#6b4f3a');
    g.box(0, 0.48, 0, L * 0.9, 0.14, 0.86, '#e4e7ea');
    g.box(-L / 2 + 0.28, 0.6, 0, 0.32, 0.1, 0.6, '#f4f4f4');
    g.box(0.22, 0.57, 0.01, L * 0.58, 0.05, 0.88, hosp ? '#8fb3c4' : R.pick(['#7a3b3b', '#3e5468', '#5d6b3d', '#8a7a5a']));
    g.box(-L / 2 + 0.04, 0.6, 0, 0.06, 0.65, 0.9, hosp ? '#a7adb2' : '#5a4232');
    if (R.chance(0.3)) g.flat(0.3, 0.6, 0.1, 0.4, 0.3, '#6e1010', R.float(0, 3));
  },
  sofa(g, L, D, R) {
    const c = R.pick(['#5b4a6e', '#6e4a3e', '#3e5a6e', '#6b6b5a']);
    g.box(0, 0.24, 0.05, L * 0.95, 0.36, 0.8, c);
    g.box(0, 0.62, -0.3, L * 0.95, 0.5, 0.2, c);
    for (const sx of [-1, 1]) g.box(sx * (L * 0.475 - 0.1), 0.48, 0.05, 0.2, 0.3, 0.8, c);
    g.box(-0.4, 0.46, 0.08, 0.7, 0.1, 0.6, c).box(0.4, 0.46, 0.08, 0.7, 0.1, 0.6, c);
  },
  counter(g, L, D, R) {
    g.box(0, 0.44, -0.1, L, 0.88, 0.7, R.pick(['#d9d4c8', '#b8bfc6', '#8a6a4a']));
    g.box(0, 0.9, -0.1, L, 0.05, 0.72, '#3d3d3d');
    g.box(-0.4, 0.93, -0.1, 0.5, 0.02, 0.38, '#9aa0a6');
    for (const sx of [0.3, 0.62]) for (const sz of [-0.28, 0.06]) g.box(sx, 0.93, sz, 0.18, 0.015, 0.18, '#151515');
  },
  fridge(g) {
    g.box(0, 0.9, -0.15, 0.8, 1.8, 0.68, '#e3e3df');
    g.box(0.3, 1.1, 0.2, 0.04, 0.5, 0.04, '#8a8a8a').box(0, 1.28, 0.19, 0.8, 0.02, 0.01, '#9a9a9a');
  },
  toilet(g, L, D, R) {
    g.box(0, 0.2, -0.05, 0.38, 0.4, 0.52, '#efefef').box(0, 0.55, -0.34, 0.44, 0.38, 0.17, '#efefef').box(0, 0.42, 0.0, 0.4, 0.04, 0.44, '#e0e0e0');
    g.box(0.47, 0.9, -0.05, 0.04, 1.7, 0.9, '#6f8290');
  },
  barrel(g, L, D, R) {
    const c = R.pick(['#2f6b3a', '#8a2f2a', '#2f4f8a', '#6d6d6d', '#a8862a']);
    g.cyl(0, 0.45, 0, 0.32, 0.9, c, 10, '#333');
    g.cyl(0, 0.2, 0, 0.335, 0.05, '#222', 10).cyl(0, 0.68, 0, 0.335, 0.05, '#222', 10);
  },
  plant(g, L, D, R) {
    g.cyl(0, 0.2, 0, 0.2, 0.4, '#7a4b32', 8, '#3a2a1e');
    const dead = R.chance(0.5), lc = dead ? '#6b6a3a' : '#3f7a3a';
    g.box(0, 0.65, 0, 0.06, 0.6, 0.06, '#4a3a22');
    for (let k = 0; k < 6; k++) g.box(Math.cos(k) * 0.15, 0.6 + k * 0.08, Math.sin(k) * 0.15, 0.4, 0.04, 0.12, lc, k * 1.1);
  },
  optable(g, L, D, R) {
    g.box(0, 0.4, 0, 0.4, 0.8, 0.4, '#8a9499').box(0, 0.84, 0, L * 0.85, 0.08, 0.7, '#b8c7cc').box(0, 0.9, 0, L * 0.8, 0.02, 0.72, '#6fa8b8');
    g.box(0.75, 0.75, 0.5, 0.4, 0.04, 0.3, '#c0c6c9').box(0.75, 0.37, 0.5, 0.04, 0.74, 0.04, '#888');
    if (R.chance(0.6)) g.flat(0, 0.915, 0.1, 0.5, 0.35, '#7a0f0f', R.float(0, 3));
  },
  bunk(g, L, D, R) {
    const m = '#4c5a42';
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(sx * (L / 2 - 0.06), 0.9, sz * 0.38, 0.06, 1.8, 0.06, m);
    for (const y of [0.42, 1.38]) { g.box(0, y, 0, L * 0.92, 0.08, 0.8, m); g.box(0, y + 0.08, 0, L * 0.88, 0.1, 0.76, '#7d8466'); }
  }
};

/* ---------- Figuren ---------- */
const GEO = {}, GHOST_MATS = {};
const gBox = (x, y, z) => { const k = x + ',' + y + ',' + z; return GEO[k] || (GEO[k] = new THREE.BoxGeometry(x, y, z)); };
// Waffen im Arm-Koordinatensystem: Lauf entlang -y (beim Zielen nach vorne), +z = oben
function gunParts(g, look) {
  const blk = '#1a1b1e', dk = '#2a2b2e', wood = '#6b4423';
  switch (look) {
    case 'magnum': g.box(0, -0.74, 0.05, 0.07, 0.4, 0.09, '#8d9096').box(0, -0.6, 0.05, 0.11, 0.12, 0.12, '#6b6e73').box(0, -0.55, -0.07, 0.06, 0.08, 0.13, '#5a3a22'); break;
    case 'shotgun': g.box(0, -0.68, 0.03, 0.08, 0.28, 0.12, '#222').box(0, -1.05, 0.06, 0.05, 0.56, 0.05, '#2a2a2c').box(0, -0.95, -0.01, 0.07, 0.2, 0.07, wood).box(0, -0.48, -0.03, 0.07, 0.22, 0.11, wood); break;
    case 'double': g.box(-0.026, -1.0, 0.05, 0.045, 0.6, 0.045, '#2a2a2c').box(0.026, -1.0, 0.05, 0.045, 0.6, 0.045, '#2a2a2c').box(0, -0.68, 0.02, 0.09, 0.22, 0.11, '#3a3a3c').box(0, -0.85, -0.01, 0.08, 0.16, 0.06, wood).box(0, -0.48, -0.03, 0.07, 0.24, 0.11, wood); break;
    case 'smg': g.box(0, -0.72, 0.04, 0.08, 0.34, 0.13, '#26272b').box(0, -0.68, -0.11, 0.05, 0.07, 0.18, dk).box(0, -0.93, 0.06, 0.04, 0.12, 0.04, blk); break;
    case 'smgsd': g.box(0, -0.72, 0.04, 0.08, 0.34, 0.13, '#26272b').box(0, -0.68, -0.11, 0.05, 0.07, 0.18, dk).box(0, -1.07, 0.06, 0.065, 0.36, 0.065, '#3a3b3f'); break;
    case 'rifle': g.box(0, -0.76, 0.04, 0.08, 0.46, 0.13, '#2d3027').box(0, -0.68, -0.13, 0.05, 0.09, 0.2, '#1f2020').box(0, -1.13, 0.06, 0.04, 0.3, 0.04, blk).box(0, -0.45, 0.02, 0.07, 0.2, 0.12, '#2d3027').box(0, -0.8, 0.13, 0.03, 0.12, 0.04, blk); break;
    case 'sniper': g.box(0, -0.8, 0.03, 0.07, 0.62, 0.11, '#5a3f26').box(0, -1.28, 0.06, 0.04, 0.36, 0.04, '#222').box(0, -0.82, 0.16, 0.06, 0.32, 0.06, '#111').box(0, -0.68, 0.11, 0.03, 0.05, 0.06, '#111'); break;
    default: g.box(0, -0.66, 0.04, 0.07, 0.3, 0.12, blk).box(0, -0.56, -0.07, 0.06, 0.08, 0.13, dk);
  }
  return g;
}
// Waffe am Boden (liegend)
function floorGunGeo(look) {
  return GEO['floor-' + look] || (GEO['floor-' + look] = (() => {
    const g = gunParts(new GB(), look).build();
    g.rotateX(-Math.PI / 2); g.computeBoundingBox();
    const b = g.boundingBox;
    g.translate(-(b.min.x + b.max.x) / 2, -b.min.y + 0.01, -(b.min.z + b.max.z) / 2);
    return g;
  })());
}
// Figuren & Animation: siehe chars.js

/* ---------- Leucht-Sprite ---------- */
let GLOW_TEX = null;
function glowTex() {
  if (GLOW_TEX) return GLOW_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return GLOW_TEX = new THREE.CanvasTexture(c);
}
function glowAt(hex, size, op, y) { const s = glowSprite(hex, size, op); s.position.y = y; return s; }
function glowSprite(hex, size, op = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: hex, transparent: true, opacity: op, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.scale.set(size, size, 1);
  return s;
}
function textTex(text, bg, fg, w = 256, h = 96, font = 'bold 58px Arial') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w / 2, h / 2 + 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ---------- Initialisierung ---------- */
function r3Init(canvas) {
  try { R3.quality = localStorage.getItem('la-quality') || 'high'; } catch (e) { }
  const r = R3.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;   // gilt nur ohne Nachbearbeitung
  postInit();
  const scene = R3.scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');
  R3.camera = new THREE.PerspectiveCamera(36, 1, 3, 90);   // Nahebene nicht zu klein: sonst flimmern dicht übereinander liegende Flächen
  R3.hemi = new THREE.HemisphereLight('#7a7468', '#141210', 1.0);   // was man nicht sieht: dunkel, aber Wände und Möbel zu erahnen (Konzeptbild 1)
  scene.add(R3.hemi);
  // Taschenlampe
  // Sichtkegel + Taschenlampe in einem: breiter Kegel, in der Mitte heller
  const fl = R3.flash = new THREE.SpotLight('#ffdcae', 26, VIEW_R + 2, VIEW_HALF, 0.7, 1.0);   // warmes Lampenlicht
  fl.castShadow = true; fl.shadow.camera.near = 0.15; fl.shadow.camera.far = 25; fl.shadow.bias = -0.0005; fl.shadow.normalBias = 0.02;
  scene.add(fl, fl.target);
  // Effekte
  const trMat = () => new THREE.MeshBasicMaterial({ color: '#ffcf70', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  for (let i = 0; i < 10; i++) { const m = new THREE.Mesh(gBox(1, 1, 1), trMat()); m.visible = false; scene.add(m); R3.tracers.push({ m, t: 0 }); }
  R3.laser = new THREE.Mesh(gBox(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  R3.laser.visible = false; scene.add(R3.laser);
  R3.laserDot = glowSprite('#ff2a2a', 0.35, 0.8); R3.laserDot.visible = false; scene.add(R3.laserDot);
  R3.flashSprite = glowSprite('#ffb04a', 1.2, 0); scene.add(R3.flashSprite);
  R3.partIM = new THREE.InstancedMesh(gBox(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 220);
  R3.partIM.count = 0; R3.partIM.frustumCulled = false; scene.add(R3.partIM);
  R3.partIM.setColorAt(0, col('#ffffff'));
  const dg = new THREE.CircleGeometry(0.5, 9); dg.rotateX(-Math.PI / 2);
  R3.decals = new THREE.InstancedMesh(dg, visMat(new THREE.MeshLambertMaterial({ color: '#5c0808', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })), 260);
  R3.decals.count = 0; R3.decals.frustumCulled = false; scene.add(R3.decals);
  fxInit(scene);
  // Spieler
  R3.player = makePlayerModel();
  scene.add(R3.player.root);
  r3ApplyQuality();
  r3Resize();
}
// Auflösung passt sich automatisch an: wird es ruckelig, rendert das Spiel mit weniger Pixeln
const DYN = { pr: 1, max: 1, min: 0.75, acc: 0, n: 0, t: 0, cool: 0 };
function r3ApplyQuality() {
  const hi = R3.quality === 'high', dpr = window.devicePixelRatio || 1;
  POST.on = hi && POST.ok;
  DYN.max = hi ? Math.min(dpr, 1.5) : 1;
  DYN.min = hi ? 0.85 : 0.7;
  DYN.pr = hi ? Math.min(dpr, 1.25) : 0.85;
  R3.flash.shadow.mapSize.set(hi ? 1024 : 512, hi ? 1024 : 512);
  if (R3.flash.shadow.map) { R3.flash.shadow.map.dispose(); R3.flash.shadow.map = null; }
  r3Resize();
}
function r3Resize() {
  const w = window.innerWidth, h = window.innerHeight;
  R3.renderer.setPixelRatio(DYN.pr);
  R3.renderer.setSize(w, h);
  R3.camera.aspect = w / h; R3.camera.updateProjectionMatrix();
  R3.dist = 17 * Math.max(1, Math.pow(1.35 / (w / h), 0.8));   // etwas weiter weg und steiler: man sieht mehr
  if (Math.min(w, h) < 500) R3.dist *= 0.88;                    // Handy: etwas näher, sonst sind die Figuren winzig
  postResize();
}
// rawDt: echte Zeit seit dem letzten Bild (ungekappt)
function r3AdaptResolution(rawDt) {
  if (rawDt > 0.25) return;                 // Tab war im Hintergrund o. Ä.
  DYN.acc += rawDt; DYN.n++; DYN.t += rawDt; DYN.cool -= rawDt;
  if (DYN.t < 1.5) return;
  const avg = DYN.acc / DYN.n;
  DYN.acc = 0; DYN.n = 0; DYN.t = 0;
  let pr = DYN.pr;
  if (avg > 1 / 50) pr = Math.max(DYN.min, pr - 0.15);                       // unter ~50 FPS: runter
  else if (avg < 1 / 58 && DYN.cool <= 0) { pr = Math.min(DYN.max, pr + 0.1); DYN.cool = 6; }   // stabil 60: vorsichtig hoch
  if (Math.abs(pr - DYN.pr) > 0.01) { DYN.pr = pr; r3Resize(); }
}

/* ---------- Level aufbauen ---------- */
function r3Clear() {
  if (R3.levelGroup) {
    R3.levelGroup.traverse(o => { if (o.geometry && !Object.values(GEO).includes(o.geometry)) o.geometry.dispose(); });
    R3.scene.remove(R3.levelGroup);
  }
  for (const m of R3.zm.values()) { R3.scene.remove(m.root); if (m.bar) R3.scene.remove(m.bar); disposeHuman(m); }
  R3.zm.clear(); R3.lootObj.clear();
  R3.decalN = 0; R3.decals.count = 0; R3.parts.length = 0;
  fxClear();
}
function r3BuildLevel(L) {
  r3Clear();
  R3.level = L;
  const grp = R3.levelGroup = new THREE.Group();
  R3.scene.add(grp);
  const { W, H, grid, room } = L;
  const PR = makeRng(L.seed ^ 0x5bd1e995);
  const roomAt = (x, y) => {
    const i = Math.floor(y) * W + Math.floor(x);
    let r = room[i];
    if (r === -2) r = room[i - 1] >= 0 ? room[i - 1] : room[i - W] >= 0 ? room[i - W] : room[i + 1] >= 0 ? room[i + 1] : room[i + W];
    if (grid[i] === C_EXIT) r = L.exitRoom;
    return r;
  };

  // Wände zuerst: liefern das Mondlicht der Fenster für den Licht-Bäcker
  const wg = new GB();
  const moon = buildWalls(L, wg, PR, roomAt);
  const bake = makeBaker(L, moon);
  // Boden
  const fg = new GB();
  buildFloor(L, fg, PR, roomAt);
  const floor = new THREE.Mesh(bake(fg).build(), bakedMat('floor'));
  floor.receiveShadow = true; grp.add(floor);

  // Möbel
  const pg = new GB();
  for (const p of L.props) {
    const def = PROP_DEFS[p.type];
    pg.at(p.cx, p.cy, p.rot); pg.tag = p.room;
    PROP_BUILD[p.type](pg, def.w, def.h, makeRng(Math.floor(p.v * 4294967296)), L.themeId);
  }
  // Türschwellen
  pg.at(0, 0, 0);
  for (const d of L.doors) (pg.tag = d.a, pg).box(d.x + 0.5, 0.01, d.y + 0.5, d.o === 'v' ? 0.3 : 1, 0.02, d.o === 'v' ? 1 : 0.3, '#2a2522');
  const props = new THREE.Mesh(bake(pg).build(), bakedMat('props'));
  props.castShadow = true; props.receiveShadow = true; grp.add(props);

  // Wände: ein Mesh, Lampenlicht vorberechnet, Durchblick vor der Figur im Shader
  const walls = new THREE.Mesh(bake(wg).build(), bakedMat('walls'));
  walls.castShadow = true; walls.receiveShadow = true;
  grp.add(walls);

  // Notausgang
  const ex = L.exit, eg = new THREE.Group();
  eg.position.set(ex.x + 0.5, 0, ex.y + 0.5);
  eg.rotation.y = { n: 0, w: Math.PI / 2, s: Math.PI, e: -Math.PI / 2 }[ex.side];
  const fr = new GB();
  fr.box(-0.45, WALL_H / 2, 0, 0.1, WALL_H, 1, '#55595f').box(0.45, WALL_H / 2, 0, 0.1, WALL_H, 1, '#55595f').box(0, 2.2, 0, 1, 0.2, 1, '#55595f', 0, '#1d2026');
  const frame = new THREE.Mesh(fr.build(), visMat(new THREE.MeshLambertMaterial({ vertexColors: true, color: L.theme.wall })));
  frame.castShadow = true; eg.add(frame);
  const door = new THREE.Mesh(gBox(0.8, 2.1, 0.08), matL('#7a1f1a'));
  door.position.set(0, 1.05, 0.3); eg.add(door);
  const bar = new THREE.Mesh(gBox(0.6, 0.06, 0.06), matL('#c8c8c8')); bar.position.set(0, 1.0, 0.37); eg.add(bar);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.28), visMat(new THREE.MeshBasicMaterial({ map: textTex('AUSGANG', '#0d7a2c', '#ffffff') })));
  sign.position.set(0, 2.36, 0.52); eg.add(sign);
  grp.add(eg);
  R3.exitObj = { g: eg, door, bar, sign, open: 0 };

  for (const l of G.loot) makeLootObj(l);
  buildDoors();
  // Kamera sofort auf den Spieler
  R3.cam.x = G.p.x; R3.cam.z = G.p.y; R3.cam.lx = 0; R3.cam.lz = 0;
  r3Precompile();
}

function makeLootObj(l) {
  const o = new THREE.Group();
  if (l.type === 'ammo') {
    const kind = l.ammo || 'p', body = { p: '#4b5a2f', s: '#7a2a20', r: '#3a4a5a' }[kind], top = { p: '#6b7a3f', s: '#9a3a2c', r: '#55677a' }[kind];
    const g2 = new GB(); g2.box(0, 0.09, 0, 0.36, 0.18, 0.24, body, Math.random() * 3, top); g2.box(0, 0.185, 0, 0.2, 0.01, 0.1, '#d9b23a');
    o.add(new THREE.Mesh(g2.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    o.add(glowAt('#ffb84a', 0.9, 0.5, 0.2));
  } else if (l.type === 'bandage') {
    const g2 = new GB(); g2.box(0, 0.06, 0, 0.32, 0.12, 0.24, '#eeeeee'); g2.box(0, 0.125, 0, 0.18, 0.01, 0.05, '#d02020').box(0, 0.125, 0, 0.05, 0.01, 0.16, '#d02020');
    o.add(new THREE.Mesh(g2.build(), new THREE.MeshLambertMaterial({ vertexColors: true })));
    o.add(glowAt('#ff6060', 0.9, 0.5, 0.2));
  } else if (l.type === 'dkey') {
    const kc = KEY_COL[l.color], g2 = new GB();
    g2.cyl(0, 0.02, -0.08, 0.06, 0.025, kc, 10).box(0, 0.02, 0.04, 0.03, 0.02, 0.18, kc).box(0.03, 0.02, 0.11, 0.05, 0.02, 0.03, kc).box(0.03, 0.02, 0.07, 0.04, 0.02, 0.025, kc);
    const km = new THREE.Mesh(g2.build(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: shade(kc, 0.25) }));
    km.position.y = 0.3; o.add(km); o.userData.dkey = km;
    o.add(glowAt(kc, 1.3, 0.85, 0.3));
  } else if (l.type === 'knife') {
    const g2 = new GB(); g2.box(0.07, 0.02, 0, 0.24, 0.02, 0.05, '#c9ced4').box(-0.1, 0.025, 0, 0.11, 0.035, 0.045, '#2a1e14');
    const km = new THREE.Mesh(g2.build(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1a2430' }));
    km.rotation.y = Math.random() * TAU; o.add(km);
    o.add(glowAt('#cfe8ff', 1.1, 0.7, 0.12));
  } else if (l.type === 'weapon') {
    const gm = new THREE.Mesh(floorGunGeo(WEAPONS[l.weapon].look), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#1a2430' }));
    gm.rotation.y = Math.random() * TAU; o.add(gm); o.userData.gun = gm;
    o.add(glowAt('#8fd0ff', 1.5, 0.7, 0.15));
  } else {
    const card = new THREE.Mesh(gBox(0.32, 0.02, 0.2), matB('#ffd21a'));
    card.position.y = 0.5; o.add(card); o.userData.card = card;
    const stripe = new THREE.Mesh(gBox(0.33, 0.025, 0.05), matB('#222')); stripe.position.set(0, 0.5, 0.04); o.add(stripe); o.userData.stripe = stripe;
    o.add(glowAt('#ffd21a', 1.6, 0.9, 0.5));
  }
  o.position.set(l.x, 0, l.y);
  R3.levelGroup.add(o);
  R3.lootObj.set(l.id, o);
  return o;
}

// Fertig umgefallene Leiche zu einem einzigen Mesh verschmelzen (1 statt 12 Zeichenaufrufe)
function bakeCorpse(m) {
  m.root.updateMatrixWorld(true);
  const parts = [];
  let n = 0;
  m.root.traverse(o => { if (o.isMesh && o.material === m.mat && o.geometry.attributes.position) { parts.push(o); n += o.geometry.attributes.position.count; } });
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), colA = new Float32Array(n * 3);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let k = 0;
  for (const o of parts) {
    const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color;
    nm.getNormalMatrix(o.matrixWorld);
    for (let i = 0; i < P.count; i++, k++) {
      v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); pos[k * 3] = v.x; pos[k * 3 + 1] = v.y; pos[k * 3 + 2] = v.z;
      v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[k * 3] = v.x; nor[k * 3 + 1] = v.y; nor[k * 3 + 2] = v.z;
      colA[k * 3] = C.getX(i); colA[k * 3 + 1] = C.getY(i); colA[k * 3 + 2] = C.getZ(i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(colA, 3));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, HUMAN_MAT);
  mesh.matrixAutoUpdate = false; mesh.visible = m.root.visible;
  R3.scene.remove(m.root); if (m.bar) { R3.scene.remove(m.bar); m.bar = null; }
  disposeHuman(m);
  m.root = mesh; m.disposable = [g]; m.mat = HUMAN_MAT; m.baked = true;
  R3.scene.add(mesh);
}
function dropZombieModel(id) {
  const m = R3.zm.get(id);
  if (!m) return;
  R3.scene.remove(m.root); if (m.bar) R3.scene.remove(m.bar);
  disposeHuman(m); R3.zm.delete(id);
}
// Alle Shader einmal vorab übersetzen (sonst ruckelt es beim ersten Treffer, Lebensbalken, Blut …)
function r3Precompile() {
  const sc = R3.scene, hidden = [];
  const show = o => { if (o && !o.visible) { hidden.push(o); o.visible = true; } };
  [R3.laser, R3.laserDot, R3.flashSprite, R3.partIM, R3.decals, FX.flash, FX.casIM, FX.dust].forEach(show);
  R3.tracers.forEach(tr => show(tr.m));
  // Beispiel-Zombie mit Lebensbalken
  const z = makeZombie('walker', G.p.x, G.p.y, 'idle'); z.id = -1;
  const m = zombieModel(z); sc.add(m.root);
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#111', depthTest: false, transparent: true, opacity: 0.8 })); sc.add(bg);
  const cnt = [R3.partIM.count, R3.decals.count, FX.casIM.count];
  R3.partIM.count = R3.decals.count = FX.casIM.count = 1;
  try { R3.renderer.compile(sc, R3.camera); if (POST.ok) postRender(sc, R3.camera, 0, 0); } catch (e) { }
  [R3.partIM.count, R3.decals.count, FX.casIM.count] = cnt;
  sc.remove(m.root); sc.remove(bg); disposeHuman(m); bg.material.dispose();
  for (const o of hidden) o.visible = false;
}

/* ---------- Türen (beweglich) ----------
   Drehpunkt an der Zarge; zu = quer in der Öffnung, offen = 90° in den Raum geschwenkt.
   Normal: Holz. Klemmend: vernagelte Bretter. Verschlossen: Stahl mit farbigem Schloss. */
const KEY_COL = { rot: '#e0302a', blau: '#2f7bff', gelb: '#ffcc22' };
function doorGeo(kind, color, theme) {
  const key = 'door-' + kind + (color || '') + theme;
  return GEO[key] || (GEO[key] = (() => {
    const g = new GB(), wood = DOOR_COL[theme] || '#6b5038';
    // Türblatt: entlang lokal +x (0..0.9), Dicke in z, Höhe y
    if (kind === 'locked') {
      g.box(0.46, 1.03, 0, 0.9, 2.04, 0.07, '#5a6168');
      for (const sz of [-1, 1]) {
        g.box(0.46, 1.65, sz * 0.04, 0.8, 0.5, 0.01, '#4a5056').box(0.46, 0.55, sz * 0.04, 0.8, 0.6, 0.01, '#4a5056');
        g.box(0.46, 1.05, sz * 0.045, 0.86, 0.08, 0.012, KEY_COL[color]);            // farbiges Band
        g.box(0.78, 1.0, sz * 0.05, 0.1, 0.16, 0.02, '#2a2d31');                      // Schloss
      }
    } else {
      g.box(0.46, 1.03, 0, 0.9, 2.04, 0.06, wood);
      for (const sz of [-1, 1]) {
        g.box(0.46, 1.5, sz * 0.033, 0.7, 0.7, 0.008, shade(wood, 0.85)).box(0.46, 0.55, sz * 0.033, 0.7, 0.75, 0.008, shade(wood, 0.85));
        g.box(0.8, 1.0, sz * 0.05, 0.12, 0.04, 0.04, '#c9c2a6');                    // Klinke
        if (kind === 'jammed') {                                                       // vernagelte Bretter
          g.box(0.46, 1.35, sz * 0.05, 1.0, 0.13, 0.03, '#6a5232', 0.45).box(0.46, 0.75, sz * 0.05, 1.0, 0.13, 0.03, '#5e472b', -0.4);
          g.box(0.46, 1.05, sz * 0.05, 0.98, 0.12, 0.03, '#735a38');
        }
      }
    }
    const geo = g.build();
    const n = geo.attributes.position.count;
    geo.setAttribute('emis', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('fl', new THREE.BufferAttribute(new Float32Array(n), 1));
    return geo;
  })());
}
function buildDoors() {
  R3.doorObjs = [];
  const mat = R3.doorMat || (R3.doorMat = bakedMat('props'));
  for (const d of G.doors) {
    const piv = new THREE.Group(), leaf = new THREE.Mesh(doorGeo(d.kind, d.color, G.L.themeId), mat);
    leaf.castShadow = true; leaf.receiveShadow = true;
    if (d.o === 'v') { piv.position.set(d.x + 0.5, 0, d.y + 0.04); leaf.rotation.y = -Math.PI / 2; }     // Blatt entlang +z
    else { piv.position.set(d.x + 0.04, 0, d.y + 0.5); }                                                  // Blatt entlang +x
    piv.add(leaf);
    let lamp = null;
    if (d.kind === 'locked') {                       // kleine leuchtende Schloss-Lampe
      lamp = glowSprite(KEY_COL[d.color], 0.55, 0.9);
      lamp.position.set(d.o === 'v' ? 0 : 0.78, 1.25, d.o === 'v' ? 0.78 : 0);
      piv.add(lamp);
    }
    R3.levelGroup.add(piv);
    R3.doorObjs.push({ d, piv, leaf, lamp, ang: 0, gone: false });
  }
}
function updateDoors(dt, t) {
  for (const o of R3.doorObjs) {
    const d = o.d;
    // offen: in Richtung Raum b schwenken (Schwenkrichtung abhängig von der Ausrichtung)
    const target = d.open ? (d.o === 'v' ? -Math.PI / 2 : Math.PI / 2) * -1 : 0;
    o.ang += (target - o.ang) * Math.min(1, dt * (d.broken ? 14 : 7));
    d.shake = Math.max(0, (d.shake || 0) - dt);
    o.piv.rotation.y = o.ang + (d.shake > 0 ? Math.sin(t * 70) * 0.04 * d.shake / 0.3 : 0);
    if (d.broken && !o.gone) {                      // aufgebrochen: Blatt fliegt weg, Splitter
      o.gone = true; o.piv.visible = false;
      burst(d.cx, 1.0, d.cy, 18, '#6a5232', 3.5, 3);
      burst(d.cx, 0.5, d.cy, 8, '#3a2e22', 2.5, 2);
    }
    if (o.lamp) o.lamp.visible = !d.open && simCanSee(d.cx, d.cy);
  }
}

/* ---------- Effekte aus Spielereignissen ---------- */
function addDecal(x, y, s) {
  const i = R3.decalN % 260; R3.decalN++;
  const m4 = new THREE.Matrix4().makeRotationY(Math.random() * TAU);
  m4.scale(new THREE.Vector3(s * rnd(0.7, 1.3), 1, s * rnd(0.6, 1))).setPosition(x, 0.032 + (i % 20) * 0.0015, y);   // über allen Bodenlagen, je Fleck eigene Höhe
  R3.decals.setMatrixAt(i, m4);
  R3.decals.count = Math.min(260, R3.decalN);
  R3.decals.instanceMatrix.needsUpdate = true;
}
function burst(x, y, z, n, hex, spd, up) {
  for (let k = 0; k < n; k++) {
    if (R3.parts.length > 200) R3.parts.shift();
    const a = Math.random() * TAU, s = rnd(spd * 0.3, spd);
    R3.parts.push({ x, y, z, vx: Math.cos(a) * s, vy: rnd(up * 0.3, up), vz: Math.sin(a) * s, t: rnd(0.3, 0.7), s: rnd(0.04, 0.09), c: col(hex) });
  }
}
function r3Event(e) {
  switch (e.t) {
    case 'shot': {
      if (e.first) fxShot(e);
      const tr = R3.tracers.find(t => t.t <= 0) || R3.tracers[0];
      const len = Math.hypot(e.ex - e.x, e.ey - e.y);
      tr.m.position.set((e.x + e.ex) / 2, 1.3, (e.y + e.ey) / 2);
      tr.m.scale.set(0.035, 0.035, Math.max(0.1, len));
      tr.m.rotation.set(0, Math.atan2(e.dx, e.dy), 0);
      tr.m.visible = true; tr.t = 0.07; tr.m.material.opacity = 0.9;
      R3.flashT = 0.06; R3.shake = Math.max(R3.shake, 0.07);
      R3.flashSprite.position.set(e.x, 1.33, e.y);
      R3.flashSprite.scale.setScalar({ shotgun: 2.0, sniper: 1.9, magnum: 1.6, rifle: 1.5, silenced: 0.5 }[e.snd] || 1.2);
      if (e.snd === 'shotgun' || e.snd === 'sniper') R3.shake = Math.max(R3.shake, 0.16);
      if (e.wall) burst(e.ex, 1.3, e.ey, 5, '#ffd27a', 2.5, 2);
      break;
    }
    case 'hit':
      burst(e.x, e.head ? 1.6 : 1.2, e.y, e.head ? 12 : 7, '#8a0e0e', 2.2, 2.5);
      if (Math.random() < 0.6) addDecal(e.x + e.dx * 0.6, e.y + e.dy * 0.6, rnd(0.3, 0.6));
      break;
    case 'kill': addDecal(e.x + e.dx * 0.5, e.y + e.dy * 0.5, rnd(0.8, 1.3)); break;
    case 'shove': if (e.hits) R3.shake = Math.max(R3.shake, 0.18); break;
    case 'stab': if (e.hit) R3.shake = Math.max(R3.shake, 0.08); break;
    case 'kick': R3.shake = Math.max(R3.shake, 0.14); burst(e.door.cx, 0.9, e.door.cy, 5, '#6a5232', 2, 1.5); break;
    case 'doorBreak': if (Math.hypot(e.x - G.p.x, e.y - G.p.y) < 6) R3.shake = Math.max(R3.shake, 0.2); break;
    case 'hurt': R3.shake = Math.max(R3.shake, 0.25); burst(G.p.x, 1.2, G.p.y, 6, '#b01010', 2, 2); if (Math.random() < 0.5) addDecal(G.p.x, G.p.y, 0.35); break;
  }
}

/* ---------- Bildschirm <-> Welt ---------- */
// Bildschirmrichtung (x rechts, y unten) -> Weltrichtung [x, y]
function r3ScreenDir(sx, sy) {
  const c = Math.cos(R3.az), s = Math.sin(R3.az);
  return [sx * c + sy * s, -sx * s + sy * c];
}
const _ray = new THREE.Raycaster(), _v2 = new THREE.Vector2(), _v2b = new THREE.Vector2(), _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.2), _v3 = new THREE.Vector3();
function r3MouseGround(cx, cy) {
  _v2.set(cx / window.innerWidth * 2 - 1, -(cy / window.innerHeight) * 2 + 1);
  _ray.setFromCamera(_v2, R3.camera);
  return _ray.ray.intersectPlane(_plane, _v3) ? { x: _v3.x, y: _v3.z } : null;
}
function r3Project(x, y, h) {
  _v3.set(x, h, y).project(R3.camera);
  return { x: (_v3.x + 1) / 2 * window.innerWidth, y: (1 - _v3.y) / 2 * window.innerHeight, on: _v3.z < 1 };
}

/* ---------- Pro Bild ---------- */
function r3Frame(dt, mode) {
  const L = G.L, p = G.p;
  if (!L || !p) { postRender(R3.scene, R3.camera, 0, 0); return; }
  const t = performance.now() / 1000;

  // Kamera: folgt ruhig der Figur. Beim Zielen gleitet sie in Zielrichtung voraus und zoomt leicht ran,
  // sonst schaut sie nur ein wenig in Laufrichtung.
  const foc = p.focus || 0, lead = 2.6 * foc;
  const tlx = Math.cos(p.ang) * lead + p.vx * 0.3 * (1 - foc), tlz = Math.sin(p.ang) * lead + p.vy * 0.3 * (1 - foc), k = Math.min(1, dt * 2.6);
  R3.cam.x += (p.x - R3.cam.x) * Math.min(1, dt * 8); R3.cam.z += (p.y - R3.cam.z) * Math.min(1, dt * 8);
  R3.cam.lx += (tlx - R3.cam.lx) * k; R3.cam.lz += (tlz - R3.cam.lz) * k;
  const cx = R3.cam.x + R3.cam.lx, cz = R3.cam.z + R3.cam.lz;
  let shx = 0, shy = 0;
  if (R3.shake > 0) { R3.shake -= dt; const s = R3.shake * 0.6; shx = rnd(-s, s); shy = rnd(-s, s); }
  const az = R3.az, pt = R3.pitch, D = R3.dist * (1 - 0.07 * foc);
  R3.camera.position.set(cx + Math.sin(az) * Math.cos(pt) * D + shx, Math.sin(pt) * D + shy, cz + Math.cos(az) * Math.cos(pt) * D);
  R3.camera.lookAt(cx + shx * 0.5, 0.6, cz);

  // Spieler
  const pm = R3.player;
  pm.root.position.set(p.x, 0, p.y);
  const look = curW().look;
  if (pm.look !== look) { pm.look = look; pm.setGun(look); }
  pm.root.rotation.y = Math.atan2(Math.cos(p.ang), Math.sin(p.ang));
  animPlayer(pm, p, dt, t);

  // Taschenlampe & Lichter
  const ca = Math.cos(p.ang), sa = Math.sin(p.ang);
  // Lampe etwas hinter der Figur (sie wirft keinen Schatten) und steil auf den Boden gerichtet:
  // so beginnt der Lichtfleck direkt vor den Füßen und liegt auf dem Boden, nicht nur an der Wand
  R3.flash.position.set(p.x - ca * 0.25, 1.45, p.y - sa * 0.25);
  R3.flash.target.position.set(p.x + ca * 3.5, 0.0, p.y + sa * 3.5);
  const fo = p.focus || 0;
  R3.flash.angle = viewHalf();
  R3.flash.distance = viewR() + 2;
  R3.flash.penumbra = lerp(0.7, 0.5, fo);
  R3.flash.intensity = p.dead ? 6 : lerp(27, 42, fo);
  R3.flashT -= dt;
  R3.flashSprite.material.opacity = R3.flashT > 0 ? 0.9 : 0;

  updateDoors(dt, t);
  // Ausgang
  const eo = R3.exitObj;
  eo.open += ((p.hasKey ? 1 : 0) - eo.open) * Math.min(1, dt * 3);
  eo.door.position.x = eo.open * 0.75; eo.bar.position.x = eo.open * 0.75;
  eo.door.material = p.hasKey ? matL('#1f7a36') : matL('#7a1f1a');
  eo.sign.visible = simCanSee(L.exit.ix + 0.5, L.exit.iy + 0.5);   // leuchtendes Schild nur, wenn man es sieht

  // Beute
  for (const l of G.loot) {
    let o = R3.lootObj.get(l.id);
    if (!o) { if (l.taken) continue; o = makeLootObj(l); }
    // weich ein- und ausblenden statt hartem Aufploppen: Leuchten blendet, Gegenstand erscheint bei halber Sicht
    const want = !l.taken && !l.hidden && simCanSee(l.x, l.y) ? 1 : 0;
    if (want && !o.userData.placed) { o.position.x = l.x; o.position.z = l.y; }
    const ud = o.userData;
    ud.fade = (ud.fade || 0) + (want - (ud.fade || 0)) * Math.min(1, dt * (want ? 4 : 6));
    if (l.taken) ud.fade = 0;
    o.visible = ud.fade > 0.02;
    if (o.visible) {
      if (!ud.sprites) { ud.sprites = []; ud.meshes = []; o.traverse(c => { if (c.isSprite) ud.sprites.push([c, c.material.opacity]); else if (c.isMesh) ud.meshes.push(c); }); }
      for (const sp of ud.sprites) sp[0].material.opacity = sp[1] * ud.fade * ud.fade;
      const mv = ud.fade > 0.35;
      for (const me of ud.meshes) me.visible = mv;
    }
    if (o.userData.dkey) { o.userData.dkey.rotation.y = t * 2.2; o.userData.dkey.position.y = 0.3 + Math.sin(t * 3) * 0.06; }
    if (o.userData.gun) o.userData.gun.position.y = (G.p.nearWeapon === l ? 0.05 + Math.sin(t * 5) * 0.03 : 0);
    if (o.userData.card) { o.userData.card.rotation.y = t * 2; o.userData.stripe.rotation.y = t * 2; o.userData.card.position.y = o.userData.stripe.position.y = 0.5 + Math.sin(t * 3) * 0.08; }
  }

  // Zombies: Modelle werden erst gebaut, wenn ein Zombie in die Nähe kommt (höchstens 2 pro Bild),
  // Leichen sind auf die nächsten 18 begrenzt
  let built = 0, corpses = 0;
  R3.corpseT = (R3.corpseT || 0) - dt;
  if (R3.corpseT <= 0) {
    R3.corpseT = 1;
    const dead = G.zs.filter(z => z.dead && R3.zm.has(z.id)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    for (let i = 18; i < dead.length; i++) dropZombieModel(dead[i].id);
  }
  for (const z of G.zs) {
    let m = R3.zm.get(z.id);
    const d = Math.hypot(z.x - p.x, z.y - p.y);
    if (!m) {
      if (z.dead || d > 26 || built >= 2) continue;
      m = zombieModel(z); R3.zm.set(z.id, m); R3.scene.add(m.root); built++;
    }
    const vis = z.dead ? (z.everSeen && d < 22) : (d < NEAR_R || simCanSee(z.x, z.y));
    if (m.root.visible !== vis) m.root.visible = vis;
    if (m.baked) continue;                                   // fertige Leiche: ein einziges Mesh, nichts zu tun
    if (m.settled) { bakeCorpse(m); continue; }
    if (!vis) { if (m.bar) m.bar.visible = false; continue; }
    m.root.position.set(z.x, 0, z.y);
    m.root.rotation.y = Math.atan2(Math.cos(z.ang), Math.sin(z.ang));
    animZombie(m, z, dt, t);
    if (z.carry && !z.carry.taken) {                         // trägt einen Schlüssel: Glitzern am Gürtel
      if (!m.glint) { m.glint = glowSprite(z.carry.type === 'key' ? '#ffd21a' : KEY_COL[z.carry.color], 0.7, 0.95); m.glint.position.set(0.22, 1.0, 0.12); m.root.add(m.glint); }
      m.glint.visible = !z.dead;
      if (!z.dead) m.glint.material.opacity = 0.55 + 0.4 * Math.sin(t * 6 + z.id);
    }
    // Lebensbalken
    if (!z.dead && z.hp < z.maxHp) {
      if (!m.bar) {
        const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#111', depthTest: false, transparent: true, opacity: 0.8 }));
        const fgS = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#e03030', depthTest: false }));
        bg.center.set(0, 0.5); fgS.center.set(0, 0.5);
        m.bar = new THREE.Group(); m.bar.add(bg, fgS); m.bar.userData.fg = fgS; m.bar.userData.bg = bg;
        m.bar.renderOrder = 10; bg.renderOrder = 10; fgS.renderOrder = 11;
        R3.scene.add(m.bar);
      }
      const w = 0.7 * (z.type === 'boss' ? 2.2 : z.type === 'brute' ? 1.4 : 1);
      m.bar.visible = true;
      m.bar.position.set(z.x, 2.15 * z.def.scale + 0.15, z.y);
      m.bar.userData.bg.scale.set(w, 0.09, 1); m.bar.userData.bg.position.x = -w / 2;
      m.bar.userData.fg.scale.set(Math.max(0.001, w * z.hp / z.maxHp), 0.07, 1); m.bar.userData.fg.position.x = -w / 2;
    } else if (m.bar) m.bar.visible = false;
  }

  // Laser (zeigt beim Zielen, wohin die Kugel fliegt)
  const showLaser = p.aiming && !p.dead && mode === 'play';
  R3.laser.visible = showLaser;
  if (showLaser) {
    // unruhige Hand: Laser zittert sichtbar; ruhige Hand: Laser steht still und leuchtet kräftig
    const st = p.steady || 0, wob = (1 - st) * (Math.sin(t * 7.3) * 0.028 + Math.sin(t * 13.1) * 0.014);
    const lc = Math.cos(p.ang + wob), ls = Math.sin(p.ang + wob);
    const m = muzzle(), h = simAimDist();
    R3.laser.position.set(m.x + lc * h.d / 2, 1.32, m.y + ls * h.d / 2);
    R3.laser.scale.set(0.02 + st * 0.01, 0.02 + st * 0.01, Math.max(0.05, h.d));
    R3.laser.rotation.set(0, Math.atan2(lc, ls), 0);
    R3.laser.material.color.set(st > 0.95 ? '#ff1a1a' : h.z ? '#ff3a2a' : '#ff7a3a');
    R3.laser.material.opacity = 0.18 + st * 0.5 + (h.z ? 0.15 : 0);
    // Laserpunkt am Ziel
    R3.laserDot.position.set(m.x + lc * h.d, h.z ? 1.3 : 1.32, m.y + ls * h.d);
    const ds = (h.z ? 0.5 : 0.32) * (1.25 - st * 0.4);
    R3.laserDot.scale.set(ds, ds, 1);
    R3.laserDot.material.opacity = 0.45 + st * 0.55;
  }
  R3.laserDot.visible = showLaser;

  fxFrame(dt, t);
  // Leuchtspuren & Partikel
  for (const tr of R3.tracers) if (tr.t > 0) { tr.t -= dt; tr.m.material.opacity = Math.max(0, tr.t / 0.07) * 0.9; if (tr.t <= 0) tr.m.visible = false; }
  let n = 0;
  for (let i = R3.parts.length - 1; i >= 0; i--) {
    const q = R3.parts[i];
    q.t -= dt;
    if (q.t <= 0 || q.y < 0.02) { if (q.y < 0.05 && q.c.r > 0.2 && q.c.g < 0.1 && Math.random() < 0.08) addDecal(q.x, q.z, 0.12); R3.parts.splice(i, 1); continue; }
    q.vy -= 9 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
  }
  for (const q of R3.parts) {
    _m4.compose(_p3.set(q.x, q.y, q.z), _q.identity(), _s3.set(q.s, q.s, q.s));
    R3.partIM.setMatrixAt(n, _m4); R3.partIM.setColorAt(n, q.c); n++;
  }
  R3.partIM.count = n;
  if (n) { R3.partIM.instanceMatrix.needsUpdate = true; R3.partIM.instanceColor.needsUpdate = true; }

  // Durchblick: Mitte = Figur auf dem Bildschirm (in Pixeln des Zeichenpuffers, Ursprung unten links)
  CUT_U.uTime.value = t;
  CUT_U.uP.value.set(p.x, p.y);
  CUT_U.uCD.value.set(Math.sin(az), Math.cos(az));
  {
    _v3.set(p.x, 1.0, p.y).project(R3.camera);
    const db = R3.renderer.getDrawingBufferSize(_v2b);
    CUT_U.uPS.value.set((_v3.x + 1) / 2 * db.x, (_v3.y + 1) / 2 * db.y);
    CUT_U.uR.value = db.y * 0.17;
  }

  postRender(R3.scene, R3.camera, t, POST.hurtV || 0);
}
