/* Quickfire effects: fire on the answer box, combo popups, confetti and synthesized sounds.
   Stages per 120 s run (scaled down for shorter runs):
   25+ correct  -> orange fire that grows with every answer
   45+ correct  -> the fire pops and turns into a blue flame
   60+ correct  -> inferno: colour-cycling flames, sparks and a glowing screen */
window.FX = (() => {
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- sound ---------- */
  let ac = null, out = null, nbuf = null;
  const sndVal = () => { const s = document.getElementById('snd'); return s ? s.value : 'marimba'; };
  const sndOn = () => sndVal() !== 'off';
  function A() {
    try {
      if (!ac) {
        ac = new (window.AudioContext || window.webkitAudioContext)();
        const comp = ac.createDynamicsCompressor(), g = ac.createGain();
        g.gain.value = .6; comp.connect(g).connect(ac.destination); out = comp;
      }
      if (ac.state === 'suspended') ac.resume();
      return ac;
    } catch (e) { return null; }
  }
  function tone(f, at, d, { type = 'sine', v = .15, to = null, attack = .005 } = {}) {
    if (!sndOn()) return; const c = A(); if (!c) return;
    const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + attack);
    g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(out); o.start(t); o.stop(t + d + .03);
  }
  function noise(at, d, { v = .2, f = 1200, to = null, q = 1, type = 'bandpass' } = {}) {
    if (!sndOn()) return; const c = A(); if (!c) return;
    if (!nbuf) { nbuf = c.createBuffer(1, c.sampleRate * 1.5, c.sampleRate); const a = nbuf.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1; }
    const t = c.currentTime + at, s = c.createBufferSource(), fl = c.createBiquadFilter(), g = c.createGain();
    s.buffer = nbuf; fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    s.connect(fl).connect(g).connect(out); s.start(t, Math.random() * .5); s.stop(t + d + .03);
  }
  const PENTA = [0, 2, 4, 7, 9];
  const nf = i => 523.25 * 2 ** ((Math.floor(i / 5) * 12 + PENTA[i % 5]) / 12);
  const chord = (base, steps, gap, d, type, v, at = 0) => steps.forEach((s, k) => tone(base * 2 ** (s / 12), at + k * gap, d, { type, v }));
  const SND = {
    // Right-answer sounds. Each is the same every time (no rising pitch); the player picks one in Custom settings.
    correct(force) {
      const s = force || sndVal();
      if (s === 'tick') { noise(0, .028, { v: .22, f: 1800, q: 2 }); tone(900, 0, .035, { v: .04, to: 700, attack: .001 }); return; }
      if (s === 'bubble') { tone(380, 0, .09, { v: .14, to: 760, attack: .003 }); return; }
      if (s === 'wood') { tone(820, 0, .07, { v: .12, to: 780, attack: .001 }); noise(0, .03, { v: .1, f: 1100, q: 4 }); return; }
      // marimba (default): a warm wooden note with a soft mallet strike
      tone(587.33, 0, .32, { v: .15, attack: .002 }); tone(293.66, 0, .2, { v: .05, attack: .002 }); tone(2349, 0, .035, { v: .025, attack: .001 });
    },
    wrong() { tone(196, 0, .18, { v: .12, to: 140, attack: .004 }); tone(98, 0, .15, { type: 'triangle', v: .05, attack: .004 }); },
    chime() { chord(392, [0, 4, 7], .07, .3, 'triangle', .08); },
    ignite() { noise(0, .7, { v: .35, f: 300, to: 3000, q: .7 }); chord(392, [0, 7, 12, 16], .07, .45, 'triangle', .1, .15); },
    pop() { noise(0, .25, { v: .5, f: 2500, to: 200, q: .5 }); tone(120, 0, .35, { v: .35, to: 40 }); chord(659, [0, 4, 7, 11, 14, 19], .05, .35, 'triangle', .09, .12); },
    inferno() {
      tone(55, 0, 1.2, { type: 'sawtooth', v: .16, to: 110 }); noise(0, 1, { v: .35, f: 150, to: 5000, q: .6 });
      chord(523, [0, 4, 7, 12, 16, 19, 24], .06, .6, 'square', .045, .2); tone(1046, .7, 1, { type: 'triangle', v: .12 });
    },
    crackle(h) { noise(0, .025 + Math.random() * .03, { v: .03 + .09 * h * Math.random(), f: 2000 + Math.random() * 3000, q: 3 }); },
    end(pb) { pb ? chord(523, [0, 4, 7, 12, 16, 19, 24], .09, .45, 'triangle', .11) : chord(523, [7, 4, 0], .1, .4, 'triangle', .1); },
    rankup() { noise(0, .6, { v: .25, f: 400, to: 4000, q: .7 }); chord(392, [0, 4, 7, 12], .08, .5, 'square', .05); chord(784, [0, 4, 7, 12, 16, 19, 24], .07, .6, 'triangle', .1, .35); tone(1568, 1, 1.2, { type: 'triangle', v: .1 }); },
    tap() { tone(1400, 0, .03, { type: 'square', v: .015 }); }
  };

  /* ---------- fire canvas ----------
     Performance notes: the canvas renders at 1x (fire is soft, so it looks the same on retina screens at a
     fraction of the cost), the box position is measured only on start and resize, colours are pre-rendered
     before the run starts, and motion is scaled by elapsed time so 60 Hz and 120 Hz screens look the same. */
  let cv = null, cx = null, host = null, box = null, game = null, P = [], raf = 0, R = null, W = 0, H = 0, last = 0;
  let active = false, stage = 0, heat = 0, dim = 1, hue = 0, T = [25, 45, 60], lastCrackle = 0;
  const MAXP = 320;
  function ensure() {
    host = document.querySelector('#game .ansrow'); box = document.getElementById('ans'); game = document.getElementById('game');
    if (!cv) {
      cv = document.createElement('canvas'); cv.className = 'fire'; cv.setAttribute('aria-hidden', 'true'); host.prepend(cv); cx = cv.getContext('2d');
      addEventListener('resize', () => { R = null; });
    }
  }
  function measure() {
    W = cv.clientWidth; H = cv.clientHeight;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getBoundingClientRect(), b = box.getBoundingClientRect();
    R = { x: b.left - c.left, y: b.top - c.top, w: b.width, h: b.height };
  }
  function spawn(r) {
    const top = Math.random() < .8, side = Math.random() < .5 ? 0 : 1;
    const x = top ? r.x + 4 + Math.random() * (r.w - 8) : r.x + side * r.w + (side ? -3 : 3);
    const y = top ? r.y + 6 : r.y + r.h * (.2 + Math.random() * .8);
    const boost = stage === 3 ? 1.3 : stage === 2 ? 1.12 : 1;
    const g = (.3 + heat * .7) * dim;
    P.push({
      x, y, vx: (Math.random() - .5) * .5 + (top ? 0 : (side ? .25 : -.25)), vy: -(.7 + g * 1.5 + Math.random() * .8) * boost,
      life: 0, max: 18 + Math.random() * 16 * (.7 + g), r: (7 + g * 10) * (.6 + Math.random() * .5) * boost, seed: Math.random() * 99, kind: 0
    });
  }
  function spark(x, y, speed, n, kind = 1) {
    for (let i = 0; i < n && P.length < MAXP + 120; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (.4 + Math.random() * .8);
      P.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.5, life: 0, max: 40 + Math.random() * 30, r: 2 + Math.random() * 3, seed: Math.random() * 99, kind });
    }
  }
  // Soft glowing dots, pre-rendered per colour so hundreds can be drawn every frame.
  const SPR = new Map(), HS = 12, LS_ = 8;
  const qh = h => ((Math.round(h / HS) * HS) % 360 + 360) % 360, ql = l => Math.round(l / LS_) * LS_;
  function sprite(h, l) {
    h = qh(h); l = ql(l);
    const k = h * 1000 + l; let c = SPR.get(k); if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, `hsla(${h},100%,${Math.min(96, l + 18)}%,1)`); g.addColorStop(.35, `hsla(${h},100%,${l}%,.6)`); g.addColorStop(1, `hsla(${h},100%,${l}%,0)`);
    x.fillStyle = g; x.fillRect(0, 0, 32, 32); SPR.set(k, c); return c;
  }
  // Build every colour the fire can use ahead of time, a few per idle moment, so nothing is created mid-run.
  let warmed = false;
  function warm() {
    if (warmed) return; warmed = true;
    const jobs = [];
    for (let h = 0; h < 360; h += HS) for (let l = 40; l <= 80; l += LS_) jobs.push([h, l]);
    const idle = window.requestIdleCallback || (f => setTimeout(() => f({ timeRemaining: () => 8 }), 30));
    (function chunk(d) { let n = 0; while (jobs.length && (n++ < 6 || d.timeRemaining() > 2)) sprite(...jobs.pop()); if (jobs.length) idle(chunk); })({ timeRemaining: () => 0 });
  }
  // [hue, lightness, alpha] for a particle at age t (0 new, 1 gone)
  function color(p, t) {
    if (p.kind === 2) return [hue + p.seed * 40, 66, 1 - t];
    if (p.kind === 1) return stage >= 2 ? [195 + t * 40, 78 - t * 20, 1 - t] : [45 - t * 30, 72 - t * 16, 1 - t];
    const a = .9 * (1 - t) * (1 - t * .4);
    if (stage === 3) return [hue + t * 90 + p.seed, 62 - t * 14, a];
    if (stage === 2) return [192 + t * 50, 64 - t * 18, a];
    return [48 - t * 44, 58 - t * 16, a];
  }
  function frame(now) {
    raf = 0; if (!cv) return;
    const k = last ? Math.min(3, (now - last) / 16.67) : 1; last = now;
    if (!R) measure();
    const r = R;
    cx.clearRect(0, 0, W, H);
    if (active && stage > 0) {
      const n = (2.2 + heat * 4) * (stage === 3 ? 1.5 : stage === 2 ? 1.25 : 1) * dim * k;
      const cnt = Math.min(14, Math.floor(n) + (Math.random() < n % 1 ? 1 : 0));
      for (let i = 0; i < cnt && P.length < MAXP; i++) spawn(r);
      if (stage === 3 && Math.random() < .3 * k) spark(r.x + Math.random() * r.w, r.y, 2.2, 1, 2);
      if (now - lastCrackle > 180 + Math.random() * 320) { lastCrackle = now; SND.crackle(heat * .6 + stage * .15); }
    }
    dim += (1 - dim) * .04 * k; hue = (hue + 2.2 * k) % 360;
    cx.globalCompositeOperation = 'lighter';
    const cxm = r.x + r.w / 2;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i]; p.life += k;
      const t = p.life / p.max;
      if (t >= 1) { P[i] = P[P.length - 1]; P.pop(); continue; }
      if (p.kind) { p.vy += .12 * k; p.vx *= 1 - .02 * k; }
      else { p.vx += (Math.sin((p.life + p.seed) * .25) * .08 + (cxm - p.x) * .0006) * k; p.vy *= 1 - .015 * k; }
      p.x += p.vx * k; p.y += p.vy * k;
      const rad = p.kind ? p.r * (1 - t * .5) : p.r * (1 - t * .75);
      const [h, l, al] = color(p, t), d = rad * 2.6;
      if (d < 1.5 || al <= .01) continue;
      cx.globalAlpha = al > 1 ? 1 : al; cx.drawImage(sprite(h, l), p.x - d / 2, p.y - d / 2, d, d);
    }
    cx.globalAlpha = 1; cx.globalCompositeOperation = 'source-over';
    if (active || P.length) raf = requestAnimationFrame(frame); else last = 0;
  }
  const loop = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function burst(n, speed) {
    if (RM || !cv) return; if (!R) measure();
    spark(R.x + R.w / 2, R.y + R.h / 2, speed, n, stage === 3 ? 2 : 1); loop();
  }

  /* ---------- popups and classes ---------- */
  function popup(text, cls = '') {
    if (!game) return;
    const d = document.createElement('div'); d.className = 'fxpop ' + cls; d.textContent = text; d.setAttribute('aria-hidden', 'true');
    game.append(d); setTimeout(() => d.remove(), 1300);
  }
  function setStageClasses() {
    box.classList.remove('f1', 'f2', 'f3'); if (stage) box.classList.add('f' + stage);
    game.classList.toggle('inferno', stage === 3); game.classList.toggle('lit', stage > 0);
  }
  function kick(el, cls) { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { } };

  const STREAK = { 10: 'Nice streak', 20: 'Unstoppable', 30: 'Machine', 40: 'Market maker', 50: 'Legendary' };

  return {
    sound: SND,
    unlock() { A(); },
    preview(style) { if (style !== 'off') { SND.correct(style); setTimeout(() => SND.correct(style), 260); setTimeout(() => SND.correct(style), 520); } },
    warm() { warm(); },
    start(dur) {
      ensure(); A();
      const k = Math.min(1, dur / 120);
      T = [Math.max(5, Math.round(25 * k)), Math.max(9, Math.round(45 * k)), Math.max(12, Math.round(60 * k))];
      active = true; stage = 0; heat = 0; dim = 1; P = []; R = null; last = 0; setStageClasses(); warm(); loop();
    },
    hit(ok, score, streak) {
      if (!box) return;
      if (!ok) { SND.wrong(); dim = .35; return; }
      const ns = score >= T[2] ? 3 : score >= T[1] ? 2 : score >= T[0] ? 1 : 0;
      const prev = stage;
      if (ns > stage) {
        stage = ns; setStageClasses(); kick(host, 'boom'); kick(document.getElementById('gScore'), 'bump');
        if (ns === 1) { SND.ignite(); popup('On fire', 'fire'); burst(30, 4); buzz(30); }
        if (ns === 2) { SND.pop(); popup('Blue flame', 'blue'); burst(90, 7); buzz([30, 40, 60]); }
        if (ns === 3) { SND.inferno(); popup('Inferno', 'inf'); burst(160, 9); buzz([40, 40, 40, 40, 120]); }
      } else SND.correct(streak, stage);
      heat = stage === 1 ? (score - T[0]) / (T[1] - T[0]) : stage === 2 ? (score - T[1]) / (T[2] - T[1]) : stage === 3 ? Math.min(1, .3 + (score - T[2]) / 25) : 0;
      if (stage && prev === stage) burst(4 + stage * 2, 2.5);
      if (STREAK[streak] && prev === stage) { popup(streak + ' · ' + STREAK[streak], 'small'); SND.chime(); }
      loop();
    },
    stop() { active = false; stage = 0; heat = 0; if (box) setStageClasses(); },
    end(pb, up) { this.stop(); P = []; if (up) SND.rankup(); else SND.end(pb); if (pb || up) confetti(); },
    get stage() { return stage; }
  };

  /* ---------- confetti for personal bests ---------- */
  function confetti() {
    if (RM) return;
    const c = document.createElement('canvas'); c.className = 'confetti'; c.setAttribute('aria-hidden', 'true'); document.body.append(c);
    const d = Math.min(devicePixelRatio || 1, 2), W = innerWidth, H = innerHeight; c.width = W * d; c.height = H * d;
    const x = c.getContext('2d'); x.scale(d, d);
    const cols = ['#ffd84a', '#ffffff', '#8b97ff', '#ff8a3d', '#7fe3ff'];
    const bits = Array.from({ length: 140 }, () => ({ x: W / 2 + (Math.random() - .5) * 120, y: H * .35, vx: (Math.random() - .5) * 14, vy: -6 - Math.random() * 10, r: Math.random() * 6, vr: (Math.random() - .5) * .4, w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, c: cols[Math.random() * cols.length | 0] }));
    const t0 = performance.now();
    (function step(now) {
      x.clearRect(0, 0, W, H);
      bits.forEach(b => { b.vy += .32; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.r += b.vr; x.save(); x.translate(b.x, b.y); x.rotate(b.r); x.fillStyle = b.c; x.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); x.restore(); });
      if (now - t0 < 3200) requestAnimationFrame(step); else c.remove();
    })(t0);
  }
})();
