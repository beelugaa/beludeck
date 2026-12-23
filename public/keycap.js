import { LOCALE } from './i18n.js';
import { ICONS } from './icons.js';
import { NOW } from './parts.js';
import { barOf } from './layout.js';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const image = (src, cls) => { const i = el('img', cls); i.src = src; i.alt = ''; i.draggable = false; return i; };
export function iconNode(icon) {
  if (icon?.kind === 'file') return image(`/icones/${icon.name}`);
  const t = document.createElement('template');
  if (icon?.kind === 'emoji') { t.innerHTML = '<svg viewBox="0 0 256 256" class="emoji" aria-hidden="true"><text x="128" y="134" font-size="208" text-anchor="middle" dominant-baseline="central"></text></svg>'; t.content.querySelector('text').textContent = icon.name; return t.content.firstChild; }
  // Icône de la grande collection : le PC envoie son dessin, coloré ici comme les autres
  if (icon?.name && !ICONS[icon.name] && /^[a-z0-9-]{1,40}$/.test(icon.name)) { t.innerHTML = '<svg viewBox="0 0 256 256" class="mask" aria-hidden="true"></svg>'; const n = t.content.firstChild; n.style.cssText = `background:currentColor;-webkit-mask:url(/icone/${icon.name}.svg) center/contain no-repeat;mask:url(/icone/${icon.name}.svg) center/contain no-repeat`; return n; }
  t.innerHTML = `<svg viewBox="0 0 256 256" fill="currentColor" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[icon?.name] ?? ICONS.star}</svg>`;
  return t.content.firstChild;
}
export const glyph = (name) => iconNode({ kind: 'set', name });
export function keycap(b) {
  const bar = barOf(b);
  if (bar) { // Barre Musique ou Volume : un bloc, pas un bouton, pour pouvoir y glisser le doigt
    const k = el('div', `key bar ${bar} ${b.size ?? 'full'}`); k.dataset.id = b.id ?? ''; k.dataset.bar = bar; k.tabIndex = 0; k.classList.toggle('off', !!b.off);
    if (bar === 'music') { const n = el('div', `now${b.size === 'big' ? ' tall' : ''}`); n.innerHTML = NOW; k.append(n); k.setAttribute('aria-label', 'Musique'); k.setAttribute('role', 'button'); }
    else { const v = el('div', 'vol'), m = el('button', 'round'); m.type = 'button'; m.setAttribute('aria-label', 'Couper le son'); m.append(glyph('volume-2')); v.append(m, el('div', 'slider')); k.append(v); k.setAttribute('aria-label', 'Volume'); }
    return k;
  }
  const k = el('button', `key c-${b.color} ${b.size ?? 'normal'}`); k.type = 'button'; k.dataset.id = b.id ?? '';
  const cap = el('span', 'cap'), pic = el('span', 'pic');
  if (b.children?.length && b.face !== 'icon') {
    const m = el('span', 'mini');
    b.children.slice(0, 4).forEach((c) => { const n = c.children && c.face !== 'icon' ? glyph('folder') : iconNode(c.icon); const w = el('span', `c-${c.color}`); w.style.cssText = 'display:grid;color:var(--teinte)'; n.style.cssText = 'width:100%;height:100%;object-fit:contain'; w.append(n); m.append(w); });
    pic.append(m);
  } else pic.append(iconNode(b.icon));
  cap.append(pic);
  if (b.badge) cap.append(image(`/icones/${b.badge}`, 'badge'));
  const txt = el('span', 'txt'); if (b.label) txt.append(el('span', 'label', b.label)); txt.append(el('span', 'sub', b.children ? `${b.children.length} bouton${b.children.length > 1 ? 's' : ''}` : '')); cap.append(txt);
  k.setAttribute('aria-label', b.label || 'Bouton sans nom');
  k.classList.toggle('off', !!b.off); k.classList.toggle('folder', !!b.children); k.append(cap); k.icon = b.icon;
  return k;
}
export const clockText = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}`) + `:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// Remet la touche à jour sans la reconstruire, pour ne rien faire clignoter
export function setLight(k, l = {}, art = '') {
  if (k.dataset.bar) return;
  const cap = k.firstChild, pic = cap.querySelector('.pic'), was = k.lit ?? '';
  const now = JSON.stringify([l, l.art ? art : '']); if (now === was) return; k.lit = now;
  cap.querySelectorAll('.dot, .fill, .art').forEach((x) => x.remove());
  k.classList.toggle('alert', !!l.on && l.tone === 'alert');
  if (l.on !== undefined) k.setAttribute('aria-pressed', String(!!l.on));
  if (l.on && l.tone === 'live') cap.append(el('span', 'dot'));
  if (!k.classList.contains('folder')) cap.querySelector('.sub').textContent = l.sub ?? '';
  if (l.level !== undefined) { const f = el('span', 'fill'); f.style.height = `${Math.round(l.level * 100)}%`; cap.append(f); }
  k.classList.toggle('has-art', !!(l.art && art));
  if (l.art && art) cap.append(image(`/pochette?v=${art}`, 'art'));
  if (l.clock || l.text !== undefined || l.left !== undefined) {
    let big = pic.querySelector('.big-text'); if (!big) { big = el('span', 'big-text'); pic.replaceChildren(big); }
    big.toggleAttribute('data-clock', !!l.clock);
    if (l.left !== undefined) big.dataset.end = Date.now() + l.left * 1000; else delete big.dataset.end;
    big.textContent = l.clock ? hour() : l.left !== undefined ? clockText(l.left) : l.text;
    k.swapped = 'text';
  } else {
    const want = l.icon ?? '';
    if ((k.swapped ?? '') !== want && !pic.querySelector('.mini')) { pic.replaceChildren(want && k.icon?.kind === 'set' ? glyph(want) : iconNode(k.icon)); }
    k.swapped = want;
  }
}
const hour = () => new Date().toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });
export function tick(root) { root.querySelectorAll('.big-text').forEach((b) => { if ('clock' in b.dataset) b.textContent = hour(); else if (b.dataset.end) b.textContent = clockText(Math.max(0, Math.round((b.dataset.end - Date.now()) / 1000))); }); }

