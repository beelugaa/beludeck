import { ICONS } from './icons.js';
import { keycap, iconNode, setLight, tick, dress, metrics, glyph, segments, LOOKS, SIZES } from './keycap.js';
import { NOW, fillNow, progress, isWide, BETWEEN, HEAD, SPACE, fond } from './parts.js';
import { EN, tr, trName } from './i18n.js';
import { layout, settle, keepPlaces, resize, setCells, ruler, insertRow, removeRow, stepOf, barOf, barSizes, isPage, keys, pages, withBack } from './layout.js';
import { IDEAS } from './ideas.js';
import { EXTENSIONS, APPS, PANELS, extOf, isOff, appOf, fullLogo, usedBy, without as deckWithout } from './ext.js';
import { DECKS, ideasFor, toButton } from './guide.js';
import { describe, BEZEL, turned } from './phone.js';
import { askLogin, logout, forgetIfAsked } from './login.js';
const $ = (id) => document.getElementById(id);
let cfg, trail = [], sel = null, adding = false, dragId = null;

async function api(method, path, data) {
  let r;
  try { r = await fetch(`/api/admin/${path}`, { method, body: data === undefined ? undefined : data instanceof Blob ? data : JSON.stringify(data) }); }
  catch { throw new Error('Le deck ne tourne plus. Relance « Lancer le deck ».'); }
  const j = await r.json();
  if (r.status === 401) location.reload();
  if (!r.ok) throw new Error(j.error);
  return j;
}
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };

/* ---------- Données ---------- */
const listAt = (ids) => ids.reduce((l, id) => l.find((b) => b.id === id).children, cfg.buttons);
const here = () => listAt(trail);
const seen = () => keys(here()); // sans les autres pages
const cells = () => withBack(seen(), trail.length > page().length); // avec « Retour » dans un dossier
const page = () => (cfg.buttons.some((b) => b.id === trail[0] && isPage(b)) ? [trail[0]] : []);
const chosen = () => here().find((b) => b.id === sel);
const uid = () => [...crypto.getRandomValues(new Uint8Array(6))].map((x) => x.toString(16).padStart(2, '0')).join('');
let saveTimer, saving = Promise.resolve();
function status(t, bad) { $('saved').textContent = t; $('saved').className = bad ? 'error' : ''; }
function save() {
  clearTimeout(saveTimer); status('Enregistrement…');
  saveTimer = setTimeout(() => { saveTimer = 0; saving = saving.then(() => api('PUT', 'config', { buttons: cfg.buttons })).then(() => { status('Enregistré'); loadLogos(); }, (e) => status(e.message, true)); }, 350);
}
addEventListener('beforeunload', (e) => { if (saveTimer) e.preventDefault(); });
let toastTimer;
document.addEventListener('close', (e) => { if (e.target.contains($('toast'))) ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append($('toast')); }, true);
function toast(text, undo) {
  $('toast').replaceChildren(text, ...(undo ? [h('button', { type: 'button', textContent: 'Annuler', onclick: () => { undo(); $('toast').hidden = true; } })] : []));
  ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append($('toast')); // une fenêtre ouverte bloque ce qui est derrière
  $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
}
const logoOf = (b) => cfg.logos[appOf(b).toLowerCase()];
const dressed = (b) => { const f = logoOf(b), c = b.children ? { ...b, children: b.children.map(dressed) } : isOff(b.action, cfg.settings.ext) ? { ...b, off: true } : b; return !f ? c : fullLogo(b) ? { ...c, icon: { kind: 'file', name: f } } : b.action.type === 'app' ? c : { ...c, badge: f }; };
async function loadLogos() { try { const { logos } = await api('GET', 'logos'); if (JSON.stringify(logos) !== JSON.stringify(cfg.logos)) { cfg.logos = logos; if (!dragId) drawBoard(); } } catch { /* sans logo, le symbole reste */ } }
const change = () => { drawBoard(); save(); };

/* ---------- Types de boutons ---------- */
const SCREENS = [['music', 'Playlists et file d\'attente Spotify', 'list-music'], ['voice', 'Le salon vocal Discord', 'users'], ['twitch', 'Twitch et son chat', 'tv'], ['video', 'YouTube : la vidéo en cours', 'tv'], ['kick', 'Kick', 'tv'], ['mixer', 'Le volume de chaque appli', 'sliders-horizontal'], ['notes', 'Les notifications Discord', 'bell'], ['sounds', 'La table de sons', 'audio-lines'], ['obs', 'OBS', 'video']];
const KINDS = [
  ['Musique Spotify', 'play', 'menthe', () => ({ type: 'media', target: 'spotify', cmd: 'playpause' }), 'Lecture'],
  ['Discord : micro, casque, raccrocher', 'mic', 'lilas', () => ({ type: 'discord', cmd: 'mute' }), 'Micro'],
  ['OBS : live, enregistrement, scènes', 'video', 'corail', () => ({ type: 'obs', cmd: 'record', name: '' }), 'Enregistrer'],
  ["Écran complet d'une extension", 'layout-grid', 'ciel', () => ({ type: 'panel', show: SCREENS.find(([v]) => !PANELS[v] || cfg.settings.ext[PANELS[v]])?.[0] ?? 'voice' }), 'Extensions'],
  ['Twitch : clip, titre, message', 'tv', 'lilas', () => ({ type: 'twitch', cmd: 'clip', title: '', game: '', text: '' }), 'Clip'],
  ['YouTube : lecture, avance, vidéo suivante', 'play', 'corail', () => ({ type: 'video', cmd: 'playpause' }), 'Lecture vidéo'],
  ['Kick : titre, message', 'tv', 'menthe', () => ({ type: 'kick', cmd: 'title', title: '', game: '', text: '' }), 'Titre Kick'],
  ['Volume du PC', 'volume-2', 'creme', () => ({ type: 'volume', cmd: 'up', step: 4 }), 'Plus fort'],
  ["Volume d'une appli", 'volume-2', 'menthe', () => ({ type: 'appvolume', cmd: 'up', step: 5, process: '' }), 'Volume'],
  ['Changer de sortie son', 'speaker', 'moutarde', () => ({ type: 'output' }), 'Sortie son'],
  ['Couper le micro du PC', 'mic-vocal', 'lilas', () => ({ type: 'mic' }), 'Micro du PC'],
  ['Jouer un son', 'bell', 'moutarde', () => ({ type: 'sound', file: '', name: '', volume: 80 }), 'Son'],
  ['Ouvrir ou fermer une appli', 'app-window', 'ciel', () => ({ type: 'app', mode: 'open', path: '', args: '', process: '', force: false }), 'Appli'],
  ['Ouvrir un dossier du PC', 'folder-open', 'moutarde', () => ({ type: 'dir', path: '' }), 'Dossier du PC'],
  ['Medal : clip, enregistrement', 'clapperboard', 'moutarde', () => ({ type: 'medal', cmd: 'clip', keys: ['F8'] }), 'Clip Medal'],
  ['Changer de preset', 'layers', 'moutarde', () => ({ type: 'preset', id: '', name: '' }), 'Preset'],
  ['Ouvrir un site', 'globe', 'ciel', () => ({ type: 'url', url: '' }), 'Site'],
  ['Raccourci clavier', 'keyboard', 'ciel', () => ({ type: 'hotkey', keys: [] }), 'Raccourci'],
  ['Écrire un texte', 'type', 'creme', () => ({ type: 'text', text: '', enter: false }), 'Texte'],
  ['Suite d\'actions', 'list', 'corail', () => ({ type: 'multi', steps: [] }), 'Suite'],
  ['Message Discord par webhook', 'send', 'lilas', () => ({ type: 'webhook', url: '', message: '' }), 'Message'],
  ['Minuteur', 'timer', 'moutarde', () => ({ type: 'timer', minutes: 5 }), 'Minuteur'],
  ['Heure, processeur, carte graphique', 'clock', 'creme', () => ({ type: 'widget', show: 'clock' }), 'Heure'],
  ['Verrouiller le PC', 'lock', 'corail', () => ({ type: 'lock' }), 'Verrouiller'],
  ['Veille, écran, arrêt', 'power', 'corail', () => ({ type: 'power', cmd: 'sleep' }), 'Veille'],
  ['Page suivante ou précédente', 'arrow-right', 'creme', () => ({ type: 'turn', to: 'next' }), 'Page suivante'],
  ['Dossier', 'folder', 'moutarde', () => ({ type: 'folder', auto: '' }), 'Dossier'],
];
const PLACES = [['shell:Downloads', 'Téléchargements'], ['shell:Desktop', 'Bureau'], ['shell:Personal', 'Documents'], ['shell:My Pictures', 'Images'], ['shell:My Video', 'Vidéos'], ['shell:My Music', 'Musique'], ['shell:RecycleBinFolder', 'Corbeille']];
const NOT_INSIDE = ['multi', 'timer', 'widget', 'folder', 'panel', 'turn'];
// Seulement les boutons utiles avec les extensions actives
const kinds = () => KINDS.filter((k) => !isOff(k[3](), cfg.settings.ext)).concat(cfg.settings.ext.spotify ? [] : [ANY]);
const ANY = ['Musique et vidéo, tous lecteurs', 'play', 'creme', () => ({ type: 'media', target: 'any', cmd: 'playpause' }), 'Lecture'];
const LONGABLE = ['hotkey', 'media', 'mic', 'app', 'dir', 'url', 'lock', 'discord', 'text', 'power', 'output', 'sound', 'webhook', 'multi', 'obs', 'twitch', 'preset', 'medal', 'video', 'kick'];
const kindOf = (a) => { const bar = barOf({ action: a }); return bar ? (bar === 'music' ? 'Barre de musique' : 'Barre de volume') : kindName(a); };
const sizesOf = (b) => (barOf(b) ? barSizes(barOf(b)) : SIZES);
const kindName = (a) => (a.type === 'media' && a.target === 'any' ? ANY : KINDS.find((k) => k[3]().type === a.type))[0];
const KEYNAMES = { ENTREE: 'Entrée', ECHAP: 'Échap', ESPACE: 'Espace', TAB: 'Tab', RETOUR: 'Retour arrière', SUPPR: 'Suppr', INSER: 'Inser', DEBUT: 'Début', FIN: 'Fin', PAGEHAUT: 'Page précédente', PAGEBAS: 'Page suivante', GAUCHE: 'Flèche gauche', HAUT: 'Flèche haut', DROITE: 'Flèche droite', BAS: 'Flèche bas', IMPR: 'Impr écran', POINT: 'Point ( . )', PLUS: 'Plus (pavé)', MOINS: 'Moins (pavé)', PAUSE: 'Pause', CTRL: 'Ctrl', ALT: 'Alt', SHIFT: 'Maj', WIN: 'Windows' };
const keyName = (k) => KEYNAMES[k] ?? k;

function insert(b) { here().push(b); sel = b.id; adding = false; change(); drawPanel(); }
function add([, icon, color, make, label]) {
  const action = make();
  insert({ id: uid(), label: trName(label), icon: { kind: 'set', name: icon }, color, logo: extOf(action) === 'spotify' ? 'Spotify' : extOf(action) === 'obs' ? 'OBS Studio' : extOf(action) === 'twitch' ? 'Twitch' : extOf(action) === 'medal' ? 'Medal' : action.type === 'discord' ? 'Discord' : '', action, ...(action.type === 'folder' && { children: [] }) });
  if (action.type === 'turn') turned_(action);
  $('panel').querySelector('input')?.select();
}
/* ---------- Pages ---------- */
const newButton = (label, icon, color, action, more) => ({ id: uid(), label: trName(label), icon: { kind: 'set', name: icon }, color, logo: '', action, ...more });
// « Page suivante » posé sur la dernière page : la page d'après est créée, avec son bouton retour
function turned_(a) {
  const l = pages(cfg.buttons); if (a.to !== 'next' || trail.length > page().length || l.indexOf(page()[0] ?? null) < l.length - 1) return;
  cfg.buttons.push(newButton('Page', 'square', 'creme', { type: 'page' }, { children: [newButton('Page précédente', 'arrow-left', 'creme', { type: 'turn', to: 'prev' })] })); change(); toast(`Page ${l.length + 1} créée`);
}
function drawPages() {
  const l = pages(cfg.buttons), now = page()[0] ?? null, box = $('pages');
  box.replaceChildren(...(l.length > 1 ? l.map((id, i) => { const b = h('button', { type: 'button', textContent: `Page ${i + 1}`, onclick: () => go(id ? [id] : []) }); b.setAttribute('aria-pressed', id === now && trail.length === page().length); dropTarget(b, () => 'over', (x) => moveTo(x, id ? [id] : [])); return b; }) : []),
    h('button', { type: 'button', className: 'plus', textContent: l.length > 1 ? '+' : '+ Page', title: 'Ajouter une page', onclick: () => { const p = newButton('Page', 'square', 'creme', { type: 'page' }, { children: [] }); cfg.buttons.push(p); change(); go([p.id]); } }));
  $('dropPage').hidden = !now || trail.length > 1;
}
$('dropPage').onclick = () => { const id = page()[0], i = cfg.buttons.findIndex((b) => b.id === id), p = cfg.buttons[i], n = pages(cfg.buttons).indexOf(id) + 1; cfg.buttons.splice(i, 1); go([]); save(); toast(p.children.length ? `Page ${n} et ses boutons supprimés` : `Page ${n} supprimée`, () => { cfg.buttons.splice(i, 0, p); go([id]); save(); }); };
function addIdea(idea) { const bar = barOf({ action: idea[3] }); if (bar) { $('ideas').close(); return setBar(bar, 'grid'); } const b = toButton(idea, uid()), { label, action } = b; here().push(b); change(); if (action.type === 'turn') turned_(action); else toast(`« ${label} » ajouté`, () => { const l = here(), i = l.indexOf(b); if (i >= 0) { l.splice(i, 1); change(); } }); }

