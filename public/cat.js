// Le chat du deck : il saute sur le dernier bouton touché, et se balade quand personne ne touche à rien.
// Dessin original, en SVG. Il ne reçoit jamais les appuis, donc il ne gêne aucun bouton.
const WAIT = 20000, OUT = '#3b1d12', FUR = '#ff9d4d', DARK = '#e2742a', PALE = '#ffe9cf', PINK = '#ff9aa2', CAN = '#35d07f';
const line = `stroke="${OUT}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"`;
const HEAD = `<g class="tete">
  <path d="M17 40C15 10 34 3 52 3s37 7 35 37" fill="none" stroke="${OUT}" stroke-width="8.500"/><path d="M17 40C15 10 34 3 52 3s37 7 35 37" fill="none" stroke="#f4f4f4" stroke-width="3.600"/>
  <path d="M22 34 20 9q1-5 6-2l17 12z" fill="${FUR}" ${line}/><path d="M27 26l-1-11 9 7z" fill="${PINK}"/>
  <path d="M82 34 84 9q-1-5-6-2L61 19z" fill="${FUR}" ${line}/><path d="M77 26l1-11-9 7z" fill="${PINK}"/>
  <path d="M52 15c22 0 36 12 36 29 0 16-15 25-36 25S16 60 16 44c0-17 14-29 36-29z" fill="${FUR}" ${line}/>
  <path d="M46 17v9M52 16v12M58 17v9" stroke="${DARK}" stroke-width="4.4" stroke-linecap="round"/>
  <path d="M52 47c9 0 16 5 16 11 0 7-7 9.400-16 9.400S36 65 36 58c0-6 7-11 16-11z" fill="${PALE}"/>
  <g class="yeux" fill="${OUT}"><ellipse cx="35" cy="44" rx="5.400" ry="6.600"/><ellipse cx="69" cy="44" rx="5.400" ry="6.600"/><g fill="#fff"><circle cx="37" cy="41.500" r="2.200"/><circle cx="71" cy="41.500" r="2.200"/></g></g>
  <g class="dodo" fill="none" ${line}><path d="M29 45q6 5 12 0M63 45q6 5 12 0"/></g>
  <circle cx="26" cy="54" r="4.200" fill="${PINK}" opacity=".75"/><circle cx="78" cy="54" r="4.200" fill="${PINK}" opacity=".75"/>
  <path d="M49 51.500h6l-3 3.400z" fill="${OUT}"/><path d="M45 57.500q3.500 4 7 0 3.500 4 7 0" fill="none" ${line} style="stroke-width:2.600"/>
  <rect x="8" y="33" width="13" height="23" rx="6.500" fill="${CAN}" ${line}/><rect x="83" y="33" width="13" height="23" rx="6.500" fill="${CAN}" ${line}/></g>`;
const SIT = `<g class="assis"><path class="queue" d="M76 98c20 4 28-10 21-22-3-5-10-2-8 4" fill="none" stroke="${OUT}" stroke-width="13" stroke-linecap="round"/><path class="queue" d="M76 98c20 4 28-10 21-22-3-5-10-2-8 4" fill="none" stroke="${FUR}" stroke-width="6.800" stroke-linecap="round"/>
  <path d="M52 56c19 0 29 18 29 33 0 12-8 16-29 16s-29-4-29-16c0-15 10-33 29-33z" fill="${FUR}" ${line}/><path d="M52 68c10 0 15 9 15 19s-5 15-15 15-15-5-15-15 5-19 15-19z" fill="${PALE}"/>
  <path d="M24 84h8M25 91h6M80 84h-8M79 91h-6" stroke="${DARK}" stroke-width="4" stroke-linecap="round"/>
  <g fill="${PALE}" ${line}><ellipse cx="41" cy="102" rx="9" ry="6"/><ellipse cx="63" cy="102" rx="9" ry="6"/></g></g>`;
