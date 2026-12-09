/* =========================================================
   Ton: alles synthetisch per WebAudio (keine Dateien nötig)
   ========================================================= */
const AU = { ctx: null, master: null, noise: null, muted: false, amb: null };

function auInit() {
  if (AU.ctx) { if (AU.ctx.state === 'suspended') AU.ctx.resume(); return; }
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  const ctx = AU.ctx = new C();
  AU.master = ctx.createGain(); AU.master.gain.value = AU.muted ? 0 : 0.8;
  const comp = ctx.createDynamicsCompressor();
  AU.master.connect(comp); comp.connect(ctx.destination);
  const len = ctx.sampleRate * 1.5, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  AU.noise = buf;
  // leises Brummen im Hintergrund (Lüftung, Neonröhren)
  const amb = ctx.createBufferSource(); amb.buffer = buf; amb.loop = true;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 180;
  const ag = ctx.createGain(); ag.gain.value = 0.09;
  amb.connect(lp); lp.connect(ag); ag.connect(AU.master); amb.start();
  const hum = ctx.createOscillator(); hum.frequency.value = 50; const hg = ctx.createGain(); hg.gain.value = 0.012;
  hum.connect(hg); hg.connect(AU.master); hum.start();
  AU.amb = ag;
}
function auMute(m) { AU.muted = m; if (AU.master) AU.master.gain.value = m ? 0 : 0.8; }

function _noise(t0, dur, vol, type, f0, f1, q = 1) {
  const ctx = AU.ctx, src = ctx.createBufferSource(); src.buffer = AU.noise;
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
  src.connect(f); f.connect(g); g.connect(AU.master);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.05);
}
function _tone(t0, dur, vol, type, f0, f1, att = 0.005) {
  const ctx = AU.ctx, o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + att);
  g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
  o.connect(g); g.connect(AU.master); o.start(t0); o.stop(t0 + dur + 0.05);
}
function _groan(t0, vol, pitch, dur) {
  const ctx = AU.ctx, o = ctx.createOscillator(); o.type = 'sawtooth';
  const base = pitch * rnd(0.85, 1.15);
  o.frequency.setValueAtTime(base, t0);
  o.frequency.linearRampToValueAtTime(base * rnd(1.1, 1.35), t0 + dur * 0.4);
  o.frequency.linearRampToValueAtTime(base * rnd(0.7, 0.9), t0 + dur);
  const lfo = ctx.createOscillator(); lfo.frequency.value = rnd(5, 9);
  const lg = ctx.createGain(); lg.gain.value = base * 0.08; lfo.connect(lg); lg.connect(o.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; f.Q.value = 4;
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.12);
  g.gain.linearRampToValueAtTime(vol * 0.7, t0 + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0005, t0 + dur);
  o.connect(f); f.connect(g); g.connect(AU.master);
  o.start(t0); lfo.start(t0); o.stop(t0 + dur + 0.05); lfo.stop(t0 + dur + 0.05);
}

