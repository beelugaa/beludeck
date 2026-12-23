import { keycap, setLight, glyph, tick, clockText, dress, segments, LOOKS, SIZES } from './keycap.js';
import { layout, settle, keepPlaces, resize, setCells, ruler, stepOf, barOf, barSizes, isPage, keys, pages, turnTo, withBack } from './layout.js';
import { cover, fillNow, progress, position as positionOf, isWide, fond } from './parts.js';
import { EN, tr } from './i18n.js';
import { timing, joined, fillIn } from './karaoke.js';
import { askLogin, logout, forgetIfAsked, standalone } from './login.js';
import { makeHub } from './hub.js';
import { identify } from './phone.js';
import { offerInstall, showInstall, mobile } from './install.js';
const $ = (id) => document.getElementById(id);
const deck = $('deck'), grid = $('grid'), login = $('login'), now = $('now'), player = $('player');
let buttons = [], trail = [], st = { lights: {} }, ws = null, retry = 0, timer = 0, remoteOn = false, opened = null, seenAt = 0;
const icon = (node, name) => { if (node.dataset.i !== name) { node.dataset.i = name; node.replaceChildren(glyph(name)); } };
const send = (m) => { if (ws?.readyState === 1) { ws.send(JSON.stringify(m)); return true; } connect(); return false; };

/* ---------- Réglages gardés sur cet appareil ---------- */
let look = { size: 2, gap: 1, round: 1, style: 'dark', names: true, glow: true }, editing = null;
const prefs = { music: true, volume: true, auto: true, full: false, lyrics: false, notes: false };
try { Object.assign(prefs, JSON.parse(localStorage.getItem('reglages') ?? '{}')); } catch { /* valeurs de départ */ }
const keep = () => { try { localStorage.setItem('reglages', JSON.stringify(prefs)); } catch { /* tant pis */ } };

/* ---------- Curseur ---------- */
function slider(el, onMove, { live = true, text = (v) => `${Math.round(v * 100)}` } = {}) {
  const bar = document.createElement('i'), num = document.createElement('span'); el.append(bar, num);
  el.tabIndex = 0; el.setAttribute('role', 'slider'); el.setAttribute('aria-valuemin', 0); el.setAttribute('aria-valuemax', 100);
  let v = 0, held = false, until = 0, last = 0;
  const show = (x) => { v = Math.min(1, Math.max(0, x)); bar.style.width = `${v * 100}%`; num.textContent = text(v); el.setAttribute('aria-valuenow', Math.round(v * 100)); };
  const at = (e) => { const r = el.getBoundingClientRect(); show((e.clientX - r.left) / r.width); };
  const push = (force) => { const t = Date.now(); if (force || (live && t - last > 45)) { last = t; onMove(v); } };
  el.addEventListener('pointerdown', (e) => { held = true; el.setPointerCapture(e.pointerId); at(e); push(live); });
  el.addEventListener('pointermove', (e) => { if (held) { at(e); push(false); } });
  const end = () => { if (held) { held = false; until = Date.now() + 1300; push(true); } };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => { const d = { ArrowRight: .05, ArrowUp: .05, ArrowLeft: -.05, ArrowDown: -.05 }[e.key]; if (d) { e.preventDefault(); show(v + d); until = Date.now() + 1300; push(true); } });
  // Tant qu'on tient le curseur, l'état venu du PC ne le fait pas sauter
  return { set: (x) => { if (!held && Date.now() > until) show(x); }, get held() { return held; }, get value() { return v; } };
}