/* ---------- Plateau ---------- */
function drawBoard() {
  const names = [["Belu'Deck", page()]]; let l = cfg.buttons;
  trail.forEach((id, i) => { const f = l.find((b) => b.id === id); if (!isPage(f)) names.push([f.label || 'Dossier', trail.slice(0, i + 1)]); l = f.children; });
  $('crumbs').replaceChildren(...names.flatMap(([n, t], i) => {
    if (i === names.length - 1) return [h('span', { textContent: n })];
    const b = h('button', { type: 'button', textContent: n, onclick: () => go(t) });
    dropTarget(b, () => 'over', (id) => moveTo(id, t));
    return [b, h('span', { textContent: '/' })];
  }));
  drawPages(); const board = $('board'); frame(); drawFond(); const hadFocus = board.contains(document.activeElement);
  board.replaceChildren(...cells().map((b) => {
    if (b.back) { const k = keycap(b), up = trail.slice(0, -1); k.title = 'Toujours là dans un dossier. Clique pour en sortir, ou dépose un bouton dessus pour le sortir.'; k.onclick = () => go(up); dropTarget(k, () => 'into', (id) => { drag = dragId = null; moveTo(id, up); }); return k; }
    const k = keycap(dressed(b)); k.draggable = true; k.oncontextmenu = (e) => { e.preventDefault(); sel = b.id; adding = false; drawBoard(); drawPanel(); openMenu(e, b); }; k.classList.toggle('sel', b.id === sel);
    k.onclick = () => { sel = b.id; adding = false; drawBoard(); drawPanel(); };
    if (b.children) { k.ondblclick = () => go([...trail, b.id]); k.title = 'Double-clic pour ouvrir le dossier'; }
    k.ondragstart = (e) => { const box = k.getBoundingClientRect(); dragId = b.id; const places = layout(cells(), cols); drag = { places, rule: ruler($('board'), cells(), places, k), off: [e.clientX - box.left, e.clientY - box.top], at: null, into: null }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', b.id); requestAnimationFrame(() => k.classList.add('drag')); };
    k.ondragend = () => { if (!drag) return; dragId = drag = null; drawBoard(); };
    return k;
  }));
  if (!seen().length) board.append(h('p', { className: 'hint none', textContent: page().length === trail.length && trail.length ? 'Cette page est vide.' : trail.length ? 'Ce dossier est vide.' : 'Le deck est vide.' }));
  setCells(board, cells(), layout(cells(), cols)); paintLights();
  if (hadFocus) board.querySelector('.sel')?.focus();
}
function dropTarget(el, how, drop) {
  let cls = null;
  const clear = () => { if (cls) el.classList.remove(cls); cls = null; };
  el.addEventListener('dragover', (e) => { if (!dragId) return; const c = how(e); if (c !== cls) { clear(); cls = c; if (c) el.classList.add(c); } if (c) e.preventDefault(); });
  el.addEventListener('dragleave', clear);
  el.addEventListener('drop', (e) => { e.preventDefault(); const c = cls, id = dragId; clear(); if (c && id) drop(id, c); });
}
$('add').onclick = () => { adding = true; sel = null; drawBoard(); drawPanel(); };
/* ---------- Déplacer : le bouton se pose dans la case sous la souris, les autres s'écartent ---------- */
let drag = null, cols = 3;
$('room').addEventListener('dragover', (e) => {
  if (!drag) return; e.preventDefault();
  const list = cells(), under = drag.rule.over(e.clientX, e.clientY), folder = under?.children && under.id !== dragId ? under : null;
  $('board').querySelectorAll('.into').forEach((x) => x.classList.remove('into'));
  drag.into = folder; if (under?.back) { drag.at = null; setCells($('board'), list, drag.places); return; } if (folder) { drag.at = null; setCells($('board'), list, drag.places); $('board').querySelector(`[data-id="${folder.id}"]`).classList.add('into'); return; }
  const at = drag.rule.cell(e.clientX - drag.off[0], e.clientY - drag.off[1]); if (String(at) === String(drag.at)) return;
  drag.at = at; setCells($('board'), list, settle(list, cols, dragId, at));
});
$('room').addEventListener('drop', (e) => {
  if (!drag) return; e.preventDefault(); const { at, into } = drag, id = dragId; dragId = drag = null;
  if (into) return moveTo(id, [...trail, into.id]);
  if (at) putAt(id, at); else drawBoard();
});
function putAt(id, at) { const list = cells(); keepPlaces(list, cols, settle(list, cols, id, at)); sel = id; adding = false; change(); drawPanel(); }
function nudge(b, dx, dy) { const n = stepOf(b), p = layout(cells(), cols)[b.id]; putAt(b.id, [p[0] + dx * n, p[1] + dy * n]); }
$('tidy').onclick = () => {
  const list = seen(), before = list.map((b) => b.pos); list.forEach((b) => { b.pos = { ...b.pos }; delete b.pos[cols]; }); change();
  toast('Boutons rangés', () => { list.forEach((b, i) => { b.pos = before[i]; }); change(); });
};

/* ---------- Le même écran que le téléphone ---------- */
let screens = [], shown_ = null;
const MODEL = { id: 'model', name: 'iPhone', w: 390, h: 844, grid: { x: 14, y: 200, w: 362, h: 644 }, music: { x: 14, y: 62, w: 362, h: 70 }, volume: { x: 14, y: 144, w: 362, h: 42 }, other: null };
const found = (x) => (x.kind ? describe(x).name : x.screen && describe(x.screen).name) || x.name, titleOf = (x) => x.nick || (EN ? tr(found(x)).replace(' ou ', ' or ') : found(x));
let side = null; // sens montré, si différent de celui du téléphone
const device = () => (screens.find((x) => x.id === shown_) ?? [...screens].sort((a, b) => b.online - a.online || String(b.seen).localeCompare(String(a.seen)))[0] ?? MODEL);
const wideOne = (q) => q.w > q.h;
const current = () => { const d = device(); return side !== null && d.other && wideOne(d) !== side ? { ...d, ...d.other } : d; };
// À la verticale, musique et volume se posent en haut ou en bas : on replace les zones tout de suite
function arranged(s) {
  s = { ...s, music: cfg.look.music === 'off' ? null : s.music, volume: cfg.look.volume === 'off' ? null : s.volume };
  if (isWide(s.w, s.h)) {
    const x = Math.min(s.grid.x, s.music?.x ?? 1e9, s.volume?.x ?? 1e9), a = s.area ?? { x, y: s.grid.y, w: s.grid.x + s.grid.w - x, h: s.grid.h };
    const g = metrics(deckLook(), { ...a, wide: true }).w, w = a.w - g - BETWEEN, y = a.y + HEAD + SPACE, end = a.y + a.h, flip = cfg.look.music === 'bottom' && cfg.look.volume === 'top';
    const vh = s.volume ? s.volume.h : 0, mh = end - y - (vh ? vh + SPACE : 0);
    return { ...s, wide: true, area: a, head: { x: a.x, y: a.y, w, h: HEAD }, grid: { x: a.x + a.w - g, y: a.y, w: g, h: a.h }, music: s.music && { x: a.x, y: flip ? y + vh + SPACE : y, w, h: mh }, volume: s.volume && { x: a.x, y: flip ? y : end - vh, w, h: vh } };
  }
  const first = Math.min(...[s.music, s.volume, s.grid].filter(Boolean).map((q) => q.y));
  s = { ...s, head: { x: s.grid.x, y: first - HEAD - SPACE, w: s.grid.w, h: HEAD } };
  if (s.w >= 760) return s;
  const zones = [s.music, s.volume, s.grid].filter(Boolean), top = Math.min(...zones.map((q) => q.y)), end = Math.max(...zones.map((q) => q.y + q.h));
  const out = { ...s }; let a = top, z = cfg.look.music === 'bottom' || cfg.look.volume === 'bottom' ? (end > s.h - 2 ? end - 12 : end) : s.h;
  for (const key of ['music', 'volume']) if (s[key] && cfg.look[key] === 'top') { out[key] = { ...s[key], y: a }; a += s[key].h + 12; }
  for (const key of ['volume', 'music']) if (s[key] && cfg.look[key] === 'bottom') { z -= s[key].h; out[key] = { ...s[key], y: z }; z -= 12; }
  out.grid = { ...s.grid, y: a, h: z - a }; return out;
}
function frame() {
  const s = arranged(current()), f = $('frame'), board = $('board'), room = $('room');
  f.classList.add('device'); f.classList.toggle('across', !!s.wide); f.querySelectorAll('.ghost').forEach((x) => x.remove());
  const d0 = device(), who = describe(d0 === MODEL ? { ...s, kind: 'iphone' } : { ...d0, kind: d0.kind ?? (/iPhone/.test(d0.name) ? 'iphone' : /iPad/.test(d0.name) ? 'ipad' : /Tablette/.test(d0.name) ? 'androidtab' : /Android/.test(d0.name) ? 'android' : 'other') }), across = s.w > s.h, bz = turned(BEZEL[who.look], across), W = s.w + bz[1] + bz[3], H = s.h + bz[0] + bz[2];
  const k = Math.min(1.5, (room.clientWidth - 56) / W, (room.clientHeight - 48) / H);
  f.dataset.look = who.look; f.classList.toggle('lying', across); f.style.cssText = `width:${W}px;height:${H}px;border-width:${bz.map((n) => `${n}px`).join(' ')};zoom:${Math.max(.3, k)}`;
  if (['island', 'notch', 'punch', 'home', 'tabhome'].includes(who.look)) f.prepend(h('span', { className: 'ghost cut' }));
  const at = (n, q) => { n.style.left = `${q.x}px`; n.style.top = `${q.y}px`; n.style.width = `${q.w}px`; n.style.height = `${q.h}px`; };
  board.style.cssText = ''; cols = dress(board, deckLook(), s.wide ? { ...s.area, wide: true } : { w: s.grid.w }).cols; at(board, s.grid);
  const head = h('div', { className: 'ghost head' }, h('b', { textContent: trail.length > page().length ? listAt(trail.slice(0, -1)).find((b) => b.id === trail.at(-1))?.label || 'Dossier' : 'Deck' }), ...['sliders-horizontal', 'ellipsis'].map((n) => h('span', { className: 'round' }, glyph(n)))); at(head, s.head); f.prepend(head);
  for (const [key, q, name] of [['music', s.music, 'Musique'], ['volume', s.volume, 'Volume']]) if (q) {
    const g = h('div', { className: 'ghost zone', tabIndex: 0, title: '' }); g.setAttribute('role', 'button'); g.setAttribute('aria-label', name); g.dataset.zone = key;
    if (key === 'music') g.append(h('div', { className: `now${s.wide ? ' tall' : ''}`, innerHTML: NOW })); else g.append(h('div', { className: 'vol' }, h('span', { className: 'round' }, glyph('volume-2')), h('div', { className: 'slider' }, h('i'), h('span'))));
    at(g, q); f.prepend(g); const free = !s.wide && s.w < 760;
    const hide = h('button', { type: 'button', className: 'hide', title: 'Cacher cette barre', textContent: '×', onclick: (e) => { e.stopPropagation(); setBar(key, 'off'); } }); hide.setAttribute('aria-label', 'Cacher cette barre'); hide.onpointerdown = (e) => e.stopPropagation(); g.append(hide);
    g.title = free ? "Glisse-la en haut, en bas ou au milieu de tes boutons. Clique pour l'inverser." : 'Glisse-la au milieu de tes boutons';
    // Lâchée au milieu des boutons, elle y prend sa place ; près d'un bord, elle reste en haut ou en bas
    g.onpointerdown = (e) => {
      g.setPointerCapture(e.pointerId); const from = [e.clientX, e.clientY], grab = g.getBoundingClientRect(); let gone = [0, 0]; g.classList.add('moving');
      g.onpointermove = (m) => { gone = [m.clientX - from[0], m.clientY - from[1]]; g.style.transform = `translate(${gone[0] / k}px, ${gone[1] / k}px)`; };
      g.onpointercancel = () => { g.onpointermove = g.onpointerup = null; g.style.transform = ''; g.classList.remove('moving'); };
      g.onpointerup = (m) => {
        g.onpointercancel(); const far = Math.hypot(...gone), r = board.getBoundingClientRect(), y = (m.clientY - r.top) / r.height, x = (m.clientX - r.left) / r.width; if (far < 6) { if (free) setLook({ [key]: cfg.look[key] === 'top' ? 'bottom' : 'top' }); return; }
        if (x > 0 && x < 1 && y > (free ? .06 : 0) && y < (free ? .9 : 1)) { const css = getComputedStyle(board), pitch = (parseFloat(css.getPropertyValue('--u')) + parseFloat(css.getPropertyValue('--g'))) / 2 * k; return setBar(key, 'grid', [0, Math.max(0, Math.round((grab.top + gone[1] - r.top) / pitch + board.scrollTop / (pitch / k)))]); }
        const to = gone[1] > 0 ? 'bottom' : 'top'; if (free && to !== cfg.look[key]) setLook({ [key]: to });
      };
    };
    if (free) g.onkeydown = (e) => { if (e.key === 'Enter') setLook({ [key]: cfg.look[key] === 'top' ? 'bottom' : 'top' }); };
  }
  $('shape').textContent = `${cols} par ligne`; $('tidy').hidden = !seen().some((b) => b.pos?.[cols]);
  const d = device();
  $('screens').replaceChildren(...(screens.length > 1 ? [segments(screens.map((x) => [x.id, titleOf(x)]), d.id, (v) => { shown_ = v; side = null; drawBoard(); if (!sel && !adding) drawPanel(); })] : []),
    ...(d.other ? [segments([[false, 'Vertical'], [true, 'Horizontal']], wideOne(s), (v) => { side = v; drawBoard(); })] : []),
    ...(d === MODEL ? [h('p', { className: 'hint', textContent: 'Ouvre le deck sur ton téléphone pour voir ici son vrai écran.' })] : []));
}
const newestFirst = (a, b) => b.online - a.online || String(b.seen).localeCompare(String(a.seen));
function gotScreens(m) {
  // Un même appareil a pu se connecter plusieurs fois : hors ligne, on garde seulement sa dernière visite
  const was = device(), n = screens.length, same = (a, b) => a.name.replace(/ \(.*$/, '') === b.name.replace(/ \(.*$/, '') && [a.sw, a.sh].sort().join() === [b.sw, b.sh].sort().join();
  screens = []; for (const x of [...m.list].sort(newestFirst)) if (x.online || !screens.some((y) => same(x, y))) screens.push(x);
  if (m.changed) side = null;
  if (m.changed && screens.some((x) => x.id === m.changed)) shown_ = m.changed; // on suit l'appareil qu'on a en main
  drawLink(); if (!dragId) drawBoard();
  if ((was.id !== device().id || was.size !== device().size || n !== screens.length) && !sel && !adding && !$('panel').contains(document.activeElement)) drawPanel();
}
// En haut à droite : l'appareil relié, ou l'invitation à en connecter un
function drawLink() {
  const x = [...screens].sort(newestFirst)[0], on = screens.filter((y) => y.online), b = $('link'); b.classList.toggle('known', !!x); b.classList.toggle('on', !!x?.online);
  if (!x) { b.title = ''; return b.replaceChildren('Connecter un appareil'); }
  b.title = screens.map(titleOf).join(', '); b.replaceChildren(h('i'), glyph(/ipad|tab/.test(x.kind) || (x.kind === 'other' && Math.min(x.w, x.h) >= 600) ? 'tablet' : 'smartphone'), h('b', { textContent: on.length > 2 ? `${on.length} appareils` : (on.length ? on : [x]).map(titleOf).join(', ') }), ...(x.online ? [] : ['hors ligne']));
}
new ResizeObserver(() => { if (cfg && !dragId) drawBoard(); }).observe($('room'));

$('stage').addEventListener('click', (e) => { if (['room', 'frame', 'board'].includes(e.target.id) && (sel || adding)) { sel = null; adding = false; drawBoard(); drawPanel(); } });
function go(t) { trail = t; sel = null; adding = false; drawBoard(); drawPanel(); }
function moveTo(id, t) {
  const l = here(), i = l.findIndex((x) => x.id === id);
  if (t.includes(id)) return;
  const dest = listAt(t), [b] = l.splice(i, 1); b.pos = {}; dest.push(b);
  if (sel === id) { sel = null; drawPanel(); }
  change();
}

/* ---------- Réglages ---------- */
const field = (name, input, help) => { const id = uid(); input.id = id; return h('div', { className: 'field' }, h('label', { textContent: name, htmlFor: id }), input, help && h('p', { textContent: help })); };
const select = (options, value, on) => { const s = h('select', { onchange: () => on(s.value) }, ...options.map(([v, t]) => h('option', { value: v, textContent: t }))); s.value = value; return s; };
const textInput = (value, on, props = {}) => { const i = h('input', { value, oninput: () => on(i.value), spellcheck: false, ...props }); return i; };
const check = (text, value, on) => { const i = h('input', { type: 'checkbox', checked: value, onchange: () => on(i.checked) }); return h('label', {}, i, text); };


let runningList = [];
function processField(name, a, touch, help) {
  const list = h('datalist', { id: uid() });
  const fill = () => list.replaceChildren(...runningList.map((x) => h('option', { value: x.process, label: x.title }))); fill();
  api('GET', 'running').then((d) => { runningList = d.running; fill(); }).catch(() => {});
  const key = name === 'auto' ? 'auto' : 'process';
  const i = textInput(a[key], (v) => { a[key] = v; touch(); }, { placeholder: name === 'auto' ? 'Aucune' : 'Spotify' }); i.setAttribute('list', list.id);
  return h('div', {}, field(name === 'auto' ? "S'ouvre tout seul quand tu utilises" : 'Nom du programme', i, help), list);
}
// Réglages d'une action. Sert au bouton, à l'appui long et à chaque étape d'une suite.
function actionFields(a, touch, redraw, setIcon = () => {}, b = null) {
  const out = [];
  const choice = (label, key, options, icons, help) => out.push(field(label, select(options, a[key], (v) => { a[key] = v; if (icons?.[v]) setIcon(icons[v]); touch(); redraw(); }), help));
  if (a.type === 'medal') {
    out.push(field('Commande', select([['clip', 'Garder un clip'], ['record', 'Lancer ou arrêter un enregistrement long'], ['shot', "Capture d'écran"], ['open', 'Ouvrir Medal']], a.cmd, (v) => { a.cmd = v; a.keys = { clip: ['F8'], record: ['ALT', 'F7'] }[v] ?? []; setIcon({ clip: 'clapperboard', record: 'circle-dot', shot: 'camera', open: 'app-window' }[v]); touch(); redraw(); })));
    if (a.cmd !== 'open') out.push(h('p', { className: 'hint', textContent: 'Mets le même raccourci que dans Medal, Settings, Hotkeys.' }));
  }
  if (a.type === 'hotkey' || (a.type === 'medal' && a.cmd !== 'open')) {
    const main = a.keys.find((k) => !cfg.modifiers.includes(k)) ?? '';
    out.push(h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Avec' }), h('div', { className: 'row' }, ...cfg.modifiers.map((m) => check(keyName(m), a.keys.includes(m), (on) => { a.keys = on ? [m, ...a.keys] : a.keys.filter((k) => k !== m); touch(); })))),
      field('Touche', select([['', 'Choisir'], ...cfg.keys.map((k) => [k, keyName(k)])], main, (v) => { a.keys = [...a.keys.filter((k) => cfg.modifiers.includes(k)), ...(v ? [v] : [])]; touch(); })));
  }
  if (a.type === 'media') {
    choice('Lecteur', 'target', [['spotify', 'Spotify seulement'], ['any', 'Le dernier lecteur utilisé (YouTube, Netflix…)']]);
    if (a.target === 'any' && !['playpause', 'next', 'prev', 'stop'].includes(a.cmd)) a.cmd = 'playpause';
    choice('Commande', 'cmd', [['playpause', 'Lecture ou pause'], ['next', 'Suivant'], ['prev', 'Précédent'], ['stop', 'Mettre en pause'], ...(a.target === 'any' ? [] : [['shuffle', 'Lecture aléatoire'], ['repeat', 'Répéter'], ['forward', 'Avancer de 15 s'], ['back', 'Reculer de 15 s'], ['like', 'Liker le titre']])],
      { playpause: 'play', next: 'skip-forward', prev: 'skip-back', stop: 'pause', shuffle: 'shuffle', repeat: 'repeat', forward: 'rotate-cw', back: 'rotate-ccw', like: 'heart' });
    if (a.cmd === 'like' && spot && !spot.linked) out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'plain', textContent: 'Relier Spotify', onclick: openSpot })));
  }
  if (a.type === 'discord') {
    choice('Commande', 'cmd', [['mute', 'Couper ou remettre le micro'], ['deafen', 'Couper ou remettre le casque'], ['hangup', 'Quitter le vocal'], ['share', "Partager l'écran"]], { mute: 'mic', deafen: 'headphones', hangup: 'phone-off', share: 'screen-share' });
    if (a.cmd === 'share') out.push(h('p', { className: 'hint', textContent: 'Sur le téléphone, tes boutons laissent la place aux applis ouvertes. Tu choisis, et ils reviennent.' }));
    if (!discord?.linked && a.cmd !== 'share') out.push(h('div', { className: 'field' }, h('p', { textContent: a.cmd === 'hangup' ? 'Demande de relier Discord.' : `Sans liaison, il envoie Ctrl + Alt + Maj + ${a.cmd === 'mute' ? 'M' : 'D'} : mets ce raccourci dans Discord. En reliant Discord, plus besoin, et le bouton montre si tu es coupé.` }), h('button', { type: 'button', className: 'plain', textContent: 'Relier Discord', onclick: openDiscord })));
  }
  if (a.type === 'panel') choice('Ouvrir sur le téléphone', 'show', SCREENS.filter(([v]) => v === a.show || !PANELS[v] || cfg.settings.ext[PANELS[v]]).map(([v, n]) => [v, n]), Object.fromEntries(SCREENS.map(([v, , i]) => [v, i])));
  if (a.type === 'turn') { choice('Aller à', 'to', [['next', 'La page suivante'], ['prev', 'La page précédente']], { next: 'arrow-right', prev: 'arrow-left' }, 'Sur le téléphone, tu peux aussi glisser le doigt.'); if (b && ['Page suivante', 'Page précédente'].includes(b.label)) b.label = a.to === 'next' ? 'Page suivante' : 'Page précédente'; }
  if (a.type === 'preset') { const l = presets?.presets ?? []; out.push(field('Preset', select([['', 'Choisir'], ...l.map((p) => [p.id, p.name]), ...(a.id && !l.some((p) => p.id === a.id) ? [[a.id, `${a.name || 'Preset'} (supprimé)`]] : [])], a.id, (v) => { a.id = v; a.name = l.find((p) => p.id === v)?.name ?? ''; if (b?.action === a && a.name && (b.label === 'Preset' || l.some((p) => p.name === b.label))) b.label = a.name; touch(); redraw(); }), l.length ? 'Mets ce bouton dans chaque preset pour pouvoir revenir.' : 'Enregistre d\'abord un preset, en haut.')); if (!presets) readPresets().then(redraw); }
  if (a.type === 'video') { choice('Commande', 'cmd', [['playpause', 'Lecture ou pause'], ['next', 'Vidéo suivante'], ['prev', 'Vidéo précédente'], ['forward', 'Avancer de 10 s'], ['back', 'Reculer de 10 s'], ['open', 'Ouvrir YouTube']], { playpause: 'play', next: 'skip-forward', prev: 'skip-back', forward: 'rotate-cw', back: 'rotate-ccw', open: 'app-window' }); out.push(h('p', { className: 'hint', textContent: 'Marche même quand le navigateur est derrière ton jeu, et avec les autres sites de vidéo.' })); }
  if (a.type === 'twitch' || a.type === 'kick') {
    if (a.type === 'kick') choice('Commande', 'cmd', [['title', 'Changer le titre ou la catégorie'], ['say', 'Écrire dans le chat']], { title: 'pencil', say: 'send' }); else choice('Commande', 'cmd', [['clip', 'Créer un clip'], ['marker', 'Marquer le moment'], ['title', 'Changer le titre ou la catégorie'], ['say', 'Écrire dans le chat']], { clip: 'clapperboard', marker: 'bookmark', title: 'pencil', say: 'send' });
    if (a.cmd === 'title') out.push(field('Titre', textInput(a.title, (v) => { a.title = v; touch(); }, { maxLength: 140 }), 'Laisse vide pour ne pas le changer.'), field('Catégorie', textInput(a.game, (v) => { a.game = v; touch(); }, { maxLength: 100, placeholder: 'Just Chatting' })));
    if (a.cmd === 'say') out.push(field('Message', textInput(a.text, (v) => { a.text = v; touch(); }, { maxLength: 500 })));
    if (a.type === 'kick') { if (kickIt && !kickIt.linked) out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'plain', textContent: 'Relier Kick', onclick: openKick }))); } else if (twitch && !twitch.linked) out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'plain', textContent: 'Relier Twitch', onclick: openTwitch })));
  }
  if (a.type === 'obs') {
    choice('Commande', 'cmd', [['stream', 'Lancer ou arrêter le live'], ['record', "Lancer ou arrêter l'enregistrement"], ['pause', "Mettre l'enregistrement en pause"], ['replay', 'Garder les dernières secondes (clip)'], ['cam', 'Caméra virtuelle'], ['scene', 'Changer de scène'], ['input', 'Couper ou remettre une source']], { stream: 'radio', record: 'circle-dot', pause: 'pause', replay: 'clapperboard', cam: 'video', scene: 'layers', input: 'volume-x' }, a.cmd === 'stream' ? 'Le téléphone demande un deuxième appui.' : undefined);
    if (a.cmd === 'scene' || a.cmd === 'input') { const names = [...new Set([...(a.name ? [a.name] : []), ...((a.cmd === 'scene' ? obs?.scenes : obs?.inputs) ?? [])])]; out.push(field(a.cmd === 'scene' ? 'Scène' : 'Source', select([['', 'Choisir'], ...names.map((n) => [n, n])], a.name, (v) => { a.name = v; if (b && v && b.action === a && ['Scène', 'Couper une source', 'Enregistrer', ''].includes(b.label)) b.label = v.slice(0, 40); touch(); redraw(); }), obs?.linked ? undefined : 'Ouvre OBS pour voir la liste.')); }
    if (obs && !obs.configured) out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'plain', textContent: 'Relier OBS', onclick: openObs })));
  }
  if (a.type === 'volume' || a.type === 'appvolume') {
    choice('Commande', 'cmd', [['up', 'Plus fort'], ['down', 'Moins fort'], ['mute', 'Couper ou remettre le son']], { up: 'volume-2', down: 'volume-1', mute: 'volume-x' });
    if (a.cmd !== 'mute') out.push(field('Cran (%)', textInput(a.step, (v) => { a.step = Number(v); touch(); }, { type: 'number', min: 1, max: 50 })));
  }
  if (a.type === 'appvolume' && a.process.toLowerCase() === 'spotify' && cfg.settings.ext.spotify) out.push(h('div', { className: 'field' }, h('p', { textContent: spot?.linked ? 'Change le volume dans Spotify lui-même.' : 'Pour bouger la barre de volume de Spotify, relie ton compte. Sinon, seul le mélangeur de Windows change.' }), spot && !spot.linked ? h('button', { type: 'button', className: 'plain', textContent: 'Relier Spotify', onclick: openSpot }) : null));
  if (a.type === 'url') out.push(field('Lien', textInput(a.url, (v) => { a.url = v; touch(); }, { type: 'url', placeholder: 'https://' })));
  if (a.type === 'text') { const t = h('textarea', { value: a.text, rows: 4, maxLength: 2000, oninput: () => { a.text = t.value; touch(); } }); out.push(field('Texte à écrire', t, "S'écrit là où se trouve le curseur sur le PC."), h('div', { className: 'field row' }, check('Appuyer sur Entrée à la fin', a.enter, (v) => { a.enter = v; touch(); }))); }
  if (a.type === 'webhook') { const t = h('textarea', { value: a.message, rows: 4, maxLength: 1900, oninput: () => { a.message = t.value; touch(); } }); out.push(field('Lien du webhook', textInput(a.url, (v) => { a.url = v; touch(); }, { type: 'url', placeholder: 'https://discord.com/api/webhooks/…' }), 'Dans Discord : paramètres du salon, Intégrations, Webhooks.'), field('Message', t)); }
  if (a.type === 'power') choice('Commande', 'cmd', [['sleep', 'Mettre en veille'], ['screenoff', "Éteindre l'écran"], ['restart', 'Redémarrer'], ['shutdown', 'Éteindre']], { sleep: 'moon', screenoff: 'monitor-off', restart: 'refresh-cw', shutdown: 'power' }, 'Éteindre et redémarrer demandent un deuxième appui.');
  if (a.type === 'timer') out.push(field('Durée (minutes)', textInput(a.minutes, (v) => { a.minutes = Number(v); touch(); }, { type: 'number', min: 0.5, max: 600, step: 0.5 }), 'Un appui lance, un autre arrête. Le PC et le téléphone préviennent à la fin.'));
  if (a.type === 'widget' && !barOf({ action: a })) choice('Afficher', 'show', [['clock', "L'heure"], ['cpu', 'Le processeur'], ['ram', 'La mémoire'], ['gpu', 'La carte graphique'], ['gputemp', 'La température de la carte graphique'], ['vram', 'La mémoire vidéo']], { clock: 'clock', cpu: 'cpu', ram: 'memory-stick', gpu: 'gpu', gputemp: 'thermometer', vram: 'memory-stick' }, a.show.startsWith('gpu') || a.show === 'vram' ? 'Pour les cartes NVIDIA.' : undefined);
  if (a.type === 'sound') {
    const f = h('input', { type: 'file', accept: '.mp3,.wav,audio/mpeg,audio/wav', hidden: true, onchange: async () => { const x = f.files[0]; if (!x) return; try { a.file = (await api('POST', 'sound', x)).file; a.name = x.name.slice(0, 80); touch(); redraw(); } catch (e) { toast(e.message); } } });
    out.push(h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Son' }), h('button', { type: 'button', className: 'plain', textContent: a.name || 'Choisir un MP3 ou un WAV', onclick: () => f.click() }), f, h('p', { textContent: 'Il sort des haut-parleurs du PC.' })),
      field('Volume (%)', textInput(a.volume, (v) => { a.volume = Number(v); touch(); }, { type: 'number', min: 0, max: 100 })));
  }
  if (a.type === 'dir') {
    const auto = (path, name) => { a.path = path; if (b && b.action === a && [trName('Dossier du PC'), ...PLACES.map(([, n]) => tr(n))].includes(b.label)) { b.label = name; } touch(); redraw(); };
    out.push(field('Dossier à ouvrir', select([['', 'Choisir'], ...PLACES, ...(a.path && !PLACES.some(([p]) => p === a.path) ? [[a.path, a.path]] : [])], a.path, (v) => auto(v, tr(PLACES.find(([p]) => p === v)?.[1] ?? 'Dossier du PC')))));
    out.push(h('p', {}, h('button', { type: 'button', className: 'plain', textContent: 'Un autre dossier…', onclick: async () => { try { const { path } = await api('POST', 'dossier', {}); if (path) auto(path, (path.split(/[\\/]/).filter(Boolean).pop() ?? path).slice(0, 40)); } catch (e) { toast(e.message); } } })));
  }
  if (a.type === 'app') {
    out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'main', textContent: 'Choisir une appli installée', onclick: () => pickApp(a, b, touch, redraw) })));
    choice('Quand on appuie', 'mode', [['open', "Ouvrir l'appli"], ['close', "Fermer l'appli"], ['toggle', 'Ouvrir, ou fermer si elle tourne déjà']]);
    if (a.mode !== 'close') out.push(field('Appli, fichier ou dossier à ouvrir', textInput(a.path, (v) => { a.path = v; touch(); }, { placeholder: 'C:\\...\\jeu.exe' })), field('Options de lancement', textInput(a.args, (v) => { a.args = v; touch(); }), 'Facultatif.'));
  }
  if (a.type === 'app' || a.type === 'appvolume') out.push(processField('process', a, touch, a.type === 'app' ? "Sert à savoir si l'appli tourne et à la fermer." : 'Les applis ouvertes sont proposées.'));
  if (a.type === 'app' && a.mode !== 'open') out.push(h('div', { className: 'field' }, h('div', { className: 'row' }, check('Forcer la fermeture', a.force, (v) => { a.force = v; touch(); })), h('p', { textContent: "Utile pour Discord et Spotify, qui restent sinon en arrière-plan. Le téléphone demande un deuxième appui." })));
  if (a.type === 'folder') out.push(h('div', { className: 'field' }, h('button', { type: 'button', className: 'main', textContent: 'Ouvrir le dossier', onclick: () => go([...trail, b.id]) })), processField('auto', a, touch, 'Exemple : un jeu. Le téléphone affiche ce dossier dès que tu passes dessus.'));
  if (a.type === 'multi') {
    a.steps.forEach((s, i) => {
      const sw = (d) => { a.steps.splice(i, 1); a.steps.splice(i + d, 0, s); touch(); redraw(); };
      out.push(h('div', { className: 'step' }, h('div', { className: 'row' }, h('b', { textContent: `${i + 1}. ${kindOf(s.action)}` }),
        h('button', { type: 'button', className: 'mini-b', textContent: 'Monter', disabled: !i, onclick: () => sw(-1) }), h('button', { type: 'button', className: 'mini-b', textContent: 'Descendre', disabled: i === a.steps.length - 1, onclick: () => sw(1) }), h('button', { type: 'button', className: 'mini-b danger', textContent: 'Retirer', onclick: () => { a.steps.splice(i, 1); touch(); redraw(); } })),
      field('Attendre avant (secondes)', textInput(s.wait, (v) => { s.wait = Number(v); touch(); }, { type: 'number', min: 0, max: 60, step: 0.5 })), ...actionFields(s.action, touch, redraw)));
    });
    out.push(field('Ajouter une étape', select([['', 'Choisir'], ...kinds().filter((k) => !NOT_INSIDE.includes(k[3]().type)).map((k) => [k[0], k[0]])], '', (v) => { if (!v) return; a.steps.push({ wait: 0, action: kinds().find((k) => k[0] === v)[3]() }); touch(); redraw(); }), a.steps.length ? '' : "Les étapes se lancent l'une après l'autre."));
  }
  const say = { mic: 'Coupe tous les micros du PC, pour toutes les applis.', output: 'Passe à la sortie suivante : casque, enceintes, écran…', lock: 'Affiche l\'écran de verrouillage.' }[a.type];
  if (say) out.push(h('p', { className: 'hint', textContent: say }));
  return out;
}

