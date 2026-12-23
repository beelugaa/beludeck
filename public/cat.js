// La vie du chat : où il va et ce qu'il fait. Son dessin est dans cat-rig.js.
// Il ne reçoit jamais les appuis, donc il ne gêne aucun bouton.
import { Rig, POSES, ease } from './cat-rig.js';
const IDLE = 20, SLEEPY = 240, STOP = Symbol('stop');
const rnd = (a, b) => a + Math.random() * (b - a), one = (l) => l[Math.floor(Math.random() * l.length)], mix = (a, b, t) => a + (b - a) * t;

export function makeCat({ grid, allowed, playing }) {
  const el = document.createElement('canvas'); el.id = 'chat'; el.hidden = true; el.setAttribute('aria-hidden', 'true'); document.body.append(el);
  const c = el.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)'), rig = new Rig();
  let on = null, x = 0, y = 0, unit = .5, box = 0, last = 0, frame = 0, turn = 0, idle = 0, still = 0, job = null, waits = [], resting = false, flying = false, glance = null;

  /* ---------- Places ---------- */
  const height = () => (grid.querySelector('.key:not(.small)') ?? grid.querySelector('.key'))?.getBoundingClientRect().height ?? 90;
  function measure() { const h = Math.max(36, Math.min(104, height() * .54)); unit = h / 100; const b = Math.ceil(h * 3.4), d = Math.min(3, devicePixelRatio || 1); if (b !== box) { box = b; el.width = el.height = b * d; el.style.width = el.style.height = `${b}px`; c.setTransform(d, 0, 0, d, 0, 0); } }
  // Assis, il est dans le coin du haut du bouton, le seul endroit vide. Il marche sur le bord.
  const spot = (k) => { const r = k.getBoundingClientRect(); return { x: r.left + 38 * unit, y: r.top + 80 * unit }; }, top = (k) => k.getBoundingClientRect().top + 5 * unit;
  const visible = (k) => { const r = k.getBoundingClientRect(), g = grid.getBoundingClientRect(); return r.width && r.top >= Math.max(0, g.top - 4) && r.bottom <= innerHeight + 4 && r.left >= -2 && r.right <= innerWidth + 2; };
  const keys = () => [...grid.querySelectorAll('.key')].filter(visible), find = (id) => (id ? grid.querySelector(`[data-id="${CSS.escape(id)}"]`) : null);

  /* ---------- Temps : tout avance avec l'image affichée, et s'arrête dès qu'il a autre chose à faire ---------- */
  function begin(fn) { const mine = ++turn; waits = []; job = null; resting = flying = false; glance = null; const ok = () => { if (mine !== turn) throw STOP; };
    fn({ wait: async (s) => { ok(); await new Promise((r) => waits.push({ s, r })); ok(); }, during: async (s, each) => { ok(); await new Promise((r) => { let t = 0; job = (dt) => { t += dt; each(Math.min(1, t / s), dt, t); if (t >= s) { job = null; r(); } }; }); ok(); }, until: async (each) => { ok(); await new Promise((r) => { job = (dt) => { if (each(dt)) { job = null; r(); } }; }); ok(); }, ok }).catch((e) => { if (e !== STOP) throw e; }); }
  const aim = (to) => { if (Math.abs(to - x) > 3) rig.want = to > x ? 1 : -1; };
  const dust = (n, way = 0) => { for (let i = 0; i < n; i++) rig.puff('dust', x + rnd(-16, 16) * unit, y - 2, (rnd(-60, 60) - way * 40) * unit, rnd(-34, -6) * unit, rnd(.35, .6), unit * rnd(1.4, 2.4)); };
  const heart = () => { for (let i = 0; i < 3; i++) rig.puff('heart', x + rnd(-14, 26) * unit, y - 92 * unit, rnd(-14, 14) * unit, rnd(-52, -34) * unit, rnd(.9, 1.4), unit * rnd(1.5, 2.3)); };

  /* ---------- Gestes ---------- */
  async function jump(z, to, quick) {
    aim(to.x); const dx = to.x - x, dy = to.y - y, far = Math.hypot(dx, dy) / unit, sx = x, sy = y; rig.gait = 0;
    // L'élan : il se ramasse, et remue l'arrière-train quand il prend son temps
    rig.to('crouch', quick ? 34 : 14, { lookY: dy < 0 ? -1 : 1, lookX: .6 });
    if (quick) await z.wait(.075); else { const w = far > 160 ? .62 : .32; await z.during(w, (t, _, s) => { rig.goal.hx = POSES.crouch.hx + Math.sin(s * 30) * 2.3 * Math.sin(t * Math.PI); rig.goal.hy = POSES.crouch.hy - Math.abs(Math.sin(s * 15)) * 1.6; }); }
    dust(2, Math.sign(dx)); const T = Math.min(quick ? .5 : .66, .27 + far * .00062), up = Math.min(150, 42 + far * .2) * unit, peak = Math.min(sy, to.y) - up, a = Math.sqrt(sy - peak), b = Math.sqrt(to.y - peak), m = a / (a + b); let kind = ''; flying = true;
    await z.during(T, (t) => {
      x = mix(sx, to.x, t); const v = t < m ? (m - t) / m : -(t - m) / (1 - m); y = t < m ? mix(sy, peak, 1 - v * v) : mix(peak, to.y, v * v);
      const next = t < .36 ? 'leap' : t < .62 ? 'tuck' : 'reach'; if (next !== kind) rig.to(kind = next, 22); rig.goal.rot = v * -.42 * Math.min(1, far / 90); rig.goal.sy = 1 + Math.abs(v) * .07; rig.goal.sx = 1 - Math.abs(v) * .04;
    });
    x = to.x; y = to.y; flying = false; rig.to('land', 40); rig.bump(Math.min(5.6, 2.6 + far * .01)); dust(far > 110 ? 5 : 3); await z.wait(.11);
  }
  async function walk(z, to) {
    aim(to); await z.wait(Math.abs(rig.want - rig.face) > .5 ? .16 : 0); const far = Math.abs(to - x) / unit, run = far > 190 && Math.random() < .75, max = run ? 158 : 78, way = Math.sign(to - x); let v = 0, step = 0; rig.to('stand', 13, run ? { ey: -47, ex: 29 } : {});
    await z.until((dt) => {
      const left = Math.abs(to - x) / unit, soft = run ? 260 : 210; v = Math.min(v + soft * dt, max, Math.sqrt(2 * soft * left) + 6); const d = Math.min(left, v * dt); x += way * d * unit; rig.moved = d; rig.gait = Math.min(run ? 2 : 1, v / (run ? 52 : 40));
      step += d; if (step > (run ? 95 : 140)) { step = 0; rig.puff('dust', x - way * 20 * unit, y - 2, -way * 26 * unit, -12 * unit, .45, unit * 1.7); } return left < .6;
    });
    rig.gait = 0; rig.moved = 0; rig.to('stand', 14); if (run) { rig.bump(1.1); dust(2, -way); }
  }
  const sit = async (z, speed = 9) => { rig.to('sit', speed); await z.wait(.22); };
  const bored = {
    async look(z) { for (const l of [one([-1, 1]), one([-1, 1, 0]), 0]) { rig.set({ lookX: l, turn: .35 + l * .75, ex: 8 + l * 3, er: l * .07 }); await z.wait(rnd(.6, 1.3)); } },
    async lick(z) { rig.to('sit', 10, { f0x: 21, f0y: -47, ey: -57, er: .2, turn: .8, happy: 1 }); await z.wait(.35); await z.during(2.1, (t, _, s) => { const l = Math.max(0, Math.sin(s * 11)); rig.goal.tongue = l; rig.goal.er = .2 + l * .08; rig.goal.ey = -57 - l * 2.4; });
      rig.set({ tongue: 0 }); await z.during(1.3, (t, _, s) => { const l = Math.sin(s * 9); rig.goal.f0x = 24 + l * 2; rig.goal.f0y = -62 - l * 11; rig.goal.er = .24 - l * .05; rig.goal.earR = .25 + l * .25; }); },
    async scratch(z) { rig.to('sit', 14, { er: .34, ex: 11, ey: -56, happy: 1, f2x: 21, f2y: -46, earR: .4 }); await z.wait(.25); await z.during(1.5, (t, _, s) => { const l = Math.sin(s * 52); rig.p.f2x = 21 + l * 3.4; rig.p.f2y = -46 + l * 5; rig.p.er = .34 + l * .035; }); rig.bump(1); },
    async stretch(z) { rig.to('stand', 10); await z.wait(.25); rig.to('stretch', 6); await z.wait(.7); await z.during(1.1, (t, _, s) => { rig.goal.hy = -33 + Math.sin(s * 24) * .5; rig.goal.mouth = Math.sin(t * Math.PI) * .85; }); rig.to('stand', 8); await z.wait(.3); },
    async yawn(z) { rig.set({ eye: 0, er: -.14, ey: -65 }); await z.during(1.5, (t) => { rig.goal.mouth = Math.sin(t * Math.PI); rig.goal.earL = -.3 * Math.sin(t * Math.PI); rig.goal.earR = .3 * Math.sin(t * Math.PI); }); rig.set({ eye: 1 }); },
    // Une luciole passe : il la suit des yeux, donne des coups de patte, puis la rate
    async bug(z) { const f = { kind: 'dust', x, y: y - 100 * unit, vx: 0, vy: 0, life: 99, age: 14, size: unit * .9 }; rig.bits.push(f); try { await z.during(3.6, (t, _, s) => { const a = s * 2.6; f.x = x + (Math.cos(a) * 46 + 14) * unit * rig.want; f.y = y - (88 + Math.sin(a * 1.7) * 26) * unit; f.age = 12 + Math.sin(s * 9) * 6; const lx = Math.cos(a), ly = -Math.sin(a * 1.7); rig.set({ lookX: lx, lookY: ly, turn: .4 + lx * .7, er: ly * .1, tw: .35 }); const hit = lx > .55 && s > .8; rig.set({ f0x: hit ? 34 : 9, f0y: hit ? -58 + Math.sin(s * 26) * 9 : 0 }); }); } finally { f.life = 0; } rig.set({ f0x: 9, f0y: 0, earL: -.3, earR: .3 }); await z.wait(.5); },
    async tail(z) { rig.to('stand', 12); for (let i = 0; i < 5; i++) { rig.want *= -1; rig.bump(.9); await z.wait(.19); } dust(3); rig.set({ happy: 1 }); await z.wait(.4); },
  };
  async function dance(z) {
    const up = Math.random() < .45, beat = Math.PI * 2 / .52; rig.to(up ? 'up' : 'sit', 12, { happy: Math.random() < .6 ? 1 : 0, tw: .3 }); let next = 0;
    await z.during(rnd(5, 9), (t, _, s) => { const a = Math.sin(s * beat / 2), b = Math.abs(Math.sin(s * beat / 2)); if (!playing()) return;
      if (up) { rig.set({ f0x: 23 + a * 3, f0y: -47 - a * 13, f1x: -15 + a * 3, f1y: -45 + a * 13, ex: 4 + a * 5, er: a * .17, hx: -5 - a * 3.4, ey: -68 + b * 4, cx: 2 + a * 2.5 }); } else rig.set({ ey: -63 + b * 6, er: a * .13, ex: 8 + a * 2.5, cy: -37 + b * 2, f0y: Math.min(0, -a * 11), f1y: Math.min(0, a * 11) });
      if (s > next) { next = s + 1.04; rig.puff('note', x + rnd(18, 34) * unit, y - 80 * unit, rnd(4, 22) * unit, -34 * unit, 1.5, unit * rnd(.8, 1.1)); } });
  }
  async function nap(z) { await bored.yawn(z); rig.to('lie', 4); await z.wait(1); for (;;) { rig.puff('z', x + 34 * unit * rig.want, y - 42 * unit, 9 * unit, -20 * unit, 2.6, unit * rnd(1.1, 1.7)); await z.wait(1.7); } }
  // Assis tranquille : il attend, danse s'il y a de la musique, et trouve de quoi s'occuper
  async function rest(z) { resting = true; let n = 0; for (;;) { if (still > SLEEPY && !playing()) await nap(z); if (playing() && Math.random() < .75) await dance(z); else { await sit(z); await z.wait(rnd(1.2, 3.4)); if (n++ > 0 || Math.random() < .5) { await bored[one(['look', 'look', 'lick', 'scratch', 'yawn', 'bug', 'stretch'])](z); await sit(z); } } } }

  /* ---------- Ce qui le fait bouger ---------- */
  function go(k, press) {
    const same = on?.id === k.dataset.id && resting; on = { id: k.dataset.id }; measure(); const to = spot(k); show(to);
    if (calm.matches) { x = to.x; y = to.y; begin(async (z) => { await sit(z); }); return; }
    begin(async (z) => {
      if (same && Math.hypot(to.x - x, to.y - y) < 6) { rig.to('sit', 16, { happy: 1 }); rig.bump(3.4); heart(); await z.wait(.75); } // il est déjà là : il est content
      else { await jump(z, to, press); const now = find(on.id); if (press && now) { now.classList.remove('miaou'); void now.offsetWidth; now.classList.add('miaou'); } if (press) glance = .9; }
      await rest(z);
    });
  }
  // Balade : il descend au bord, marche ou court le long de la rangée, saute ailleurs, et s'occupe en route
  async function stroll(z) {
    for (let n = 0; ; n++) {
      const list = keys(); if (!list.length) return; if (still > SLEEPY && !playing()) { const k = find(on?.id) ?? list[0]; const s = spot(k); if (Math.hypot(s.x - x, s.y - y) > 6) await jump(z, s); await nap(z); }
      const here = find(on?.id), row = here ? list.filter((k) => k !== here && Math.abs(top(k) - top(here)) < 6) : [];
      if (row.length && (n === 0 || Math.random() < .68)) {
        const k = one(row), r = k.getBoundingClientRect(); if (Math.abs(y - top(here)) > 6) await jump(z, { x: here.getBoundingClientRect().left + here.offsetWidth * .5, y: top(here) }); await walk(z, r.left + r.width * rnd(.3, .7)); on = { id: k.dataset.id };
        const what = Math.random(); if (what < .3) { await sit(z); await bored[one(['look', 'lick', 'bug'])](z); } else if (what < .42) await bored.stretch(z); else if (what < .5) await bored.tail(z); else await z.wait(rnd(.2, .9)); if (Math.random() < .5) continue; await jump(z, spot(k));
      } else { const k = one(list.length > 1 ? list.filter((k) => k !== here) : list); on = { id: k.dataset.id }; await jump(z, spot(k)); }
      await sit(z); if (playing() && Math.random() < .5) await dance(z); else { await z.wait(rnd(.5, 1.5)); await bored[one(['look', 'lick', 'scratch', 'bug', 'yawn', 'look'])](z); await sit(z); await z.wait(rnd(.4, 1.8)); }
    }
  }
  function show(to) { if (!el.hidden) return; el.hidden = false; x = to.x; y = to.y - 160 * unit; rig.p = { ...POSES.reach }; start(); }

  /* ---------- Image par image ---------- */
  function tick(ms) {
    frame = 0; if (el.hidden || document.hidden) return; frame = requestAnimationFrame(tick); const gap = (ms - last) / 1000; if (gap < (rig.p.eye < .1 && resting ? .045 : .012)) return; last = ms; if (document.querySelector('dialog[open]')) return; const dt = Math.min(.05, gap); idle += dt; still += dt;
    for (let s = 0; s < 2; s++) { const h = dt / 2; job?.(h); rig.update(h, rig.moved ?? 0); rig.moved = 0; } if (glance !== null && (glance -= dt) <= 0) glance = null;
    for (const w of waits.splice(0)) { w.s -= dt; if (w.s <= 0) w.r(); else waits.push(w); }
    if (resting && idle > IDLE && !calm.matches && rig.p.eye > .3) begin(stroll);
    rig.ground += ((flying ? 0 : 1) - rig.ground) * Math.min(1, dt * 14); c.clearRect(0, 0, box, box); c.save(); c.translate(box / 2, box * .72); c.save(); c.scale(unit, unit); rig.draw(c); c.restore(); c.translate(-x, -y); rig.particles(c); c.restore(); el.style.transform = `translate(${(x - box / 2).toFixed(2)}px, ${(y - box * .72).toFixed(2)}px)`;
  }
  const start = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  const busy = () => { idle = 0; if (rig.p.eye < .3 && resting) { rig.bump(1.4); } still = 0; };
  grid.addEventListener('click', (e) => { const k = e.target.closest('.key'); if (!k || !allowed()) return; busy(); go(k, true); }, true);
  addEventListener('pointerdown', busy, { passive: true });
  // Le deck a bougé (défilement, rotation, dossier ouvert) : il suit son bouton, ou en choisit un autre
  function follow() {
    if (!allowed()) { turn++; el.hidden = true; return; } measure(); const k = find(on?.id);
    if (k && visible(k)) { const to = spot(k); if (el.hidden) go(k); else if (resting) { x = to.x; y = to.y; } start(); return; }
    const l = keys(); if (l.length) go(one(l)); else { turn++; el.hidden = true; }
  }
  let soon = 0; const later = () => { cancelAnimationFrame(soon); soon = requestAnimationFrame(follow); };
  addEventListener('resize', later); addEventListener('scroll', later, { capture: true, passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { start(); later(); } });
  later(); return { follow: later, music() {}, rig, act: (n) => begin(async (z) => { resting = true; await sit(z); await (n === 'dance' ? dance(z) : n === 'nap' ? nap(z) : bored[n](z)); await rest(z); }) };
}
