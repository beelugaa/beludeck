// Le corps du chat : un squelette, dessiné à chaque image. Aucune image, aucun lien avec la page.
// Style : aplats, trait fin qui vibre un peu, proportions d'un vrai chat. Pas de dégradé ni de reflet.
// Unités : (0, 0) est au sol, sous son ventre ; y est négatif vers le haut ; il regarde à droite.
const INK = '#38211a', FUR = '#e8985a', SHADE = '#cf7b42', MARK = '#b4602f', WHITE = '#fbf2e6', DIM = '#dccbb8', ROSE = '#d98880', TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), wrap = (v) => ((v % 1) + 1) % 1;
export const ease = (t) => t * t * (3 - 2 * t);

// Une pose : hanche, dos, poitrine (x, y, rayon), tête (x, y, côté, haut-bas, penchée), quatre pieds, queue et visage.
// Ordre des pieds : avant proche, avant loin, arrière proche, arrière loin. yaw : 0 de face, 1 de profil.
const pose = (b, h, f, t, more = {}) => ({ hx: b[0], hy: b[1], hr: b[2], mx: b[3], my: b[4], mr: b[5], cx: b[6], cy: b[7], cr: b[8], ex: h[0], ey: h[1], yaw: h[2], pitch: h[3] ?? 0, roll: h[4] ?? 0,
  f0x: f[0], f0y: f[1], f1x: f[2], f1y: f[3], f2x: f[4], f2y: f[5], f3x: f[6], f3y: f[7], ta: t[0], tc: t[1], tw: t[2] ?? .1, eye: 1, happy: 0, mouth: 0, tongue: 0, earA: 0, haunch: 0, rot: 0, look: 0, ...more });
export const POSES = {
  stand: pose([-18, -31, 11, -1, -31.5, 10, 15, -31, 10.8], [29, -47, .72], [16, 0, 12, 0, -18, 0, -23, 0], [2.75, -.13]),
  sit: pose([-9, -14, 13, -6, -25, 11.6, 2, -35, 9.8], [8, -53, .42], [8, 0, 3, 0, 2, 0, -3, 0], [3.3, -.24, .1], { haunch: 1 }),
  crouch: pose([-17, -21, 11.5, -1, -19, 10.4, 14, -18, 10.8], [28, -27, .8, .1], [19, 0, 14, 0, -13, 0, -18, 0], [3, -.05, .24], { earA: .25 }),
  leap: pose([-20, -29, 10.6, -1, -31.5, 9.4, 18, -33, 10.4], [32, -45, .85, -.1], [39, -28, 34, -23, -45, -20, -40, -14], [2.95, -.03], { earA: .4 }),
  tuck: pose([-13, -31, 11.2, 1, -36, 10.2, 14, -32, 10.6], [27, -45, .8], [21, -13, 15, -12, -5, -12, -11, -10], [2.7, -.1], { earA: .3 }),
  reach: pose([-15, -39, 10.6, 0, -36, 9.8, 15, -30, 10.6], [28, -42, .85, .22], [27, -4, 22, -1, -22, -24, -28, -20], [2.35, -.1], { earA: .3 }),
  land: pose([-15, -27, 11.2, 0, -22, 10.4, 14, -18, 10.8], [27, -31, .8, .15], [20, 0, 14, 0, -11, 0, -17, 0], [2.4, -.14], { earA: .2, eye: .6 }),
  brake: pose([-14, -22, 11.6, 1, -26, 10.4, 15, -29, 10.8], [27, -45, .75, -.08], [30, 0, 25, 0, 3, 0, -3, 0], [2.5, -.1, .2], { earA: .1 }),
  stretch: pose([-18, -35, 11, -2, -26, 9.8, 15, -15, 10.4], [28, -23, .7, -.25], [38, 0, 32, 0, -18, 0, -23, 0], [1.95, -.2, .16], { happy: 1 }),
  lie: pose([-14, -12, 12, 0, -12.5, 11.4, 12, -11.5, 10.4], [23, -15, .5, .25, .1], [29, 0, 24, 0, 0, 0, -5, 0], [3.22, -.012, .03], { haunch: 1, eye: 0 }),
  up: pose([-4, -15, 13, -1, -28, 11.2, 3, -40, 9.8], [6, -57, .2], [17, -42, -10, -40, 5, 0, -5, 0], [3.2, -.2, .24], { happy: 1, haunch: 1 }),
};
const KEYS = Object.keys(POSES.stand);