/* ---------- Grille ---------- */
const base = () => (buttons.some((b) => b.id === trail[0] && isPage(b)) ? [trail[0]] : []), folderOpen = () => trail.length > base().length;
function turn(to) { const l = pages(buttons); if (l.length < 2) return toast("Il n'y a qu'une page. Ajoutes-en une sur le PC."); const p = turnTo(buttons, base()[0], to); trail = p ? [p] : []; opened = null; draw(to === 'prev' ? 'out' : 'in'); }
function current() {
  let list = buttons, name = 'Deck'; const kept = [];
  for (const id of trail) { const f = list.find((b) => b.id === id && b.children); if (!f) break; kept.push(id); list = f.children; if (!f.page) name = f.label || 'Dossier'; }
  trail = kept; $('title').textContent = name; $('back').hidden = trail.length === base().length;
  const l = pages(buttons); if (l.length > 1 && !folderOpen()) { const d = document.createElement('span'); d.className = 'dots'; d.setAttribute('role', 'img'); d.setAttribute('aria-label', `Page ${l.indexOf(trail[0] ?? null) + 1} sur ${l.length}`); d.append(...l.map((p) => { const i = document.createElement('i'); i.className = p === (trail[0] ?? null) ? 'on' : ''; return i; })); $('title').append(d); }
  return keys(list);
}
let area = null, cols = 3, version = null;
function fit() {
  if (deck.hidden) return;
  const wide = isWide(innerWidth, innerHeight), was = deck.classList.contains('across'); deck.classList.toggle('across', wide); now.classList.toggle('tall', wide);
  area = null;
  if (wide) { const c = getComputedStyle(deck), n = (k) => parseFloat(c[k]); area = { x: n('paddingLeft'), y: n('paddingTop'), w: innerWidth - n('paddingLeft') - n('paddingRight'), h: innerHeight - n('paddingTop') - n('paddingBottom') }; }
  else if (!grid.clientWidth) return;
  const m = dress(grid, look, wide ? { ...area, wide } : { w: grid.clientWidth }); cols = m.cols; if (wide) deck.style.setProperty('--gw', `${m.w}px`);
  deck.dataset.music = look.music; deck.dataset.volume = look.volume; if (wide !== was) paint();
  if (guest) return draw(); const list = shown(); setCells(grid, list, layout(list, cols)); report();
}
// Le PC montre ce même écran : même forme, même nombre de boutons par ligne
const ME = identify(), safe = document.createElement('i'); safe.style.cssText = 'position:fixed;visibility:hidden;height:env(safe-area-inset-top);width:env(safe-area-inset-left)'; document.body.append(safe);
let lastScreen = '', reportTimer;
function report() {
  clearTimeout(reportTimer);
  reportTimer = setTimeout(() => {
    if (editing !== null || deck.hidden || ws?.readyState !== 1) return;
    const rect = (n) => { const r = n.getBoundingClientRect(); return r.width ? { x: r.x, y: r.y, w: r.width, h: r.height } : null; };
    const g = rect(grid); if (!g) return;
    const m = { t: 'screen', w: innerWidth, h: innerHeight, grid: { ...g, w: grid.clientWidth }, music: rect(now), volume: rect($('vol')), area, ...ME, sw: screen.width, sh: screen.height, top: Math.round(Math.max(safe.offsetHeight, safe.offsetWidth)) }, text = JSON.stringify(m);
    if (text !== lastScreen) { lastScreen = text; ws.send(text); }
  }, 250);
}
// Choix du partage d'écran : des boutons prennent la place du deck, puis les tiens reviennent
let guest = null;
const guestKey = (id, label, icon, color, run) => ({ id, label, icon: typeof icon === 'string' ? { kind: 'set', name: icon } : icon, color, size: 'normal', run });
function guestList() {
  const u = parseFloat(getComputedStyle(grid).getPropertyValue('--u')) || 100, g = parseFloat(getComputedStyle(grid).getPropertyValue('--g')) || 10, h = area?.h ?? grid.clientHeight - 16, room = Math.max(6, cols * Math.max(1, Math.floor((h + g) / (u + g))));
  const back = guestKey('gback', 'Retour', 'chevron-left', 'creme', leaveGuest); if (!guest.list) return [back];
  const pick = (m) => () => { leaveGuest(); send({ t: 'share', ...m }); }, all = [...(guest.sharing ? [guestKey('gstop', 'Arrêter', 'x', 'corail', pick({ how: 'stop' }))] : []), ...(guest.screens?.length ? guest.screens.map((s) => ({ ...guestKey(`gscreen${s.n}`, guest.screens.length < 2 ? 'Mon écran' : `Écran ${s.n}`, 'monitor', 'ciel', pick({ screen: s.n })), shot: s.image })) : [guestKey('gscreen', 'Écran entier', 'monitor', 'ciel', pick({ how: 'pick' }))]), ...guest.list.map((w) => guestKey(`g${w.pid}`, w.label, w.icon ? { kind: 'file', name: w.icon } : 'app-window', 'ciel', pick({ pid: w.pid })))];
  if (all.length + 1 <= room) return [back, ...all]; const n = room - 2, pages = Math.ceil(all.length / n); guest.page %= pages; const next = (guest.page + 1) % pages;
  return [back, ...all.slice(guest.page * n, guest.page * n + n), guestKey('gnext', `Page ${next + 1}`, 'arrow-right', 'moutarde', () => { guest.page = next; draw('in'); })];
}
function leaveGuest() { guest = null; draw('out'); }
function openGuest() { guest = { list: null, page: 0 }; draw('in'); if (!send({ t: 'windows' })) leaveGuest(); }
const shown = () => { const l = current(); return withBack(l, folderOpen()); };
function draw(motion) {
  if (guest && editing === null) {
    $('title').textContent = 'Partager'; $('back').hidden = false; const l = guestList(); grid.replaceChildren(...l.map((b) => { const k = keycap(b); if (b.shot) { const i = document.createElement('img'); i.src = b.shot; i.alt = ''; k.querySelector('.pic').replaceChildren(i); k.classList.add('shot'); } k.onclick = () => { navigator.vibrate?.(12); b.run(); }; return k; }));
    if (!guest.list) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = 'Recherche des applis ouvertes…'; grid.append(p); }
    setCells(grid, l, layout(l, cols)); if (motion) { grid.scrollTop = 0; grid.classList.remove('in', 'out'); void grid.offsetWidth; grid.classList.add(motion); } return;
  }
  const list = shown();
  grid.replaceChildren(...list.map((b) => { const k = keycap(b); if (b.back) { k.onclick = () => { navigator.vibrate?.(12); editing &&= ''; goBack(); }; return k; } if (editing !== null) { k.classList.toggle('sel', editing === b.id); k.onclick = () => { editing = b.id; draw(); }; k.classList.toggle('still', !!b.bar); if (b.bar) wireBar(k, b, true); movable(k, b, list); } else if (b.bar) wireBar(k, b); else wire(k, b); return k; }));
  if (!list.some((b) => !b.back)) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = base().length && !folderOpen() ? 'Cette page est vide. Ajoute des boutons depuis le PC.' : trail.length ? 'Ce dossier est vide. Glisse des boutons dedans depuis le PC.' : "Le deck est vide. Ajoute des boutons depuis l'application, sur le PC."; grid.append(p); }
  fit(); if (editing !== null) drawArrange(list); cat?.follow();
  if (motion) { grid.scrollTop = 0; grid.classList.remove('in', 'out'); void grid.offsetWidth; grid.classList.add(motion); }
  paint();
}
// Barres posées parmi les boutons : mêmes gestes que celles du haut
let bars = [];
function wireBar(k, b, still = false) {
  if (still) { bars.push(b.bar === 'music' ? { k, now: k.firstChild } : { k, vol: slider(k.querySelector('.slider'), () => {}) }); return; }
  if (b.off) { k.onclick = () => press(b); return; }
  if (b.bar === 'music') { k.onclick = () => now.onclick(); k.onkeydown = (e) => { if (e.key === 'Enter') now.onclick(); }; bars.push({ k, now: k.firstChild }); return; }
  k.querySelector('.round').onclick = () => { navigator.vibrate?.(12); send({ t: 'mute' }); };
  bars.push({ k, vol: slider(k.querySelector('.slider'), (v) => { send({ t: 'volume', v: +v.toFixed(3) }); }) });
}
function paintBars() {
  bars = bars.filter((x) => x.k.isConnected);
  for (const x of bars) if (x.now) { fillNow(x.now, st.media); progress(x.now, st.media, seenAt); } else { if (st.volume >= 0) x.vol.set(st.volume); x.k.querySelector('.slider').classList.toggle('off', !!st.muted); const m = x.k.querySelector('.round'); m.classList.toggle('on', !!st.muted); icon(m, st.muted ? 'volume-x' : 'volume-2'); }
}
const goBack = () => { if (guest) return leaveGuest(); if (folderOpen()) { trail.pop(); opened = null; draw('out'); } };