function duplicate(b) { const c = structuredClone(b); const fresh = (y) => { y.id = uid(); y.children?.forEach(fresh); }; fresh(c); c.pos = {}; const l = here(); l.splice(l.indexOf(b) + 1, 0, c); sel = c.id; change(); drawPanel(); }
function remove(b) { const l = here(), i = l.indexOf(b), where = [...trail]; l.splice(i, 1); sel = null; change(); drawPanel(); toast(b.children?.length ? 'Dossier et contenu supprimés' : 'Bouton supprimé', () => { try { listAt(where).splice(i, 0, b); } catch { cfg.buttons.push(b); } change(); }); }

/* ---------- Clic droit ---------- */
function openMenu(e, b) {
  const m = $('menu'), item = (text, on, cls = '') => h('button', { type: 'button', textContent: text, className: cls, onclick: () => { m.hidden = true; on(); } });
  m.replaceChildren(segments(sizesOf(b), b.size ?? 'normal', (v) => { resize(cells(), b.id, v); m.hidden = true; change(); drawPanel(); }), ...(b.children ? [item('Ouvrir le dossier', () => go([...trail, b.id]))] : []), item('Dupliquer', () => duplicate(b)), item('Supprimer', () => remove(b), 'danger'));
  m.hidden = false; m.style.left = `${Math.min(e.clientX, innerWidth - m.offsetWidth - 10)}px`; m.style.top = `${Math.min(e.clientY, innerHeight - m.offsetHeight - 10)}px`; 
}
addEventListener('pointerdown', (e) => { if (!$('menu').contains(e.target)) $('menu').hidden = true; });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') $('menu').hidden = true;
  if (document.querySelector('dialog[open]') || !cfg || !$('board').contains(document.activeElement)) return;
  const go4 = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  const b = chosen(); if (b && go4) { e.preventDefault(); nudge(b, ...go4); $('board').querySelector('.sel')?.focus(); return; }
  if (b && e.key === 'Delete') { e.preventDefault(); remove(b); }
  if (b && e.key.toLowerCase() === 'd' && e.ctrlKey) { e.preventDefault(); duplicate(b); }
});