// vol: 0..1 (z. B. abhängig vom Abstand)
function sfx(name, vol = 1) {
  if (!AU.ctx || AU.muted || vol <= 0.01) return;
  const t = AU.ctx.currentTime;
  switch (name) {
    case 'shot': case 'shot_pistol':
      _noise(t, 0.22, 0.9 * vol, 'lowpass', 5000, 400, 0.7);
      _noise(t, 0.05, 0.6 * vol, 'highpass', 3000, 2000);
      _tone(t, 0.16, 0.8 * vol, 'sine', 170, 42);
      _noise(t + 0.05, 0.4, 0.12 * vol, 'bandpass', 900, 300, 0.8);   // Hall im Gang
      break;
    case 'shot_magnum':
      _noise(t, 0.35, 1.0 * vol, 'lowpass', 4000, 250, 0.7);
      _tone(t, 0.25, 1.0 * vol, 'sine', 130, 35);
      _noise(t + 0.06, 0.6, 0.2 * vol, 'bandpass', 700, 200, 0.8);
      break;
    case 'shot_shotgun':
      _noise(t, 0.45, 1.0 * vol, 'lowpass', 3000, 150, 0.6);
      _tone(t, 0.3, 1.0 * vol, 'sine', 110, 30);
      _noise(t + 0.08, 0.7, 0.22 * vol, 'bandpass', 600, 150, 0.7);
      _noise(t + 0.45, 0.06, 0.25, 'bandpass', 1800, 1500, 3); _noise(t + 0.6, 0.07, 0.3, 'bandpass', 1400, 1200, 3);   // Repetieren
      break;
    case 'shot_smg':
      _noise(t, 0.1, 0.7 * vol, 'lowpass', 6000, 800, 0.7);
      _tone(t, 0.08, 0.5 * vol, 'sine', 200, 70);
      break;
    case 'shot_silenced':
      _noise(t, 0.08, 0.35 * vol, 'bandpass', 1600, 700, 1.2);
      _tone(t, 0.05, 0.15 * vol, 'sine', 300, 120);
      break;
    case 'shot_rifle':
      _noise(t, 0.16, 0.9 * vol, 'highpass', 1500, 900, 0.7);
      _noise(t, 0.25, 0.8 * vol, 'lowpass', 4500, 300, 0.7);
      _tone(t, 0.14, 0.7 * vol, 'sine', 160, 50);
      break;
    case 'shot_sniper':
      _noise(t, 0.12, 1.0 * vol, 'highpass', 2500, 1200, 0.7);
      _noise(t, 0.5, 1.0 * vol, 'lowpass', 3500, 120, 0.6);
      _tone(t, 0.35, 1.0 * vol, 'sine', 95, 28);
      _noise(t + 0.15, 1.2, 0.25 * vol, 'bandpass', 500, 120, 0.7);   // langer Hall
      break;
    case 'shove': _noise(t, 0.25, 0.4, 'bandpass', 600, 1800, 1.0); break;                // Wusch
    case 'shoveHit': _noise(t + 0.06, 0.18, 0.8, 'lowpass', 500, 90, 1.5); _tone(t + 0.06, 0.18, 0.5, 'sine', 90, 40); break;
    case 'stab': _noise(t, 0.1, 0.35, 'highpass', 3500, 2500, 1.2); break;
    case 'stabHit': _noise(t + 0.05, 0.1, 0.6, 'lowpass', 1200, 300, 2); break;
    case 'knife': _tone(t, 0.08, 0.15, 'triangle', 1800, 2600); _noise(t, 0.15, 0.2, 'highpass', 4000, 6000, 2); break;
    case 'tink': _tone(t, 0.06, 0.06 * vol, 'triangle', rnd(3200, 4200), rnd(2600, 3200)); _tone(t + 0.07, 0.05, 0.04 * vol, 'triangle', rnd(3000, 4000), 2800); break;
    case 'swap':
      _noise(t, 0.05, 0.35, 'bandpass', 1500, 1300, 3); _noise(t + 0.12, 0.06, 0.4, 'bandpass', 2200, 1900, 3);
      break;
    case 'empty': _tone(t, 0.04, 0.25, 'square', 1800, 1500); break;
    case 'reload':
      _noise(t + 0.05, 0.05, 0.35, 'bandpass', 2200, 1800, 3);
      _tone(t + 0.06, 0.05, 0.12, 'square', 700, 500);
      _noise(t + 0.6, 0.06, 0.4, 'bandpass', 2600, 2000, 3);
      _tone(t + 0.62, 0.05, 0.15, 'square', 900, 700);
      break;
    case 'reloadDone':
      _noise(t, 0.05, 0.45, 'bandpass', 3000, 2400, 3);
      _tone(t + 0.04, 0.06, 0.15, 'square', 1200, 900);
      break;
    case 'hit': _noise(t, 0.09, 0.5 * vol, 'lowpass', 900, 200, 1.5); break;
    case 'head':
      _noise(t, 0.12, 0.6 * vol, 'lowpass', 1400, 200, 1.5);
      _tone(t, 0.08, 0.15 * vol, 'triangle', 1400, 900);
      break;
    case 'kill': _noise(t + 0.25, 0.25, 0.4 * vol, 'lowpass', 400, 80, 1); _tone(t + 0.25, 0.2, 0.3 * vol, 'sine', 90, 40); break;
    case 'hurt':
      _noise(t, 0.2, 0.6, 'lowpass', 700, 120, 1);
      _tone(t, 0.25, 0.35, 'sawtooth', 160, 70);
      break;
    case 'groan': _groan(t, 0.22 * vol, 80, rnd(0.8, 1.4)); break;
    case 'alert': _groan(t, 0.32 * vol, 115, rnd(0.5, 0.8)); break;
    case 'brute': _groan(t, 0.35 * vol, 55, rnd(1.0, 1.5)); break;
    case 'rise': _groan(t, 0.3 * vol, 70, 1.1); _noise(t, 0.4, 0.15 * vol, 'lowpass', 500, 150); break;
    case 'pickup': _tone(t, 0.1, 0.18, 'triangle', 660, 990); _tone(t + 0.07, 0.12, 0.14, 'triangle', 990, 1320); break;
    case 'ammo': _noise(t, 0.05, 0.3, 'bandpass', 2500, 2500, 4); _noise(t + 0.07, 0.05, 0.3, 'bandpass', 2800, 2800, 4); _tone(t + 0.1, 0.12, 0.12, 'triangle', 880, 1100); break;
    case 'heal': _tone(t, 0.35, 0.16, 'sine', 440, 660); _tone(t + 0.12, 0.35, 0.12, 'sine', 660, 880); break;
    case 'key': [523, 659, 784, 1047].forEach((f, i) => _tone(t + i * 0.08, 0.18, 0.16, 'square', f, f)); break;
    case 'alarm':
      for (let i = 0; i < 8; i++) { _tone(t + i * 0.5, 0.25, 0.09, 'square', 620, 620, 0.02); _tone(t + i * 0.5 + 0.25, 0.25, 0.09, 'square', 880, 880, 0.02); }
      break;
    case 'locked': _tone(t, 0.12, 0.2, 'square', 220, 220); _tone(t + 0.16, 0.18, 0.2, 'square', 165, 165); break;
    case 'win': [392, 523, 659, 784, 1047].forEach((f, i) => _tone(t + i * 0.11, 0.3, 0.16, 'triangle', f, f)); break;
    case 'dead': _tone(t, 1.4, 0.3, 'sawtooth', 220, 40); _noise(t, 1.2, 0.2, 'lowpass', 800, 60); break;
    case 'doorOpen': _tone(t, 0.35, 0.05, 'sawtooth', rnd(180, 230), rnd(260, 320)); _noise(t, 0.3, 0.08, 'bandpass', 900, 1400, 6); break;     // Knarzen
    case 'doorClose': _noise(t, 0.12, 0.45, 'lowpass', 700, 120, 1.2); _tone(t, 0.1, 0.18, 'sine', 120, 60); _noise(t + 0.08, 0.04, 0.15, 'highpass', 3000, 3000, 2); break;
    case 'kick': _noise(t, 0.16, 0.8, 'lowpass', 900, 90, 1.4); _tone(t, 0.16, 0.4, 'sine', 95, 45); _noise(t + 0.02, 0.2, 0.2, 'bandpass', 1500, 700, 3); break;
    case 'thump': _noise(t, 0.14, 0.6 * vol, 'lowpass', 600, 80, 1.3); _tone(t, 0.14, 0.3 * vol, 'sine', 80, 40); break;
    case 'doorBreak': _noise(t, 0.5, 0.9 * vol, 'lowpass', 2400, 150, 0.8); _tone(t, 0.3, 0.4 * vol, 'sine', 70, 30); for (let i = 0; i < 5; i++) _noise(t + 0.05 + i * rnd(0.04, 0.09), 0.06, 0.25 * vol, 'bandpass', rnd(1200, 2600), 900, 4); break;
    case 'unlock': _tone(t, 0.04, 0.2, 'square', 1500, 1300); _tone(t + 0.12, 0.05, 0.22, 'square', 900, 700); _noise(t + 0.12, 0.08, 0.2, 'bandpass', 2000, 1500, 3); break;
    case 'dkey': [880, 1175, 1568].forEach((f, i) => _tone(t + i * 0.07, 0.16, 0.14, 'triangle', f, f)); _noise(t, 0.2, 0.1, 'highpass', 5000, 7000, 2); break;
    case 'click': _tone(t, 0.03, 0.12, 'square', 1200, 1000); break;
  }
}