function bend(ax, ay, bx, by, l1, l2, way) {
  const dx = bx - ax, dy = by - ay, d = clamp(Math.hypot(dx, dy), .01, l1 + l2 - .01), a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), g = Math.atan2(dy, dx) + a * way; return [ax + Math.cos(g) * l1, ay + Math.sin(g) * l1];
}
// Courbe souple qui passe par tous les points, avec un rayon qui change
function tube(l, step = 5) {
  const out = []; for (let i = 0; i < l.length - 1; i++) { const a = l[Math.max(0, i - 1)], b = l[i], d = l[i + 1], e = l[Math.min(l.length - 1, i + 2)]; for (let k = 0; k < step; k++) { const u = k / step; out.push([0, 1, 2].map((n) => (n === 2 ? mix(b[2], d[2], u) : .5 * (2 * b[n] + (d[n] - a[n]) * u + (2 * a[n] - 5 * b[n] + 4 * d[n] - e[n]) * u * u + (3 * b[n] - a[n] - 3 * d[n] + e[n]) * u * u * u)))); } } out.push(l.at(-1)); return out;
}

export class Rig {
  constructor() { this.p = { ...POSES.sit }; this.goal = { ...POSES.sit }; this.speed = 12; this.face = 1; this.want = 1; this.time = 0; this.blink = 2; this.lid = 1; this.twitch = 3; this.ear = 0; this.bits = []; this.tail = Array.from({ length: 11 }, () => ({ a: 3, v: 0 })); this.gait = 0; this.run = 0; this.runs = 0; this.phase = 0; this.squash = 0; this.squashV = 0; this.ground = 1; this.slope = 0; }
  to(name, speed = 12, more) { this.goal = { ...(typeof name === 'string' ? POSES[name] : name), ...more }; this.speed = speed; }
  set(more) { Object.assign(this.goal, more); }
  bump(v) { this.squashV += v; }
  puff(kind, x, y, vx, vy, life, size = 1) { this.bits.push({ kind, x, y, vx, vy, life, age: 0, size, spin: Math.random() * .8 - .4 }); }

  // Pieds et dos pour un moment du pas. La phase vient de la distance parcourue : un pied posé ne glisse pas.
  step(g, w, run) {
    const S = run ? 42 : 29, duty = run ? .34 : .62, order = run ? [.48, .38, 0, .9] : [.25, .75, 0, .5], c = this.phase * TAU, v = {};
    order.forEach((o, i) => { const f = wrap(this.phase + o), down = f < duty, t = down ? f / duty : (f - duty) / (1 - duty), front = i < 2, home = (front ? 15 : -15) - (i % 2) * 3 + (run ? (front ? 3 : 2) : 0), u = run ? ease(clamp(t * 1.150 - .06, 0, 1)) : ease(t), x = down ? mix(S / 2, -S / 2, t) : mix(-S / 2, S / 2, u) + (run ? Math.sin(t * Math.PI) * (front ? 3 : 1) : 0), y = down ? 0 : -(Math.sin(t * Math.PI) ** (run ? .8 : 1)) * (run ? (front ? 13 : 11) : 7.500); v[`f${i}x`] = home + x; v[`f${i}y`] = y; });
    if (run) { // Galop : dos rond quand les pattes se croisent, tout étiré en l'air, avant et arrière qui basculent
      const tight = Math.cos(c - .06 * TAU), pitch = Math.cos(c - .50 * TAU), air = Math.cos(2 * (c - .04 * TAU)); v.hx = g.hx + tight * 5.500 - 1; v.cx = g.cx - tight * 4.500 + 2; v.mx = g.mx + tight * .5; v.hy = g.hy + 1 + pitch * 4 - air * 2; v.cy = g.cy + 1 - pitch * 4.200 - air * 2; v.my = g.my - tight * 5 - air * 2 + 1; v.ex = v.cx + 14.500; v.ey = g.ey + 5 - pitch * 1.500 - air * 1.300; v.pitch = .06 - pitch * .1; v.yaw = .9; v.earA = .42 + tight * .1; v.ta = 2.950 - pitch * .24; v.tc = -.035 + tight * .05; v.tw = .05;
    } else { const b = 2 * c; v.hy = g.hy + Math.sin(b + .4) * 1.300; v.cy = g.cy + Math.sin(b + 2.200) * 1.200; v.my = g.my + Math.sin(b + 1.300) * .7; v.hx = g.hx + Math.sin(c) * .8; v.ey = g.ey + Math.sin(b + 2.900) * 1.200; v.ex = g.ex + Math.sin(b + 1.300) * 1; v.pitch = g.pitch + Math.sin(b + 2.600) * .035; v.tw = .13; }
    for (const n in v) g[n] = mix(g[n], v[n], w);
  }