/* ---------- Apparence partagée avec le téléphone ---------- */
// La taille des boutons se règle pour l'appareil affiché, le reste vaut partout
const deckLook = () => ({ ...cfg.look, size: device().size ?? cfg.look.size });
async function setSize(v) { const d = device(); if (!d.name || d === MODEL) return setLook({ size: v }); d.size = v; drawBoard(); if (!sel && !adding) drawPanel(); try { await api('PUT', 'look', { size: v, device: d.id }); status('Enregistré'); } catch (e) { status(e.message, true); } }
async function setLook(change) { cfg.look = { ...cfg.look, ...change }; drawBoard(); if (!sel && !adding) drawPanel(); try { await api('PUT', 'look', change); status('Enregistré'); } catch (e) { status(e.message, true); } }
function lookPanel() {
  return h('section', { className: 'card' }, h('h3', { textContent: 'Apparence du deck' }), h('p', { className: 'hint', textContent: screens.length > 1 ? 'La même partout, sauf la taille des boutons, que tu règles pour chaque appareil.' : 'La même sur le PC, le téléphone et la tablette.' }),
    ...fondFields(),
    ...LOOKS.map(([key, title, options]) => ['music', 'volume'].includes(key) ? h('div', { className: 'field' }, h('span', { className: 'name', textContent: title }), segments([['top', 'Haut'], ['bottom', 'Bas'], ['grid', 'Boutons'], ['off', 'Cachée']], barPlace(key), (v) => setBar(key, v)), ...(barPlace(key) === 'grid' ? [h('p', { textContent: 'Elle est parmi tes boutons : glisse-la où tu veux, et change sa taille avec un clic droit.' })] : [])) : h('div', { className: 'field' }, h('span', { className: 'name', textContent: title }, ...(key === 'size' && screens.length > 1 ? [h('small', { textContent: titleOf(device()) })] : [])), segments(options, deckLook()[key], (v) => (key === 'size' ? setSize(v) : setLook({ [key]: v }))))),
    h('div', { className: 'field' }, check('Afficher les noms', cfg.look.names, (v) => setLook({ names: v })), check('Lueur de la pochette en fond, sur le téléphone', cfg.look.glow, (v) => setLook({ glow: v }))));
}
/* ---------- Fond et transparence ---------- */
const SWATCHES = [['#0b1d3a'], ['#2a0f3d'], ['#3a0f18'], ['#0f3323'], ['#1c1c1e'], ['#1b2a6b', '#6a1b9a'], ['#ff5f6d', '#5b2a86'], ['#0f2027', '#2c7a7b'], ['#42275a', '#734b6d'], ['#f7971e', '#8e2de2']];
// Une grande photo est réduite avant l'envoi : elle s'affiche plus vite sur la tablette
async function shrink(file) {
  const p = await createImageBitmap(file).catch(() => null); if (!p) throw new Error('Image non reconnue : utilise un PNG, JPG, WebP ou GIF');
  const r = Math.min(1, 2400 / Math.max(p.width, p.height)), c = document.createElement('canvas'); c.width = Math.round(p.width * r); c.height = Math.round(p.height * r); const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); g.drawImage(p, 0, 0, c.width, c.height);
  for (const q of [.86, .7, .5]) { const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q)); if (b.size < 2.8e6) return b; } throw new Error('Fichier trop lourd');
}
function fondFields() {
  const bg = cfg.look.bg ?? { kind: 'none', a: '#0b1d3a', b: '#6a1b9a', image: '', veil: 30, blur: 0 }, setBg = (x) => setLook({ bg: { ...cfg.look.bg, ...x } });
  const range = (title, value, max, make) => { const i = h('input', { type: 'range', min: 0, max, value, oninput: () => { cfg.look = { ...cfg.look, ...make(+i.value) }; drawFond(); }, onchange: () => setLook(make(+i.value)) }); i.setAttribute('aria-label', title); return h('div', { className: 'field' }, h('span', { className: 'name', textContent: title }), i); };
  const pick = (key, title) => { const i = h('input', { type: 'color', value: bg[key], oninput: () => { cfg.look = { ...cfg.look, bg: { ...cfg.look.bg, [key]: i.value } }; drawFond(); }, onchange: () => setBg({ [key]: i.value }) }); i.setAttribute('aria-label', title); return i; };
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: async () => { if (!file.files[0]) return; try { status('Enregistrement…'); setBg({ kind: 'image', image: (await api('POST', 'icon', await shrink(file.files[0]))).name }); } catch (e) { status(''); toast(e.message); } } });
  const two = bg.kind === 'two', out = [h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Fond' }), segments([['none', 'Noir'], ['color', 'Couleur'], ['two', 'Dégradé'], ['image', 'Image']], bg.kind, (v) => { if (v === 'image' && !bg.image) file.click(); else setBg({ kind: v }); }), file)];
  if (two || bg.kind === 'color') out.push(h('div', { className: 'field swatches' }, pick('a', 'Couleur du fond'), two ? pick('b', 'Deuxième couleur') : null, ...SWATCHES.filter((s) => (s.length === 2) === two).map(([a, b]) => { const x = h('button', { type: 'button', onclick: () => setBg({ a, ...(b && { b }) }) }); x.style.background = b ? `linear-gradient(145deg, ${a}, ${b})` : a; x.setAttribute('aria-label', b ? `${a}, ${b}` : a); return x; })));
  if (bg.kind === 'image') out.push(h('p', { className: 'row' }, h('button', { type: 'button', className: 'plain', textContent: "Changer d'image", onclick: () => file.click() })), range("Assombrir l'image", bg.veil, 90, (veil) => ({ bg: { ...cfg.look.bg, veil } })), range("Flou de l'image", bg.blur, 40, (blur) => ({ bg: { ...cfg.look.bg, blur } })));
  out.push(range('Transparence des boutons', 100 - (cfg.look.alpha ?? 100), 100, (v) => ({ alpha: 100 - v }))); return out;
}
function drawFond() { const f = $('frame'); let n = f.querySelector(':scope > .fond'); if (!n) { n = h('div', { className: 'fond' }); n.setAttribute('aria-hidden', 'true'); } if (f.firstElementChild !== n) f.prepend(n); fond(n, cfg.look, f); }

/* ---------- En direct : état des boutons, et changements faits sur le téléphone ---------- */
let live = null, lit = {}, art = '';
let pc = null, pcAt = 0;
function level(v, x) { const p = Math.round(x.volume * 100), t = v.querySelector('.slider'); if (!t.firstChild) t.append(h('i'), h('span')); t.firstChild.style.width = `${p}%`; t.lastChild.textContent = p; t.classList.toggle('off', x.muted); }
function paintZones() {
  const m = $('frame').querySelector('[data-zone=music] .now'), v = $('frame').querySelector('[data-zone=volume]');
  if (m) { fillNow(m, pc?.media ?? null); progress(m, pc?.media, pcAt); }
  $('board').querySelectorAll('.key.bar').forEach((n) => { if (n.dataset.bar === 'music') { fillNow(n.firstChild, pc?.media ?? null); progress(n.firstChild, pc?.media, pcAt); } else if (pc?.volume >= 0) level(n, pc); });
  if (v && pc?.volume >= 0) level(v, pc);
}
setInterval(() => { if (!document.hidden && cfg) paintZones(); }, 1000);
function paintLights() { paintZones(); $('board').querySelectorAll('.key').forEach((k) => setLight(k, lit[k.dataset.id], art)); }
function listen() {
  if (live || document.hidden) return;
  const s = live = new WebSocket(`ws://${location.host}/ws`);
  s.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') { pc = m; pcAt = Date.now(); lit = m.lights; art = m.media?.art ?? ''; if (!dragId) paintLights(); }
    if (m.t === 'sync') reload();
    if (m.t === 'screens') gotScreens(m);
  };
  s.onclose = () => { if (live === s) { live = null; setTimeout(listen, 2000); } };
}
async function reload() {
  if (saveTimer) return; // une modification d'ici part à l'instant : elle passe d'abord
  try { await saving; const d = await api('GET', 'config'); if (saveTimer || dragId) return; cfg.buttons = d.buttons; cfg.look = d.look; cfg.settings = d.settings; try { listAt(trail); } catch { trail = []; } drawBoard(); if (!$('panel').contains(document.activeElement) || !/INPUT|TEXTAREA/.test(document.activeElement.tagName) || !chosen()) drawPanel(); else rebind(); } catch { /* au prochain changement */ }
}
// On écrit dans un champ : garder le curseur, mais repartir du bouton à jour
function rebind() { const id = document.activeElement.closest('.field') && [...$('panel').querySelectorAll('input, textarea')].indexOf(document.activeElement), pos = document.activeElement.selectionStart; drawPanel(); const n = $('panel').querySelectorAll('input, textarea')[id]; n?.focus(); try { n?.setSelectionRange(pos, pos); } catch { /* champ sans curseur */ } }
document.addEventListener('visibilitychange', () => { if (document.hidden) { const s = live; live = null; s?.close(); } else { listen(); if (cfg) reload(); } });
setInterval(() => tick($('board')), 1000);