// Quatre pattes : celles de derrière sont plus sombres, et chacune a son moment dans le pas
const leg = (x, n, far) => `<g class="patte p${n}"><path d="M${x} 80v20" stroke="${OUT}" stroke-width="15" stroke-linecap="round"/><path d="M${x} 80v19" stroke="${far ? DARK : FUR}" stroke-width="8.400" stroke-linecap="round"/><path d="M${x} 99.500h3" stroke="${OUT}" stroke-width="14" stroke-linecap="round"/><path d="M${x} 99.500h3" stroke="${PALE}" stroke-width="7.400" stroke-linecap="round"/></g>`;
const WALK = `<g class="marche"><g class="pouf" fill="#fff"><circle cx="4" cy="103" r="4"/><circle cx="-4" cy="100" r="2.600"/></g><path class="queue" d="M14 74C-4 68-7 52 3 42" fill="none" stroke="${OUT}" stroke-width="13" stroke-linecap="round"/><path class="queue" d="M14 74C-4 68-7 52 3 42" fill="none" stroke="${FUR}" stroke-width="6.800" stroke-linecap="round"/>
  ${leg(32, 2, true)}${leg(62, 1, true)}<g class="corps"><rect x="8" y="53" width="78" height="35" rx="17.500" fill="${FUR}" ${line}/><path d="M24 55.500v9M35 55v11M46 55.500v9" stroke="${DARK}" stroke-width="4.400" stroke-linecap="round"/><path d="M26 85q21 4 42 0" stroke="${PALE}" stroke-width="5" fill="none" stroke-linecap="round"/></g>${leg(20, 1)}${leg(73, 2)}</g>`;
const DRAW = `<svg viewBox="-12 -4 128 114" aria-hidden="true"><g class="saut">${SIT}${WALK}${HEAD}<g class="zzz" fill="#fff" font-weight="800"><text x="92" y="22" font-size="15">z</text><text x="102" y="8" font-size="11">z</text></g><g class="notes" fill="${CAN}"><path d="M99 26a4 3.400 0 1 1-3-3.200V8l9-2v5l-6 1.400z"/></g></g></svg>`;