  update(dt, moved = 0) {
    this.time += dt; const g = { ...this.goal }, k = 1 - Math.exp(-this.speed * dt); this.runs += (this.run - this.runs) * (1 - Math.exp(-9 * dt));
    if (this.gait > .01) { const S = mix(29 / .62, 42 / .34, this.runs); this.phase = wrap(this.phase + moved / S); const w = Math.min(1, this.gait); if (this.runs < .98) this.step(g, w, false); if (this.runs > .02) this.step(g, w * this.runs, true); }
    for (const n of KEYS) this.p[n] += (g[n] - this.p[n]) * (this.gait > .01 && /^[fhmc]\w?[xy]$/.test(n) ? 1 - Math.exp(-(n[0] === 'f' ? 48 : 26) * dt) : k);
    this.face += clamp(this.want - this.face, -dt * 8.500, dt * 8.500);
    this.squashV += (-this.squash * 420 - this.squashV * 22) * dt; this.squash = clamp(this.squash + this.squashV * dt, -.35, .35);
    this.blink -= dt; if (this.blink < 0) this.blink = Math.random() < .18 ? .26 : 2 + Math.random() * 4; this.lid = this.blink < .13 ? Math.abs(this.blink - .065) / .065 : 1;
    this.twitch -= dt; if (this.twitch < 0) { this.twitch = 2 + Math.random() * 5; this.ear = Math.random() < .5 ? 1 : -1; } this.ear *= Math.exp(-7 * dt);
    const p = this.p; let base = p.ta; this.tail.forEach((s, i) => { const aim = base + (i ? p.tc : 0) + Math.sin(this.time * (p.tw > .2 ? 7 : 2) - i * .5) * p.tw * (.25 + i * .09); s.v += ((aim - s.a) * (190 - i * 10) - s.v * 18) * dt; s.a += s.v * dt; base = s.a; });
    for (const b of this.bits) { b.age += dt; b.x += b.vx * dt; b.y += b.vy * dt; if (b.kind === 'dust') { b.vx *= Math.exp(-4 * dt); b.vy *= Math.exp(-4 * dt); } } this.bits = this.bits.filter((b) => b.age < b.life);
  }

