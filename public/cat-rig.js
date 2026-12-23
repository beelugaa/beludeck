// Le corps du chat : un petit squelette dessiné à chaque image. Aucune image, aucun lien avec la page.
// Unités : le chat fait environ 100 de haut. (0, 0) est au sol, sous son ventre ; y est négatif vers le haut.
const OUT = '#4b2314', FUR = '#ffa24f', LIGHT = '#ffc27c', DARK = '#e8792c', PALE = '#fff3e0', PINK = '#ff9fae', CAN = '#35d07f', TAU = Math.PI * 2;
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
// Tête dessinée autour de (0, 0)
const art = () => (ART ??= { skull: P('M0-23C17-23 28-14 29.500-1C30.500 5 30 9 34 13.500L29 14.500 30 19.500C27.500 19.500 25.500 18.500 23.500 17C18 22 10 24.500 0 24.500S-18 22-23.500 17C-25.500 18.500-27.500 19.500-30 19.500L-29 14.500-34 13.500C-30 9-30.500 5-29.500-1C-28-14-17-23 0-23Z'),
  ear: P('M-27-6C-30-18-29-31-25.500-37C-24.500-38.500-23-38.500-21.500-37.500C-14-33-7-27-3-21Z'), inner: P('M-23-14C-25-22-24.500-28-22.800-31.500C-17-28-12-24-9-20Z'), fluff: P('M-22-12Q-20-20-21.500-25Q-17-20-16-13ZM-17-13Q-14-19-14.500-23Q-10-18-11-13Z'),
  mask: P('M0-9C3.500-3 5 3 12 8C15.500 12 14 19 8 21.500C3 23.500-3 23.500-8 21.500C-14 19-15.500 12-12 8C-5 3-3.500-3 0-9Z'), stripes: P('M-2.600-24Q-1-13 0-11 1-13 2.600-24ZM-11.500-22.500Q-7.500-15-5.800-13-5.500-17-6-24ZM11.500-22.500Q7.500-15 5.800-13 5.500-17 6-24ZM-31-1Q-24 0-20.500 2.500-25 4-31 3.500ZM31-1Q24 0 20.500 2.500 25 4 31 3.500ZM-31 7Q-26 7.500-22.500 9-26 10.500-31 10ZM31 7Q26 7.500 22.500 9 26 10.500 31 10Z'),
  nose: P('M-3.100 8.600Q0 7.300 3.100 8.600 3.400 10 0 12.200-3.400 10-3.100 8.600Z'), band: P('M-30-1C-36-45 36-45 30-1'), note: P('M4 0a4 3.400 0 1 1-3-3.200V-18l9-2v5l-6 1.400z'), heart: P('M0 5C-9-2-6-9-2-8q2 0 2 3 0-3 2-3c4-1 7 6-2 13z') });

export class Rig {
  constructor() { this.p = { ...POSES.sit }; this.goal = { ...POSES.sit }; this.speed = 12; this.face = 1; this.want = 1; this.time = 0; this.blink = 2; this.lid = 1; this.twitch = 3; this.ear = 0; this.bits = []; this.tail = Array.from({ length: 8 }, () => ({ a: 2.9, v: 0 })); this.gait = 0; this.phase = 0; this.beat = 0; this.dance = 0; this.breath = 1; this.squash = 0; this.squashV = 0; this.ground = 1; }
  to(name, speed = 12, more) { this.goal = { ...(typeof name === 'string' ? POSES[name] : name), ...more }; this.speed = speed; }
  set(more) { Object.assign(this.goal, more); }
  bump(v) { this.squashV += v; } // ressort : écrase puis rebondit
  puff(kind, x, y, vx, vy, life, size = 1) { this.bits.push({ kind, x, y, vx, vy, life, age: 0, size, spin: Math.random() * .8 - .4 }); }