function wire(k, b) {
  if (b.turn) { k.onclick = () => { navigator.vibrate?.(12); turn(b.turn); }; return; }
  if (b.children) { k.onclick = () => { trail.push(b.id); draw('in'); }; return; }
  if (b.share) { k.onclick = () => { if (b.off) return press(b); if (st.discord?.linked === false) return toast('Discord n\'est pas relié ou pas ouvert sur le PC', true); if (!st.discord?.channel) return toast('Rejoins un salon vocal avant de partager', true); openGuest(); }; return; }
  if (b.panel) { k.onclick = () => hub.open(b.panel); return; }
  if (b.still) { k.disabled = true; k.style.cursor = 'default'; return; }
  if (b.hold) { // volume : rester appuyé continue
    let t = 0; const stop = () => { clearTimeout(t); t = 0; };
    k.addEventListener('pointerdown', (e) => { if (e.button) return; stop(); const x = e.clientX, y = e.clientY; t = setTimeout(function again() { if (!k.isConnected) return stop(); k.repeated = true; press(b); t = setTimeout(again, 130); }, 380); k.repeated = false; k.start = [x, y]; });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) k.addEventListener(ev, stop);
    k.onclick = () => { if (!k.repeated) press(b); k.repeated = false; };
    return;
  }
  let t = 0, long = false;
  if (b.long) {
    k.addEventListener('pointerdown', (e) => { if (e.button) return; long = false; clearTimeout(t); t = setTimeout(() => { long = true; k.classList.add('down'); ask(k, b, true); setTimeout(() => k.classList.remove('down'), 160); }, 480); });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) k.addEventListener(ev, () => clearTimeout(t));
  }
  k.onclick = () => { if (long) { long = false; return; } ask(k, b, false); };
}
// Deuxième appui demandé avant de fermer une appli de force ou d'éteindre le PC
function ask(k, b, long) {
  const risky = long ? b.confirmLong : b.confirm === 'always' || (b.confirm === 'on' && st.lights[b.id]?.on);
  if (!risky || k.asking === long) { k.asking = undefined; k.classList.remove('ask'); return press(b, long); }
  k.asking = long; k.classList.add('ask'); toast(long ? `Maintiens encore pour confirmer : ${b.label}` : `Appuie encore pour confirmer : ${b.label}`);
  setTimeout(() => { if (k.asking === long) { k.asking = undefined; k.classList.remove('ask'); } }, 3000);
}
function press(b, long) { navigator.vibrate?.(12); send({ t: 'press', id: b.id, ...(long && { long: true }) }); }

/* ---------- Affichage de l'état ---------- */
const volume = slider($('volume'), (v) => send({ t: 'volume', v: +v.toFixed(3) }));
const seek = slider($('seek'), (v) => { if (st.media?.dur) { st.media.pos = v * st.media.dur; seenAt = Date.now(); send({ t: 'seek', v: +(v * st.media.dur).toFixed(1) }); } }, { live: false });
const position = () => positionOf(st.media, seenAt);
const parts = {};
for (const [cmd, name, label] of [['shuffle', 'shuffle', 'Aléatoire'], ['prev', 'skip-back', 'Précédent'], ['playpause', 'play', 'Lecture ou pause'], ['next', 'skip-forward', 'Suivant'], ['repeat', 'repeat', 'Répéter']]) {
  const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', label); if (cmd === 'playpause') x.className = 'main'; icon(x, name); x.onclick = () => send({ t: 'media', cmd }); parts[cmd] = x; player.querySelector('.transport').append(x);
}
// Le chat est une extension : son code n'est chargé que s'il est installé
let cat = null, hasCat = false;
async function setCat(on) {
  hasCat = !!on; if (cat) return cat.follow(); if (!on || setCat.job) return;
  setCat.job = import('./cat.js').then((m) => { cat = m.makeCat({ grid, allowed: () => hasCat && editing === null && !guest && !deck.hidden, playing: () => !!st.media?.playing }); }).catch(() => {}).finally(() => { setCat.job = null; });
}
function paint() {
  const m = st.media, tag = m?.art ?? '';
  grid.querySelectorAll('.key').forEach((k) => setLight(k, st.lights[k.dataset.id], tag));
  const glow = document.querySelector('.glow'); cover(glow, tag); glow.classList.toggle('on', look.glow && !!tag && !!m?.playing);
  $('voice').hidden = !st.discord?.channel; $('voice').textContent = st.discord?.channel ? `En vocal, ${st.discord.channel}` : '';
  now.hidden = (!m && !deck.classList.contains('across')) || !prefs.music || look.music === 'off'; fillNow(now, m); paintBars(); $('vol').hidden = !prefs.volume || look.volume === 'off' || !(st.volume >= 0);
  const side = `${now.hidden}${$('vol').hidden}`; $('side').hidden = now.hidden && $('vol').hidden; if (side !== paint.side) { paint.side = side; report(); }
  if (st.volume >= 0) volume.set(st.volume);
  $('volume').classList.toggle('off', !!st.muted); $('mute').classList.toggle('on', !!st.muted); icon($('mute'), st.muted ? 'volume-x' : 'volume-2');
  if (m) {
    cover(player.querySelector('.cover'), tag); cover(player.querySelector('.back'), tag);
    player.querySelector('h2').textContent = m.title; player.querySelector('p').textContent = m.artist;
    const sp = st.spotify; $('likeBtn').hidden = !sp?.linked || sp.liked === null; $('likeBtn').classList.toggle('lit', !!sp?.liked); $('likeBtn').setAttribute('aria-pressed', !!sp?.liked); $('addBtn').hidden = $('likeBtn').hidden; $('listBtn').hidden = !sp?.linked;
    icon(parts.playpause, m.playing ? 'pause' : 'play'); parts.shuffle.classList.toggle('lit', m.shuffle); parts.repeat.classList.toggle('lit', m.repeat !== 'None'); icon(parts.repeat, m.repeat === 'Track' ? 'repeat-1' : 'repeat');
  } else if (player.open) player.close();
  move();
}
function move() {
  const m = st.media; if (!m) return;
  const p = position(), r = m.dur ? p / m.dur : 0;
  progress(now, m, seenAt); for (const x of bars) if (x.now) progress(x.now, m, seenAt);
  if (player.open) { wantLyrics(); seek.set(r); const [a, b] = player.querySelectorAll('.times span'); a.textContent = clockText(seek.held ? seek.value * m.dur : p); b.textContent = clockText(m.dur); }
}
icon($('likeBtn'), 'heart'); $('likeBtn').onclick = () => { navigator.vibrate?.(12); send({ t: 'like' }); }; icon($('listBtn'), 'list-music'); $('listBtn').onclick = () => hub.open('music');
setInterval(() => { tick(grid); move(); if (!st.media) { fillNow(now, null); for (const x of bars) if (x.now) fillNow(x.now, null); } }, 500);
addEventListener('resize', () => fit());