  draw(c) {
    const p = this.p, beat = Math.floor(this.time * 7), shake = (n) => { const v = Math.sin(n * 91.700 + beat * 47.300) * 9341.770; return (v - Math.floor(v) - .5) * .42; }; // le trait vibre, comme redessiné à la main
    c.save(); c.lineCap = c.lineJoin = 'round'; if (this.ground > .02) { c.fillStyle = `rgb(0 0 0 / ${.32 * this.ground})`; c.beginPath(); c.ellipse(mix(p.hx, p.cx, .5) * this.face, .6, 21 + Math.abs(p.cx - p.hx) * .3, 2.300, 0, 0, TAU); c.fill(); }
    if (this.slope) c.rotate(this.slope); const side = Math.abs(this.face), s = this.squash; c.scale((this.face < 0 ? -1 : 1) * (.55 + .45 * side) * (1 + s * .7), 1 - s); if (p.rot) { c.translate(0, -30); c.rotate(p.rot); c.translate(0, 30); }
    const br = Math.sin(this.time * (p.eye < .2 && !p.happy ? 1.500 : 2.300)), hr = p.hr + br * .25 + shake(1), mr = p.mr + br * .45 + shake(2), cr = p.cr + br * .25 + shake(3), LINE = 1.500;
    const dots = (l, grow, color) => { c.fillStyle = color; c.beginPath(); for (const [x, y, r] of l) { const q = Math.max(.1, r + grow); c.moveTo(x + q, y); c.arc(x, y, q, 0, TAU); } c.fill(); };
    const nx = mix(p.cx, p.ex, .55) - 1.500, ny = mix(p.cy, p.ey, .55) + 1, body = tube([[p.hx - 1.500, p.hy + .5, hr], [mix(p.hx, p.mx, .5), mix(p.hy, p.my, .5) - .6, mix(hr, mr, .55)], [p.mx, p.my, mr], [mix(p.mx, p.cx, .5), mix(p.my, p.cy, .5), mix(mr, cr, .5)], [p.cx, p.cy, cr], [nx, ny, 7.400], [mix(nx, p.ex, .6), mix(ny, p.ey, .6), 7]], 6);

    /* ---------- Pattes ---------- */
    const foot = (x, y, far, flat) => { c.fillStyle = INK; c.beginPath(); c.ellipse(x + 1.900, y, 4.700 + LINE, 2.500 + LINE, flat, 0, TAU); c.fill(); return () => { c.fillStyle = far ? DIM : WHITE; c.beginPath(); c.ellipse(x + 1.900, y, 4.700, 2.500, flat, 0, TAU); c.fill(); if (!far) { c.strokeStyle = INK; c.lineWidth = .7; c.beginPath(); for (const o of [3, 4.900]) { c.moveTo(x + o, y - .3); c.lineTo(x + o + .2, y + 1.700); } c.stroke(); } }; };
    const limb = (i, far) => {
      const front = i < 2, x = p[`f${i}x`], y = Math.min(-2.500, p[`f${i}y`] - 2.500), up = clamp(-p[`f${i}y`] / 12, 0, 1); let l;
      if (front) { const ax = p.cx - (far ? 3.500 : 0), ay = p.cy + cr * .3, wx = x - 1.600 - up * 2.500, wy = y - 4.200 + up * 1, d = Math.hypot(wx - ax, wy - ay), b1 = Math.max(11.500, d * .5), b2 = Math.max(11.500, d * .52), [kx, k0] = bend(ax, ay, wx, wy, b1, b2, 1), ky = Math.min(-5, k0); l = [[ax, ay, 5.900], [mix(ax, kx, .55), mix(ay, ky, .55), 5.100], [kx, ky, 3.900], [mix(kx, wx, .55), mix(ky, wy, .55), 3.100], [wx, wy, 2.600], [x, y - .3, 2.500]]; }
      else { const ax = p.hx - (far ? 3 : 0) + 1, ay = p.hy + hr * .2, lean = clamp((x - ax) * .3 + 1.500 + up * 2, -4.500, 7.500), hx = x - lean, hy = y - Math.sqrt(81 - lean * lean), d = Math.hypot(hx - ax, hy - ay), b1 = Math.max(12, d * .52), b2 = Math.max(12, d * .52), [kx, ky] = bend(ax, ay, hx, hy, b1, b2, -1); l = [[ax, ay, 8.200], [mix(ax, kx, .55), mix(ay, ky, .55), 7.200], [kx, ky, 4.700], [mix(kx, hx, .6), mix(ky, hy, .6), 3.300], [hx, hy, 2.700], [x - .4, y - .4, 2.500]]; }
      const t = tube(l, 5), flat = up * (front ? .9 : 1.100) * (this.gait > .01 || y < -8 ? 1 : 0), end = foot(x, y, far, flat), sock = Math.floor(t.length * (front ? .74 : .84)); dots(t, LINE, INK); foot(x, y, far, flat); dots(t, 0, far ? SHADE : FUR);
      if (!far) { c.strokeStyle = MARK; c.lineWidth = 1.500; c.beginPath(); for (const f of front ? [.42, .55] : [.3, .44, .58]) { const [a, b, r] = t[Math.floor(t.length * f)]; c.moveTo(a + r * .92, b - .6); c.quadraticCurveTo(a + r * .2, b + .5, a - r * .15, b + .2); } c.stroke(); }
      if (!far) { c.save(); c.beginPath(); for (const [x, y, r] of body) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } c.clip('nonzero'); const [ax, ay, ar] = t[0]; c.fillStyle = FUR; c.beginPath(); c.ellipse(ax - (front ? .6 : 1.200), ay - ar * .55, ar + LINE + 1.200, ar + LINE * .6, 0, 0, TAU); c.fill(); c.restore(); }
      dots(t.slice(sock), .05, far ? DIM : WHITE); end();
    };
    // Assis ou couché : la cuisse est repliée, on ne voit que le pied posé à plat
    const thigh = () => { const [x, y, r] = [p.hx + 3, p.hy + 2.500, 9.800 + shake(9) * .5]; foot(p.f2x + 3, -2.500, false, 0)(); c.fillStyle = INK; c.beginPath(); c.ellipse(x, y, r + LINE, r + LINE - .6, -.25, 0, TAU); c.fill(); c.fillStyle = SHADE; c.beginPath(); c.ellipse(x, y, r, r - .6, -.25, 0, TAU); c.fill(); c.save(); c.clip(); c.fillStyle = FUR; c.beginPath(); c.ellipse(x - .5, y - 3, r, r - .6, -.25, 0, TAU); c.fill(); c.strokeStyle = MARK; c.lineWidth = 1.900; c.beginPath(); for (const o of [-5, -.5, 4]) { c.moveTo(x - r, y + o - 1); c.quadraticCurveTo(x - r * .5, y + o + 1, x - r * .08, y + o); } c.stroke(); c.restore();
      c.fillStyle = FUR; c.beginPath(); c.ellipse(p.hx - 1.500, p.hy - 3.500, r * .92, r * .8, -.4, 0, TAU); c.fill(); };

