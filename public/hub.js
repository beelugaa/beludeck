// Écrans des extensions sur le téléphone : musique, salon vocal, Twitch, sons, OBS.
import { tr } from './i18n.js';
import { glyph, clockText, segments } from './keycap.js';
import { EXTENSIONS, PANELS } from './ext.js';
const el = (tag, cls = '', text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; if (tag === 'button') e.type = 'button'; return e; };
const NAMES = { music: 'Spotify', voice: 'Vocal', twitch: 'Twitch', sounds: 'Sons', obs: 'OBS', video: 'YouTube', kick: 'Kick', notes: 'Notifications', mixer: 'Volume des applis' };
const note = (text) => el('p', 'say', text);

export function makeHub({ dialog, send, slider, toast, choose }) {
  const body = dialog.querySelector('.body');
  let ext = {}, tab = null, voice = null, obs = null, obsAt = 0, sounds = null, soundsAt = 0, tw = null, twAt = 0, kk = null, kkAt = 0, vid = null, vidAt = 0, vidVol = null, volAt = 0, chat = [], lib = {}, what = 'playlists', rows = new Map(), song = null, open = null, titles = new Map(), playing = '', dirs = new Set(), query = '', typing = 0, notes = { on: false, list: [] }, apps = null, level = { v: 0, muted: false };
  try { dirs = new Set(JSON.parse(localStorage.getItem('dossiers') ?? '[]')); } catch { /* rien de gardé */ }
  const swap = (b, name) => { if (b.dataset.i !== name) { b.dataset.i = name; b.replaceChildren(glyph(name)); } };
  const put = (cls, ...kids) => { if (body.dataset.kind !== cls) { body.dataset.kind = cls; body.className = `body ${cls}`; rows = new Map(); body.replaceChildren(...kids); return true; } return false; };

  /* ---------- Salon vocal ---------- */
  function person(m) {
    const r = el('div', 'person'), face = el('span', 'face'), name = el('b'), marks = el('span', 'marks'); r.append(face, name, marks);
    if (!m.me) { const mute = el('button', 'round'), s = el('div', 'slider'); s.setAttribute('aria-label', `Volume de ${m.name}`); r.append(mute, s); r.ctl = slider(s, (v) => send({ t: 'person', id: m.id, v: Math.round(v * 200) }), { text: (v) => `${Math.round(v * 200)} %` }); r.mute = mute; mute.onclick = () => send({ t: 'person', id: m.id, mute: !r.m.muted }); r.bar = s; }
    return r;
  }
  function drawVoice() {
    const v = voice;
    if (!v?.configured) { put('voice-off', note('Relie Discord sur le PC, dans Extensions, pour voir ton salon vocal ici.')); return; }
    if (!v.linked) { put('voice-shut', note("Discord n'est pas ouvert sur le PC.")); return; }
    if (!v.channel) { put('voice-none', note("Tu n'es dans aucun salon vocal. Rejoins-en un et il s'affiche ici.")); return; }
    if (put('voice', el('h3'), el('div', 'people'), el('div', 'mine'))) {
      for (const [cmd, icon, label] of [['mute', 'mic', 'Micro'], ['deafen', 'headphones', 'Casque'], ['hangup', 'phone-off', 'Quitter']]) { const b = el('button', 'act'); b.dataset.cmd = cmd; b.append(glyph(icon), el('span', '', label)); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'discord', cmd }); }; body.lastChild.append(b); }
    }
    const [title, people, mine] = body.children; title.textContent = v.channel;
    for (const [cmd, on, a, b] of [['mute', v.mute, 'mic', 'mic-off'], ['deafen', v.deaf, 'headphones', 'headphone-off']]) { const x = mine.querySelector(`[data-cmd=${cmd}]`); x.classList.toggle('cut', on); x.setAttribute('aria-pressed', on); const want = on ? b : a; if (x.dataset.i !== want) { x.dataset.i = want; x.replaceChild(glyph(want), x.firstChild); } }
    const ids = new Set(v.members.map((m) => m.id)); for (const [id, r] of rows) if (!ids.has(id)) { r.remove(); rows.delete(id); }
    v.members.forEach((m, i) => {
      let r = rows.get(m.id); if (!r) { r = person(m); rows.set(m.id, r); } r.m = m; if (people.children[i] !== r) people.insertBefore(r, people.children[i] ?? null);
      r.classList.toggle('talk', m.talk); r.children[1].textContent = m.me ? tr(`${m.name} (toi)`) : m.name;
      const face = `${m.avatar}|${m.name}`; if (r.face !== face) { r.face = face; const f = r.firstChild; f.replaceChildren(m.name.trim()[0]?.toUpperCase() ?? '?'); if (m.avatar) { const p = el('img'); p.alt = ''; p.referrerPolicy = 'no-referrer'; p.onerror = () => p.remove(); p.src = `https://cdn.discordapp.com/avatars/${m.id}/${m.avatar}.png?size=80`; f.append(p); } }
      const marks = `${m.mic}${m.ear}`; if (r.marks !== marks) { r.marks = marks; r.children[2].replaceChildren(...(m.mic ? [] : [glyph('mic-off')]), ...(m.ear ? [] : [glyph('headphone-off')])); }
      if (r.ctl) { r.ctl.set(m.volume / 200); r.bar.classList.toggle('off', m.muted); r.mute.classList.toggle('on', m.muted); r.mute.setAttribute('aria-label', m.muted ? `Remettre le son de ${m.name}` : `Couper ${m.name}, pour toi`); swap(r.mute, m.muted ? 'volume-x' : 'volume-2'); }
    });
  }

  /* ---------- OBS ---------- */
  let sure = 0;
  const lasted = (r) => clockText(r.for + (r.on && !r.paused ? (Date.now() - obsAt) / 1000 : 0));
  function drawObs() {
    const o = obs;
    if (!o?.configured) { put('obs-off', note('Relie OBS sur le PC, dans Extensions.')); return; }
    if (!o.linked) { put('obs-shut', note(o.error || "OBS n'est pas ouvert sur le PC.")); return; }
    if (put('obs', el('div', 'big2'), el('div', 'mine'), el('h3', '', 'Scènes'), el('div', 'scenes'), el('h3', '', 'Son'), el('div', 'sounds'))) {
      for (const [cmd, icon] of [['stream', 'radio'], ['record', 'circle-dot']]) { const b = el('button', 'live'); b.dataset.cmd = cmd; b.append(glyph(icon), el('b'), el('span')); body.children[0].append(b); }
      body.querySelector('[data-cmd=stream]').onclick = () => { navigator.vibrate?.(12); if (Date.now() < sure) { sure = 0; send({ t: 'obs', cmd: 'stream' }); } else { sure = Date.now() + 3000; setTimeout(drawObs, 3050); } drawObs(); };
      body.querySelector('[data-cmd=record]').onclick = () => { navigator.vibrate?.(12); send({ t: 'obs', cmd: 'record' }); };
      for (const [cmd, icon, label] of [['pause', 'pause', 'Pause'], ['replay', 'clapperboard', 'Clip'], ['cam', 'video', 'Caméra']]) { const b = el('button', 'act'); b.dataset.cmd = cmd; b.append(glyph(icon), el('span', '', label)); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'obs', cmd }); }; body.children[1].append(b); }
    }
    const at = (c) => body.querySelector(`[data-cmd=${c}]`), asking = Date.now() < sure;
    at('stream').classList.toggle('on', o.stream.on); at('stream').classList.toggle('ask', asking); at('stream').children[1].textContent = asking ? 'Appuie encore' : o.stream.on ? 'En direct' : 'Lancer le live'; at('stream').children[2].textContent = asking ? (o.stream.on ? 'pour arrêter' : 'pour lancer') : o.stream.on ? lasted(o.stream) : '';
    at('record').classList.toggle('on', o.record.on); at('record').children[1].textContent = o.record.paused ? 'En pause' : o.record.on ? 'Enregistre' : 'Enregistrer'; at('record').children[2].textContent = o.record.on ? lasted(o.record) : '';
    at('pause').hidden = !o.record.on; at('pause').classList.toggle('lit', o.record.paused); at('replay').hidden = o.replay === null; at('replay').classList.toggle('lit', !!o.replay); at('replay').lastChild.textContent = o.replay ? 'Garder le clip' : 'Activer les clips'; at('cam').hidden = o.cam === null; at('cam').classList.toggle('lit', !!o.cam);
    body.children[1].hidden = [...body.children[1].children].every((x) => x.hidden);
    const key = JSON.stringify([o.scene, o.scenes, o.inputs]); if (body.keyed === key && body.children[3].children.length) return; body.keyed = key;
    body.children[3].replaceChildren(...o.scenes.map((s) => { const b = el('button', s === o.scene ? 'on' : '', s); b.setAttribute('aria-pressed', s === o.scene); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'obs', cmd: 'scene', name: s }); }; return b; }));
    body.children[4].hidden = !o.inputs.length;
    body.children[5].replaceChildren(...o.inputs.map((i) => { const b = el('button', i.muted ? 'cut' : ''); b.setAttribute('aria-pressed', i.muted); b.append(glyph(i.muted ? 'volume-x' : 'volume-2'), el('span', '', i.name), el('small', '', i.muted ? 'Coupé' : 'Actif')); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'obs', cmd: 'input', name: i.name }); }; return b; }));
  }

  /* ---------- Spotify : playlists et file d'attente ---------- */
  const askMusic = () => { lib[what] = null; send({ t: 'library', what, ...(what === 'search' && { q: query }) }); };
  const show = (v) => { what = v; open = song = null; body.scrollTop = 0; askMusic(); draw(); };
  // Champ de recherche : les résultats suivent la frappe, sans demander à chaque lettre
  function searchBox() {
    const f = el('form', 'find'), i = Object.assign(el('input'), { placeholder: 'Chercher un titre, un artiste, un album', maxLength: 120, ariaLabel: 'Chercher sur Spotify', autocomplete: 'off', enterKeyHint: 'search', value: query }), x = Object.assign(el('button', 'round'), { ariaLabel: 'Effacer' }); x.append(glyph('x')); x.hidden = !query; f.append(glyph('search'), i, x);
    const go = () => { clearTimeout(typing); const q = i.value.trim(); x.hidden = !i.value; if (q === query) return; query = q; if (q.length > 1) show('search'); else if (what === 'search') show('playlists'); };
    i.oninput = () => { x.hidden = !i.value; clearTimeout(typing); typing = setTimeout(go, i.value.trim() ? 450 : 0); }; f.onsubmit = (e) => { e.preventDefault(); go(); i.blur(); }; x.onclick = () => { i.value = ''; go(); i.focus(); }; return f;
  }
  function drawMusic() {
    if (put('music', searchBox(), el('div', 'tabs'), el('div', 'songs'))) body.keyed = '';
    body.children[1].replaceChildren(segments([['playlists', 'Playlists'], ['artists', 'Abonnements'], ['queue', "File d'attente"]], what, (v) => { query = ''; body.querySelector('.find input').value = ''; body.querySelector('.find .round').hidden = true; show(v); }));
    const r = lib[what], box = body.children[2], key = JSON.stringify([what, r]); if (body.keyed === key) return; body.keyed = key;
    if (!r) return box.replaceChildren(note('Chargement…')); if (r.scope) { const b = el('button', 'wide', 'Autoriser sur le PC'); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'spotifyok' }); }; return box.replaceChildren(note(r.error), b); } if (r.error) return box.replaceChildren(note(r.error));
    if (what === 'search') { const part = (t, l, f) => (l.length ? [el('h3', '', t), ...l.map(f)] : []), all = [...part('Titres', r.list, (t, i) => songRow(t, i, t.uri)), ...part('Artistes', r.artists, listed), ...part('Albums', r.albums, listed)]; return box.replaceChildren(...(all.length ? all : [note('Rien trouvé. Essaie avec un autre mot.')])); }
    const list = what === 'playlists' && r.likes ? [{ ...r.likes, title: tr(r.likes.title) }, ...r.list] : r.list; if (!list.length) return box.replaceChildren(note({ queue: 'Rien ne suit pour le moment.', artists: "Tu n'es abonné à aucun artiste." }[what] ?? 'Aucune playlist.'));
    box.replaceChildren(...(what === 'queue' ? list.map(queued) : list.map(listed)));
  }
  const rowOf = (t, sub, icon = 'music') => { const b = el('button', 'song'), p = el('span', 'pic'), w = el('span', 'words'); if (t.img) { const i = el('img'); i.src = t.img; i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; p.append(i); } else p.append(glyph(icon)); w.append(el('b', '', t.title)); if (sub) w.append(el('small', '', sub)); b.append(p, w); return b; };
  // Une ligne qui s'ouvre et se referme : « more » est ce qu'elle cache
  function folding(cls, head, more, isOpen, toggle) {
    const box = el('div', `fold ${cls}`), inner = el('div'), wrap = el('div', 'more'); inner.append(...more); wrap.append(inner); box.append(head, wrap);
    const set = (on) => { box.classList.toggle('open', on); head.setAttribute('aria-expanded', on); wrap.inert = !on; }; set(isOpen); box.set_ = set;
    head.onclick = () => { navigator.vibrate?.(12); const on = !box.classList.contains('open'); toggle(on, box); set(on); }; return box;
  }
  const doing = (icon, text, run) => { const b = el('button', 'act'); b.append(glyph(icon), el('span', '', text)); b.onclick = () => { navigator.vibrate?.(12); b.disabled = true; setTimeout(() => { b.disabled = false; }, 1500); run(); }; return b; };
  // Un titre : le toucher l'agrandit, avec de quoi le lancer ou le liker. « from » : la playlist d'où il vient, sinon la file d'attente.
  const showLove = (b, on) => { b.classList.toggle('lit', on); b.setAttribute('aria-pressed', on); b.lastChild.textContent = on ? 'Liké' : 'Liker'; };
  function songRow(t, i, from) {
    const id = `${t.uri}|${i}|${from ?? ''}`, acts = el('div', 'acts'), love = el('button', 'act love'); love.dataset.uri = t.uri; love.append(glyph('heart'), el('span')); showLove(love, !!t.liked); love.onclick = () => { navigator.vibrate?.(12); send({ t: 'love', uri: t.uri, on: !t.liked }); };
    acts.append(doing('play', 'Lire', () => send(from === t.uri ? { t: 'playlist', uri: t.uri } : from ? { t: 'playlist', uri: from, at: t.uri } : { t: 'track', uri: t.uri })), love, ...(from ? [doing('list-music', 'À suivre', () => send({ t: 'next', uri: t.uri }))] : []), doing('plus', 'Playlist', () => choose(t.uri)));
    const info = [t.album, t.dur ? clockText(t.dur) : ''].filter(Boolean).join(', ');
    return folding('track', rowOf(t, t.artist), [...(info ? [el('small', 'info', info)] : []), acts], song === id, (on, box) => { body.querySelectorAll('.track.open').forEach((x) => x !== box && x.set_(false)); song = on ? id : null; });
  }
  const queued = (t, i) => songRow(t, i);
  // Playlist : se déplie avec ses boutons, puis ses titres
  const askTracks = (uri, offset) => { const x = titles.get(uri) ?? { list: [], next: 0 }; if (x.wait) return; x.wait = true; delete x.error; titles.set(uri, x); send({ t: 'tracks', uri, offset }); };
  function fillTracks(box, from = 0) {
    const uri = box.dataset.uri, x = titles.get(uri), l = box.querySelector('.tracks'); if (!from) l.replaceChildren(); l.querySelector('.after')?.remove(); if (!x) return;
    l.append(...x.list.slice(from).flatMap((t, i) => [...(t.head ? [el('h3', '', t.head)] : []), songRow(t, from + i, uri)])); let end = null;
    if (x.error) end = el('p', 'after', x.error); else if (x.wait) end = el('p', 'after', 'Chargement des titres…'); else if (x.next !== null) { end = el('button', 'after', 'Voir la suite'); end.onclick = () => { askTracks(uri, x.next); fillTracks(box, x.list.length); }; more.observe(end); } else if (!x.list.length) end = el('p', 'after', uri.startsWith('spotify:playlist:') ? 'Cette playlist est vide.' : 'Aucun titre pour le moment.'); if (end) l.append(end);
  }
  // En arrivant en bas, la suite se charge toute seule
  const more = new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting && e.target.closest('.plist')?.classList.contains('open')) { more.unobserve(e.target); e.target.click(); } }), { root: body, rootMargin: '200px' });
  function listed(t) {
    if (!t.items) {
      const head = rowOf(t, t.n ? `${t.n} titre${t.n > 1 ? 's' : ''}` : t.by ?? '', t.uri === 'spotify:likes' ? 'heart' : t.uri.startsWith('spotify:artist:') ? 'user' : 'music'), arrow = glyph('chevron-left'), acts = el('div', 'acts'); arrow.classList.add('arrow'); head.append(arrow);
      acts.append(doing('play', 'Lire', () => send({ t: 'playlist', uri: t.uri, shuffle: false })), doing('shuffle', 'Aléatoire', () => send({ t: 'playlist', uri: t.uri, shuffle: true }))); if (t.own) acts.append(doing('audio-lines', 'Mixer', () => send({ t: 'playlist', uri: t.uri, how: 'mix' })));
      const box = folding('plist', head, [acts, el('div', 'tracks')], open === t.uri, (on, me) => {
        open = on ? t.uri : null; song = null; if (!on) return; body.querySelectorAll('.plist.open').forEach((x) => x !== me && x.set_(false));
        if (!titles.has(t.uri) || titles.get(t.uri).error) { titles.delete(t.uri); askTracks(t.uri, 0); } fillTracks(me); setTimeout(() => { if (me.isConnected && head.getBoundingClientRect().top < body.getBoundingClientRect().top) head.scrollIntoView({ block: 'start' }); }, 260);
      });
      box.classList.toggle('likes', t.uri === 'spotify:likes'); box.classList.toggle('artist', t.uri.startsWith('spotify:artist:'));
      box.dataset.uri = t.uri; if (open === t.uri) fillTracks(box); return box;
    }
    const count = (l) => l.reduce((n, x) => n + (x.items ? count(x.items) : 1), 0), n = count(t.items), head = rowOf(t, `${n} playlist${n > 1 ? 's' : ''}`, 'folder'), arrow = glyph('chevron-left'); arrow.classList.add('arrow'); head.append(arrow);
    return folding('dir', head, t.items.map(listed), dirs.has(t.id), (on) => { dirs[on ? 'add' : 'delete'](t.id); try { localStorage.setItem('dossiers', JSON.stringify([...dirs])); } catch { /* pas gardé */ } });
  }

  /* ---------- Volume de chaque appli ---------- */
  function volRow(label, face, move, mute) { const r = el('div', 'vrow'), s = el('div', 'slider'), m = el('button', 'round'), pic = el('span', 'vpic'), name = el('b', '', label); pic.append(face); s.setAttribute('aria-label', label); m.onclick = () => { navigator.vibrate?.(12); mute(); }; r.append(pic, name, s, m); r.ctl = slider(s, move); r.bar = s; r.cut = m; return r; }
  function setVol(r, v, muted, label) { r.ctl.set(v); r.bar.classList.toggle('off', muted); r.cut.classList.toggle('on', muted); r.cut.setAttribute('aria-label', muted ? `Remettre le son de ${label}` : `Couper ${label}`); swap(r.cut, muted ? 'volume-x' : 'volume-2'); }
  function drawMixer() {
    if (put('mixer', el('div'), el('div', 'vapps'))) { const all = volRow('Tout le PC', glyph('monitor'), (v) => { level.v = v; send({ t: 'volume', v: +v.toFixed(3) }); }, () => send({ t: 'mute' })); all.classList.add('main'); body.firstChild.append(all); body.all = all; body.keyed = null; }
    setVol(body.all, level.v, level.muted, tr('le PC')); const box = body.children[1]; if (!apps) { if (!box.children.length) box.append(note('Chargement…')); return; }
    const key = JSON.stringify(apps.map((a) => [a.name, a.label, a.icon])); if (body.keyed !== key) { body.keyed = key; box.replaceChildren(...(apps.length ? apps.map((a) => { let face = glyph('app-window'); if (a.icon) { face = el('img'); face.src = `/icones/${a.icon}`; face.alt = ''; } return volRow(a.label, face, (v) => send({ t: 'appvolume', p: a.name, v: +v.toFixed(3) }), () => { send({ t: 'appmute', p: a.name }); setTimeout(() => send({ t: 'mixer' }), 200); }); }) : [note('Aucune appli ne fait de son en ce moment.')])); }
    apps.forEach((a, i) => box.children[i].ctl && setVol(box.children[i], a.volume, a.muted, a.label));
  }
  setInterval(() => { if (dialog.open && tab === 'mixer') send({ t: 'mixer' }); }, 1500);

  /* ---------- Notifications Discord ---------- */
  const ago = (t) => { const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? "À l'instant" : m < 60 ? `Il y a ${m} min` : `Il y a ${Math.floor(m / 60)} h`; };
  function drawNotes() {
    if (!notes.on) return void put('notes-off', note('Active « Notifications Discord » dans les réglages de cet appareil.')); if (!notes.list.length) return void put('notes-none', note('Rien de nouveau pour le moment.'));
    if (put('notes')) body.keyed = ''; const key = notes.list.map((n) => n.id).join() + Math.floor(Date.now() / 60000); if (body.keyed === key) return; body.keyed = key;
    body.replaceChildren(...notes.list.map((n) => { const b = el(n.channel ? 'button' : 'div', 'nrow'), face = el('span', 'face', n.title[0]?.toUpperCase() ?? '?'), w = el('span', 'words'); if (n.icon) { const i = el('img'); i.alt = ''; i.referrerPolicy = 'no-referrer'; i.onerror = () => i.remove(); i.src = n.icon; face.append(i); } w.append(el('b', '', n.title), el('span', 'ntext', n.body), el('small', '', ago(n.at))); b.append(face, w); if (n.channel) { b.append(glyph('monitor')); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'goto', id: n.id }); }; } return b; }));
  }

  /* ---------- Table de sons ---------- */
  function drawSounds() {
    if (!sounds?.list.length) { put('sounds-none', note('Ajoute des sons sur le PC, dans Extensions, Table de sons.')); return; }
    if (put('pads', el('div', 'pads'), el('button', 'wide', 'Tout couper'))) { body.keyed = ''; body.children[1].onclick = () => send({ t: 'hush' }); }
    const key = JSON.stringify(sounds.list.map((s) => [s.id, s.name, s.color])); if (body.keyed !== key) { body.keyed = key; body.children[0].replaceChildren(...sounds.list.map((s) => { const b = el('button', `pad c-${s.color}`); b.append(el('i'), el('span', '', s.name)); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'pad', id: s.id }); }; return b; })); }
    sounds.list.forEach((s, i) => { const b = body.children[0].children[i], bar = b.firstChild, on = s.dur !== undefined; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); const sig = on ? `${s.at}|${soundsAt}` : ''; if (b.sig === sig) return; b.sig = sig; bar.getAnimations().forEach((a) => a.cancel()); if (on && s.dur) bar.animate([{ width: `${Math.min(100, (s.at / s.dur) * 100)}%` }, { width: '100%' }], { duration: Math.max(1, (s.dur - s.at) * 1000), fill: 'forwards' }); });
  }

  /* ---------- Twitch ---------- */
  const line = (m) => { const p = el('p'), b = el('b', '', m.name); if (m.color) b.style.color = `color-mix(in srgb, ${m.color} 65%, #fff)`; p.dataset.id = m.id; p.append(b, ` ${m.text}`); return p; };
  function drawTwitch() {
    if (!tw?.linked) { put('tw-off', note(tw?.error || 'Relie ta chaîne Twitch sur le PC, dans Extensions.')); return; }
    if (put('twitch', el('div', 'tstate'), el('div', 'mine'), el('form', 'tform'), el('div', 'chat'), el('form', 'say2'))) {
      for (const [cmd, icon, label] of [['clip', 'clapperboard', 'Clip'], ['marker', 'bookmark', 'Marquer'], ['edit', 'pencil', 'Titre']]) { const b = el('button', 'act'); b.dataset.cmd = cmd; b.append(glyph(icon), el('span', '', label)); b.onclick = () => { navigator.vibrate?.(12); if (cmd !== 'edit') return send({ t: 'twitch', cmd }); const f = body.children[2]; f.hidden = !f.hidden; if (!f.hidden) { f[0].value = tw.title; f[1].value = tw.game; } b.classList.toggle('lit', !f.hidden); }; body.children[1].append(b); }
      const f = body.children[2]; f.hidden = true; for (const [t, n] of [['Titre du live', 140], ['Catégorie', 100]]) f.append(Object.assign(el('input'), { placeholder: t, maxLength: n, ariaLabel: t, autocomplete: 'off' })); f.append(Object.assign(el('button', 'wide strong', 'Changer'), { type: 'submit' }));
      f.onsubmit = (e) => { e.preventDefault(); send({ t: 'twitch', cmd: 'title', title: f[0].value !== tw.title ? f[0].value : '', game: f[1].value !== tw.game ? f[1].value : '' }); f.hidden = true; body.querySelector('[data-cmd=edit]').classList.remove('lit'); };
      const s = body.children[4], i = Object.assign(el('input'), { placeholder: 'Écrire dans le chat', maxLength: 500, ariaLabel: 'Message', autocomplete: 'off' }), go = Object.assign(el('button', 'round'), { type: 'submit', ariaLabel: 'Envoyer' }); go.append(glyph('arrow-up')); s.append(i, go); s.onsubmit = (e) => { e.preventDefault(); if (i.value.trim() && send({ t: 'twitch', cmd: 'say', text: i.value })) i.value = ''; }; body.children[3].replaceChildren(...chat.map(line)); requestAnimationFrame(() => { body.children[3].scrollTop = 1e9; });
    }
    const l = tw.live, st2 = body.children[0]; st2.classList.toggle('on', !!l); const text = l ? `${l.viewers} spectateur${l.viewers > 1 ? 's' : ''}, ${clockText(l.for + (Date.now() - twAt) / 1000)}` : 'Hors ligne';
    if (st2.dataset.k !== text + tw.title + tw.game) { st2.dataset.k = text + tw.title + tw.game; st2.replaceChildren(el('b', '', text), el('small', '', [tw.title, tw.game].filter(Boolean).join(' / '))); }
    const box = body.children[3]; if (!chat.length && !box.querySelector('.say')) box.replaceChildren(note(tw.chatOn ? 'Le chat est calme pour le moment.' : 'Connexion au chat…')); else if (!chat.length) box.firstChild.textContent = tw.chatOn ? 'Le chat est calme pour le moment.' : 'Connexion au chat…';
  }
  function gotChat(m) {
    if (m.list) chat = m.list; if (m.add) chat = [...chat, m.add].slice(-80); if (m.del) chat = chat.filter((x) => x.id !== m.del); if (!dialog.open || tab !== 'twitch' || body.dataset.kind !== 'twitch') return;
    const box = body.children[3], low = box.scrollHeight - box.scrollTop - box.clientHeight < 60; if (m.add) { box.querySelector('.say')?.remove(); box.append(line(m.add)); while (box.children.length > 80) box.firstChild.remove(); } else box.replaceChildren(...chat.map(line)); if (low) box.scrollTop = 1e9; draw();
  }

  /* ---------- Kick ---------- */
  function drawKick() {
    if (!kk?.linked) { put('kick-off', note(kk?.error || 'Relie ta chaîne Kick sur le PC, dans Extensions.')); return; }
    if (put('kick', el('div', 'tstate'), el('div', 'mine'), el('form', 'tform'), el('form', 'say2'))) {
      const [, mine, f, s] = body.children, open = el('button', 'act'), edit = el('button', 'act'), field = (t, n) => Object.assign(el('input'), { placeholder: t, maxLength: n, ariaLabel: t, autocomplete: 'off' });
      open.append(glyph('message-circle'), el('span', '', 'Lire le chat')); open.onclick = () => { if (kk.slug) window.open(`https://kick.com/popout/${kk.slug}/chat`, '_blank', 'noopener'); };
      edit.append(glyph('pencil'), el('span', '', 'Titre')); edit.onclick = () => { navigator.vibrate?.(12); f.hidden = !f.hidden; if (!f.hidden) { f[0].value = kk.title; f[1].value = kk.game; } edit.classList.toggle('lit', !f.hidden); }; mine.append(open, edit);
      f.hidden = true; f.append(field('Titre du live', 140), field('Catégorie', 100), Object.assign(el('button', 'wide strong', 'Changer'), { type: 'submit' })); f.onsubmit = (e) => { e.preventDefault(); send({ t: 'kick', cmd: 'title', title: f[0].value !== kk.title ? f[0].value : '', game: f[1].value !== kk.game ? f[1].value : '' }); f.hidden = true; edit.classList.remove('lit'); };
      const i = field('Écrire dans le chat', 500), go = Object.assign(el('button', 'round'), { type: 'submit', ariaLabel: 'Envoyer' }); go.append(glyph('arrow-up')); s.append(i, go); s.onsubmit = (e) => { e.preventDefault(); if (i.value.trim() && send({ t: 'kick', cmd: 'say', text: i.value })) i.value = ''; };
    }
    const l = kk.live, box = body.children[0], text = l ? `${l.viewers} spectateur${l.viewers > 1 ? 's' : ''}, ${clockText(l.for + (Date.now() - kkAt) / 1000)}` : 'Hors ligne', more = kk.error || [kk.title, kk.game].filter(Boolean).join(' / '); box.classList.toggle('on', !!l); if (box.dataset.k !== text + more) { box.dataset.k = text + more; box.replaceChildren(el('b', '', text), el('small', '', more)); }
  }

  /* ---------- YouTube et les autres vidéos du navigateur ---------- */
  function drawVideo() {
    if (put('video', el('div', 'vshot'), el('b', 'vtitle'), el('small', 'vby'), el('div', 'slider vseek'), el('div', 'vtime'), el('div', 'vkeys'), el('div', 'vvol'), el('form', 'say2'))) {
      const [, , , seek, , keys, vol, find] = body.children; seek.setAttribute('aria-label', 'Position dans la vidéo'); seek.ctl = slider(seek, (v) => { if (!vid?.dur) return; vid.pos = v * vid.dur; vidAt = Date.now(); send({ t: 'video', cmd: 'seek', v: +(v * vid.dur).toFixed(1) }); }, { live: false, text: () => '' });
      for (const [cmd, icon, label] of [['prev', 'skip-back', 'Vidéo précédente'], ['back', 'rotate-ccw', 'Reculer de 10 s'], ['playpause', 'play', 'Lecture ou pause'], ['forward', 'rotate-cw', 'Avancer de 10 s'], ['next', 'skip-forward', 'Vidéo suivante']]) { const b = el('button', cmd === 'playpause' ? 'round main' : 'round'); b.dataset.cmd = cmd; b.append(glyph(icon)); b.dataset.i = icon; b.setAttribute('aria-label', label); b.onclick = () => { navigator.vibrate?.(12); send({ t: 'video', cmd }); }; keys.append(b); }
      const s = el('div', 'slider'); s.setAttribute('aria-label', 'Volume du navigateur'); vol.append(glyph('volume-2'), s); vol.ctl = slider(s, (v) => { vidVol = v; volAt = Date.now(); send({ t: 'video', cmd: 'volume', v: +v.toFixed(2) }); });
      const i = Object.assign(el('input'), { placeholder: 'Chercher sur YouTube', maxLength: 200, ariaLabel: 'Chercher sur YouTube', autocomplete: 'off', enterKeyHint: 'search' }), go = Object.assign(el('button', 'round'), { type: 'submit', ariaLabel: 'Chercher' }); go.append(glyph('search')); find.append(i, go); find.onsubmit = (e) => { e.preventDefault(); if (i.value.trim() && send({ t: 'video', cmd: 'search', q: i.value })) { i.value = ''; i.blur(); } };
    }
    const [shot, title, by, seek, time, keys, vol] = body.children, v = vid; for (const x of [seek, time, vol]) x.hidden = !v; seek.hidden = time.hidden = !v?.dur; vol.hidden = !v || vidVol === null; shot.hidden = !v?.art;
    if (shot.dataset.a !== (v?.art ?? '')) { shot.dataset.a = v?.art ?? ''; shot.style.backgroundImage = v?.art ? `url(/miniature?v=${v.art})` : ''; }
    title.textContent = v ? v.title || 'Vidéo sans titre' : 'Aucune vidéo sur le PC'; by.textContent = v ? v.artist : 'Lance une vidéo dans ton navigateur, ou cherche ici.'; for (const b of keys.children) b.disabled = !v && b.dataset.cmd !== 'playpause'; swap(keys.children[2], v?.playing ? 'pause' : 'play');
    if (v?.dur) { const p = Math.min(v.dur, v.pos + (v.playing ? (Date.now() - vidAt) / 1000 : 0)); seek.ctl.set(p / v.dur); const text = `${clockText(p)} / ${clockText(v.dur)}`; if (time.textContent !== text) time.textContent = text; } if (vidVol !== null && Date.now() - volAt > 1200) vol.ctl.set(vidVol);
  }
  setInterval(() => { if (dialog.open && tab === 'video') send({ t: 'video', cmd: 'look' }); }, 3000);

  const DRAW = { mixer: drawMixer, notes: drawNotes, video: drawVideo, kick: drawKick, music: drawMusic, voice: drawVoice, twitch: drawTwitch, sounds: drawSounds, obs: drawObs };
  function draw() {
    if (!dialog.open) return; if (PANELS[tab] && !ext[PANELS[tab]]) return dialog.close();
    dialog.querySelector('h2').textContent = NAMES[tab]; DRAW[tab]();
  }
  setInterval(() => { if (dialog.open && ['obs', 'twitch', 'kick', 'video', 'notes'].includes(tab)) draw(); }, 1000);
  return {
    open(p) {
      if (PANELS[p] && !ext[PANELS[p]]) return toast(`Active l'extension ${EXTENSIONS[PANELS[p]]} sur le PC, dans Extensions`, true);
      tab = p; if (!dialog.open) dialog.showModal(); body.scrollTop = 0; if (p === 'music') { open = song = null; titles.clear(); if (what === 'search') what = 'playlists'; query = ''; body.dataset.kind = ''; askMusic(); } if (p === 'mixer') { apps = null; body.dataset.kind = ''; send({ t: 'mixer' }); } if (p === 'notes') send({ t: 'notes', on: true }); if (p === 'video') send({ t: 'video', cmd: 'look' }); draw();
    },
    // Nouveau titre : la file avance, on la relit sans vider l'écran
    song(key) { if (key === playing) return; playing = key; if (dialog.open && tab === 'music' && what === 'queue') setTimeout(() => { if (dialog.open && tab === 'music' && what === 'queue') send({ t: 'library', what }); }, 1200); },
    // L'accord vient d'être donné sur le PC : la liste arrive toute seule
    spotify(s) { if (s?.follows && lib.artists?.scope) { lib.artists = null; if (dialog.open && tab === 'music' && what === 'artists') { askMusic(); draw(); } } },
    video(v) { vid = v ?? null; vidAt = Date.now(); if (tab === 'video') draw(); },
    sound(v, muted) { level = { v: v >= 0 ? v : 0, muted: !!muted }; if (dialog.open && tab === 'mixer') draw(); },
    forget(uri) { titles.delete(uri); },
    setExt(e) { ext = e ?? {}; draw(); },
    got(m) { if (m.t === 'mixer') { apps = m.apps; if (tab === 'mixer') draw(); return; } if (m.t === 'notes') { notes = { on: m.on, list: m.list }; if (tab === 'notes') draw(); return; } if (m.t === 'note') { notes = { on: true, list: [m.note, ...notes.list].slice(0, 30) }; if (tab === 'notes') draw(); return; } if (m.t === 'library' && m.what === 'search' && m.q !== query) return; if (m.t === 'videovol') { vidVol = m.v; if (tab === 'video') draw(); return; } if (m.t === 'kick') { kk = m; kkAt = Date.now(); if (tab === 'kick') draw(); return; } if (m.t === 'sounds') { sounds = m; soundsAt = Date.now(); } if (m.t === 'twitch') { tw = m; twAt = Date.now(); } if (m.t === 'loved') { for (const l of [lib.queue?.list ?? [], lib.search?.list ?? [], ...[...titles.values()].map((x) => x.list)]) l.forEach((x) => { if (x.uri === m.uri) x.liked = m.on; }); body.querySelectorAll('.love').forEach((b) => b.dataset.uri === m.uri && showLove(b, m.on)); return; }
      if (m.t === 'tracks') { const x = titles.get(m.uri), had = x?.list.length; if (!x || m.offset !== x.next) return; x.wait = false; if (m.error) x.error = m.error; else { x.list.push(...m.list); x.next = m.next; } const box = [...body.querySelectorAll('.plist')].find((b) => b.dataset.uri === m.uri); if (box) fillTracks(box, had); return; } if (m.t === 'library') lib[m.what] = m; if (m.t === 'chat') return gotChat(m); if ({ sounds: 'sounds', twitch: 'twitch', library: 'music' }[m.t] === tab) draw(); if (m.t === 'voice') { voice = m; if (tab === 'voice') draw(); } if (m.t === 'obs') { obs = m; obsAt = Date.now(); if (tab === 'obs') draw(); } },
  };
}
