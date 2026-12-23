// Le corps du chat : un petit squelette dessiné à chaque image. Aucune image, aucun lien avec la page.
// Unités : le chat fait environ 100 de haut. (0, 0) est au sol, sous son ventre ; y est négatif vers le haut.
const OUT = '#3b1d12', FUR = '#ff9d4d', DARK = '#e2742a', PALE = '#ffe9cf', PINK = '#ff9aa2', CAN = '#35d07f', TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const ease = (t) => t * t * (3 - 2 * t);

// Une pose : hanche, dos, poitrine (x, y, rayon), tête (x, y, angle), quatre pieds, queue et visage.
// Ordre des pieds : avant proche, avant loin, arrière proche, arrière loin.
const pose = (body, head, feet, tail, more = {}) => ({ hx: body[0], hy: body[1], hr: body[2], mx: body[3], my: body[4], mr: body[5], cx: body[6], cy: body[7], cr: body[8], ex: head[0], ey: head[1], er: head[2] ?? 0,
  f0x: feet[0], f0y: feet[1], f1x: feet[2], f1y: feet[3], f2x: feet[4], f2y: feet[5], f3x: feet[6], f3y: feet[7], ta: tail[0], tc: tail[1], tw: tail[2] ?? .12,
  turn: .35, eye: 1, happy: 0, mouth: 0, tongue: 0, earL: 0, earR: 0, haunch: 0, lookX: 0, lookY: 0, rot: 0, sx: 1, sy: 1, chest: 1, ...more });
export const POSES = {
  stand: pose([-19, -27, 13.5, 0, -29, 13.5, 18, -28, 13.5], [27, -50], [20, 0, 14, 0, -18, 0, -24, 0], [2.3, -.34], { turn: .9, chest: .25 }),
  sit: pose([-9, -16, 16.5, -5, -27, 15, 4, -37, 13], [8, -62], [9, 0, 1, 0, -2, 0, -9, 0], [3.35, -.4, .14], { haunch: 1 }),
  crouch: pose([-18, -19, 14, -1, -18, 13.5, 15, -15, 12.5], [26, -31, .04], [21, 0, 15, 0, -13, 0, -20, 0], [2.75, -.1, .3], { turn: .95, earL: -.2, earR: .2, chest: .2 }),
  leap: pose([-20, -25, 12.5, -1, -30, 12.5, 19, -34, 12.5], [30, -51, -.1], [40, -31, 34, -25, -43, -15, -37, -9], [2.95, -.1], { turn: 1, chest: .2, earL: -.35, earR: -.1 }),
  tuck: pose([-15, -28, 13.5, 0, -33, 13.5, 15, -32, 13], [25, -50], [24, -14, 17, -12, -10, -12, -16, -10], [2.5, -.3], { turn: .95, chest: .2 }),
  reach: pose([-16, -36, 12.5, 0, -33, 12.5, 16, -26, 12.5], [26, -42, .16], [27, -3, 22, -1, -24, -22, -30, -18], [2, -.3], { turn: 1, chest: .2, earL: -.3, earR: .05 }),
  land: pose([-17, -23, 14, 0, -18, 14, 15, -14, 13.5], [25, -30, .16], [22, 0, 15, 0, -13, 0, -20, 0], [1.9, -.4], { turn: .9, chest: .2, eye: .5 }),
  stretch: pose([-19, -33, 13, -1, -24, 12.5, 17, -12, 12.5], [30, -23, -.12], [44, 0, 38, 0, -19, 0, -25, 0], [1.75, -.5, .2], { turn: .8, happy: 1, chest: .15 }),
  lie: pose([-15, -14, 14.5, -1, -15, 14.5, 12, -13, 13], [21, -21, .1], [27, 0, 19, 0, -6, -1, -12, 0], [3.3, -.46, .05], { turn: .5, haunch: .8, happy: 0, eye: 0, chest: .3 }),
  up: pose([-5, -17, 16, -2, -31, 14.5, 2, -43, 12.5], [4, -67], [23, -44, -15, -42, 5, 0, -9, 0], [3.2, -.34, .3], { turn: .1, happy: 1, haunch: .6, chest: 1 }),
};
const KEYS = Object.keys(POSES.stand);

