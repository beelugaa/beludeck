// La vie du chat : où il va et ce qu'il fait. Son dessin est dans cat-rig.js.
// Le dessus de chaque bouton est son sol, comme dans un jeu de plateforme : il court dessus et ne saute que les trous.
// Il ne reçoit jamais les appuis, donc il ne gêne aucun bouton.
import { Rig, POSES } from './cat-rig.js';
const IDLE = 20, SLEEPY = 240, STOP = Symbol('stop'), RUN = 255, WALK = 66;
const rnd = (a, b) => a + Math.random() * (b - a), one = (l) => l[Math.floor(Math.random() * l.length)], mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function makeCat({ grid, allowed, playing }) {
  document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/cat.css' }));
  const el = document.createElement('canvas'); el.id = 'chat'; el.hidden = true; el.setAttribute('aria-hidden', 'true'); document.body.append(el);
  const c = el.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)'), rig = new Rig();
  // on : le bouton sous ses pattes. at : sa place dessus, de 0 à 1. v : sa vitesse. air : le saut en cours
  let on = null, at = .2, x = 0, y = 0, v = 0, air = null, unit = .5, box = 0, last = 0, frame = 0, turn = 0, idle = 0, still = 0, job = null, waits = [], resting = false;

  /* ---------- Le terrain ---------- */
  const height = () => (grid.querySelector('.key:not(.small):not(.bar)') ?? grid.querySelector('.key'))?.getBoundingClientRect().height ?? 90;
  function measure() { const h = clamp(height() * .54, 42, 108); unit = h / 100; const b = Math.ceil(h * 2.6), d = Math.min(2.5, devicePixelRatio || 1); if (b !== box) { box = b; el.width = el.height = b * d; el.style.width = el.style.height = `${b}px`; c.setTransform(d, 0, 0, d, 0, 0); } }
  const find = (id) => (id ? grid.querySelector(`[data-id="${CSS.escape(id)}"]`) : null);
  const visible = (k) => { const r = k.getBoundingClientRect(), g = grid.getBoundingClientRect(); return r.width && r.top >= Math.max(0, g.top - 4) && r.bottom <= innerHeight + 4 && r.left >= -2 && r.right <= innerWidth + 2; };
  const keys = () => [...grid.querySelectorAll('.key')].filter(visible);
  const rounds = new Map(), round = (k) => { const w = k.offsetWidth, n = `${k.className}|${w}`; if (!rounds.has(n)) rounds.set(n, Math.min(w / 2, parseFloat(getComputedStyle(k).borderTopLeftRadius) || 0)); return rounds.get(n); };
  // Le sol suit le bord du bouton, coins ronds compris
  const plat = (k) => { const r = k.getBoundingClientRect(), q = round(k); return { k, l: r.left + q * .42, r: r.right - q * .42, y: r.top + 1, floor: (px) => { const d = Math.max(0, r.left + q - px, px - (r.right - q)); return r.top + 1 + q - Math.sqrt(Math.max(0, q * q - Math.min(d, q) ** 2)); } }; };
  const land = () => keys().map(plat);
  // Sa place sur un bouton : là où il cache le moins le nom du bouton du dessus
  function spot(k) {
    const p = plat(k), w = 21 * unit, names = [...grid.querySelectorAll('.key .label')].map((l) => { const g = document.createRange(); g.selectNodeContents(l); return g.getBoundingClientRect(); }).filter((r) => r.width && r.bottom > p.y - 72 * unit && r.top < p.y);
    let best = null; for (let i = 0; i <= 10; i++) { const px = mix(p.l, p.r, i / 10), hide = names.reduce((s, r) => s + Math.max(0, Math.min(r.right, px + w) - Math.max(r.left, px - w)), 0), cost = hide * 4 + Math.abs(i / 10 - .12) * 6 * unit; if (!best || cost < best.cost) best = { cost, at: i / 10 }; } return best.at;
  }
  // Le chemin le plus court : de bouton en bouton sur la même rangée, ou vers la rangée voisine
  function route(from, to) {
    const L = land(), a = L.find((p) => p.k === from), b = L.find((p) => p.k === to); if (!a || !b) return null; const mid = (p) => (p.l + p.r) / 2, cost = new Map([[a, 0]]), prev = new Map(), open = new Set([a]);
    while (open.size) {
      let p = null; for (const q of open) if (!p || cost.get(q) < cost.get(p)) p = q; open.delete(p); if (p === b) break; const near = [];
      for (const way of [-1, 1]) { const side = L.filter((q) => q !== p && Math.abs(q.y - p.y) < 8 && (mid(q) - mid(p)) * way > 0).sort((m, n) => (mid(m) - mid(n)) * way)[0]; if (side) near.push([side, Math.abs(mid(side) - mid(p))]);
        const row = L.filter((q) => (q.y - p.y) * way >= 8 && Math.min(q.r, p.r) - Math.max(q.l, p.l) > Math.min(p.r - p.l, q.r - q.l) * .3).sort((m, n) => (m.y - n.y) * way)[0]; if (row) for (const q of L) if (Math.abs(q.y - row.y) < 8 && Math.min(q.r, p.r) > Math.max(q.l, p.l)) near.push([q, 150 * unit + Math.abs(q.y - p.y) + Math.abs(mid(q) - mid(p))]); }
      for (const [q, d] of near) if (cost.get(p) + d < (cost.get(q) ?? 1e9)) { cost.set(q, cost.get(p) + d); prev.set(q, p); open.add(q); }
    }
    if (!prev.has(b) && a !== b) return null; const l = [b.k]; let p = b; while (p !== a) l.unshift((p = prev.get(p)).k); return l;
  }

  /* ---------- Temps : tout avance avec l'image affichée, et s'arrête dès qu'il a autre chose à faire ---------- */
  function begin(fn) { const mine = ++turn; waits = []; job = null; resting = false; const ok = () => { if (mine !== turn) throw STOP; };
    fn({ wait: async (s) => { ok(); if (s > 0) await new Promise((r) => waits.push({ s, r })); ok(); }, during: async (s, each) => { ok(); await new Promise((r) => { let t = 0; job = (dt) => { t += dt; each(Math.min(1, t / s), dt, t); if (t >= s) { job = null; r(); } }; }); ok(); }, until: async (each) => { ok(); await new Promise((r) => { job = (dt) => { if (each(dt)) { job = null; r(); } }; }); ok(); }, ok }).catch((e) => { if (e !== STOP) throw e; }); }
  const dust = (n, way = 0, back = 0) => { for (let i = 0; i < n; i++) rig.puff('dust', x + (rnd(-12, 12) - back * way) * unit, y - 2 * unit, (rnd(-40, 40) - way * 50) * unit, rnd(-26, -4) * unit, rnd(.3, .5), unit * rnd(.8, 1.5)); };
  const heart = () => { for (let i = 0; i < 3; i++) rig.puff('heart', x + rnd(-8, 22) * unit, y - 80 * unit, rnd(-12, 12) * unit, rnd(-48, -32) * unit, rnd(.9, 1.3), unit * rnd(1.1, 1.700)); };
  const thud = (k) => { k.classList.remove('miaou'); void k.offsetWidth; k.classList.add('miaou'); };

  /* ---------- Se déplacer ---------- */
  // Un saut va toujours jusqu'au bout, même s'il change d'avis en l'air
  function fly(dt) {
    const f = air, p = f.to.isConnected ? plat(f.to) : null; if (p) { f.ex = clamp(f.ex, p.l, p.r); f.ey = p.floor(f.ex); } f.t = Math.min(1, f.t + dt / f.T); const t = f.t, m = f.m, k = t < m ? (m - t) / m : -(t - m) / (1 - m);
    x = mix(f.sx, f.ex, t); y = t < m ? mix(f.sy, f.top, 1 - k * k) : mix(f.top, f.ey, k * k); if (f.hop) { const kind = t < .55 ? 'leap' : 'reach'; if (kind !== f.kind) rig.to(f.kind = kind, 20, kind === 'reach' ? { f0y: -8, f1y: -3, rot: .06 } : { rot: -.07, hy: -30, f0y: -20, f1y: -14 }); } else { const kind = t < .4 ? 'leap' : t < .66 ? 'tuck' : 'reach'; if (kind !== f.kind) rig.to(f.kind = kind, 18); rig.goal.rot = clamp(-k * f.tilt, -1, .75); }
    if (t < 1) return; on = f.to; at = p ? (x - p.l) / (p.r - p.l) : .5; air = null; rig.p.rot *= .3; const hard = f.hop ? 1 : clamp(Math.abs(f.ey - f.top) / unit / 40, 1.500, 3.400); rig.bump(hard); if (f.hop) { rig.phase = .52; dust(1, f.way, 6); } else { rig.to('land', 34); dust(3); thud(on); v *= .4; }
  }
  function leap(to, ex, hop) {
    const p = plat(to), ey = p.floor(ex), dx = ex - x, d = Math.abs(dx) / unit, rise = hop ? clamp(4 + d * .13, 6, 60) : clamp(16 + d * .14, 18, 70), top = Math.min(y, ey) - rise * unit, a = Math.sqrt(y - top), b = Math.sqrt(ey - top), m = a / (a + b), fall = (a + b) / Math.sqrt(unit) * .0305;
    air = { to, sx: x, sy: y, ex, ey, top, m, t: 0, way: Math.sign(dx) || rig.want, hop, tilt: clamp(Math.abs(ey - y) / unit / 170, .15, 1) * (d < 60 ? 1 : .7), T: hop ? Math.max(.17, d / Math.max(Math.abs(v), 165)) : clamp(fall, .34, .8) }; rig.gait = 0;
  }
  // Il rejoint un point d'un bouton : il court, prend les trous dans sa foulée, et saute d'une rangée à l'autre
  async function travel(z, to, goal, pace = RUN) {
    let path = null, crouch = 0, skid = 0, top = 0, steps = 0;
    await z.until((dt) => {
      if (air) { fly(dt); path = null; return false; } if (!to.isConnected || !on?.isConnected) return true;
      if (!path || path[0] !== on) { path = route(on, to); if (!path) { if (on === to) path = [to]; else { rig.want = to.getBoundingClientRect().left > x ? 1 : -1; const p = plat(to); leap(to, mix(p.l, p.r, goal), false); return false; } } }
      const here = plat(on), next = path[1] && plat(path[1]), flat = next && Math.abs(next.y - here.y) < 8; let stop, run = 0, i = 0;
      // Où s'arrête la ligne droite : au bout du chemin, ou sous le bouton de la rangée d'après
      let p = here; while (path[i + 1]) { const q = plat(path[i + 1]); if (Math.abs(q.y - p.y) >= 8) { const l = Math.max(p.l, q.l), r = Math.min(p.r, q.r), end = path[i + 1] === to ? mix(q.l, q.r, goal) : q.l + (q.r - q.l) / 2; stop = l < r ? clamp(clamp(end - Math.sign(end - x) * 26 * unit, l, r), l, r) : (l + r) / 2; break; } p = q; i++; } stop ??= mix(p.l, p.r, goal);
      const gap = stop - x, way = Math.sign(gap) || 1, left = Math.abs(gap) / unit, slow = !path[i + 1]; run = pace > 100 && (left > 70 || Math.abs(v) > 90);
      if (left < 1.500 && Math.abs(v) < 60) { // Arrivé au point voulu
        v = 0; rig.gait = 0; x = stop; if (!next) { y = here.floor(x); at = (x - here.l) / Math.max(1, here.r - here.l); return true; }
        const q = next, ex = clamp(path[1] === to ? mix(q.l, q.r, goal) : (q.l + q.r) / 2, x - 70 * unit, x + 70 * unit); if (!crouch) { if (Math.abs(ex - x) > 4 * unit) rig.want = ex > x ? 1 : -1; rig.to('crouch', 24, { pitch: q.y < here.y ? -.45 : .35 }); } crouch += dt; if (crouch < (pace > 100 ? .15 : .3)) return false; crouch = 0; dust(2); leap(path[1], clamp(ex, q.l, q.r), false); return false;
      }
      crouch = 0; // Demi-tour : il freine en glissant, puis repart
      if (v * way < -30) { if (!skid) { rig.to('brake', 26); dust(2, -way, -14); } skid = 1; rig.gait = 0; v -= Math.sign(v) * 900 * dt; if (Math.random() < dt * 14) dust(1, -way, -14); }
      else {
        if (rig.want !== way) { rig.want = way; } if (skid || top !== (run ? 2 : 1)) { skid = 0; top = run ? 2 : 1; rig.to('stand', 15); }
        const max = run ? pace * clamp(.8 + left / 1400, .8, 1.250) : Math.min(pace, WALK), brake = Math.sqrt(2 * (slow ? 520 : 700) * left) + 5, s = Math.abs(v); v = way * Math.min(s + (run ? 620 : 240) * dt, s > max ? s - 500 * dt : max, brake);
      }
      const old = x; x += v * unit * dt; if (!skid && (stop - x) * way < 0) x = stop; const moved = Math.abs(x - old) / unit; rig.moved = skid ? 0 : moved; rig.run = !skid && Math.abs(v) > 105 ? 1 : 0; rig.gait = skid ? 0 : clamp(Math.abs(v) / 40, 0, 1); if (rig.run && (steps += moved) > 124) { steps = 0; dust(1, way, 16); }
      if (flat && !skid) { const edge = way > 0 ? here.r : here.l; if ((x - edge) * way >= -1) { x = edge; const q = next, ex = (way > 0 ? q.l : q.r) + way * Math.min(6 * unit, (q.r - q.l) * .3); y = here.floor(x); leap(path[1], ex, true); return false; } } else x = clamp(x, Math.min(here.l, x), Math.max(here.r, x));
      y = here.floor(clamp(x, here.l, here.r)); return false;
    });
    rig.gait = 0; rig.moved = 0; rig.run = 0; v = 0;
  }
  const face = () => { if (on && (at < .4 || at > .6)) rig.want = at < .4 ? 1 : -1; }; // la queue du côté du bord, pour ne pas cacher le nom
  const settle = async (z) => { rig.to('brake', 20); await z.wait(.13); };

  /* ---------- Ce qu'il fait quand il est posé ---------- */
  const sit = async (z, speed = 9) => { rig.to('sit', speed); await z.wait(.3); };
  const bored = {
    async look(z) { for (const l of [one([.95, -.5]), one([.05, .8, -.6]), .42]) { rig.set({ yaw: l, look: clamp(l, -1, 1), ex: 7 + l * 3, pitch: rnd(-.18, .2) }); await z.wait(rnd(.7, 1.500)); } },
    async lick(z) { rig.to('sit', 10, { f0x: 19, f0y: -42, ex: 9, ey: -50, pitch: .32, yaw: .62, happy: 1 }); await z.wait(.35); await z.during(2.200, (t, _, s) => { const l = Math.max(0, Math.sin(s * 10)); rig.goal.tongue = l; rig.goal.pitch = .34 - l * .14; rig.goal.ey = -49.500 - l * 1.800; rig.goal.f0y = -41 + l; }); rig.set({ tongue: 0 }); await z.during(1.500, (t, _, s) => { const l = Math.sin(s * 8.500); rig.set({ f0x: 15 + l * 2, f0y: -55 - l * 8, roll: .16 - l * .05, earA: .2 + l * .2, pitch: .2 }); }); },
    async yawn(z) { rig.set({ eye: 0, pitch: -.3, ey: -54 }); await z.during(1.600, (t) => { const a = Math.sin(t * Math.PI); rig.goal.mouth = a; rig.goal.earA = a * .5; }); rig.set({ eye: 1, mouth: 0 }); },
    async stretch(z) { rig.to('stand', 10); await z.wait(.3); rig.to('stretch', 6); await z.wait(.6); await z.during(1.200, (t, _, s) => { rig.goal.hy = -35 + Math.sin(s * 22) * .4; rig.goal.mouth = Math.sin(t * Math.PI) * .8; }); rig.to('stand', 8); await z.wait(.35); },
    async loaf(z) { rig.to('lie', 5, { eye: .9, yaw: .55, pitch: .05, roll: 0, ey: -20 }); await z.wait(rnd(2.500, 5)); },
    // Une petite lumière passe devant lui : il la suit des yeux et tape dessus
    async bug(z) { const f = { kind: 'dust', x, y: y - 80 * unit, vx: 0, vy: 0, life: 99, age: 14, size: unit * .55 }; rig.bits.push(f); try { await z.during(3.600, (t, _, s) => { const a = s * 2.300; f.x = x + (Math.cos(a) * 26 + 26) * unit * rig.want; f.y = y - (62 + Math.sin(a * 1.700) * 16) * unit; f.age = 12 + Math.sin(s * 9) * 5; const lx = Math.cos(a), hit = lx > .5 && s > .7; rig.set({ yaw: .55 + lx * .35, look: lx, pitch: Math.sin(a * 1.700) * -.3, tw: .28, f0x: hit ? 28 : 8, f0y: hit ? -46 + Math.sin(s * 24) * 8 : 0 }); }); } finally { f.life = 0; } rig.set({ f0x: 8, f0y: 0, earA: .3 }); await z.wait(.6); },
  };
  async function dance(z) { // Il marque le rythme de la tête et de la patte
    const beat = Math.PI * 2 / .52; rig.to('sit', 14, { happy: Math.random() < .5 ? 1 : 0, tw: .26, yaw: .3 }); let next = .2; await z.during(rnd(5, 9), (t, _, s) => { if (!playing()) return; const a = Math.sin(s * beat / 2), b = Math.abs(a); rig.set({ ey: -53 + b * 4, roll: a * .1, ex: 8 + a * 1.600, cy: -35 + b * 1.300, f0y: Math.min(0, -a * 6) }); if (s > next) { next = s + 1.300; rig.puff('note', x + rnd(16, 28) * unit, y - 66 * unit, rnd(4, 16) * unit, -28 * unit, 1.500, unit * rnd(.7, .9)); } });
  }
  async function nap(z) { await bored.yawn(z); rig.to('lie', 4); await z.wait(1); for (;;) { rig.puff('z', x + 30 * unit * rig.want, y - 32 * unit, 7 * unit, -16 * unit, 2.600, unit * rnd(.8, 1.200)); await z.wait(1.900); } }
  // Tranquille : il attend, marque le rythme s'il y a de la musique, et trouve de quoi s'occuper
  async function rest(z) { resting = true; let n = 0; for (;;) { if (still > SLEEPY && !playing()) await nap(z); if (playing() && Math.random() < .6) await dance(z); else { await sit(z); await z.wait(rnd(1.200, 3.400)); if (n++ > 0 || Math.random() < .5) { await bored[one(['look', 'look', 'lick', 'yawn', 'bug', 'stretch', 'loaf'])](z); await sit(z); } } } }

  /* ---------- Ce qui le fait bouger ---------- */
  function go(k, press) {
    const same = on === k && resting; measure(); const a = spot(k); if (el.hidden || !on?.isConnected) return enter(k, a);
    if (calm.matches) { on = k; at = a; place(); begin(async (z) => { await sit(z); }); return; }
    begin(async (z) => { if (same) { rig.to('sit', 16, { happy: 1 }); rig.bump(2.200); heart(); await z.wait(.75); } else { await travel(z, k, a); await settle(z); face(); } await rest(z); });
  }
  // Il arrive d'en haut et se pose sur le bouton
  function enter(k, a) { const p = plat(k); el.hidden = false; on = null; v = 0; rig.gait = 0; x = mix(p.l, p.r, a); y = p.y - 130 * unit; rig.p = { ...POSES.reach }; air = null; if (calm.matches) { on = k; at = a; place(); begin(async (z) => { await sit(z); }); } else { leap(k, x, false); begin(async (z) => { await z.until((dt) => { if (air) fly(dt); return !air; }); await z.wait(.12); await rest(z); }); } start(); }
  const place = () => { if (!on?.isConnected) return; const p = plat(on); x = mix(p.l, p.r, at); y = p.floor(x); };
  // Balade : il court d'un bout à l'autre, change de rangée, flâne un peu, et s'occupe en route
  async function stroll(z) {
    for (let n = 0; ; n++) {
      const l = keys(); if (!l.length || !on) return; if (still > SLEEPY && !playing()) { if (find(on.dataset.id)) await travel(z, on, spot(on), WALK); await nap(z); }
      const far = l.filter((k) => k !== on).sort((a, b) => Math.abs(b.getBoundingClientRect().left - x) - Math.abs(a.getBoundingClientRect().left - x)), fast = n === 0 || Math.random() < .68, k = far.length ? (fast ? one(far.slice(0, Math.ceil(far.length / 3))) : one(far)) : on; await travel(z, k, spot(k), fast ? RUN : WALK);
      if (fast) { await settle(z); if (Math.random() < .3) { rig.to('stand', 12); await z.wait(rnd(.3, .8)); continue; } } if (Math.random() < .2) await bored.stretch(z); face(); await sit(z); if (playing() && Math.random() < .5) await dance(z); else { await z.wait(rnd(.4, 1.300)); await bored[one(['look', 'lick', 'bug', 'yawn', 'look', 'loaf'])](z); await sit(z); await z.wait(rnd(.3, 1.500)); }
    }
  }

  /* ---------- Image par image ---------- */
  function tick(ms) {
    frame = 0; if (el.hidden || document.hidden) return; frame = requestAnimationFrame(tick); const gap = (ms - last) / 1000; if (gap < (air || v || rig.gait > .01 || !resting ? .006 : rig.p.eye < .1 && !rig.p.happy ? .062 : .03)) return; // posé, il lui faut moins d'images
    last = ms; if (document.querySelector('dialog[open]')) return; const dt = Math.min(.07, gap); idle += dt; still += dt;
    for (let s = 0; s < 2; s++) { const h = dt / 2; job?.(h); rig.update(h, rig.moved ?? 0); rig.moved = 0; }
    for (const w of waits.splice(0)) { w.s -= dt; if (w.s <= 0) w.r(); else waits.push(w); }
    if (resting && idle > IDLE && !calm.matches && rig.p.eye > .3) begin(stroll);
    rig.ground += ((air ? 0 : 1) - rig.ground) * Math.min(1, dt * 16); c.clearRect(0, 0, box, box); c.save(); c.translate(box / 2, box * .7); c.save(); c.scale(unit, unit); rig.draw(c); c.restore(); c.translate(-x, -y); rig.particles(c); c.restore(); el.style.transform = `translate(${(x - box / 2).toFixed(2)}px, ${(y - box * .7).toFixed(2)}px)`;
  }
  const start = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  const busy = () => { idle = 0; if (rig.p.eye < .3 && resting) rig.bump(1.400); still = 0; };
  grid.addEventListener('click', (e) => { const k = e.target.closest('.key'); if (!k || !allowed()) return; busy(); go(k, true); }, true);
  addEventListener('pointerdown', busy, { passive: true });
  // Le deck a bougé (défilement, rotation, dossier ouvert) : il reste sur son bouton, ou en choisit un autre
  function follow() {
    if (!allowed()) { turn++; el.hidden = true; return; } measure(); const l = keys(), k = on && find(on.dataset.id); if (!l.length) { turn++; el.hidden = true; on = null; return; }
    if (k && visible(k)) { const moved = on !== k; on = k; if (el.hidden) enter(k, spot(k)); else if (resting) { at = spot(k); place(); } else if (moved && !air) { place(); go(k); } start(); } else { const n = one(l); enter(n, spot(n)); }
  }
  let soon = 0; const later = () => { cancelAnimationFrame(soon); soon = requestAnimationFrame(follow); };
  addEventListener('resize', later); addEventListener('scroll', later, { capture: true, passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden) { start(); later(); } });
  later(); return { follow: later, rig, act: (n) => begin(async (z) => { resting = true; await sit(z); await (n === 'dance' ? dance(z) : n === 'nap' ? nap(z) : bored[n](z)); await rest(z); }) };
}