    /* ---------- Queue ---------- */
    const tail = () => { const l = [[p.hx - hr * .62, p.hy - hr * .1, 3.600]]; this.tail.forEach((s, i) => { const [x, y] = l.at(-1); l.push([x + Math.cos(s.a) * 4.900, Math.min(-3, y - Math.sin(s.a) * 4.900), 3.500 - i * .11 + shake(20 + i) * .4]); }); const t = tube(l, 4), n = t.length; dots(t, LINE, INK); dots(t, 0, FUR); dots(t.map(([x, y, r]) => [x, y + r * .5, r * .45]), 0, SHADE); c.strokeStyle = MARK; c.lineCap = 'butt'; c.lineWidth = 2.600; for (const f of [.2, .33, .46, .58, .7, .81]) { const i = Math.floor(n * f), [x, y, r] = t[i], g = Math.atan2(t[i + 1][1] - t[i - 1][1], t[i + 1][0] - t[i - 1][0]); c.beginPath(); c.moveTo(x - Math.sin(g) * -r, y - Math.cos(g) * r); c.quadraticCurveTo(x + Math.cos(g) * 1.200, y + Math.sin(g) * 1.200, x - Math.sin(g) * r * .55, y + Math.cos(g) * r * .55); c.stroke(); } c.lineCap = 'round'; dots(t.slice(Math.floor(n * .91)), .1, MARK); };