// Deux os et un genou : trouve où plier la patte pour que le pied touche son point
function knee(ax, ay, bx, by, l1, l2, way) {
  const dx = bx - ax, dy = by - ay, d = clamp(Math.hypot(dx, dy), .01, l1 + l2 - .01), a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), g = Math.atan2(dy, dx) + a * way;
  return [ax + Math.cos(g) * l1, ay + Math.sin(g) * l1, ax + dx / Math.hypot(dx, dy || .01) * d, ay + dy / Math.hypot(dx || .01, dy) * d];
}
const P = (d) => new Path2D(d);
let ART = null;
const art = () => (ART ??= { earL: P('M22 34 20 9q1-5 6-2l17 12z'), inL: P('M27 26l-1-11 9 7z'), earR: P('M82 34 84 9q-1-5-6-2L61 19z'), inR: P('M77 26l1-11-9 7z'), skull: P('M52 15c22 0 36 12 36 29 0 16-15 25-36 25S16 60 16 44c0-17 14-29 36-29z'), stripes: P('M46 18v8M52 17v11M58 18v8'), snout: P('M52 47c9 0 16 5 16 11 0 7-7 9.4-16 9.4S36 65 36 58c0-6 7-11 16-11z'), nose: P('M48.6 51.500h6.800l-3.400 3.600z'), band: P('M17 40C15 10 34 3 52 3s37 7 35 37'), note: P('M4 0a4 3.400 0 1 1-3-3.200V-18l9-2v5l-6 1.400z'), heart: P('M0 5C-9-2-6-9-2-8q2 0 2 3 0-3 2-3c4-1 7 6-2 13z') });

export class Rig {
  constructor() { this.p = { ...POSES.sit }; this.goal = { ...POSES.sit }; this.speed = 12; this.face = 1; this.want = 1; this.time = 0; this.blink = 2; this.lid = 1; this.twitch = 3; this.ear = 0; this.bits = []; this.tail = Array.from({ length: 8 }, () => ({ a: 2.9, v: 0 })); this.gait = 0; this.phase = 0; this.beat = 0; this.dance = 0; this.breath = 1; this.squash = 0; this.squashV = 0; }
  to(name, speed = 12, more) { this.goal = { ...(typeof name === 'string' ? POSES[name] : name), ...more }; this.speed = speed; }
  set(more) { Object.assign(this.goal, more); }
  bump(v) { this.squashV += v; } // ressort : écrase puis rebondit
  puff(kind, x, y, vx, vy, life, size = 1) { this.bits.push({ kind, x, y, vx, vy, life, age: 0, size, spin: Math.random() * .8 - .4 }); }