// Choix du bouton : par famille, avec le vrai logo quand il y en a un
const FAMILIES = [
  ['Musique et son', [['media', 'Musique'], ['video', 'YouTube'], ['volume', 'Volume du PC'], ['appvolume', "Volume d'une appli"], ['sound', 'Jouer un son'], ['output', 'Sortie son'], ['mic', 'Micro du PC']]],
  ['Discord, live et jeu', [['discord', 'Discord'], ['webhook', 'Message Discord'], ['twitch', 'Twitch'], ['kick', 'Kick'], ['obs', 'OBS'], ['medal', 'Medal']]],
  ['Applis et raccourcis', [['app', 'Ouvrir une appli'], ['dir', 'Ouvrir un dossier'], ['url', 'Ouvrir un site'], ['hotkey', 'Raccourci clavier'], ['text', 'Écrire un texte'], ['multi', "Suite d'actions"]]],
  ['Organiser le deck', [['folder', 'Dossier'], ['turn', 'Changer de page'], ['preset', 'Changer de preset'], ['panel', "Écran d'une extension"]]],
  ['PC et infos', [['widget', 'Heure et état du PC'], ['timer', 'Minuteur'], ['lock', 'Verrouiller'], ['power', 'Veille et arrêt']]],
];
// Icône prise dans l'appli installée, sinon le logo officiel fourni
const GIVEN = { 'OBS Studio': '/obs.png', Twitch: '/twitch.png', Discord: '/discord.png', Spotify: '/spotify.png', YouTube: '/youtube.png', Kick: '/kick.png' }, appPic = (name) => (name ? (cfg.logos[name.toLowerCase()] ? `/icones/${cfg.logos[name.toLowerCase()]}` : GIVEN[name] ?? '') : '');
function choicePanel() {
  const box = h('div', { className: 'families' }), find = h('input', { type: 'search', placeholder: 'Chercher', oninput: () => fill() }); find.setAttribute('aria-label', 'Chercher un type de bouton');
  const own = (k) => appPic(APPS[extOf(k[3]())]);
  const fill = () => {
    const q = plain(find.value.trim()), all = kinds(), rows = FAMILIES.map(([title, list]) => [title, list.flatMap(([type, name]) => { const k = all.find((x) => x[3]().type === type); return k && plain(tr(name) + ' ' + tr(k[0]) + ' ' + tr(title)).includes(q) ? [[k, name, type]] : []; })]).filter(([, l]) => l.length);
    box.replaceChildren(...(rows.length ? rows.flatMap(([title, l]) => [h('h3', { textContent: title }), h('div', { className: 'tiles' }, ...l.map(([k, name, type]) => { const pic = type === 'panel' ? '' : own(k); return h('button', { type: 'button', className: `tile c-${k[2]}`, title: k[0], onclick: () => add(k) }, h('span', { className: 'chipi' }, pic ? h('img', { src: pic, alt: '' }) : iconNode({ kind: 'set', name: k[1] })), h('b', { textContent: name })); }))]) : [h('p', { className: 'hint', textContent: 'Aucun bouton avec ce mot.' })]));
  }; fill();
  return [h('button', { type: 'button', className: 'library', onclick: openIdeas }, iconNode({ kind: 'set', name: 'layout-grid' }), h('span', {}, h('b', { textContent: 'Bibliothèque' }), h('small', { textContent: 'Des boutons prêts à poser' })), iconNode({ kind: 'set', name: 'arrow-right' })), find, box];
}
function drawPanel() {
  const p = $('panel'); const b = chosen();
  if (adding) return p.replaceChildren(h('h2', { textContent: 'Que doit faire ce bouton ?' }), ...choicePanel());
  if (!b) return p.replaceChildren(lookPanel(), h('p', { className: 'hint', textContent: 'Glisse un bouton où tu veux, même en laissant du vide. Dépose-le sur un dossier pour le ranger dedans. Musique et Volume se glissent aussi, en haut ou en bas. Clic droit pour aller plus vite.' }));
  const a = b.action, touch = () => change(), top = p.scrollTop;
  const redraw = () => { drawPanel(); };
  const section = (title, ...kids) => h('section', { className: 'card' }, h('h3', { textContent: title }), ...kids);
  const parts = [h('div', { className: 'who' }, iconNode(dressed(b).icon), h('div', {}, h('h2', { textContent: b.label || 'Sans nom' }), h('p', { textContent: kindOf(a) }))), barOf(b) ? '' : field('Nom', textInput(b.label, (v) => { b.label = v; p.querySelector('.who h2').textContent = v || 'Sans nom'; touch(); }, { maxLength: 40 }))];
  const act = actionFields(a, touch, redraw, (n) => { if (b.icon.kind === 'set') b.icon = { kind: 'set', name: n }; }, b);
  const doing = act.length ? section('Action', ...act) : section('Action', h('p', { className: 'hint', textContent: 'Rien à régler.' })); if (!barOf(b)) parts.push(doing);
  if (LONGABLE.includes(a.type)) {
    const longKinds = [...KINDS, ANY].filter((k) => (kinds().includes(k) || (b.long && kindOf(b.long) === k[0])) && !NOT_INSIDE.includes(k[3]().type));
    doing.append(h('details', { open: !!b.long }, h('summary', { textContent: 'Appui long' }), field('Si on reste appuyé', select([['', 'Rien de plus'], ...longKinds.map((k) => [k[0], k[0]])], b.long ? kindOf(b.long) : '', (v) => { if (v) b.long = longKinds.find((k) => k[0] === v)[3](); else delete b.long; touch(); redraw(); })), ...(b.long ? actionFields(b.long, touch, redraw) : [])));
  }
  const looks = section('Apparence', h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Taille' }), segments(sizesOf(b), b.size ?? 'normal', (v) => { resize(cells(), b.id, v); touch(); drawPanel(); }), h('p', { textContent: { small: 'Un quart de bouton, sans le nom.', wide: "Deux boutons de large, avec l'état à côté.", big: 'Quatre boutons.' }[b.size] ?? (barOf(b) ? 'Les longues prennent toute la ligne.' : 'La taille habituelle.') })));
  parts.push(looks);
  looks.append(h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Déplacer' }), h('div', { className: 'row moves' }, ...[['arrow-left', 'Gauche', -1, 0], ['arrow-up', 'Haut', 0, -1], ['arrow-down', 'Bas', 0, 1], ['arrow-right', 'Droite', 1, 0]].map(([n, t, x, y]) => { const m = h('button', { type: 'button', className: 'plain', title: t, onclick: () => nudge(b, x, y) }, iconNode({ kind: 'set', name: n })); m.setAttribute('aria-label', t); return m; })), h('p', { textContent: 'Ou glisse le bouton où tu veux. Tu peux laisser des cases vides.' })));
  if (!barOf(b)) looks.append(h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Couleur' }), h('div', { className: 'row colors' }, ...cfg.colors.map((c) => { const x = h('button', { type: 'button', className: `c-${c}`, title: c, onclick: () => { b.color = c; touch(); drawPanel(); } }); x.setAttribute('aria-label', c); x.setAttribute('aria-pressed', b.color === c); return x; }))));
  if (a.type !== 'folder' && a.type !== 'widget') {
    const names = [...new Set(['Discord', 'Spotify', ...(b.logo && b.logo !== '-' ? [b.logo] : []), ...(apps ?? []).map((x) => x.name)])];
    looks.append(field("Logo d'une appli", select([['', appOf({ ...b, logo: '' }) ? `Automatique (${appOf({ ...b, logo: '' })})` : 'Automatique'], ['-', 'Aucun'], ...names.map((n) => [n, n])], b.logo ?? '', (v) => { b.logo = v; touch(); }), "Repris de l'appli installée sur ce PC."));
    if (!apps) loadApps().then(() => { if (chosen() === b && !p.contains(document.activeElement)) drawPanel(); }).catch(() => {});
  }
  if (a.type !== 'widget') {
    const auto = a.type === 'folder' && b.face !== 'icon';
    looks.append(h('div', { className: 'field' }, h('span', { className: 'name', textContent: 'Icône' }),
      ...(a.type === 'folder' ? [segments([[true, 'Ses boutons'], [false, 'Une icône']], auto, (v) => { if (v) { delete b.face; touch(); drawPanel(); } else { b.face = 'icon'; if (b.icon.kind === 'set' && !b.logo) b.icon = { kind: 'set', name: b.icon.name }; touch(); drawPanel(); openPicker(b); } })] : []),
      ...(auto ? [h('p', { textContent: 'Le dossier montre ses 4 premiers boutons.' })] : [h('button', { type: 'button', className: `pickone c-${b.color}`, onclick: () => openPicker(b) }, iconNode(dressed(b).icon), h('span', { textContent: "Changer d'icône" }))])));
  }
  parts.push(h('div', { className: 'row actions' },
    ['folder', 'timer', 'widget', 'panel', 'turn'].includes(a.type) ? null : h('button', { type: 'button', className: 'plain', textContent: 'Tester', onclick: async () => { try { toast((await api('POST', 'test', { action: a })).text ?? 'Action envoyée'); } catch (e) { toast(e.message); } } }),
    h('button', { type: 'button', className: 'plain', textContent: 'Dupliquer', onclick: () => duplicate(b) }),
    h('button', { type: 'button', className: 'plain danger', textContent: 'Supprimer', onclick: () => remove(b) })));
  p.replaceChildren(...parts); if (p.dataset.b === b.id) p.scrollTop = top; else p.scrollTop = 0; p.dataset.b = b.id;
}

/* ---------- Choisir une icône : collection, émojis, applis ou image à soi ---------- */
let picking = null, pickTab = 'icons', collection = null, emojis = null, pickMore = 0;
const PICK_TABS = [['icons', 'Icônes'], ['emoji', 'Émojis'], ['apps', 'Applis'], ['mine', 'Mon image']];
function openPicker(b) { picking = b.id; $('pickSearch').value = ''; drawPicker(); $('picker').showModal(); if (pickTab !== 'mine') $('pickSearch').focus(); }
const picked = () => { let f = null; const seek = (l) => l.forEach((x) => { if (x.id === picking) f = x; if (x.children) seek(x.children); }); seek(cfg.buttons); return f; };
function choose(icon, logo = '') { const b = picked(); if (!b) return $('picker').close(); b.icon = icon; if (b.action.type === 'app' || b.action.type === 'folder') b.logo = logo; if (b.children) b.face = 'icon'; $('picker').close(); change(); drawPanel(); if (logo) loadLogos(); }
async function drawPicker() {
  const list = $('pickList'), tab = pickTab, q = plain($('pickSearch').value.trim()), words = q.split(/\s+/).filter(Boolean), hit = (text) => words.every((w) => text.split(/[\s'’-]+/).some((x) => x.startsWith(w)));
  $('pickTabs').replaceChildren(segments(PICK_TABS, tab, (v) => { pickTab = v; list.scrollTop = 0; drawPicker(); })); $('pickSearch').hidden = tab === 'mine'; clearTimeout(pickMore);
  const cell = (icon, title, run, cls = '') => { const x = h('button', { type: 'button', title, className: cls, onclick: run }, iconNode(icon)); x.setAttribute('aria-label', title); return x; }, none = () => list.replaceChildren(h('p', { className: 'hint', textContent: 'Rien avec ce mot. Essaie un autre, ou mets ta propre image.' }));
  // Beaucoup de cases : on pose le début tout de suite, puis la suite par paquets
  const fill = (all) => { if (!all.length) return none(); const box = h('div', { className: 'picks-all' }); list.replaceChildren(box); let i = 0; const more = () => { if (pickTab !== tab || !box.isConnected) return; box.append(...all.slice(i, i += 160).map((f) => f())); if (i < all.length) pickMore = setTimeout(more, 30); }; more(); };
  try {
    if (tab === 'icons') {
      if (!collection) { list.replaceChildren(h('p', { className: 'hint', textContent: 'Chargement…' })); collection = await fetch('/collection.json').then((x) => x.json()); if (pickTab !== tab) return; return drawPicker(); }
      const first = Object.keys(ICONS).filter((n) => !q || hit(plain(n.replace(/-/g, ' ')))).map((n) => () => cell({ kind: 'set', name: n }, n.replace(/-/g, ' '), () => choose({ kind: 'set', name: n })));
      const t = document.createElement('template'), draw = (n) => { t.innerHTML = `<svg viewBox="0 0 256 256" fill="currentColor" stroke="currentColor" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${collection[n][1]}</svg>`; const title = n.slice(3).replace(/-/g, ' '), x = h('button', { type: 'button', title, onclick: () => choose({ kind: 'set', name: n }) }, t.content.firstChild); x.setAttribute('aria-label', title); return x; };
      return fill([...(q ? [] : first), ...Object.keys(collection).filter((n) => !q || hit(collection[n][0])).map((n) => () => draw(n))]);
    }
    if (tab === 'emoji') {
      if (!emojis) { emojis = await fetch(`/emojis-${EN ? 'en' : 'fr'}.json`).then((x) => x.json()); if (pickTab !== tab) return; return drawPicker(); }
      return fill(emojis.filter((e) => !q || hit(e[2])).map(([e, name]) => () => cell({ kind: 'emoji', name: e }, name, () => choose({ kind: 'emoji', name: e }))));
    }
    if (tab === 'apps') {
      if (!apps) { list.replaceChildren(h('p', { className: 'hint', textContent: 'Recherche des applis…' })); await loadApps(); if (pickTab !== tab) return; return drawPicker(); }
      const l = apps.filter((x) => !q || hit(plain(x.name))); if (!l.length) return none();
      return list.replaceChildren(h('div', { className: 'picks-apps' }, ...l.map((x) => h('button', { type: 'button', textContent: x.name, onclick: async (e) => { e.target.disabled = true; try { choose({ kind: 'file', name: (await api('POST', 'appicon', { path: x.path })).name }); } catch (err) { e.target.disabled = false; toast(err.message); } } }))));
    }
    list.replaceChildren(h('div', { className: 'pickmine' }, h('p', { textContent: 'Une photo, un logo ou un GIF : PNG, JPG, WebP ou GIF, 3 Mo maximum. Tu peux aussi coller une image avec Ctrl+V, ou la glisser ici.' }), h('button', { type: 'button', className: 'main', textContent: 'Choisir une image', onclick: () => $('pickFile').click() })));
  } catch (e) { list.replaceChildren(h('p', { className: 'hint', textContent: e.message })); }
}
async function pickImage(f) { if (!f) return; try { choose({ kind: 'file', name: (await api('POST', 'icon', f)).name }); } catch (e) { toast(e.message); } }
$('pickSearch').oninput = drawPicker; $('closePick').onclick = () => $('picker').close(); $('pickFile').onchange = () => { pickImage($('pickFile').files[0]); $('pickFile').value = ''; };
$('picker').onpaste = (e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); pickImage(f); } };
$('picker').ondragover = (e) => e.preventDefault(); $('picker').ondrop = (e) => { e.preventDefault(); pickImage([...e.dataTransfer.files].find((x) => x.type.startsWith('image/'))); };

/* ---------- Barres Musique et Volume : en haut, en bas, cachées, ou posées parmi les boutons ---------- */
const barKeys = (kind, l = cfg.buttons, out = []) => { for (const b of l) { if (barOf(b) === kind) out.push([l, b]); if (b.children) barKeys(kind, b.children, out); } return out; };
const barPlace = (kind) => (barKeys(kind).length ? 'grid' : cfg.look[kind]);
function setBar(kind, to, at = null) {
  const was = structuredClone(cfg.buttons), look = cfg.look[kind];
  if (to !== 'grid') { for (const [l, b] of barKeys(kind)) { const inside = !cfg.buttons.includes(b) && !cfg.buttons.some((x) => isPage(x) && x.children?.includes(b)); removeRow(withBack(keys(l), inside), b); l.splice(l.indexOf(b), 1); } if (sel && !chosen()) sel = null; }
  else if (!barKeys(kind).length) {
    const list = here(), b = { id: uid(), label: kind === 'music' ? 'Musique' : 'Volume', icon: { kind: 'set', name: kind === 'music' ? 'music' : 'volume-2' }, color: 'creme', logo: '', size: kind === 'music' ? 'full' : 'fullline', pos: {}, action: { type: 'widget', show: kind } }, rows = new Set([cols, ...list.flatMap((x) => Object.keys(x.pos ?? {}).map(Number))]);
    list.unshift(b); for (const n of rows) insertRow(cells(), n, b, n === cols && at ? at[1] : 0);
    sel = b.id; adding = false;
  }
  change(); setLook({ [kind]: to === 'grid' ? 'off' : to }); drawPanel();
  toast(to === 'off' ? 'Barre cachée' : 'Barre déplacée', () => { cfg.buttons = was; try { listAt(trail); } catch { trail = []; } sel = null; change(); setLook({ [kind]: look }); drawPanel(); });
}

/* ---------- Idées ---------- */
const openIdeas = () => { $('ideaSearch').value = ''; fillIdeas(); $('ideas').showModal(); };
// Barre : un vrai aperçu, avec ta musique et ton volume, son nom et l'endroit où elle se trouve
function barCard(x, bar) {
  const k = keycap({ bar, size: 'full' }), place = barPlace(bar); k.tabIndex = -1; k.setAttribute('aria-hidden', 'true'); k.inert = true;
  if (bar === 'music') { const m = pc?.media ?? { title: tr('Titre de la chanson'), artist: tr('Artiste'), playing: true, pos: 80, dur: 200 }; fillNow(k.firstChild, m); progress(k.firstChild, m, pc?.media ? pcAt : Date.now()); } else level(k, pc?.volume >= 0 ? pc : { volume: .6, muted: false });
  return h('button', { type: 'button', className: 'barcard', disabled: place === 'grid', onclick: () => addIdea(x) }, k, h('b', { textContent: x[0] }), h('small', { textContent: { grid: 'Déjà parmi tes boutons', top: 'En haut de l\'écran. Clique pour la mettre parmi tes boutons', bottom: 'En bas de l\'écran. Clique pour la mettre parmi tes boutons' }[place] ?? 'Cachée. Clique pour la mettre parmi tes boutons' }));
}
function fillIdeas() {
  const q = plain($('ideaSearch').value.trim()), rows = IDEAS.map(([title, list]) => [title, list.filter((x) => !isOff(x[3], cfg.settings.ext) && plain(`${x[0]} ${title}`).includes(q))]).filter(([, l]) => l.length).flatMap(([title, list]) => [h('h3', { textContent: title }), h('div', { className: 'ideas' }, ...list.map((x) => { const bar = barOf({ action: x[3] }); if (bar) return barCard(x, bar); const k = keycap(dressed({ label: x[0], icon: { kind: 'set', name: x[1] }, color: x[2], action: x[3], logo: x[4] ?? '' })); k.onclick = () => addIdea(x); k.title = x[0]; return k; }))]);
  $('ideaList').replaceChildren(...(rows.length ? rows : [h('p', { className: 'hint', textContent: 'Aucun bouton avec ce mot.' })]));
}
$('ideaSearch').oninput = fillIdeas;
$('closeIdeas').onclick = () => $('ideas').close(); $('openIdeas').onclick = openIdeas;

/* ---------- Discord ---------- */
let discord = null;
async function readDiscord() { try { discord = await api('GET', 'discord'); } catch { return; } drawDiscord(); again('discord'); }
function drawDiscord() { $('dOff').hidden = discord.configured; $('dOn').hidden = !discord.configured; $('dState').textContent = discord.linked ? 'Relié. Les boutons Discord montrent si ton micro ou ton casque est coupé.' : discord.error || "Discord n'est pas ouvert sur ce PC. La liaison se fera toute seule."; }
function openDiscord() { $('dError').textContent = ''; $('discord').showModal(); readDiscord(); }
$('closeDiscord').onclick = () => $('discord').close();
$('discord').onclose = () => drawPanel();
$('dForm').onsubmit = async (e) => {
  e.preventDefault(); const go = $('dForm').querySelector('.main'); go.disabled = true; $('dError').textContent = ''; $('dWait').hidden = false;
  try { await api('POST', 'discord', { id: $('dId').value, secret: $('dSecret').value }); $('dSecret').value = ''; await readDiscord(); } catch (x) { $('dError').textContent = x.message; }
  go.disabled = false; $('dWait').hidden = true;
};
$('dUnlink').onclick = async () => { await api('DELETE', 'discord'); readDiscord(); };

/* ---------- Extensions ---------- */
let presets = null, obs = null, spot = null, twitch = null, kickIt = null, sons = null;
const ABOUT = {
  spotify: ['music', 'Musique, paroles, likes et playlists'], twitch: ['tv', 'Chat, clips, titre et spectateurs'], sounds: ['audio-lines', 'Tes sons en un appui, même dans le vocal'], discord: ['message-circle', "Micro, salon vocal et partage d'écran"],
  youtube: ['tv', 'Pause, avance, volume et recherche'], kick: ['tv', 'Spectateurs, titre et messages'],
  obs: ['video', 'Live, enregistrement et scènes'], medal: ['clapperboard', 'Garder tes meilleurs moments de jeu'], cat: ['cat', 'Il court sur tes boutons, sur le téléphone et la tablette'],
};
async function readObs() { try { obs = await api('GET', 'obs'); } catch { return; } $('oForm').hidden = obs.configured; $('oOn').hidden = !obs.configured; $('oState').textContent = obs.linked ? 'Relié.' : obs.error || "OBS n'est pas ouvert. La liaison se fera toute seule."; again('obs'); }
// Installées : ce qui sert déjà. Marketplace : tout ce qu'on peut ajouter.
let extTab = 'mine';
const extRow = (pic, name, sub, ...end) => h('section', { className: 'ext' }, pic, h('div', {}, h('b', { textContent: name }), h('p', { textContent: sub })), h('span', { className: 'does' }, ...end));
const small = (text, onclick, main) => h('button', { type: 'button', className: main ? 'main' : 'plain', textContent: text, onclick });
const setGlyph = (name) => iconNode({ kind: 'set', name });
// Extensions qui se relient à un compte ou à une appli : ouvrir, fenêtre, où montrer le compte
const LINK = { spotify: [() => openSpot(), 'spot', 'sOn'], discord: [() => openDiscord(), 'discord', 'dOn'], twitch: [() => openTwitch(), 'twi', 'tOn'], kick: [() => openKick(), 'kick', 'kOn'], obs: [() => openObs(), 'obs', 'oOn'], sounds: [() => openSons(), 'sons'] };
const linkOf = (id) => { const x = { discord, obs, spotify: spot, twitch, kick: kickIt }[id]; return x && ['spotify', 'twitch', 'kick'].includes(id) ? { ...x, configured: x.linked } : x; };
const read = { spotify: () => readSpot(), discord: () => readDiscord(), twitch: () => readTwitch(), kick: () => readKick(), obs: () => readObs() };
const face = (id, a) => { const box = h('span', { className: 'face' }), first = a?.name?.trim()[0]?.toUpperCase(); if (!a) return h('img', { className: 'face', src: appPic(APPS[id]), alt: '' }); box.append(first ?? '?'); if (a.pic) { const p = h('img', { alt: '', referrerPolicy: 'no-referrer' }); p.onerror = () => p.remove(); p.src = a.pic; box.append(p); } return box; };
const whoText = (id, x) => { const n = EXTENSIONS[id]; return !x?.configured ? 'Pas encore relié' : x.linked ? !x.account ? 'Ouvert et relié' : [n, x.account.tag && `@${x.account.tag}`].filter(Boolean).join(', ') : x.error || `${n} n'est pas ouvert`; };
// Installer enchaîne tout de suite sur la connexion, sauf si c'était déjà relié
let linking = null;
async function installExt(id) {
  await setExt(id, true); if (!cfg.settings.ext[id]) return; const name = EXTENSIONS[id]; if (!LINK[id]) return toast(`${name} installé`);
  if (read[id]) { await read[id](); const x = linkOf(id); if (x?.configured) return toast(x.account ? `${name} installé, relié à ${x.account.name}` : `${name} installé`); }
  LINK[id][0]();
}
// Paramètres : les comptes reliés, avec leur photo
function drawAccounts() {
  const ids = ['discord', 'spotify', 'twitch', 'kick', 'obs'].filter((id) => cfg.settings.ext[id]); $('accTitle').hidden = $('accounts').hidden = !ids.length;
  $('accounts').replaceChildren(...ids.map((id) => { const x = linkOf(id), a = x?.configured ? x.account : null; return h('div', {}, face(id, a), h('span', {}, h('b', { textContent: a?.name ?? EXTENSIONS[id] }), h('small', { textContent: x ? whoText(id, x) : 'Vérification…' })), small(x?.configured ? 'Gérer' : 'Relier', LINK[id][0], !x?.configured)); }));
}
function official(id) {
  const [icon, text] = ABOUT[id], logo = appPic(APPS[id]), name = EXTENSIONS[id], pic = logo ? h('img', { src: logo, alt: '' }) : setGlyph(icon);
  if (extTab === 'market') return extRow(pic, name, text, cfg.settings.ext[id] ? h('span', { className: 'have', textContent: 'Installée' }) : small('Installer', () => installExt(id), true));
  const link = LINK[id]?.[0], it = id === 'sounds' ? { configured: true, linked: true } : linkOf(id), n = sons?.sounds.length ?? 0;
  const state = id === 'sounds' ? (n ? `${n} son${n > 1 ? 's' : ''}` : 'Aucun son pour le moment') : it?.linked ? `Relié${it.account ? ` à ${it.account.name}` : ''}` : it?.configured ? `Relié${it.account ? ` à ${it.account.name}` : ''}, ${name} n'est pas ouvert` : !LINK[id] ? text : id === 'spotify' ? 'Relie ton compte : volume, likes, playlists' : 'Pas encore relié';
  return extRow(pic, name, state, link && small(it?.configured ? 'Réglages' : 'Relier', link, !it?.configured), small('Désinstaller', () => dropExt(id)));
}
const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
function drawExt() {
  const q = plain($('extSearch').value.trim()), ids = Object.keys(EXTENSIONS).filter((id) => (extTab === 'market' || cfg.settings.ext[id]) && plain(`${EXTENSIONS[id]} ${tr(ABOUT[id][1])}`).includes(q));
  $('extTabs').replaceChildren(segments([['mine', 'Installées'], ['market', 'Marketplace']], extTab, (v) => { extTab = v; $('extSearch').value = ''; drawExt(); }));
  $('extList').replaceChildren(...(ids.length ? ids.map(official) : [h('p', { className: 'hint', textContent: q ? 'Aucun résultat.' : "Rien d'installé. Regarde dans Marketplace." })]));
}
$('extSearch').oninput = () => drawExt();

// Désinstaller demande confirmation dès que des boutons du deck s'en servent
function askDrop(name, used, text, all, keep) {
  if (!used.length) return all();
  $('dropTitle').textContent = `Désinstaller ${name} ?`; $('dropText').textContent = text; $('dropList').replaceChildren(...used.map((b) => h('li', {}, iconNode(dressed(b).icon), b.label || 'Sans nom')));
  $('dropAll').textContent = used.length > 1 ? 'Désinstaller et supprimer les boutons' : 'Désinstaller et supprimer le bouton'; $('dropAll').onclick = () => { $('drop').close(); all(); }; $('dropKeep').hidden = !keep; $('dropKeep').onclick = () => { $('drop').close(); keep(); };
  $('drop').showModal(); $('dropNo').focus();
}
function dropExt(id) {
  const name = EXTENSIONS[id], used = usedBy(cfg.buttons, id), before = cfg.buttons;
  const off = async (cut) => { await setExt(id, false); if (cfg.settings.ext[id]) return; if (cut) { cfg.buttons = deckWithout(before, id); go([]); save(); drawExt(); } toast(`${name} désinstallé`, async () => { if (cut) { cfg.buttons = before; go([]); save(); } await setExt(id, true); }); };
  askDrop(name, used, used.length > 1 ? `${used.length} boutons de ton deck s'en servent :` : "Un bouton de ton deck s'en sert :", () => off(used.length > 0), () => off(false));
}
$('dropNo').onclick = () => $('drop').close();
async function setExt(id, value) { try { cfg.settings = (await api('PUT', 'settings', { ext: { [id]: value } })).settings; } catch (e) { toast(e.message); } drawBoard(); drawPanel(); drawExt(); if (value) wakeExt(); }
function wakeExt() { if (cfg.settings.ext.spotify) readSpot(); if (cfg.settings.ext.twitch) readTwitch(); if (cfg.settings.ext.kick) readKick(); if (cfg.settings.ext.sounds) readSons(); if (cfg.settings.ext.obs) readObs(); if (cfg.settings.ext.discord) readDiscord(); }
/* ---------- Paroles collées à la main ---------- */
let songList = []; const songNow = () => songList[$('songPick').selectedIndex];
const showSong = () => { const s = songNow(); $('songText').value = s?.text ?? ''; $('songText').disabled = $('songSave').disabled = $('songFind').disabled = !s; $('songState').textContent = s ? '' : "Rien à remplir : lance une musique, ou ouvre les paroles d'un titre sur ta tablette."; };
$('openSongs').onclick = async () => { $('options').close(); $('songs').showModal(); try { songList = (await api('GET', 'paroles')).songs; } catch (e) { $('songState').textContent = e.message; return; } $('songPick').replaceChildren(...songList.map((s) => h('option', { textContent: `${s.title}, ${s.artist}${s.text ? ' (remplies)' : ''}` }))); showSong(); };
$('songPick').onchange = showSong; $('songShut').onclick = () => $('songs').close();
$('songSave').onclick = async () => { const s = songNow(), text = $('songText').value.trim(); try { await api('PUT', 'paroles', { title: s.title, artist: s.artist, text }); s.text = text; $('songPick').selectedOptions[0].textContent = `${s.title}, ${s.artist}${text ? ' (remplies)' : ''}`; $('songState').textContent = text ? 'Enregistré. Elles sont déjà sur ta tablette.' : 'Paroles effacées.'; } catch (e) { $('songState').textContent = e.message; } };
$('songFind').onclick = () => { const s = songNow(); window.open(`https://genius.com/search?q=${encodeURIComponent(`${s.artist} ${s.title}`)}`, '_blank', 'noopener'); };
const openExt = () => { $('options').close(); extTab = Object.values(cfg.settings.ext).some(Boolean) ? 'mine' : 'market'; $('extSearch').value = ''; drawExt(); $('ext').showModal(); wakeExt(); };
$('openExt').onclick = openExt; $('optExt').onclick = openExt; $('closeExt').onclick = () => $('ext').close();
function openObs() { $('oError').textContent = ''; $('obs').showModal(); readObs(); }
$('closeObs').onclick = () => $('obs').close(); $('obs').onclose = () => drawPanel();
$('oForm').onsubmit = async (e) => { e.preventDefault(); const go = $('oForm').querySelector('.main'); go.disabled = true; $('oError').textContent = ''; try { await api('POST', 'obs', { port: $('oPort').value, password: $('oPass').value }); $('oPass').value = ''; await readObs(); } catch (x) { $('oError').textContent = x.message; } go.disabled = false; };
$('oUnlink').onclick = async () => { await api('DELETE', 'obs'); readObs(); };
/* ---------- Presets ---------- */
async function readPresets() { try { presets = await api('GET', 'presets'); } catch { presets ??= { presets: [] }; } if ($('presets').open) drawPresets(); }
const settle_ = async () => { if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; await api('PUT', 'config', { buttons: cfg.buttons }); } await saving; };
async function presetDo(run, said) { try { await settle_(); await run(); if (said) toast(said); } catch (e) { toast(e.message); } await readPresets(); }
function drawPresets() {
  const l = [...presets.presets].sort((a, b) => (a.id === 'auto') - (b.id === 'auto') || a.name.localeCompare(b.name, 'fr'));
  $('presetList').replaceChildren(...(l.length ? l.map((p) => {
    const auto = p.id === 'auto', name = h('input', { value: p.name, maxLength: 40, readOnly: auto, onchange: () => presetDo(() => api('PUT', 'presets', { id: p.id, name: name.value })) }); name.setAttribute('aria-label', 'Nom du preset');
    return h('section', { className: 'ext' }, setGlyph(auto ? 'undo-2' : 'layers'), h('div', {}, name, h('p', { textContent: `${p.count} bouton${p.count > 1 ? 's' : ''}${presets.now === p.id ? ', chargé' : ''}` })), h('span', { className: 'does' }, small('Charger', () => presetDo(async () => { await api('POST', 'loadpreset', { id: p.id }); trail = []; sel = null; await reload(); }, `« ${p.name} » chargé`), true), auto ? null : small('Remplacer', () => presetDo(() => api('POST', 'presets', { id: p.id }), `« ${p.name} » contient maintenant ton deck actuel`)), small('Supprimer', () => presetDo(() => api('DELETE', `presets?id=${p.id}`), `« ${p.name} » supprimé`))));
  }) : [h('p', { className: 'hint', textContent: 'Range tes boutons comme tu veux, puis enregistre-les ici. Tu pourras changer de deck en un clic, ou depuis le téléphone avec un bouton « Changer de preset ».' })]));
}
$('openPresets').onclick = async () => { presets ??= { presets: [] }; $('presets').showModal(); drawPresets(); readPresets(); }; $('closePresets').onclick = () => $('presets').close(); $('presets').onclose = () => drawPanel();
$('presetForm').onsubmit = (e) => { e.preventDefault(); const n = $('presetName').value.trim(); if (!n) return; const same = presets.presets.find((p) => p.name.toLowerCase() === n.toLowerCase() && p.id !== 'auto'); if (same) return toast('Ce nom existe déjà : utilise Remplacer'); $('presetName').value = ''; presetDo(() => api('POST', 'presets', { name: n }), `« ${n} » enregistré`); };

/* ---------- Spotify ---------- */
function again(id) {
  if ($('ext').open) drawExt(); if ($('options').open) drawAccounts(); const l = LINK[id], x = linkOf(id); if (!l?.[2] || !x) return;
  const on = $(l[2]); on.querySelector('.who')?.remove(); if (x.configured && x.account) on.prepend(h('div', { className: 'who' }, face(id, x.account), h('span', {}, h('b', { textContent: x.account.name }), h('small', { textContent: whoText(id, x) }))));
  // Relié à l'instant : la fenêtre se ferme toute seule
  const d = $(l[1]); if (!d.open) { if (linking === id) linking = null; } else if (!x.configured) linking = id; else if (linking === id) { linking = null; d.close(); toast(`${EXTENSIONS[id]} relié${x.account ? ` à ${x.account.name}` : ''}`); }
  d.querySelector('p > .plain[id^=close]').textContent = x.configured ? 'Fermer' : 'Plus tard';
}
async function readSpot() { try { spot = await api('GET', 'spotify'); } catch { return; } $('sBack').textContent = spot.redirect; $('sForm').hidden = spot.linked; $('sOn').hidden = !spot.linked; $('sFollow').hidden = !!spot.follow; $('sState').textContent = `Relié${spot.name ? ` à ${spot.name}` : ''}. ${spot.error || 'Tu retrouves le cœur et tes playlists dans le lecteur du téléphone.'} Spotify demande de le refaire tous les 6 mois.`; if (spot.linked) $('sWait').hidden = true; else if (spot.error) $('sError').textContent = spot.error; again('spotify'); }
let spotTimer; function openSpot() { $('sError').textContent = ''; $('sWait').hidden = true; if (spot?.id) $('sId').value = spot.id; $('spot').showModal(); readSpot(); spotTimer = setInterval(readSpot, 2000); }
$('closeSpot').onclick = () => $('spot').close(); $('spot').onclose = () => { clearInterval(spotTimer); drawPanel(); };
$('sForm').onsubmit = async (e) => { e.preventDefault(); $('sError').textContent = ''; try { const { url } = await api('POST', 'spotify', { id: $('sId').value }); window.open(url, '_blank', 'noopener'); $('sWait').hidden = false; } catch (x) { $('sError').textContent = x.message; } };
$('sFollow').onclick = async () => { try { const { url } = await api('POST', 'spotify', { id: spot.id }); window.open(url, '_blank', 'noopener'); } catch (x) { toast(x.message); } };
$('sUnlink').onclick = async () => { await api('DELETE', 'spotify'); readSpot(); };

/* ---------- Twitch ---------- */
async function readTwitch() { try { twitch = await api('GET', 'twitch'); } catch { return; } const a = twitch.asking; $('tForm').hidden = twitch.linked; $('tOn').hidden = !twitch.linked; $('tState').textContent = `Relié à ${twitch.name}. ${twitch.error}`; $('tNeed').hidden = !twitch.needsId || !!a; $('tCode').hidden = !a; $('tGo').hidden = !!a; $('tShow').textContent = a?.code ?? ''; $('tOpen').onclick = () => window.open(a.url, '_blank', 'noopener'); if (!a && twitch.error && !twitch.linked) $('tError').textContent = twitch.error; again('twitch'); }
let twiTimer; function openTwitch() { $('tError').textContent = ''; if (twitch?.id) $('tId').value = twitch.id; $('twi').showModal(); readTwitch(); twiTimer = setInterval(readTwitch, 2000); }
$('closeTwi').onclick = () => $('twi').close(); $('twi').onclose = () => { clearInterval(twiTimer); drawPanel(); };
$('tForm').onsubmit = async (e) => { e.preventDefault(); $('tError').textContent = ''; $('tGo').disabled = true; try { await api('POST', 'twitch', { id: $('tId').value }); await readTwitch(); } catch (x) { $('tError').textContent = x.message; } $('tGo').disabled = false; };
$('tUnlink').onclick = async () => { await api('DELETE', 'twitch'); readTwitch(); };

/* ---------- Kick ---------- */
async function readKick() { try { kickIt = await api('GET', 'kick'); } catch { return; } $('kBack').textContent = kickIt.redirect; $('kForm').hidden = kickIt.linked; $('kOn').hidden = !kickIt.linked; $('kState').textContent = kickIt.error; if (kickIt.linked) { $('kWait').hidden = true; $('kSecret').value = ''; } else if (kickIt.error) $('kError').textContent = kickIt.error; again('kick'); }
let kickTimer; function openKick() { $('kError').textContent = ''; $('kWait').hidden = true; if (kickIt?.id) $('kId').value = kickIt.id; $('kick').showModal(); readKick(); kickTimer = setInterval(readKick, 2000); }
$('closeKick').onclick = () => $('kick').close(); $('kick').onclose = () => { clearInterval(kickTimer); drawPanel(); };
$('kForm').onsubmit = async (e) => { e.preventDefault(); $('kError').textContent = ''; try { const { url } = await api('POST', 'kick', { id: $('kId').value, secret: $('kSecret').value }); window.open(url, '_blank', 'noopener'); $('kWait').hidden = false; } catch (x) { $('kError').textContent = x.message; } };
$('kUnlink').onclick = async () => { await api('DELETE', 'kick'); readKick(); };

/* ---------- Table de sons ---------- */
async function readSons(devices) { try { const d = await api('GET', `sounds${devices ? '?sorties' : ''}`); sons = { ...d, devices: d.devices ?? sons?.devices }; } catch { return; } again(); }
let sonsTimer; const keepSons = (what) => { clearTimeout(sonsTimer); sonsTimer = setTimeout(async () => { try { const d = await api('PUT', 'sounds', what === 'out' ? { out: sons.out } : { sounds: sons.sounds }); if (what === 'out') { sons.out = d.out; setTimeout(() => readSons().then(drawSoundOut), 1200); } again(); } catch (e) { toast(e.message); } }, 300); };
function drawSons() {
  $('soundList').replaceChildren(...(sons.sounds.length ? sons.sounds.map((s, i) => {
    const colors = h('button', { type: 'button', className: `chip c-${s.color}`, title: 'Changer de couleur', onclick: () => { s.color = cfg.colors[(cfg.colors.indexOf(s.color) + 1) % cfg.colors.length]; keepSons(); drawSons(); } }); colors.setAttribute('aria-label', `Couleur de ${s.name}`);
    const name = h('input', { value: s.name, maxLength: 40, oninput: () => { s.name = name.value; keepSons(); } }), vol = h('input', { type: 'range', min: 0, max: 100, value: s.volume, title: 'Volume', oninput: () => { s.volume = Number(vol.value); keepSons(); } }); name.setAttribute('aria-label', 'Nom du son'); vol.setAttribute('aria-label', `Volume de ${s.name}`);
    const act = (icon, label, on) => { const b = h('button', { type: 'button', className: 'plain ico', title: label, onclick: on }, setGlyph(icon)); b.setAttribute('aria-label', label); return b; };
    return h('div', { className: 'snd' }, colors, name, vol, act('play', 'Écouter', async () => { try { await api('POST', 'test', { action: { type: 'sound', file: s.file, name: s.name, volume: s.volume } }); } catch (e) { toast(e.message); } }), act('trash-2', 'Supprimer', () => { sons.sounds.splice(i, 1); keepSons(); drawSons(); toast(`« ${s.name} » supprimé`, () => { sons.sounds.splice(i, 0, s); keepSons(); drawSons(); }); }));
  }) : [h('p', { className: 'hint', textContent: 'Aucun son pour le moment.' })]));
}
function drawSoundOut() {
  const o = sons.out, d = sons.devices ?? { out: [], mic: [] }, cables = d.out.filter((n) => /cable input|voicemeeter.*input|virtual/i.test(n)), row = (name, sub, end) => h('div', {}, h('span', {}, h('b', { textContent: name }), h('small', { textContent: sub })), end);
  const pick = (key, list, none) => { const s = select([['', none], ...[...new Set([...list, ...(o[key] ? [o[key]] : [])])].map((n) => [n, n])], o[key], (v) => { o[key] = v; if (key === 'cable' && !v) o.mic = ''; keepSons('out'); drawSoundOut(); }); return s; };
  const hear = h('input', { type: 'checkbox', checked: o.hear, onchange: () => { o.hear = hear.checked; keepSons('out'); } }); hear.setAttribute('role', 'switch'); hear.setAttribute('aria-label', "M'entendre aussi les sons");
  if (!sons.ready) { $('soundOut').hidden = true; $('cableHelp').textContent = "Disponible dans l'application Windows."; return; } $('soundOut').hidden = false;
  $('soundOut').replaceChildren(row('Câble virtuel', o.cable ? 'Les sons y passent.' : 'Éteint : toi seul entends les sons.', pick('cable', cables, cables.length ? 'Éteint' : 'Aucun câble trouvé')), ...(o.cable ? [row('Ton micro', sons.mic?.on ? 'Mélangé aux sons.' : o.mic ? (sons.mic?.bad ? "Impossible d'ouvrir ce micro." : 'Ouverture…') : 'Choisis-le pour que ta voix passe aussi.', pick('mic', d.mic.filter((n) => !/cable output/i.test(n)), 'Aucun')), h('label', {}, h('span', {}, h('b', { textContent: 'Entendre les sons aussi' })), hear)] : []), ...(o.hear || !o.cable ? [row('Où tu les entends', '', pick('out', d.out.filter((n) => !cables.includes(n)), 'Sortie de Windows'))] : []));
  $('cableHelp').textContent = o.cable ? `Dans Discord, Voix et vidéo, choisis le périphérique d'entrée « ${o.cable.replace(/input/i, 'Output')} » et coupe la suppression du bruit. Belu'Deck doit rester ouvert pour qu'on t'entende.` : cables.length ? "Choisis le câble pour que tes potes entendent les sons." : "Installe VB-CABLE, gratuit, depuis vb-audio.com/Cable, puis redémarre le PC.";
}
async function openSons() { $('sons').showModal(); if (sons) drawSons(); await readSons(true); if (sons) { drawSons(); drawSoundOut(); } }
$('closeSons').onclick = () => $('sons').close(); $('sons').onclose = () => again(); $('addSounds').onclick = () => $('soundFiles').click();
async function takeSounds(files) { let n = 0; for (const f of files) try { const { file } = await api('POST', 'sound', f); sons.sounds.push({ id: uid(), name: f.name.replace(/\.[^.]+$/, '').slice(0, 40), file, volume: 80, color: cfg.colors[sons.sounds.length % cfg.colors.length] }); n++; } catch (e) { toast(`${f.name} : ${e.message}`); } if (n) { keepSons(); drawSons(); } }
$('soundFiles').onchange = () => { takeSounds([...$('soundFiles').files]); $('soundFiles').value = ''; };
$('sons').addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }); $('sons').addEventListener('drop', (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); takeSounds([...e.dataTransfer.files]); });