export function makeCat({ grid, allowed, playing }) {
  const el = document.createElement('div'); el.id = 'chat'; el.hidden = true; el.innerHTML = DRAW; document.body.append(el);
  const calm = matchMedia('(prefers-reduced-motion: reduce)'), rnd = (n) => Math.floor(Math.random() * n), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let on = null, pos = null, out = false, run = 0, idle = 0, awake = Date.now();
  const size = () => { const k = grid.querySelector('.key:not(.small)') ?? grid.querySelector('.key'); return Math.max(34, Math.min(86, (k?.getBoundingClientRect().height ?? 90) * .46)); };
  // Assis, il est dans le coin du haut du bouton, le seul endroit vide. Il marche sur le bord. x est son milieu, y ses pattes.
  const spot = (k) => { const r = k.getBoundingClientRect(), s = size(); return { x: r.left + s * .42, y: r.top + s * .84 }; };
  const edge = (k, x) => { const r = k.getBoundingClientRect(); return { x: x ?? r.left + r.width * (.25 + Math.random() * .5), y: r.top + size() * .12 }; };
  const visible = (k) => { const r = k.getBoundingClientRect(), g = grid.getBoundingClientRect(); return r.width && r.top >= Math.max(0, g.top - 4) && r.bottom <= innerHeight + 4 && r.left >= -2 && r.right <= innerWidth + 2; };
  const keys = () => [...grid.querySelectorAll('.key')].filter(visible), find = (id) => (id ? grid.querySelector(`[data-id="${CSS.escape(id)}"]`) : null);
  const css = (p) => { const s = size(); return `translate(${(p.x - s / 2).toFixed(1)}px, ${(p.y - s * .94).toFixed(1)}px)`; };
  function put(p) { pos = p; const s = size(); el.style.width = `${s}px`; el.style.transform = css(p); }
  function now() { const r = el.getBoundingClientRect(), s = size(); return r.width ? { x: r.left + s / 2, y: r.top + s * .94 } : pos; }
  const mood = (m) => { el.dataset.m = m; };
  // Un déplacement s'arrête net dès qu'un autre commence
  async function move(to, how, mine) {
    const from = now(); el.getAnimations().forEach((a) => a.cancel()); put(from); el.classList.toggle('gauche', to.x < from.x - 2);
    const far = Math.hypot(to.x - from.x, to.y - from.y), top = { x: (from.x + to.x) / 2, y: Math.min(from.y, to.y) - Math.min(90, 26 + far * .22) };
    mood(how); const steps = how === 'marche' ? [from, to] : Array.from({ length: 13 }, (_, i) => { const t = i / 12, u = 1 - t; return { x: u * u * from.x + 2 * u * t * top.x + t * t * to.x, y: u * u * from.y + 2 * u * t * top.y + t * t * to.y }; });
    const a = el.animate(steps.map((p) => ({ transform: css(p) })), { duration: how === 'marche' ? Math.max(500, far * 15) : Math.min(620, 300 + far * .5), easing: how === 'marche' ? 'linear' : 'cubic-bezier(.35, 0, .55, 1)' });
    try { await a.finished; } catch { return false; } if (mine !== run) return false; put(to); return true;
  }
  function rest() { mood(Date.now() - awake > 240000 ? 'dodo' : 'assis'); el.classList.toggle('danse', playing()); }
  async function go(k, press) {
    const mine = ++run; out = false; on = { id: k.dataset.id }; const to = spot(k); if (el.hidden) { el.hidden = false; put({ x: to.x, y: -10 }); }
    if (Math.hypot(now().x - to.x, now().y - to.y) > 4 ? await move(to, 'saut', mine) : mine === run) { rest(); if (press) { el.classList.remove('content'); void el.offsetWidth; el.classList.add('content'); } }
  }
  // Balade : il longe une rangée de boutons, saute sur une autre, s'assoit, regarde, et finit par s'endormir
  async function stroll() {
    const mine = ++run; out = true;
    while (out && mine === run && allowed() && !document.hidden) {
      const list = keys(); if (!list.length) return; const here = find(on?.id), y = here?.getBoundingClientRect().top, row = here ? list.filter((k) => k !== here && Math.abs(k.getBoundingClientRect().top - y) < 6) : [];
      const walk = row.length && Math.random() < .65, k = walk ? row[rnd(row.length)] : list[rnd(list.length)]; on = { id: k.dataset.id };
      if (walk && !((await move(edge(here, now().x), 'saut', mine)) && (await move(edge(k), 'marche', mine)))) return;
      if (!(await move(spot(k), 'saut', mine))) return;
      rest(); if (out) await wait(el.dataset.m === 'dodo' ? 25000 : 1200 + rnd(4200));
    }
  }
  const later = () => { out = false; clearTimeout(idle); awake = Date.now(); if (!calm.matches) idle = setTimeout(stroll, WAIT); };
  grid.addEventListener('click', (e) => { const k = e.target.closest('.key'); if (!k || !allowed()) return; later(); go(k, true); }, true);
  addEventListener('pointerdown', later, { passive: true });
  // Le deck a bougé (défilement, rotation, dossier ouvert) : il suit son bouton, ou en choisit un autre
  function follow() {
    if (!allowed()) { run++; el.hidden = true; return; } const k = find(on?.id);
    if (k && visible(k)) { if (el.hidden) { el.hidden = false; rest(); } if (!el.getAnimations().length) put(spot(k)); return; }
    const l = keys(); if (l.length) go(l[rnd(l.length)]); else el.hidden = true;
  }
  let soon = 0; const follow_ = () => { cancelAnimationFrame(soon); soon = requestAnimationFrame(follow); };
  addEventListener('resize', follow_); addEventListener('scroll', follow_, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { follow_(); later(); } });
  later(); follow_(); return { follow: follow_, music: () => { if (el.dataset.m === 'assis') el.classList.toggle('danse', playing()); } };
}