  update(dt, moved = 0) {
    this.time += dt; const g = { ...this.goal }, k = 1 - Math.exp(-this.speed * dt);
    // Marche : la phase vient de la distance parcourue, donc un pied posé reste où il est
    if (this.gait > .01) {
      const run = this.gait > 1.4, S = run ? 46 : 32, duty = run ? .46 : .62, order = run ? [.5, .62, 0, .12] : [.25, .75, 0, .5], lift = run ? 13 : 9, w = Math.min(1, this.gait); this.phase = (this.phase + moved / (S / duty)) % 1;
      order.forEach((o, i) => { const f = (this.phase + o) % 1, down = f < duty, t = down ? f / duty : (f - duty) / (1 - duty), home = i < 2 ? 18 - i * 3 : -19 - (i - 2) * 3, x = down ? mix(S / 2, -S / 2, t) : mix(-S / 2, S / 2, ease(t)), y = down ? 0 : -Math.sin(t * Math.PI) * lift; g[`f${i}x`] = mix(g[`f${i}x`], home + x, w); g[`f${i}y`] = mix(g[`f${i}y`], y, w); });
      const c = this.phase * TAU, b = run ? 1 : 2; g.hy += Math.sin(c * b) * (run ? 4 : 1.6) * w; g.cy += Math.sin(c * b + (run ? 2.3 : 1.7)) * (run ? 4 : 1.6) * w; g.my += Math.cos(c * b) * (run ? 2.6 : .8) * w; g.ey += Math.sin(c * b + 2.4) * 2 * w; g.ex += Math.cos(c * b + 2.4) * 1.3 * w; g.er += Math.sin(c * b + 2) * .045 * w;
      if (run) { g.hx += Math.sin(c) * 3; g.cx -= Math.sin(c) * 3; }
      KEYS.forEach((n) => { this.p[n] += (g[n] - this.p[n]) * (/^f\d/.test(n) ? 1 - Math.exp(-45 * dt) : k); });
    } else KEYS.forEach((n) => { this.p[n] += (g[n] - this.p[n]) * k; });
    // Demi-tour : il pivote au lieu de se retourner d'un coup
    const df = this.want - this.face; this.face += clamp(df, -dt * 9, dt * 9);
    this.squashV += (-this.squash * 420 - this.squashV * 21) * dt; this.squash = clamp(this.squash + this.squashV * dt, -.4, .4);
    this.blink -= dt; if (this.blink < 0) this.blink = Math.random() < .2 ? .28 : 1.8 + Math.random() * 3.6; this.lid = this.blink < .13 ? Math.abs(this.blink - .065) / .065 : 1;
    this.twitch -= dt; if (this.twitch < 0) { this.twitch = 2 + Math.random() * 5; this.ear = Math.random() < .5 ? 1 : -1; } this.ear *= Math.exp(-7 * dt);
    // Queue : chaque morceau court après le précédent, avec du retard
    const p = this.p; let base = p.ta; this.tail.forEach((s, i) => { const wave = Math.sin(this.time * (p.tw > .25 ? 7 : 2.1) - i * .62) * p.tw * (.35 + i * .13), aim = base + (i ? p.tc : 0) + wave; s.v += ((aim - s.a) * (170 - i * 12) - s.v * 17) * dt; s.a += s.v * dt; base = s.a; });
    for (const b of this.bits) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.kind === 'dust') { b.vx *= Math.exp(-4 * dt); b.vy *= Math.exp(-4 * dt); } } this.bits = this.bits.filter((b) => b.age < b.life);
  }

  draw(c) {
    const p = this.p, t = this.time, A = art(), br = Math.sin(t * (p.eye < .2 && !p.happy ? 1.5 : 2.4)) * this.breath; c.save(); c.lineCap = c.lineJoin = 'round';
    const side = Math.abs(this.face); c.scale((this.face < 0 ? -1 : 1) * (.66 + .34 * side), 1 + (1 - side) * .05); // au milieu du demi-tour, il est de face
    const s = this.squash; c.scale(p.sx * (1 + s * .75), p.sy * (1 - s)); if (p.rot) { c.translate(0, -28); c.rotate(p.rot); c.translate(0, 28); }
    const hr = p.hr + br * .35, mr = p.mr + br * .55, cr = p.cr + br * .3, body = [[p.hx, p.hy, hr], [p.mx, p.my, mr], [p.cx, p.cy, cr]];
    const limb = (i, far) => {
      const front = i < 2, ax = front ? p.cx - (far ? 5 : 1) : p.hx + (far ? -3 : 0), ay = front ? p.cy + cr * .35 : p.hy + hr * .25, fx = p[`f${i}x`], fy = p[`f${i}y`] - 4.6, l = clamp(Math.hypot(fx - ax, fy - ay) * .515, front ? 10.500 : 11.200, 25), [kx, ky, x, y] = knee(ax, ay, fx, fy, l, l, front ? 1 : -1); // une patte s'étire un peu, comme dans les dessins animés
      const path = () => { c.beginPath(); c.moveTo(ax, ay); c.quadraticCurveTo(kx, ky, mix(kx, x, .55), mix(ky, y, .55)); c.lineTo(x, y); };
      path(); c.strokeStyle = OUT; c.lineWidth = 14.500; c.stroke(); c.beginPath(); c.ellipse(x + 2.200, y + .7, 7.700, 6, 0, 0, TAU); c.fillStyle = OUT; c.fill();
      path(); c.strokeStyle = far ? DARK : FUR; c.lineWidth = 9; c.stroke(); c.beginPath(); c.ellipse(x + 2.200, y + .7, 5.200, 3.600, 0, 0, TAU); c.fillStyle = far ? '#f3cfa8' : PALE; c.fill();
    };
    const tail = () => { const pts = [[p.hx - hr * .55, p.hy + hr * .15]]; this.tail.forEach((s) => { const [x, y] = pts.at(-1); pts.push([x + Math.cos(s.a) * 6.100, Math.min(-4, y - Math.sin(s.a) * 6.100)]); });
      const path = (from) => { c.beginPath(); c.moveTo(...pts[from]); for (let i = from + 1; i < pts.length - 1; i++) c.quadraticCurveTo(...pts[i], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2); c.lineTo(...pts.at(-1)); };
      path(0); c.strokeStyle = OUT; c.lineWidth = 12.500; c.stroke(); c.strokeStyle = FUR; c.lineWidth = 7.200; c.stroke(); path(6); c.strokeStyle = PALE; c.stroke(); };
    // Silhouette : trois ronds reliés, d'abord le contour, puis la couleur
    const blob = (grow, color) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i < 2; i++) { const [x1, y1, r1] = body[i], [x2, y2, r2] = body[i + 1], a = Math.atan2(y2 - y1, x2 - x1), d = Math.hypot(x2 - x1, y2 - y1) || .01, o = Math.acos(clamp((r1 - r2) / d, -1, 1)); c.moveTo(x1 + Math.cos(a + o) * (r1 + grow), y1 + Math.sin(a + o) * (r1 + grow)); c.arc(x1, y1, r1 + grow, a + o, a - o + TAU); c.arc(x2, y2, r2 + grow, a - o, a + o); c.closePath(); } c.fill('nonzero'); };
    tail(); limb(1, true); limb(3, true); blob(2.800, OUT); blob(0, FUR);
    c.save(); c.beginPath(); for (const [x, y, r] of body) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } c.clip();
    c.fillStyle = PALE; c.beginPath(); c.ellipse(mix(p.mx, p.cx + 5, p.chest), mix(p.my + mr * 1.050, p.cy + 7, p.chest), mix(24, 9.500, p.chest), mix(6, 17, p.chest), 0, 0, TAU); c.fill();
    c.strokeStyle = DARK; c.lineWidth = 3.600; const back = Math.atan2(p.my - p.hy, p.mx - p.hx) - Math.PI / 2; c.beginPath(); for (const f of [.25, .85, 1.450]) { const x = f < 1 ? mix(p.hx, p.mx, f) : mix(p.mx, p.cx, f - 1), y = f < 1 ? mix(p.hy, p.my, f) : mix(p.my, p.cy, f - 1), r = f < 1 ? mix(hr, mr, f) : mix(mr, cr, f - 1); c.moveTo(x + Math.cos(back) * (r + 2), y + Math.sin(back) * (r + 2)); c.lineTo(x + Math.cos(back) * (r - 7.500), y + Math.sin(back) * (r - 7.500)); } c.stroke(); c.restore();
    if (p.haunch > .05) { const r = 11.500 * p.haunch; c.beginPath(); c.arc(p.hx + 1, p.hy + 4, r, -2.300, .9); c.strokeStyle = OUT; c.lineWidth = 2.600; c.globalAlpha = Math.min(1, p.haunch * 1.500); c.stroke(); c.globalAlpha = 1; }
    const paw = p.f0y < -34, hind = p.f2y < -30; if (!hind) limb(2); if (!paw) limb(0); this.head(c, A, p); if (paw) limb(0); if (hind) limb(2); c.restore(); // une patte levée passe devant la tête
  }

  head(c, A, p) {
    c.save(); c.translate(p.ex, p.ey); c.rotate(p.er); c.scale(.7, .7); c.translate(-52, -44); c.lineWidth = 3.600; c.strokeStyle = OUT;
    const shift = p.turn * 6.500 * Math.abs(this.face), ear = (path, inner, x, y, a) => { c.save(); c.translate(x, y); c.rotate(a); c.translate(-x, -y); c.fillStyle = FUR; c.fill(path); c.stroke(path); c.fillStyle = PINK; c.fill(inner); c.restore(); };
    c.save(); c.lineWidth = 8.500; c.stroke(A.band); c.strokeStyle = '#f4f4f4'; c.lineWidth = 3.600; c.stroke(A.band); c.restore();
    ear(A.earL, A.inL, 32, 30, p.earL + (this.ear < 0 ? -Math.sin(this.ear * 9) * .3 : 0)); ear(A.earR, A.inR, 72, 30, p.earR + (this.ear > 0 ? Math.sin(this.ear * 9) * .3 : 0));
    c.fillStyle = FUR; c.fill(A.skull); c.stroke(A.skull); c.save(); c.clip(A.skull); c.translate(shift, 0);
    c.save(); c.strokeStyle = DARK; c.lineWidth = 4.600; c.stroke(A.stripes); c.restore(); c.fillStyle = PINK; c.globalAlpha = .75; for (const x of [26, 78]) { c.beginPath(); c.arc(x, 55, 4.400, 0, TAU); c.fill(); } c.globalAlpha = 1; c.fillStyle = PALE; c.fill(A.snout);
    // Yeux : ouverts, plissés de plaisir, ou fermés
    const open = Math.min(p.eye, this.lid); for (const x of [35, 69]) { if (p.happy > .5) { c.beginPath(); c.moveTo(x - 6, 46); c.quadraticCurveTo(x, 38, x + 6, 46); c.stroke(); } else if (open < .14) { c.beginPath(); c.moveTo(x - 6, 44); c.quadraticCurveTo(x, 49, x + 6, 44); c.stroke(); } else { const lx = p.lookX * 2, ly = p.lookY * 2; c.fillStyle = OUT; c.beginPath(); c.ellipse(x + lx, 44 + ly, 5.800, 7 * open, 0, 0, TAU); c.fill(); if (open > .5) { c.fillStyle = '#fff'; c.beginPath(); c.arc(x + 2 + lx * 1.300, 41.200 + ly, 2.500, 0, TAU); c.arc(x - 2 + lx * 1.300, 47 + ly, 1.100, 0, TAU); c.fill(); } } }
    c.fillStyle = OUT; c.fill(A.nose); c.lineWidth = 2.600;
    if (p.mouth > .08) { c.beginPath(); c.ellipse(52, 59.500 + p.mouth * 1.500, 4.500 + p.mouth, 1.500 + p.mouth * 4.500, 0, 0, TAU); c.fillStyle = '#8d2f35'; c.fill(); c.stroke(); c.beginPath(); c.ellipse(52, 61.500 + p.mouth * 3, 3 + p.mouth * .4, .8 + p.mouth * 2, 0, 0, TAU); c.fillStyle = PINK; c.fill(); }
    else { c.beginPath(); c.moveTo(45, 57.500); c.quadraticCurveTo(48.500, 61.500, 52, 57.500); c.quadraticCurveTo(55.500, 61.500, 59, 57.500); c.stroke(); if (p.tongue > .1) { c.beginPath(); c.ellipse(52, 61 + p.tongue * 2, 3.200, 1 + p.tongue * 3.500, 0, 0, TAU); c.fillStyle = PINK; c.fill(); c.lineWidth = 1.800; c.stroke(); } }
    c.restore(); c.fillStyle = CAN; c.lineWidth = 3.600; for (const x of [8 - p.turn * 1.500, 83 - p.turn * 1.500]) { c.beginPath(); c.roundRect(x, 33, 13, 23, 6.500); c.fill(); c.stroke(); } c.restore();
  }

  // Poussière, cœurs, notes et « z » : dans le monde, ils ne suivent pas le chat
  particles(c) {
    const A = art(); for (const b of this.bits) { const u = b.age / b.life; c.save(); c.translate(b.x, b.y); c.globalAlpha = u < .15 ? u / .15 : 1 - (u - .15) / .85;
      if (b.kind === 'dust') { c.fillStyle = '#fff'; c.globalAlpha *= .5; c.beginPath(); c.arc(0, 0, (2 + u * 5) * b.size, 0, TAU); c.fill(); }
      else { c.rotate(Math.sin(b.age * 4) * .25 + b.spin * .4); c.scale(b.size, b.size); if (b.kind === 'z') { c.fillStyle = '#fff'; c.font = '800 15px sans-serif'; c.fillText('z', 0, 0); } else { c.fillStyle = b.kind === 'heart' ? '#ff6b81' : CAN; c.fill(A[b.kind]); } }
      c.restore(); }
  }
}