// Au-dessus de tout, même d'un écran ouvert par-dessus un autre
const onTop = (x) => ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(x);
/* ---------- Ajouter à une playlist ---------- */
let choice = null; icon($('addBtn'), 'plus'); $('addBtn').onclick = () => choose(st.spotify?.uri ?? ''); // le titre de cet instant, même si la chanson change pendant qu'on choisit
function choose(uri) { navigator.vibrate?.(12); choice = { uri }; $('choose').showModal(); askChoice(); }
function askChoice() { choice.scope = false; $('choose').querySelector('.list').replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Chargement…' })); send({ t: 'mylists' }); }
function drawChoice(m) {
  if (!choice || !$('choose').open) return; choice.scope = !!m.scope; const list = $('choose').querySelector('.list'), p = document.createElement('p');
  if (m.error) { p.textContent = m.error; list.replaceChildren(p); if (m.scope) { const b = document.createElement('button'); b.type = 'button'; b.className = 'wide strong'; b.textContent = 'Autoriser sur le PC'; b.onclick = () => send({ t: 'spotifyok' }); list.append(b); } return; }
  const row = (title, img, name, run) => { const b = document.createElement('button'), c = document.createElement('span'), w = document.createElement('b'); b.type = 'button'; b.className = 'pickone'; if (img) { const i = document.createElement('img'); i.src = img; i.alt = ''; i.referrerPolicy = 'no-referrer'; c.append(i); } else icon(c, name); w.textContent = title; b.append(c, w); b.onclick = () => { navigator.vibrate?.(12); run(b); }; return b; };
  const add = (what) => { send({ t: 'addto', ...what, uri: choice.uri }); $('choose').close(); };
  // Créer une playlist : proposé en premier, et directement ouvert quand on n'en a aucune
  const form = document.createElement('form'), input = document.createElement('input'), go = document.createElement('button'); form.className = 'newlist'; input.value = tr('Ma playlist'); input.maxLength = 100; input.setAttribute('aria-label', 'Nom de la playlist'); input.placeholder = 'Nom de la playlist'; input.autocomplete = 'off'; input.enterKeyHint = 'done'; go.className = 'wide strong'; go.textContent = 'Créer et ajouter'; form.append(input, go);
  form.onsubmit = (e) => { e.preventDefault(); if (!input.value.trim()) return input.focus(); add({ name: input.value }); };
  if (!m.list.length) { p.textContent = "Tu n'as pas encore de playlist. Crée la première :"; return list.replaceChildren(p, form); }
  const fresh = row(tr('Nouvelle playlist'), '', 'plus', (b) => { b.replaceWith(form); input.focus(); input.select(); });
  list.replaceChildren(fresh, ...m.list.map((x) => row(x.title, x.img, 'music', () => { hub.forget(x.uri); add({ list: x.uri }); })));
}
$('choose').addEventListener('close', () => { choice = null; });
/* ---------- Notifications Discord ---------- */
let noteOK = false, noteTimer; $('noteOn').checked = !!prefs.notes;
$('noteOn').onchange = () => { prefs.notes = $('noteOn').checked; keep(); $('noteList').hidden = !prefs.notes; send({ t: 'notes', on: prefs.notes, ask: true }); };
$('noteList').onclick = () => { $('settings').close(); hub.open('notes'); };
function showNote(n) {
  const b = $('note'), face = b.querySelector('.face'); face.replaceChildren(); icon(face, 'message-circle'); if (n.icon) { const i = document.createElement('img'); i.alt = ''; i.referrerPolicy = 'no-referrer'; i.onload = () => face.replaceChildren(i); i.src = n.icon; }
  b.querySelector('b').textContent = n.title; b.lastChild.lastChild.textContent = n.body; b.hidden = false; onTop(b); b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; clearTimeout(noteTimer); noteTimer = setTimeout(() => { b.hidden = true; }, 6000);
}
$('note').onclick = () => { $('note').hidden = true; hub.open('notes'); };
/* ---------- Bouton qui s'enfonce ---------- */
// Même un appui très court se voit : le bouton reste enfoncé au moins un instant
{
  let held = null, since = 0; const up = () => { const k = held; held = null; if (k) setTimeout(() => k.classList.remove('sink'), Math.max(0, 130 - (Date.now() - since))); };
  grid.addEventListener('pointerdown', (e) => { if (e.button || editing !== null) return; const k = e.target.closest('.key'); if (!k || k.disabled || e.target.closest('.slider, .round')) return; up(); held = k; since = Date.now(); k.classList.add('sink'); }, { passive: true });
  for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, up, { passive: true }); addEventListener('blur', up);
}
let toastTimer;
function toast(text, bad) { const t = $('toast'); t.textContent = text; t.className = bad ? 'bad' : ''; t.hidden = false; onTop(t); clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 4500 : 2600); }
function online(ok) { document.body.classList.toggle('off', !ok); $('lost').hidden = ok; }