// Apparence partagée. rows : largeur disponible, renvoie la taille d'une touche normale.
const TARGET = [62, 84, 114, 150], GAP = [6, 11, 18], ROUND = [.08, .2, .34];
// box : { w } pour un écran vertical, { w, h, wide: true } pour un téléphone à l'horizontale
export function metrics(look, box) {
  const gap = GAP[look.gap], target = TARGET[look.size];
  if (box.wide) {
    const rows = Math.max(1, Math.round((box.h + gap) / (target + gap))), u = Math.floor((box.h - gap * (rows - 1)) / rows);
    const cols = Math.max(2, Math.floor((box.w - 216 + gap) / (u + gap)));
    return { gap, u, cols, w: cols * u + (cols - 1) * gap };
  }
  const cols = Math.max(2, Math.round((box.w + gap) / (target + gap)));
  return { gap, cols, u: Math.floor((box.w - gap * (cols - 1)) / cols), w: box.w };
}
export function dress(grid, look, box) {
  const { gap, u, cols, w } = metrics(look, box);
  grid.style.setProperty('--u', `${u}px`); grid.style.setProperty('--g', `${gap}px`); grid.style.setProperty('--r', ROUND[look.round]);
  grid.style.gridTemplateColumns = `repeat(${cols * 2}, ${(u - gap) / 2}px)`;
  grid.dataset.style = look.style; grid.dataset.cols = cols; grid.classList.toggle('no-names', !look.names);
  return { cols, w };
}
export const LOOKS = [
  ['size', 'Taille des boutons', [[0, 'Petits'], [1, 'Moyens'], [2, 'Grands'], [3, 'Géants']]],
  ['gap', 'Espace entre les boutons', [[0, 'Serré'], [1, 'Normal'], [2, 'Aéré']]],
  ['round', 'Coins', [[0, 'Droits'], [1, 'Arrondis'], [2, 'Ronds']]],
  ['music', 'Barre de musique', [['top', 'En haut'], ['bottom', 'En bas'], ['off', 'Cachée']]],
  ['volume', 'Barre de volume', [['top', 'En haut'], ['bottom', 'En bas'], ['off', 'Cachée']]],
  ['style', 'Style', [['dark', 'Sombre'], ['color', 'Coloré'], ['line', 'Contour']]],
];
export const SIZES = [['small', 'Petit'], ['normal', 'Normal'], ['wide', 'Large'], ['big', 'Grand']];
export function segments(options, value, on) {
  const s = el('div', 'seg'); s.append(...options.map(([v, t]) => { const x = el('button', '', t); x.type = 'button'; x.setAttribute('aria-pressed', v === value); x.onclick = () => on(v); return x; })); return s;
}