    tail(); limb(1, true); if (p.haunch < .5) limb(3, true);
    dots(body, LINE, INK); dots(body, 0, SHADE); c.save(); c.beginPath(); for (const [x, y, r] of body) { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } c.clip('nonzero');
    const n = body.length, low = p.haunch > .5 ? 2.500 : 4.200; dots(body.map(([x, y, r]) => [x - (p.haunch > .5 ? 2 : 0), y - low, r]), 0, FUR);
    // Ventre et poitrail blancs, bord en mèches
    c.fillStyle = WHITE; const sit = p.haunch > .5 && p.cy < -25; c.beginPath(); if (sit) { const x = p.cx + 5.500, y = p.cy + 3; c.moveTo(x + 8, y - 16); c.lineTo(x + 8, y + 26); c.lineTo(x - 1, y + 24); c.quadraticCurveTo(x - 7, y + 10, x - 4.500, y + 4); c.lineTo(x - 7, y + 1); c.lineTo(x - 4.500, y - 2); c.lineTo(x - 6.500, y - 6); c.quadraticCurveTo(x - 2, y - 12, x + 8, y - 16); } else { c.ellipse(mix(p.mx, p.cx, .3), mix(p.my, p.cy, .3) + 12.500, 17, 4.600, Math.atan2(p.cy - p.hy, p.cx - p.hx) * .6, 0, TAU); c.moveTo(p.cx + 16, p.cy - 8); c.quadraticCurveTo(p.cx + 4, p.cy - 1, p.cx + 6, p.cy + 14); c.lineTo(p.cx + 18, p.cy + 12); } c.fill();
    // Rayures du dos, chacune un peu différente
    c.fillStyle = MARK; for (const [f, len, w] of [[.04, 8, 2.100], [.15, 10.500, 1.900], [.27, 9, 2.300], [.39, 11, 1.900], [.5, 8.500, 2.200], [.6, 9.500, 1.700]]) { const i = clamp(Math.floor(n * f), 0, n - 2), [x, y, r] = body[i], [x2, y2] = body[i + 1], d = Math.hypot(x2 - x, y2 - y) || 1, tx = (x2 - x) / d, ty = (y2 - y) / d, ux = ty, uy = -tx; c.beginPath(); c.moveTo(x + ux * (r + 2) - tx * w, y + uy * (r + 2) - ty * w); c.quadraticCurveTo(x + ux * (r - len * .55) - tx * (w * .7 - 1), y + uy * (r - len * .55) - ty * (w * .7 - 1), x + ux * (r - len) - tx * 2.400, y + uy * (r - len) - ty * 2.400); c.quadraticCurveTo(x + ux * (r - len * .4) + tx * w * .8, y + uy * (r - len * .4) + ty * w * .8, x + ux * (r + 2) + tx * w, y + uy * (r + 2) + ty * w); c.fill(); } c.restore();
    const paw = p.f0y < -30, hind = p.f2y < -20; if (p.haunch > .5) { if (!hind) thigh(); } else limb(2); if (!paw) limb(0); this.head(c, p, shake, LINE); if (paw) limb(0); if (hind) limb(2); c.restore();
  }

  // Tête en volume : chaque trait est posé sur une boule qui tourne, donc le visage pivote vraiment
  head(c, p, shake, LINE) {
    c.save(); c.translate(p.ex, p.ey); c.rotate(p.roll); const R = 11.800, psi = p.yaw * 1.180 * Math.sign(this.face || 1) * (this.face < 0 ? -1 : 1) * (.25 + .75 * Math.abs(this.face)), D = Math.PI / 180;
    const at = (th, ph, k = 1) => { const a = th * D + psi, b = ph * D - p.pitch; return [R * k * Math.sin(a) * Math.cos(b), -R * k * Math.sin(b), Math.cos(a) * Math.cos(b)]; }, line = (...l) => { c.beginPath(); c.moveTo(l[0][0], l[0][1]); if (l.length === 3) c.quadraticCurveTo(l[1][0], l[1][1], l[2][0], l[2][1]); else for (const q of l.slice(1)) c.lineTo(q[0], q[1]); };
    const ear = (w) => { const tw = this.ear * w > 0 ? Math.sin(this.ear * 9) * 9 : 0, a = at(w * 8, 62, .98), b = at(w * 66, 22, .98), t = at(w * (38 + tw - p.earA * 26), 60 - p.earA * 26, 1.920 + shake(30 + w) * .1), m1 = [mix(a[0], t[0], .55) - w * .6, mix(a[1], t[1], .55) - .6], m2 = [mix(b[0], t[0], .5) + w * 1.300, mix(b[1], t[1], .5) - .8], go = () => { c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo(...m1, t[0], t[1]); c.quadraticCurveTo(...m2, b[0], b[1]); c.closePath(); };
      go(); c.strokeStyle = INK; c.lineWidth = LINE * 2; if (w === near) { c.beginPath(); c.moveTo(a[0], a[1]); c.quadraticCurveTo(...m1, t[0], t[1]); c.quadraticCurveTo(...m2, b[0], b[1]); } c.stroke(); go(); c.fillStyle = FUR; c.fill(); if (w === near) { c.lineWidth = 2.600; c.strokeStyle = FUR; line([mix(a[0], b[0], .16), mix(a[1], b[1], .16) + .6], [mix(a[0], b[0], .84), mix(a[1], b[1], .84) + .6]); c.stroke(); } const see = at(w * 40, 40)[2]; if (see > .1) { const z = (q, k) => [mix((a[0] + b[0]) / 2, q[0], k), mix((a[1] + b[1]) / 2, q[1], k)]; c.beginPath(); c.moveTo(...z(a, .55)); c.quadraticCurveTo(...z(m1, .72), ...z(t, .8)); c.quadraticCurveTo(...z(m2, .7), ...z(b, .55)); c.fillStyle = ROSE; c.fill(); c.strokeStyle = WHITE; c.lineWidth = 1.100; line(z(a, .5), z(t, .5)); c.stroke(); } else { c.fillStyle = SHADE; go(); c.fill(); } };
    const near = psi > 0 ? -1 : 1, mz = at(0, -20, .74), far = Math.cos(psi); ear(-near);
    // Crâne, joues touffues et museau : une seule silhouette
    const skull = (g) => { c.beginPath(); c.ellipse(0, 0, R * 1.040 + g, R * .95 + g, 0, 0, TAU); for (const w of [-1, 1]) { const q = at(w * 72, -22, .98); if (Math.abs(q[0]) < R * .72) continue; const o = Math.sign(q[0]), l = [[-5, -5 - g], [2.600 + g * .8, 1.400], [.4, 1.800 + g * .4], [.8 + g * .6, 4.800 + g * .5], [-6, 4.200 + g]]; if (o < 0) l.reverse(); l.forEach(([a, b], n) => c[n ? 'lineTo' : 'moveTo'](q[0] + o * a, q[1] + b)); c.closePath(); } }, snout = (g) => { c.moveTo(mz[0] + 6 + g, mz[1]); c.ellipse(mz[0], mz[1], 5.900 + g, 4.900 + g, 0, 0, TAU); };
    skull(LINE); snout(LINE); c.fillStyle = INK; c.fill('nonzero'); skull(0); snout(0); c.fillStyle = FUR; c.fill('nonzero'); c.save(); skull(0); snout(0); c.clip('nonzero'); c.fillStyle = SHADE; c.beginPath(); c.ellipse(-1.500, 12.500, 15, 5, -.05, 0, TAU); c.fill();
    c.fillStyle = WHITE; c.beginPath(); const mask = [[-3, 40], [-6, 16], [-17, -2], [-31, -16], [-26, -40], [0, -52], [26, -40], [31, -16], [17, -2], [6, 16], [3, 40]].map(([a, b]) => at(a, b, b < 0 ? 1.040 : 1)); c.moveTo(...mask[0]); mask.slice(1).forEach((q) => c.lineTo(q[0], q[1])); c.fill(); c.beginPath(); snout(-.2); c.fill();
    c.strokeStyle = MARK; c.lineWidth = 1.900; for (const [a, b, d, e] of [[-13, 72, -10, 44], [0, 80, 0, 50], [13, 72, 10, 44], [-74, 8, -48, 2], [-76, -8, -52, -10], [74, 8, 48, 2], [76, -8, 52, -10]]) { const q = at(a, b), r = at(d, e); if (q[2] + r[2] < .2) continue; line(q, r); c.stroke(); } c.restore();
    ear(near);
    // Yeux : une amande sombre et une paupière, rien de plus
    const open = Math.min(p.eye, this.lid); for (const w of [-1, 1]) { const q = at(w * 27, 5, .985); if (q[2] < .18) continue; const sq = clamp(q[2] * 1.120, .3, 1), [x, y] = q; c.strokeStyle = INK; c.lineWidth = 1.350;
      if (p.happy > .5) { line([x - 2.900 * sq, y + 1], [x, y - 2.800], [x + 2.900 * sq, y + 1]); c.stroke(); } else if (open < .2) { line([x - 2.900 * sq, y], [x, y + 2.200], [x + 2.900 * sq, y]); c.stroke(); }
      else { c.fillStyle = '#c9d27a'; c.beginPath(); c.ellipse(x, y, 2.850 * sq, 2.750 * open, 0, 0, TAU); c.fill(); c.lineWidth = .95; c.stroke(); c.fillStyle = '#1f1310'; c.beginPath(); c.ellipse(x + p.look * .75, y + .1, 1.650 * sq, 2.350 * open, 0, 0, TAU); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(x + .75 * sq + p.look * .5, y - 1 * open, .62, 0, TAU); c.fill(); c.lineWidth = 1.500; line([x - 3.100 * sq, y - .8 * open], [x - .2, y - 3.700 * open], [x + 3.200 * sq, y - 1.300 * open]); c.stroke(); } }
    const no = at(0, -9, 1.200), mo = at(0, -24, 1.130); c.fillStyle = '#b8605c'; c.beginPath(); c.moveTo(no[0] - 1.700 * Math.max(.45, far), no[1] - .9); c.quadraticCurveTo(no[0], no[1] - 1.400, no[0] + 1.700 * Math.max(.45, far), no[1] - .9); c.quadraticCurveTo(no[0] + .8, no[1] + 1, no[0], no[1] + 1.200); c.quadraticCurveTo(no[0] - .8, no[1] + 1, no[0] - 1.700 * Math.max(.45, far), no[1] - .9); c.fill();
    c.strokeStyle = INK; c.lineWidth = 1; if (p.mouth > .08) { c.beginPath(); c.ellipse(mo[0] - psi * .8, mo[1] + 1.200 + p.mouth, (1.700 + p.mouth) * Math.max(.6, far), .5 + p.mouth * 3, 0, 0, TAU); c.fillStyle = '#7c2f33'; c.fill(); c.stroke(); c.fillStyle = ROSE; c.beginPath(); c.ellipse(mo[0] - psi * .8, mo[1] + 2 + p.mouth * 2.200, 1.200, .3 + p.mouth, 0, 0, TAU); c.fill(); }
    else { const l = at(-15, -30, 1.080), r = at(15, -30, 1.080), m = [no[0], no[1] + 2.900]; line([no[0], no[1] + 1], m); c.stroke(); for (const q of [l, r]) if (q[2] > -.1) { line(m, [mix(m[0], q[0], .5), Math.max(m[1], q[1]) + 1.300], q); c.stroke(); } if (p.tongue > .1) { c.fillStyle = ROSE; c.beginPath(); c.ellipse(m[0], m[1] + 1 + p.tongue, 1.300, .6 + p.tongue * 1.500, 0, 0, TAU); c.fill(); } }
    c.strokeStyle = 'rgb(255 250 240 / .8)'; c.lineWidth = .7; for (const w of [-1, 1]) for (const [a, b, dy] of [[-14, 0, -1.500], [-20, 0, 1], [-26, 0, 3.500]]) { const q = at(w * 24, a, 1.050); if (q[2] < .05) continue; const o = Math.sign(q[0] - mz[0] * .5) || w; line(q, [q[0] + o * 6, q[1] + dy * .3 - 1], [q[0] + o * 12, q[1] + dy]); c.stroke(); } c.restore();
  }

  particles(c) {
    for (const b of this.bits) { const u = b.age / b.life; c.save(); c.translate(b.x, b.y); c.globalAlpha = u < .15 ? u / .15 : 1 - (u - .15) / .85;
      if (b.kind === 'dust') { c.fillStyle = '#e9dfd2'; c.globalAlpha *= .55; c.beginPath(); c.arc(0, 0, (1.600 + u * 4) * b.size, 0, TAU); c.fill(); }
      else { c.rotate(Math.sin(b.age * 4) * .2 + b.spin * .3); c.scale(b.size, b.size); c.fillStyle = b.kind === 'heart' ? '#e0685f' : WHITE; if (b.kind === 'z') { c.font = '700 14px Legende, sans-serif'; c.fillText('z', 0, 0); } else { c.beginPath(); if (b.kind === 'heart') { c.moveTo(0, 5); c.bezierCurveTo(-9, -2, -6, -9, 0, -4); c.bezierCurveTo(6, -9, 9, -2, 0, 5); } else { c.ellipse(-3, 0, 3.600, 2.700, -.35, 0, TAU); c.rect(-.4, -15, 1.700, 15); c.moveTo(1.300, -15); c.quadraticCurveTo(7, -13, 6, -7); c.quadraticCurveTo(5, -10, 1.300, -11); } c.fill(); } }
      c.restore(); }
  }
}
