/* =========================================================
   Eingabe: Zwei Touch-Sticks (iPad), Tastatur + Maus (PC)
   Links ziehen = laufen · rechts ziehen = zielen,
   loslassen = Schuss · zurück zur Mitte = abbrechen · kurz tippen = Schuss geradeaus
   Trifft der Laser beim Zielen einen sichtbaren Zombie, wird automatisch geschossen
   ========================================================= */
const STICK_R = 64, AIM_MIN = 16, TAP_MS = 300;
const IN = {
  L: { id: null, ox: 0, oy: 0, x: 0, y: 0 },
  R: { id: null, ox: 0, oy: 0, x: 0, y: 0 },
  keys: {}, mouse: { x: 0, y: 0, down: false, active: false },
  reload: false, heal: false, pause: false, fire: false, swap: false, pickup: false, shove: false, knife: false, touch: false,
  lastAim: null       // letzte gültige Zielrichtung des rechten Sticks (für den Schuss beim Loslassen)
};

function inInit(canvas) {
  const elL = document.getElementById('stickL'), elR = document.getElementById('stickR');
  const show = (el, s) => {
    el.style.display = 'block';
    el.style.left = s.ox + 'px'; el.style.top = s.oy + 'px';
    el.firstElementChild.style.transform = `translate(${s.x}px, ${s.y}px)`;
  };
  const stickFor = id => IN.L.id === id ? IN.L : IN.R.id === id ? IN.R : null;
  canvas.addEventListener('pointerdown', e => {
    auInit();
    if (e.pointerType === 'mouse') {
      IN.mouse.active = true; IN.mouse.x = e.clientX; IN.mouse.y = e.clientY;
      if (e.button === 0) IN.mouse.down = true;
      if (e.button === 2) IN.shove = true;           // rechte Maustaste: schubsen
      return;
    }
    IN.touch = true; IN.mouse.active = false;
    const s = e.clientX < window.innerWidth * 0.5 ? IN.L : IN.R;
    if (s.id !== null) return;
    s.id = e.pointerId; s.ox = e.clientX; s.oy = e.clientY; s.x = 0; s.y = 0; s.t0 = performance.now(); s.maxD = 0;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { }
    show(s === IN.L ? elL : elR, s);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'mouse') { IN.mouse.active = true; IN.mouse.x = e.clientX; IN.mouse.y = e.clientY; return; }
    const s = stickFor(e.pointerId);
    if (!s) return;
    let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
    const d = Math.hypot(dx, dy);
    // Stick wandert mit, wenn man weiter zieht
    if (d > STICK_R) { s.ox += dx * (1 - STICK_R / d); s.oy += dy * (1 - STICK_R / d); dx = e.clientX - s.ox; dy = e.clientY - s.oy; }
    s.x = dx; s.y = dy;
    s.maxD = Math.max(s.maxD || 0, Math.hypot(dx, dy));
    if (s === IN.R && Math.hypot(dx, dy) >= AIM_MIN) IN.lastAim = { x: dx, y: dy };
    show(s === IN.L ? elL : elR, s);
    e.preventDefault();
  });
  const end = e => {
    if (e.pointerType === 'mouse') { if (e.button === 0) IN.mouse.down = false; return; }
    const s = stickFor(e.pointerId);
    if (!s) return;
    if (s === IN.R && e.type === 'pointerup') {
      const d = Math.hypot(s.x, s.y);
      if (d >= AIM_MIN && IN.lastAim) IN.fire = 'aim';                                        // gezielt und losgelassen
      else if (s.maxD < AIM_MIN && performance.now() - s.t0 < TAP_MS) IN.fire = 'tap';      // kurzer Tipp: geradeaus
      // sonst: zurück zur Mitte gezogen = abgebrochen
    }
    s.id = null; s.x = s.y = 0;
    (s === IN.L ? elL : elR).style.display = 'none';
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('wheel', e => { IN.swap = true; e.preventDefault(); }, { passive: false });
  window.addEventListener('blur', () => { IN.keys = {}; IN.mouse.down = false; });
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    IN.keys[k] = true; auInit();
    if (k === 'r') IN.reload = true;
    if (k === 'q' || k === 'h') IN.heal = true;
    if (k === 'e' || k === 'f') IN.pickup = true;
    if (k === 'v') IN.shove = true;
    if (k === 'c') IN.knife = true;
    if (k === 'x' || k === 'tab' || k === '1' || k === '2') IN.swap = true;
    if (k === 'escape' || k === 'p') IN.pause = true;
    if (k === ' ' || k === 'tab' || k.startsWith('arrow')) e.preventDefault();
  });
  window.addEventListener('keyup', e => { IN.keys[e.key.toLowerCase()] = false; });
  document.addEventListener('gesturestart', e => e.preventDefault());
  document.addEventListener('touchmove', e => { if (!e.target.closest('.scroll')) e.preventDefault(); }, { passive: false });
  document.addEventListener('dblclick', e => e.preventDefault());
}
function inReleaseSticks() {
  for (const s of [IN.L, IN.R]) { s.id = null; s.x = s.y = 0; }
  IN.fire = false; IN.lastAim = null;
  document.getElementById('stickL').style.display = 'none';
  document.getElementById('stickR').style.display = 'none';
}

// Laufrichtung in Bildschirmkoordinaten (x rechts, y unten), Länge ≤ 1
function inMove() {
  let x = 0, y = 0;
  if (IN.L.id !== null) {
    const d = Math.hypot(IN.L.x, IN.L.y);
    if (d > 8) { const m = Math.min(1, d / STICK_R); x = IN.L.x / d * m; y = IN.L.y / d * m; }
  }
  const k = IN.keys;
  if (k['a'] || k['arrowleft']) x -= 1;
  if (k['d'] || k['arrowright']) x += 1;
  if (k['w'] || k['arrowup']) y -= 1;
  if (k['s'] || k['arrowdown']) y += 1;
  const m = Math.hypot(x, y);
  if (m > 1) { x /= m; y /= m; }
  return { x, y };
}
// Zielrichtung vom rechten Stick (oder null)
function inAimStick() {
  if (IN.R.id === null) return null;
  const d = Math.hypot(IN.R.x, IN.R.y);
  if (d < AIM_MIN) return null;
  return { x: IN.R.x / d, y: IN.R.y / d };
}
function inTakeEdges() {
  const r = { reload: IN.reload, heal: IN.heal, pause: IN.pause, fire: IN.fire, lastAim: IN.lastAim, swap: IN.swap, pickup: IN.pickup, shove: IN.shove, knife: IN.knife };
  IN.reload = IN.heal = IN.pause = false; IN.fire = false; IN.swap = IN.pickup = IN.shove = IN.knife = false;
  if (r.fire) IN.lastAim = null;
  return r;
}