/* ---------- Mises à jour ---------- */
let up = null; const kb = (n) => (n >= 1e6 ? (EN ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e6).toFixed(1).replace('.', ',')} Mo`) : `${Math.max(1, Math.round(n / 1000))} ${EN ? 'KB' : 'Ko'}`);
function drawUpdate() {
  const f = up?.found, b = $('update'); b.hidden = !f; if (f) b.textContent = `Version ${f.version}`; b.title = 'Télécharger la nouvelle version';
  $('verCheck').hidden = !up?.ready;
  $('verText').textContent = !up ? '' : `Version ${up.version}. ${!up.ready ? "Les mises à jour arriveront ici quand l'appli sera sur GitHub." : f ? `La version ${f.version} est disponible.` : up.error || (up.checked ? 'Tu as la dernière version.' : '')}`;
}
async function readUpdate(check) { try { up = await api(check ? 'POST' : 'GET', check ? 'updatecheck' : 'update'); drawUpdate(); } catch { /* plus tard */ } }
$('verCheck').onclick = async () => { $('verCheck').disabled = true; $('verText').textContent = 'Recherche…'; await readUpdate(true); $('verCheck').disabled = false; };
$('update').onclick = () => { const f = up.found; $('upTitle').textContent = `Version ${f.version}`; $('upNotes').textContent = f.notes; $('upState').textContent = `${kb(f.size)} à télécharger. Tes boutons et ton compte ne changent pas.`; $('upGo').disabled = false; $('updating').showModal(); };
$('upLater').onclick = () => $('updating').close();
$('upGo').onclick = async () => {
  $('upGo').disabled = true; $('upLater').disabled = true; $('upState').textContent = 'Téléchargement et installation…';
  try {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; await api('PUT', 'config', { buttons: cfg.buttons }); }
    await saving; await api('POST', 'updateapply'); $('upState').textContent = "C'est installé, l'appli se relance…";
  } catch (e) { $('upState').textContent = e.message; $('upGo').disabled = false; $('upLater').disabled = false; }
};

/* ---------- Options ---------- */
$('openOptions').onclick = async () => {
  const on = Object.entries(EXTENSIONS).filter(([id]) => cfg.settings.ext[id]).map(([, n]) => n); $('optExtText').textContent = on.length ? on.join(', ') : 'Aucune installée'; $('lang').value = cfg.settings.lang ?? 'auto'; $('optSong').hidden = !cfg.settings.ext.spotify; $('options').showModal(); drawAccounts(); wakeExt();
  try { const x = (await api('GET', 'devices')).devices.filter((y) => !y.pc); $('optDevices').textContent = x.length ? x.map(titleOf).join(', ') : 'Aucun pour le moment'; } catch { /* sans détail */ }
};
$('closeOptions').onclick = () => $('options').close(); $('optPair').onclick = () => { $('options').close(); $('link').click(); };
$('lang').onchange = async () => { try { await api('PUT', 'settings', { lang: $('lang').value }); location.reload(); } catch (e) { toast(e.message); } };
$('remote').onchange = async () => { try { cfg.settings = (await api('PUT', 'settings', { remote: $('remote').checked })).settings; } catch (e) { $('remote').checked = !$('remote').checked; toast(e.message); } };
$('export').onclick = () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify({ streamDeck: 1, buttons: cfg.buttons }, null, 2)], { type: 'application/json' })), download: 'mon-deck.json' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
$('import').onclick = () => $('importFile').click();
$('importFile').onchange = async () => {
  const f = $('importFile').files[0]; $('importFile').value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text()); if (!Array.isArray(d.buttons)) throw new Error();
    const before = cfg.buttons; cfg.buttons = (await api('PUT', 'config', { buttons: d.buttons })).buttons; go([]); loadLogos(); $('options').close();
    toast('Deck importé', () => { cfg.buttons = before; go([]); save(); });
  } catch (e) { toast(e instanceof SyntaxError || !e.message ? "Ce fichier n'est pas un deck exporté." : e.message); }
};

/* ---------- Applis installées ---------- */
let apps = null, appsJob = null;
const loadApps = () => (appsJob ??= api('GET', 'apps').then((d) => { apps = d.apps; }, (e) => { appsJob = null; throw e; }));
const appPics = new Map(), showPic = (n) => { const f = appPics.get(n.path_); if (f) n.replaceChildren(h('img', { src: `/icones/${f}`, alt: '' })); }; let picJob = Promise.resolve();
const watcher = new IntersectionObserver((l) => l.forEach((e) => { if (!e.isIntersecting) return; const n = e.target; watcher.unobserve(n); picJob = picJob.then(async () => { if (!n.isConnected || !$('apps').open) return; if (!appPics.has(n.path_)) try { appPics.set(n.path_, (await api('POST', 'appicon', { path: n.path_ })).name); } catch { appPics.set(n.path_, null); } showPic(n); }); }), { root: $('appList'), rootMargin: '80px' });
async function pickApp(a, b, touch, redraw) {
  const list = $('appList'), search = $('appSearch'); search.value = '';
  const draw = () => {
    const q = search.value.toLowerCase(); const found = apps.filter((x) => x.name.toLowerCase().includes(q));
    list.replaceChildren(...(found.length ? found.map((x) => h('li', {}, h('button', { type: 'button', onclick: async () => {
      $('apps').close();
      Object.assign(a, { path: x.path, args: '', process: x.process || a.process }); if (b && b.action === a) { b.label = x.name.slice(0, 40); b.logo = ''; } touch(); redraw();
      if (b && b.action === a) try { b.icon = { kind: 'file', name: (await api('POST', 'appicon', { path: x.path })).name }; touch(); } catch { /* on garde l'icône actuelle */ }
    } }, h('span', { className: 'appic', path_: x.path }), x.name))) : [h('li', { textContent: 'Aucune appli avec ce nom.' })]));
  };
  const look_ = () => { watcher.disconnect(); list.querySelectorAll('.appic').forEach((n) => (appPics.has(n.path_) ? showPic(n) : watcher.observe(n))); }; search.oninput = () => { if (apps) { draw(); look_(); } };
  $('apps').showModal();
  if (!apps) { list.replaceChildren(h('li', { textContent: 'Recherche des applis…' })); try { await loadApps(); } catch (e) { return list.replaceChildren(h('li', { textContent: e.message })); } }
  draw(); look_(); search.focus();
}
$('closeApps').onclick = () => $('apps').close();

/* ---------- Appareils ---------- */
const spaced = (c) => `${c.slice(0, 3)} ${c.slice(3)}`, endInvite = () => { given = ''; api('DELETE', 'invite').catch(() => {}); };
let via = 'stable', pairTimer, shown = '', given = '';
async function drawDevices() {
  try {
    const d = await api('GET', 'devices');
    const url = via === 'ip' ? d.urls.ips[0] : d.urls.stable;
    $('addr').textContent = url ?? 'Aucun réseau trouvé';
    $('via').textContent = via === 'ip' ? 'Revenir au nom du PC' : "Ça ne s'ouvre pas ? Utiliser l'adresse IP";
    if (shown !== url || !d.invite || d.invite !== given) { shown = url; if (url) { const q = await api('GET', `qr?via=${via}`); given = q.invite; $('qr').innerHTML = q.svg; $('pairCode').textContent = spaced(q.code); } else { $('qr').innerHTML = ''; $('pairCode').textContent = ''; } }
    const others = d.devices.filter((x) => !x.pc);
    if ($('devices').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // il est en train d'écrire un nom
    $('devices').replaceChildren(...(others.length ? others.map((x) => h('li', {}, nameInput(x), h('span', { textContent: x.online ? 'en ligne' : 'hors ligne' }), h('button', { type: 'button', className: 'plain danger', textContent: 'Déconnecter', onclick: () => api('DELETE', `device?id=${x.id}`).then(() => { screens = screens.filter((y) => y.id !== x.id); drawLink(); return drawDevices(); }) }))) : [h('li', { textContent: 'Aucun appareil pour le moment.' })]));
  } catch (e) { $('addr').textContent = e.message; }
}
// Le nom se change directement dans la liste. Vide : on reprend le nom trouvé tout seul.
function nameInput(x) {
  const i = h('input', { value: titleOf(x), maxLength: 30, spellcheck: false, ariaLabel: "Nom de l'appareil", title: 'Clique pour changer le nom' });
  i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); i.value = titleOf(x); i.blur(); } };
  i.onblur = async () => { const n = i.value.trim(); if (n === titleOf(x)) return; try { x.nick = (await api('PUT', 'device', { id: x.id, name: n })).name; i.value = titleOf(x); } catch (e) { i.value = titleOf(x); toast(e.message); } };
  return i;
}
$('via').onclick = () => { via = via === 'ip' ? 'stable' : 'ip'; drawDevices(); };
$('link').onclick = () => { $('pairing').showModal(); drawDevices(); pairTimer = setInterval(drawDevices, 2000); };
$('pairing').onclose = () => { clearInterval(pairTimer); endInvite(); };
$('closePair').onclick = () => $('pairing').close();

/* ---------- Guide de démarrage ---------- */
// Trois étapes : ses applis, un deck déjà prêt, son téléphone. On peut le rouvrir depuis Paramètres.
let guide = null;
const guideOff = (e) => guide && Object.fromEntries(Object.keys(EXTENSIONS).map((id) => [id, e.has(id)]));
function openGuide(first = false) {
  $('options').close(); guide = { step: 0, first, ext: new Set(Object.keys(EXTENSIONS).filter((id) => cfg.settings.ext[id])), deck: first ? 'jour' : 'now', before: cfg.buttons, touched: !first, timer: 0 }; drawGuide(); $('guide').showModal();
  // Première fois : on coche d'avance les applis déjà installées sur le PC
  if (first) { const g = guide; api('GET', 'apps').then(({ apps }) => { if (guide !== g || g.touched || g.step) return; const has = (n) => apps.some((a) => a.name.toLowerCase().startsWith(n)); for (const [id, n] of [['spotify', 'spotify'], ['discord', 'discord'], ['obs', 'obs studio'], ['medal', 'medal']]) if (has(n)) g.ext.add(id); drawGuide(); }).catch(() => {}); }
}
const GUIDE = [['Tu utilises quoi ?', 'Choisis tes applis. Tu pourras en ajouter ou en enlever plus tard, dans Extensions.'], ['Choisis ton deck de départ', 'Tu pourras changer, déplacer et ajouter tous les boutons que tu veux.'], ['Connecte ton téléphone ou ta tablette', "Scanne le QR code avec l'appareil photo, sur le même Wi-Fi que le PC : il se connecte tout seul."]];
function drawGuide() {
  const g = guide, [title, text] = GUIDE[g.step], body = $('guideBody'); clearInterval(g.timer); $('guideTitle').textContent = title; $('guideText').textContent = text; $('guideStep').textContent = `${g.step + 1} / 3`; $('guideBack').hidden = !g.step; $('guideSkip').hidden = g.step === 2; $('guideNext').textContent = g.step === 2 ? 'Terminer' : 'Continuer';
  if (g.step === 0) body.replaceChildren(h('div', { className: 'picks' }, ...Object.entries(EXTENSIONS).map(([id, name]) => {
    const logo = appPic(APPS[id]), b = h('button', { type: 'button', onclick: () => { g.touched = true; g.ext.has(id) ? g.ext.delete(id) : g.ext.add(id); b.setAttribute('aria-pressed', g.ext.has(id)); } }, logo ? h('img', { src: logo, alt: '' }) : setGlyph(ABOUT[id][0]), h('b', { textContent: name })); b.setAttribute('aria-pressed', g.ext.has(id)); return b; })));
  if (g.step === 1) {
    const small = (l) => h('span', { className: 'mini-deck' }, ...l.slice(0, 15).map(([n, c]) => h('i', { className: `c-${c}` }, glyph(n)))), now = g.before.filter((b) => !isPage(b)).map((b) => [b.icon.kind === 'set' ? b.icon.name : 'star', b.color]);
    const pick = (id, name, sub, l) => { const b = h('button', { type: 'button', onclick: () => { g.deck = id; body.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b)); } }, small(l), h('b', { textContent: name }), h('small', { textContent: sub })); b.setAttribute('aria-pressed', g.deck === id); return b; };
    body.replaceChildren(h('div', { className: 'decks' }, ...Object.entries(DECKS).map(([id, [name, sub]]) => pick(id, name, sub, ideasFor(id, guideOff(g.ext)).map((x) => [x[1], x[2]]))), g.first ? '' : pick('now', 'Garder mon deck', 'Rien ne change', now)));
  }
  if (g.step === 2) {
    const qr = h('div', { id: 'guideQr' }), code = h('p', { className: 'code' }), addr = h('b'), other = h('button', { type: 'button', className: 'plain' }), state = h('p', { className: 'seen' }); body.replaceChildren(h('div', { className: 'pairgrid' }, qr, h('div', {}, h('p', {}, 'Sans QR code, ouvre ', addr, ' et tape ce code :'), code, h('p', {}, other), state)));
    let ip = false; let mine = ''; const show = async () => { try { const [r, d] = await Promise.all([api('GET', `qr?via=${ip ? 'ip' : 'stable'}`), api('GET', 'devices')]); qr.innerHTML = r.svg; mine = r.invite; code.textContent = spaced(r.code); addr.textContent = ip ? d.urls.ips[0] : d.urls.stable; other.textContent = ip ? 'Revenir au nom du PC' : "Ça ne s'ouvre pas ? Utiliser l'adresse IP"; } catch (e) { toast(e.message); } }; other.onclick = () => { ip = !ip; show(); }; show();
    const look = () => { const x = screens.find((y) => y.online); state.className = `seen${x ? ' on' : ''}`; state.replaceChildren(h('i'), h('span', { textContent: x ? `${titleOf(x)} est connecté` : 'En attente de ton appareil…' })); }; look(); let n = 0; g.timer = setInterval(() => { look(); if (++n % 4 === 0) api('GET', 'devices').then((d) => { if (guide === g && mine && d.invite !== mine) show(); }).catch(() => {}); }, 700);
  }
}
$('guideNext').onclick = async () => {
  const g = guide; if (g.step === 2) return $('guide').close();
  $('guideNext').disabled = true;
  try {
    if (g.step === 0) { cfg.settings = (await api('PUT', 'settings', { ext: guideOff(g.ext) })).settings; wakeExt(); }
    else { cfg.buttons = g.deck === 'now' ? g.before : ideasFor(g.deck, cfg.settings.ext).map((x) => toButton(x, uid())); go([]); save(); }
    g.step++; drawBoard(); drawPanel(); drawGuide();
  } catch (e) { toast(e.message); } finally { $('guideNext').disabled = false; }
};
$('guideBack').onclick = () => { guide.step--; drawGuide(); };
$('guideSkip').onclick = () => $('guide').close();
$('guide').onclose = () => {
  const g = guide; guide = null; clearInterval(g.timer); if (g.step === 2) endInvite(); localStorage.setItem('extensions-vues', '1'); if (!g.first && g.step === 2 && g.deck !== 'now') toast('Nouveau deck en place', () => { cfg.buttons = g.before; go([]); save(); });
  // Il reste des applis à relier : on montre où
  if (g.step === 2 && [...g.ext].some((id) => LINK[id] && id !== 'sounds')) Promise.all([...g.ext].map((id) => read[id]?.())).then(() => { if ([...g.ext].some((id) => read[id] && !linkOf(id)?.configured) && !document.querySelector('dialog[open]')) openExt(); });
};
$('openGuide').onclick = () => openGuide();

/* ---------- Connexion ---------- */
async function open() {
  let ping;
  try { ping = await fetch('/api/ping').then((r) => r.json()); } catch { return setTimeout(open, 2000); }
  if (!ping.signedIn) return askLogin(ping, open);
  $('app').hidden = false; $('optUser').textContent = ping.user ?? '';
  try {
    cfg = await api('GET', 'config'); drawBoard(); drawPanel(); loadLogos(); listen(); wakeExt(); setInterval(() => { if (cfg.settings.ext.discord) readDiscord(); if (cfg.settings.ext.obs) readObs(); if (cfg.settings.ext.spotify) readSpot(); if (cfg.settings.ext.twitch) readTwitch(); if (cfg.settings.ext.kick) readKick(); }, 15000); if (!Object.values(cfg.settings.ext).some(Boolean) && !localStorage.getItem('extensions-vues')) { openGuide(true); } readUpdate(); setTimeout(readUpdate, 9000); setInterval(readUpdate, 600000); $('remote').checked = cfg.settings.remote;
    const s = await api('GET', 'startup'); $('startupBox').hidden = !s.available; $('startup').checked = s.on;
    $('startup').onchange = async () => { try { await api('PUT', 'startup', { on: $('startup').checked }); } catch (e) { $('startup').checked = !$('startup').checked; toast(e.message); } };
  } catch (e) { status(e.message, true); }
}
$('newPass').onclick = () => { $('options').close(); $('app').hidden = true; askLogin({ account: true, local: true, forgot: true }, () => location.reload()); };
$('logout').onclick = async () => {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = 0; try { await api('PUT', 'config', { buttons: cfg.buttons }); } catch (e) { return status(e.message, true); } }
  await saving; await logout(); location.reload();
};
forgetIfAsked().then(open);