/* ---------- Dossier automatique ---------- */
let lastAuto = '';
function follow() {
  const want = st.auto?.join('/') ?? ''; if (want === lastAuto) return; lastAuto = want;
  if (!prefs.auto || guest || editing !== null || document.querySelector('dialog[open]')) return;
  if (want) { if (trail.join('/') !== want) { trail = [...st.auto]; opened = want; draw('in'); } }
  else if (opened && trail.join('/') === opened) { trail = []; opened = null; draw('out'); }
}

/* ---------- Liaison avec le PC ---------- */
let offTimer;
// Écart entre l'horloge du PC et celle-ci : le trajet Wi-Fi ne retarde plus les paroles
let skew = { by: 0, trip: 1e9, at: 0 }, singOn = false;
function syncClock() { for (let i = 0; i < 5; i++) setTimeout(() => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t: 'clock', a: Date.now() })); }, 150 + i * 220); }
setInterval(() => { if (player.open && prefs.lyrics) syncClock(); }, 40000);
function tellSing(on) { if (on !== singOn && ws?.readyState === 1) { singOn = on; ws.send(JSON.stringify({ t: 'sing', on })); } }
async function connect() {
  clearTimeout(timer);
  if (ws && ws.readyState < 2) return;
  let ping;
  try { ping = await fetch('/api/ping', { signal: AbortSignal.timeout?.(4000) }).then((r) => r.json()); } catch { return later(); }
  if (ws && ws.readyState < 2) return;
  if (!ping.signedIn) { deck.hidden = true; online(true); document.querySelectorAll('dialog[open]').forEach((d) => d.close()); return askLogin(ping, () => { retry = 0; connect(); }); }
  login.hidden = true; deck.hidden = false;
  const s = ws = new WebSocket(`ws://${location.host}/ws`);
  s.onopen = () => { singOn = false; syncClock(); if (prefs.notes) send({ t: 'notes', on: true }); lastScreen = ''; retry = 0; clearTimeout(offTimer); offTimer = 0; online(true); fit(); };
  s.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'layout') { if (version !== null && version !== m.version) return location.reload(); version = m.version; offerInstall(); buttons = m.buttons; look = m.look; fond(document.querySelector('.fond'), look, document.documentElement); drawLooks(); hub.setExt(m.ext); $('noteLine').hidden = !m.ext?.discord; $('noteList').hidden = !m.ext?.discord || !prefs.notes; setCat(m.ext?.cat); remoteOn = m.remote; $('openPad').hidden = !remoteOn; if (!remoteOn && $('pad').open) $('pad').close(); draw(); }
    if (m.t === 'clock') { const now = Date.now(), trip = now - m.a; if (trip < 2000 && (trip <= skew.trip || now - skew.at > 120000)) skew = { by: m.b - (m.a + now) / 2, trip, at: now }; return; }
    if (m.t === 'state') { st = m; seenAt = Number.isFinite(m.at) && skew.trip < 1e9 ? Math.min(Date.now(), Math.max(Date.now() - 1500, m.at - skew.by)) : Date.now(); paint(); follow(); hub.song(songKey()); hub.video(m.video); hub.spotify(m.spotify); hub.sound(m.volume, m.muted); if (choice?.scope && m.spotify?.adds) askChoice(); }
    if (['voice', 'obs', 'sounds', 'twitch', 'chat', 'library', 'loved', 'tracks', 'videovol', 'kick', 'mixer', 'note', 'notes'].includes(m.t)) hub.got(m);
    if (m.t === 'windows' && guest) { Object.assign(guest, m); draw(); }
    if (m.t === 'langue') return location.reload();
    if (m.t === 'lyrics') gotLyrics(m); if (m.t === 'parolesneuves') { song = { key: null, lines: [], synced: false }; wantLyrics(); }
    if (m.t === 'mylists') drawChoice(m); if (m.t === 'note') showNote(m.note); if (m.t === 'notes') { noteOK = m.on; if (!m.on && prefs.notes) { prefs.notes = false; keep(); } $('noteOn').checked = !!prefs.notes; $('noteList').hidden = !prefs.notes; }
    if (m.t === 'ring') { const k = grid.querySelector(`[data-id="${CSS.escape(m.id)}"]`); k?.classList.add('ring'); setTimeout(() => k?.classList.remove('ring'), 4200); navigator.vibrate?.([200, 100, 200, 100, 400]); toast(`Terminé : ${m.label || 'minuteur'}`); }
    if (m.t === 'done') {
      if (m.ok) { const k = m.id && grid.querySelector(`[data-id="${CSS.escape(m.id)}"]`); if (k) { k.classList.remove('ok'); void k.offsetWidth; k.classList.add('ok'); } if (m.text) toast(m.text); return; }
      const k = m.id && grid.querySelector(`[data-id="${CSS.escape(m.id)}"]`);
      if (k) { k.classList.remove('bad'); void k.offsetWidth; k.classList.add('bad'); }
      toast(m.error, true);
    }
  };
  s.onclose = () => { if (ws === s) { ws = null; later(); } };
}
function later() {
  if (!login.hidden) return;
  deck.hidden = false; clearTimeout(timer); timer = setTimeout(connect, Math.min(5000, 400 * 2 ** retry++));
  // Une micro-coupure ne doit pas afficher d'alerte
  if (!offTimer) offTimer = setTimeout(() => { if (ws?.readyState !== 1 && login.hidden) online(false); }, 1500);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // iOS coupe la liaison en veille sans toujours prévenir : on repart à neuf
  retry = 0; const old = ws; ws = null; if (old) { old.onclose = null; old.close(); } if (login.hidden) connect();
});