  update(dt, moved = 0) {
    this.time += dt; const g = { ...this.goal }, k = 1 - Math.exp(-this.speed * dt);
    // Marche : la phase vient de la distance parcourue, donc un pied posé reste où il est
    if (this.gait > .01) {
      const run = this.gait > 1.4, S = run ? 45 : 32, duty = run ? .45 : .62, order = run ? [.5, .6, 0, .1] : [.25, .75, 0, .5], lift = run ? 12 : 9, w = Math.min(1, this.gait); this.phase = (this.phase + moved / (S / duty)) % 1;
      order.forEach((o, i) => { const f = (this.phase + o) % 1, down = f < duty, t = down ? f / duty : (f - duty) / (1 - duty), home = i < 2 ? 18 - i * 3 : -19 - (i - 2) * 3, x = down ? mix(S / 2, -S / 2, t) : mix(-S / 2, S / 2, ease(t)), y = down ? 0 : -Math.sin(t * Math.PI) * lift; g[`f${i}x`] = mix(g[`f${i}x`], home + x, w); g[`f${i}y`] = mix(g[`f${i}y`], y, w); });
      const c = this.phase * TAU, sn = Math.sin(c), cs = Math.cos(c);
      if (run) { // Foulée : le dos s'arrondit quand les pattes se rejoignent, puis il s'allonge ; l'avant et l'arrière basculent
        g.hx += cs * 4.500; g.cx -= cs * 4.500; g.my -= cs * 4 + 1; g.hy += -sn * 3.600 - 2; g.cy += sn * 3.600 - 2; g.ey += Math.sin(c - .5) * 3 - 3; g.ex -= Math.cos(c - .4) * 3.500; g.er += Math.sin(c - .9) * .06; g.earL -= .12 + Math.sin(c - 1) * .12; g.earR += Math.sin(c - 1) * .12; g.ta = 2.850 + Math.sin(c - .6) * .28; g.tc = -.09 - Math.cos(c) * .06;
      } else { g.hy += Math.sin(c * 2) * 1.600 * w; g.cy += Math.sin(c * 2 + 1.700) * 1.600 * w; g.my += Math.cos(c * 2) * .8 * w; g.hx += sn * .8; g.ey += Math.sin(c * 2 + 2.400) * 1.900 * w; g.ex += Math.cos(c * 2 + 2.400) * 1.300 * w; g.er += Math.sin(c * 2 + 2) * .045 * w; }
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
    const dots = (l, grow, color) => { c.fillStyle = color; c.beginPath(); for (const [x, y, r] of l) { c.moveTo(x + r + grow, y); c.arc(x, y, r + grow, 0, TAU); } c.fill(); };
    if (this.ground > .02) { c.fillStyle = `rgb(0 0 0 / ${.3 * this.ground})`; c.beginPath(); c.ellipse(mix(p.hx, p.cx, .5) + 1, 1.500, 27 + Math.abs(p.cx - p.hx) * .28, 3.800, 0, 0, TAU); c.fill(); }
    // Patte effilée : large à l'épaule, fine en bas, avec une chaussette blanche et des doigts
    const limb = (i, far) => {
      const front = i < 2, ax = front ? p.cx - (far ? 5 : 1) : p.hx + (far ? -3 : 0), ay = front ? p.cy + cr * .3 : p.hy + hr * .2, fx = p[`f${i}x`], fy = p[`f${i}y`] - 4.6, l = clamp(Math.hypot(fx - ax, fy - ay) * .515, front ? 10.500 : 11.200, 25), [kx, ky, x, y] = knee(ax, ay, fx, fy, l, l, front ? 1 : -1); // elle s'étire un peu, comme dans les dessins animés
      const pts = Array.from({ length: 15 }, (_, n) => { const u = n / 14, v = 1 - u, big = front ? 6.200 : 7.600; return [v * v * ax + 2 * u * v * mix(kx, (ax + x) / 2, .12) + u * u * x, v * v * ay + 2 * u * v * mix(ky, (ay + y) / 2, .12) + u * u * y, mix(big, 4.300, ease(Math.min(1, u * 1.250)))]; });
      const paw = (grow, color) => { c.fillStyle = color; c.beginPath(); c.ellipse(x + 2.400, y + .5, 6 + grow, 4.200 + grow, 0, 0, TAU); c.fill(); };
      dots(pts, 2.300, OUT); paw(2.300, OUT); dots(pts, 0, far ? '#d96f2a' : FUR); if (!far) dots(pts.map(([a, b, r]) => [a - r * .22, b - r * .1, r * .5]), 0, '#ffb566');
      dots(pts.slice(10), 0, far ? '#ecc9a4' : PALE); paw(0, far ? '#ecc9a4' : PALE); c.strokeStyle = OUT; c.globalAlpha = .55; c.lineWidth = 1; c.beginPath(); for (const o of [3.300, 5.800]) { c.moveTo(x + o, y + 1.400); c.lineTo(x + o + .3, y + 3.900); } c.stroke(); c.globalAlpha = 1;
      if (!far) { c.fillStyle = FUR; c.beginPath(); c.arc(ax, ay - 1, (front ? 6.200 : 7.600) - .3, Math.PI * .95, TAU * 1.020); c.fill(); if (!front && p.haunch < .3) { c.fillStyle = '#ffb566'; c.globalAlpha = .7; c.beginPath(); c.ellipse(ax - 1, ay, 4.500, 5.500, .3, 0, TAU); c.fill(); c.globalAlpha = 1; } }
    };
    const tail = () => { const raw = [[p.hx - hr * .5, p.hy + hr * .1]]; this.tail.forEach((s) => { const [x, y] = raw.at(-1); raw.push([x + Math.cos(s.a) * 6.300, Math.min(-4, y - Math.sin(s.a) * 6.300)]); });
      const pts = []; for (let i = 0; i < raw.length - 1; i++) { const [a, b, d, e] = [raw[Math.max(0, i - 1)], raw[i], raw[i + 1], raw[Math.min(raw.length - 1, i + 2)]]; for (let u = 0; u < 1; u += .2) { const q = (n) => .5 * (2 * b[n] + (d[n] - a[n]) * u + (2 * a[n] - 5 * b[n] + 4 * d[n] - e[n]) * u * u + (3 * b[n] - a[n] - 3 * d[n] + e[n]) * u * u * u), f = (i + u) / (raw.length - 1); pts.push([q(0), q(1), 3.200 + Math.sin(Math.min(1, f * 1.040) * Math.PI) * 1.900 + (1 - f) * .5]); } }
      dots(pts, 2.300, OUT); dots(pts, 0, FUR); dots(pts.map(([x, y, r]) => [x, y - r * .25, r * .5]), 0, '#ffb566'); const n = pts.length; c.strokeStyle = DARK; c.lineWidth = 2.800; c.lineCap = 'butt'; c.beginPath(); for (const f of [.2, .36, .52, .67]) { const k = Math.floor(n * f), [x, y, r] = pts[k], [x2, y2] = pts[k + 1], d = Math.hypot(x2 - x, y2 - y) || 1, ux = -(y2 - y) / d * r, uy = (x2 - x) / d * r; c.moveTo(x - ux, y - uy); c.quadraticCurveTo(x + (x2 - x) * 1.600, y + (y2 - y) * 1.600, x + ux, y + uy); } c.stroke(); c.lineCap = 'round'; dots(pts.slice(Math.floor(n * .8)), 0, PALE); };
    // Silhouette : trois ronds reliés, d'abord le contour, puis la couleur
    const shape = (grow) => { c.beginPath(); for (let i = 0; i < 2; i++) { const [x1, y1, r1] = body[i], [x2, y2, r2] = body[i + 1], a = Math.atan2(y2 - y1, x2 - x1), d = Math.hypot(x2 - x1, y2 - y1) || .01, o = Math.acos(clamp((r1 - r2) / d, -1, 1)); c.moveTo(x1 + Math.cos(a + o) * (r1 + grow), y1 + Math.sin(a + o) * (r1 + grow)); c.arc(x1, y1, r1 + grow, a + o, a - o + TAU); c.arc(x2, y2, r2 + grow, a - o, a + o); c.closePath(); } };
    tail(); limb(1, true); limb(3, true); shape(2.300); c.fillStyle = OUT; c.fill('nonzero');
    const hi = Math.min(p.hy - hr, p.my - mr, p.cy - cr), lo = Math.max(p.hy + hr, p.my + mr, p.cy + cr), coat = c.createLinearGradient(0, hi, 0, lo); coat.addColorStop(0, LIGHT); coat.addColorStop(.42, FUR); coat.addColorStop(1, DARK); shape(0); c.fillStyle = coat; c.fill('nonzero');
    c.save(); shape(0); c.clip('nonzero'); const bx = mix(p.mx, p.cx + 5, p.chest), by = mix(p.my + mr * 1.100, p.cy + 8, p.chest); c.fillStyle = PALE; c.beginPath(); c.ellipse(bx, by, mix(23, 9.500, p.chest), mix(6, 18, p.chest), 0, 0, TAU); c.fill();
    if (p.chest > .5) { c.beginPath(); for (const [ox, oy] of [[-8, 3], [-4, 9], [1, 12]]) { c.moveTo(bx + ox - 2, by + oy - 7); c.lineTo(bx + ox - 1, by + oy + 6); c.lineTo(bx + ox + 5, by + oy - 5); } c.fill(); }
    // Rayures du dos, pointues, qui suivent la courbe
    c.fillStyle = DARK; const back = Math.atan2(p.my - p.hy, p.mx - p.hx) - Math.PI / 2; for (const [f, len] of [[.12, 9], [.55, 11], [.98, 11.500], [1.420, 10]]) { const k = f < 1 ? f : f - 1, A1 = f < 1 ? body[0] : body[1], B1 = f < 1 ? body[1] : body[2], x = mix(A1[0], B1[0], k), y = mix(A1[1], B1[1], k), r = mix(A1[2], B1[2], k), ux = Math.cos(back), uy = Math.sin(back), tx = -uy, ty = ux; c.beginPath(); c.moveTo(x + ux * (r + 2) - tx * 2.600, y + uy * (r + 2) - ty * 2.600); c.quadraticCurveTo(x + ux * (r - len * .5) - tx * 1.200, y + uy * (r - len * .5) - ty * 1.200, x + ux * (r - len) + tx * 1.500, y + uy * (r - len) + ty * 1.500); c.quadraticCurveTo(x + ux * (r - len * .4) + tx * 2.200, y + uy * (r - len * .4) + ty * 2.200, x + ux * (r + 2) + tx * 2.600, y + uy * (r + 2) + ty * 2.600); c.fill(); } c.restore();
    if (p.haunch > .05) { const r = 12 * p.haunch; c.fillStyle = FUR; c.globalAlpha = Math.min(1, p.haunch * 1.200); c.beginPath(); c.ellipse(p.hx + 2, p.hy + 4, r, r * .95, 0, 0, TAU); c.fill(); c.fillStyle = '#ffb566'; c.beginPath(); c.ellipse(p.hx, p.hy + 1, r * .6, r * .5, -.3, 0, TAU); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1.900; c.beginPath(); c.ellipse(p.hx + 2, p.hy + 4, r, r * .95, 0, -2.100, .8); c.stroke(); c.globalAlpha = 1; }
    const paw = p.f0y < -34, hind = p.f2y < -30; if (!hind) limb(2); if (!paw) limb(0); this.head(c, A, p); if (paw) limb(0); if (hind) limb(2); c.restore(); // une patte levée passe devant la tête
  }

  head(c, A, p) {
    c.save(); c.translate(p.ex, p.ey); c.rotate(p.er); c.scale(.88, .88); c.lineWidth = 2.500; c.strokeStyle = OUT; const turn = p.turn * Math.abs(this.face), shift = turn * 4.600, flick = this.ear;
    c.save(); c.lineWidth = 6.800; c.stroke(A.band); c.strokeStyle = '#e9edf0'; c.lineWidth = 3.200; c.stroke(A.band); c.strokeStyle = '#fff'; c.lineWidth = 1.100; c.translate(0, -.7); c.stroke(A.band); c.restore();
    for (const way of [1, -1]) { const a = way > 0 ? p.earL + (flick < 0 ? -Math.sin(flick * 9) * .3 : 0) : -(p.earR + (flick > 0 ? Math.sin(flick * 9) * .3 : 0)); c.save(); c.scale(way, 1); c.translate(-14, -18); c.rotate(a); c.translate(14, 18); const g = c.createLinearGradient(0, -38, 0, -8); g.addColorStop(0, DARK); g.addColorStop(.45, FUR); c.fillStyle = g; c.fill(A.ear); c.stroke(A.ear); c.fillStyle = PINK; c.fill(A.inner); c.fillStyle = PALE; c.fill(A.fluff); c.restore(); }
    const coat = c.createLinearGradient(0, -23, 0, 24); coat.addColorStop(0, LIGHT); coat.addColorStop(.5, FUR); coat.addColorStop(1, '#f58f3d'); c.stroke(A.skull); c.fillStyle = coat; c.fill(A.skull); c.save(); c.clip(A.skull); c.fillStyle = DARK; c.save(); c.translate(shift * .5, 0); c.fill(A.stripes); c.restore(); c.translate(shift, 0); c.fillStyle = PALE; c.fill(A.mask);
    c.fillStyle = '#ff8f8f'; c.globalAlpha = .42; for (const x of [-20.500, 20.500]) { c.beginPath(); c.ellipse(x, 11.500, 5, 3.400, 0, 0, TAU); c.fill(); } c.globalAlpha = 1;
    // Grands yeux : iris vert, pupille large et deux reflets ; plissés de plaisir, ou fermés
    const open = Math.min(p.eye, this.lid); for (const x of [-12.800, 12.800]) { c.lineWidth = 2.300; c.strokeStyle = OUT;
      if (p.happy > .5) { c.beginPath(); c.moveTo(x - 6.200, 4); c.quadraticCurveTo(x, -5.500, x + 6.200, 4); c.stroke(); } else if (open < .14) { c.beginPath(); c.moveTo(x - 6.200, 1.500); c.quadraticCurveTo(x, 7.500, x + 6.200, 1.500); c.stroke(); }
      else { const h = 8.400 * open, lx = p.lookX * 1.900, ly = p.lookY * 1.700; c.fillStyle = OUT; c.beginPath(); c.ellipse(x, 1.500, 7.500, h + 1, 0, 0, TAU); c.fill(); c.save(); c.beginPath(); c.ellipse(x, 1.500, 6, h - .3, 0, 0, TAU); c.clip(); const g = c.createLinearGradient(0, -6, 0, 10); g.addColorStop(0, '#0e5b46'); g.addColorStop(.55, '#25b37f'); g.addColorStop(1, '#a5f5c6'); c.fillStyle = g; c.fillRect(x - 8, -9, 16, 22); c.fillStyle = '#1d0d08'; c.beginPath(); c.ellipse(x + lx, 1 + ly, 3.900, 5.800, 0, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + 2.200 + lx * .5, -2 + ly * .5, 2.350, 0, TAU); c.fill(); c.globalAlpha = .85; c.beginPath(); c.arc(x - 2.400 + lx * .5, 5 + ly * .5, 1.200, 0, TAU); c.fill(); c.restore(); } }
    c.fillStyle = '#ff7f92'; c.fill(A.nose); c.lineWidth = 1.200; c.stroke(A.nose); c.lineWidth = 1.900;
    if (p.mouth > .08) { c.beginPath(); c.ellipse(0, 16 + p.mouth * 1.500, 3.800 + p.mouth * 1.200, 1.200 + p.mouth * 4.200, 0, 0, TAU); c.fillStyle = '#8d2f35'; c.fill(); c.stroke(); c.beginPath(); c.ellipse(0, 18 + p.mouth * 2.600, 2.600, .8 + p.mouth * 1.700, 0, 0, TAU); c.fillStyle = PINK; c.fill(); }
    else { c.beginPath(); c.moveTo(-5.800, 13.600); c.quadraticCurveTo(-3, 17.400, 0, 13.400); c.quadraticCurveTo(3, 17.400, 5.800, 13.600); c.stroke(); if (p.tongue > .1) { c.beginPath(); c.ellipse(0, 16.500 + p.tongue * 2, 2.600, 1 + p.tongue * 3, 0, 0, TAU); c.fillStyle = PINK; c.fill(); c.lineWidth = 1.200; c.stroke(); } }
    c.restore(); c.strokeStyle = 'rgb(255 255 255 / .85)'; c.lineWidth = 1; c.beginPath(); for (const w of [-1, 1]) for (const [y, e] of [[11, 8.500], [14, 14.500]]) { c.moveTo(w * 15 + shift, y); c.quadraticCurveTo(w * 27 + shift * .6, y - 1.500, w * 39 + shift * .3, e); } c.stroke();
    c.strokeStyle = OUT; c.lineWidth = 2.300; for (const w of [-1, 1]) { const x = w * 31 - 5.500 - turn * 1.200, g = c.createLinearGradient(x, 0, x + 11, 0); g.addColorStop(w < 0 ? 0 : 1, '#1f9d5f'); g.addColorStop(w < 0 ? 1 : 0, '#5ff0a4'); c.fillStyle = g; c.beginPath(); c.roundRect(x, -10.500, 11, 21, 5.500); c.fill(); c.stroke(); c.fillStyle = 'rgb(255 255 255 / .55)'; c.beginPath(); c.roundRect(x + 2.600, -7.500, 2.200, 8, 1.100); c.fill(); } c.restore();
  }

  // Poussière, cœurs, notes et « z » : dans le monde, ils ne suivent pas le chat
  particles(c) {
    const A = art(); for (const b of this.bits) { const u = b.age / b.life; c.save(); c.translate(b.x, b.y); c.globalAlpha = u < .15 ? u / .15 : 1 - (u - .15) / .85;
      if (b.kind === 'dust') { c.fillStyle = '#fff'; c.globalAlpha *= .5; c.beginPath(); c.arc(0, 0, (2 + u * 5) * b.size, 0, TAU); c.fill(); }
      else { c.rotate(Math.sin(b.age * 4) * .25 + b.spin * .4); c.scale(b.size, b.size); if (b.kind === 'z') { c.fillStyle = '#fff'; c.font = '800 15px sans-serif'; c.fillText('z', 0, 0); } else { c.fillStyle = b.kind === 'heart' ? '#ff6b81' : CAN; c.fill(A[b.kind]); } }
      c.restore(); }
  }
}