/* ---------- Panneaux ---------- */
for (const [x, n] of [['-1,0', 'arrow-left'], ['0,-1', 'arrow-up'], ['0,1', 'arrow-down'], ['1,0', 'arrow-right']]) icon(document.querySelector(`[data-go="${x}"]`), n);
const hub = makeHub({ dialog: $('hub'), send, slider, choose: (uri) => choose(uri), toast: (...a) => toast(...a) });
$('voice').onclick = () => hub.open('voice'); $('voice').onkeydown = (e) => { if (e.key === 'Enter') hub.open('voice'); };
for (const [id, name] of [['back', 'chevron-left'], ['openMixer', 'sliders-horizontal'], ['openPad', 'mouse'], ['openSettings', 'ellipsis']]) icon($(id), name);
document.querySelectorAll('.round.shut').forEach((x) => icon(x, 'x'));
document.querySelectorAll('.shut').forEach((x) => { x.onclick = () => x.closest('dialog').close(); });
document.querySelectorAll('.sheet').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); }));
$('back').onclick = goBack; $('mute').onclick = () => send({ t: 'mute' });
now.onclick = () => { if (!st.media) return; player.showModal(); player.classList.toggle('sing', prefs.lyrics); paint(); followLyrics(true); wakeSing(); };

/* ---------- Paroles en direct ---------- */
const roll = $('lyrics').querySelector('.roll');
let song = { key: null, lines: [], synced: false }, line = -1, freeUntil = 0, auto = false;
icon($('lyricsBtn'), 'mic-vocal');
$('lyricsBtn').onclick = () => { prefs.lyrics = !prefs.lyrics; keep(); player.classList.toggle('sing', prefs.lyrics); wantLyrics(); followLyrics(true); wakeSing(); };
const songKey = () => (st.media ? `${st.media.title}|${st.media.artist}` : '');
function note(text, retry) { roll.className = 'roll note'; const p = document.createElement('p'); p.textContent = text; roll.replaceChildren(p); if (retry) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Réessayer'; b.onclick = () => { song = { key: null, lines: [], synced: false }; wantLyrics(true); }; roll.append(b); } }
function wantLyrics(again) {
  $('lyricsBtn').setAttribute('aria-pressed', prefs.lyrics);
  if (!prefs.lyrics || !player.open || song.key === songKey()) return;
  song = { key: songKey(), lines: [], synced: false }; line = -1; note('Recherche des paroles…'); if (!send({ t: 'lyrics', ...(again === true && { again: true }) })) song.key = null;
}
function gotLyrics(m) {
  if (m.key !== songKey()) return;
  song = { key: m.key, lines: m.lines ?? [], synced: !!m.synced }; line = tail = -1; freeUntil = 0;
  if (m.error) return note(m.error, true);
  if (m.instrumental) return note('Morceau instrumental, pas de paroles.');
  if (m.none || !song.lines.length) return note("Aucun service n'a les paroles de ce titre. Tu peux les coller sur le PC, dans Paramètres.", true);
  if (song.synced) fillIn(song.lines, st.media.dur);
  roll.className = `roll${song.synced ? ' synced' : ''}`;
  roll.replaceChildren(...song.lines.map((l, i) => {
    const x = document.createElement(song.synced ? 'button' : 'p'); if (!song.synced) x.textContent = l.text || '\u00a0';
    else {
      l.words_ = timing(l, song.lines[i + 1]?.t ?? st.media.dur ?? l.t + 5);
      if (!l.text) { x.className = 'gap'; x.setAttribute('aria-label', 'Sans paroles'); x.append(...[0, 1, 2].map(() => document.createElement('i'))); }
      else l.words_.forEach((w, k) => { const e = document.createElement('span'); e.className = 'w'; e.textContent = w.text; x.append(e, k < l.words_.length - 1 ? joined(l.text) : ''); });
    }
    if (song.synced) { x.type = 'button'; x.onclick = () => { const t = Math.max(0, l.t); st.media.pos = t; seenAt = Date.now(); freeUntil = 0; send({ t: 'seek', v: +t.toFixed(1) }); followLyrics(true); }; }
    return x;
  }));
  roll.scrollTop = 0; followLyrics(true);
}
// Faire défiler à la main laisse lire quelques secondes, puis ça reprend
for (const ev of ['touchmove', 'wheel']) roll.addEventListener(ev, () => { freeUntil = Date.now() + 4000; }, { passive: true });
function followLyrics(force) {
  if (!player.open || !prefs.lyrics || !song.synced || !st.media) return;
  const p = position() + .15; let i = -1; while (i + 1 < song.lines.length && song.lines[i + 1].t <= p) i++;
  const back = freeUntil && Date.now() > freeUntil; if (i === line && !force && !back) return;
  if (i !== line) {
    // Le dernier mot est encore chanté quand la phrase suivante arrive : l'ancienne phrase reste allumée jusqu'au bout
    const old = line, ends = song.lines[old]?.text && song.lines[old].words ? song.lines[old].words_.at(-1).b : 0; endTail(); roll.querySelectorAll('.on').forEach((x) => x.classList.remove('on')); if (i === old + 1 && ends > position()) { tail = old; roll.children[old].classList.add('on'); } line = i; const all = roll.children; for (let k = 0; k < all.length; k++) all[k].classList.toggle('past', k < i);
  }
  const x = roll.children[Math.max(0, i)]; if (i >= 0) x.classList.add('on');
  if (Date.now() < freeUntil) return; freeUntil = 0;
  roll.scrollTo({ top: x.offsetTop - roll.clientHeight * .36 + x.offsetHeight / 2, behavior: force === true ? 'auto' : 'smooth' });
}
// La ligne en cours se remplit mot par mot, à chaque image
let singing = 0, looked = 0;
const wakeSing = () => { singing ||= requestAnimationFrame(sing); };
let tail = -1; const endTail = () => { if (tail >= 0) roll.children[tail]?.classList.remove('on'); tail = -1; };
function sing(ms) {
  singing = 0; if (!player.open || !prefs.lyrics) return tellSing(false); wakeSing(); tellSing(true); // écran fermé : plus rien ne tourne
  if (ms - looked > 90) { looked = ms; followLyrics(); }
  if (!song.synced || line < 0 || !st.media) return;
  const p = position(), l = song.lines[line], kids = roll.children[line].children;
  if (tail >= 0) { const o = song.lines[tail]; if (!o || p > o.words_.at(-1).b + .15) endTail(); else light(o, roll.children[tail].children, p); }
  if (!l.text) { const w = l.words_[0], r = (p - w.a) / (w.b - w.a) * 3; for (let k = 0; k < 3; k++) kids[k].style.setProperty('--p', Math.max(0, Math.min(1, r - k)).toFixed(3)); return; }
  // Sans le temps exact de chaque mot, toute la ligne s'allume : un remplissage inventé serait en avance ou en retard sur la voix
  if (!l.words) { roll.children[line].classList.add('whole'); for (const n of kids) if (n.v !== 1) { n.v = 1; n.style.setProperty('--p', 1); } return; }
  light(l, kids, p);
}
function light(l, kids, p) {
  l.words_.forEach((w, k) => {
    const e = kids[k], v = Math.max(0, Math.min(1, (p - w.a) / (w.b - w.a))), now = v > 0 && v < 1; if (e.v !== v) { e.v = v; e.style.setProperty('--p', v.toFixed(3)); }
    if (e.now !== now) { e.now = now; e.classList.toggle('now-w', now); e.classList.toggle('held', now && w.b - w.a > .9); }
    // La lueur suit la voix : elle monte dès le début du mot et s'éteint juste après
    const g = p <= w.a ? 0 : p < w.b ? Math.min(1, (p - w.a) / .12) : Math.max(0, 1 - (p - w.b) / .4), G = g * (w.b - w.a > .9 ? 1.6 : 1); if (e.g !== G) { if (!e.g !== !G) e.classList.toggle('glow-w', !!G); e.g = G; e.style.setProperty('--g', G.toFixed(2)); }
  });
}
new ResizeObserver(() => followLyrics(true)).observe(roll);
$('openMixer').onclick = () => hub.open('mixer');
$('openSettings').onclick = () => $('settings').showModal();
function setLook(change) { look = { ...look, ...change }; drawLooks(); draw(); send({ t: 'look', look: change }); }
function drawLooks() {
  $('looks').replaceChildren(...LOOKS.map(([key, title, options]) => { const f = document.createElement('label'), s = document.createElement('select'); f.className = 'line'; s.append(...options.map(([v, t]) => new Option(t, v))); s.value = look[key]; s.onchange = () => setLook({ [key]: options[s.selectedIndex][0] }); f.append(title, s); return f; }));
  document.querySelectorAll('[data-look]').forEach((i) => { i.checked = look[i.dataset.look]; i.onchange = () => setLook({ [i.dataset.look]: i.checked }); });
}
/* Modifier la taille et la place depuis le téléphone */
$('edit').onclick = () => { $('settings').close(); guest = null; editing = ''; document.body.classList.add('edit'); draw(); };
$('doneEdit').onclick = () => { editing = null; document.body.classList.remove('edit'); draw(); };
function drawArrange(list) {
  const box = $('arrange'), i = list.findIndex((b) => b.id === editing), b = list[i];
  box.querySelector('p').textContent = b ? b.label || 'Bouton sans nom' : 'Glisse un bouton, ou touche-le pour changer sa taille';
  const sizes = box.querySelector('.sizes'); sizes.replaceChildren(segments(barOf(b) ? barSizes(barOf(b)) : SIZES, b?.size, (v) => { resize(list, b.id, v); draw(); send({ t: 'arrange', id: b.id, size: v }); })); if (!b) sizes.querySelectorAll('button').forEach((x) => { x.disabled = true; });
  box.querySelectorAll('[data-go]').forEach((x) => { x.disabled = !b; x.onclick = () => { const [dx, dy] = x.dataset.go.split(',').map(Number), n = stepOf(b), p = layout(list, cols)[b.id]; putAt(list, b, [p[0] + dx * n, p[1] + dy * n]); }; });
}
function putAt(list, b, at) { keepPlaces(list, cols, settle(list, cols, b.id, at)); draw(); send({ t: 'arrange', id: b.id, cols, at: list.find((x) => x.id === b.id).pos[cols] }); }
// Glisser un bouton du doigt, en mode modification
function movable(k, b, list) {
  k.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const start = layout(list, cols), rule = ruler(grid, list, start, k), box = k.getBoundingClientRect(), off = [e.clientX - box.left, e.clientY - box.top]; let at = null;
    k.setPointerCapture(e.pointerId);
    const move = (m) => {
      if (!at && Math.hypot(m.clientX - e.clientX, m.clientY - e.clientY) < 8) return;
      const edge = grid.getBoundingClientRect(); if (m.clientY > edge.bottom - 40) grid.scrollTop += 8; else if (m.clientY < edge.top + 30) grid.scrollTop -= 8;
      at = rule.cell(m.clientX - off[0], m.clientY - off[1]); k.classList.add('held'); setCells(grid, list, settle(list, cols, b.id, at));
    };
    const end = (m) => { k.removeEventListener('pointermove', move); k.removeEventListener('pointerup', end); k.removeEventListener('pointercancel', end); k.classList.remove('held'); if (!at) return; editing = b.id; k.onclick = null; if (m.type === 'pointerup') putAt(list, b, at); else draw(); };
    k.addEventListener('pointermove', move); k.addEventListener('pointerup', end); k.addEventListener('pointercancel', end);
  });
}
document.querySelectorAll('[data-set]').forEach((i) => { i.checked = prefs[i.dataset.set]; i.onchange = () => { prefs[i.dataset.set] = i.checked; keep(); paint(); fit(); }; });
$('logout').onclick = async () => { $('settings').close(); await logout(); trail = []; const old = ws; ws = null; if (old) { old.onclose = null; old.close(); } connect(); };
if (!standalone && document.documentElement.requestFullscreen && navigator.maxTouchPoints > 0) {
  $('full').hidden = false; const enter = () => document.documentElement.requestFullscreen().catch(() => {});
  $('full').onclick = () => { $('settings').close(); prefs.full = !document.fullscreenElement; keep(); if (prefs.full) enter(); else document.exitFullscreen().catch(() => {}); };
  // Le navigateur n'accepte le plein écran qu'après un geste : on le reprend au premier appui
  if (prefs.full) document.addEventListener('click', () => { if (!document.fullscreenElement) enter(); }, { once: true });
}

if (mobile && !standalone) { $('addHome').hidden = false; $('addHome').onclick = () => { $('settings').close(); showInstall(); }; }

/* ---------- Souris et clavier ---------- */
$('openPad').onclick = () => $('pad').showModal();
{
  const s = $('surface'), pts = new Map(); let moved = 0, most = 0, t0 = 0, dx = 0, dy = 0, sy = 0, frame = 0;
  const flush = () => { frame = 0; if (dx || dy) { send({ t: 'move', x: dx, y: dy }); dx = dy = 0; } if (Math.abs(sy) >= 1) { send({ t: 'scroll', v: Math.round(sy * 4) }); sy = 0; } };
  s.addEventListener('pointerdown', (e) => { s.setPointerCapture(e.pointerId); if (!pts.size) { moved = 0; most = 0; t0 = Date.now(); } pts.set(e.pointerId, [e.clientX, e.clientY]); most = Math.max(most, pts.size); });
  s.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const x = e.clientX - p[0], y = e.clientY - p[1]; pts.set(e.pointerId, [e.clientX, e.clientY]); moved += Math.abs(x) + Math.abs(y);
    if (pts.size > 1) sy += y / pts.size; else if (most === 1) { const f = 1.3 + Math.min(2.2, Math.hypot(x, y) / 9); dx += x * f; dy += y * f; }
    frame ||= setTimeout(flush, 16);
  });
  const up = (e) => { if (!pts.delete(e.pointerId) || pts.size) return; if (moved < 9 && Date.now() - t0 < 350) send({ t: 'click', b: most > 1 ? 'right' : 'left' }); };
  s.addEventListener('pointerup', up); s.addEventListener('pointercancel', (e) => pts.delete(e.pointerId));
}
document.querySelectorAll('[data-click]').forEach((x) => { x.onclick = () => send({ t: 'click', b: x.dataset.click }); });
icon($('typing').querySelector('button'), 'arrow-up');
$('typing').onsubmit = (e) => { e.preventDefault(); const i = $('typing').querySelector('input'); if (i.value && send({ t: 'type', text: i.value })) i.value = ''; };
$('pad').querySelector('.pkeys').append(...[['ENTREE', 'Entrée'], ['RETOUR', 'Effacer'], ['ESPACE', 'Espace'], ['ECHAP', 'Échap'], ['WIN', 'Windows']].map(([k, n]) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = n; x.onclick = () => send({ t: 'key', k }); return x; }));

/* ---------- Glisser : page suivante ou précédente, ou sortir d'un dossier depuis le bord gauche ---------- */
let sx = 0, sY = 0;
let sOk = false;
deck.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sY = e.touches[0].clientY; sOk = e.touches.length === 1 && editing === null && !e.target.closest('.slider'); }, { passive: true });
deck.addEventListener('touchend', (e) => {
  const t = e.changedTouches[0], dx = t.clientX - sx; if (!sOk || Math.abs(dx) < 70 || Math.abs(t.clientY - sY) > 60) return;
  if (sx < 34 && dx > 0 && (guest || folderOpen())) { e.preventDefault(); return goBack(); }
  if (!guest && !folderOpen() && pages(buttons).length > 1) { e.preventDefault(); turn(dx < 0 ? 'next' : 'prev'); } // glisser change de page
}, { passive: false });
new ResizeObserver(fit).observe(grid);
document.addEventListener('contextmenu', (e) => e.preventDefault());
forgetIfAsked().then(connect);
