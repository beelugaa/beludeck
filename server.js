import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { gzip as zipped } from 'node:zlib';
import { promisify } from 'node:util';
import QRCode from 'qrcode';
import { Store, cleanAction, processName, cleanSettings, cleanSounds, cleanOut, COLORS, walk } from './lib/store.js';
import { WindowsBridge } from './lib/windows.js';
import { perform, lights, parseState, publicButtons, watchedProcesses, autoFolder, cpuLoad, showsGpu } from './lib/actions.js';
import { appOf, APPS } from './public/ext.js';
import { Updater } from './lib/update.js';
import { SpotifyLink, LIKES } from './lib/spotify.js';
import { TwitchLink } from './lib/twitch.js';
import { KickLink } from './lib/kick.js';
import { Lyrics } from './lib/lyrics.js';
import { SongClock } from './lib/clock.js';
import { translate } from './public/en.js';
import { Gpu } from './lib/gpu.js';
import { ObsLink } from './lib/obs.js';
import { DiscordLink, REDIRECT } from './lib/discord.js';
import { lanAddresses, localName } from './lib/net.js';
import { VK, MODIFIERS } from './lib/keys.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const TYPES = { '.json': 'application/json',  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.webmanifest': 'application/manifest+json' };
const PAGES = { '/': 'deck.html', '/editeur': 'editor.html' };
const EDITOR_FILES = new Set(['/editor.html', '/editor.js', '/editor.css', '/ideas.js', '/guide.js', '/collection.json', '/emojis-fr.json', '/emojis-en.json']);
const COOKIE = 'deck';

const oops = (status, message) => Object.assign(new Error(message), { status });

async function body(req, max) {
  const parts = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw oops(413, 'Fichier trop lourd'); parts.push(c); }
  return Buffer.concat(parts);
}
const json = async (req) => { try { return JSON.parse(await body(req, 1e6)); } catch (e) { throw e.status ? e : oops(400, 'Requête illisible'); } };
const cookie = (req) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);

function imageType(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (/^GIF8[79]a/.test(buf.toString('latin1', 0, 6))) return 'gif';
  return null;
}

const gzip = promisify(zipped);
export function createDeck({ wordPauses = [6000, 15000, 40000], english = false, dataDir = path.join(ROOT, 'data'), win = new WindowsBridge(), slowWin = new WindowsBridge(), startup = null, discord: discordOptions = {}, obs: obsOptions = {}, spotify: spotifyOptions = {}, twitch: twitchOptions = {}, kick: kickOptions = {}, player = null, screens = async () => [], pickFolder = null, gpu = new Gpu(), lyrics = new Lyrics(), updater = new Updater({ root: ROOT }), webFetch, pollMs = 1000 } = {}) {
  const store = new Store(dataDir, english ? translate : undefined);

  // ----- Connexion : 5 erreurs de suite depuis un appareil = 30 s d'attente -----
  const tries = new Map();
  const guard = (ip) => {
    const t = tries.get(ip); const wait = Math.ceil(((t?.until ?? 0) - Date.now()) / 1000);
    if (wait > 0) throw oops(429, `Trop d'essais. Réessaie dans ${wait} s.`);
  };
  const missed = (ip) => {
    if (tries.size > 500) tries.clear();
    const t = tries.get(ip) ?? { n: 0, until: 0 };
    if (++t.n >= 5) { t.n = 0; t.until = Date.now() + 30000; }
    tries.set(ip, t);
  };

  // ----- Qui parle ? -----
  const isLocal = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress ?? '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(req.headers.host ?? '');
  const sameOrigin = (req) => req.headers.origin === `http://${req.headers.host}`;
  const allowed = (req) => !!store.deviceFor(cookie(req));

  // ----- Diffusion en direct -----
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m.t === 'layout' && !ws.local ? { ...m, look: store.lookFor(ws.deviceId) } : m)); };
  const all = (m) => wss.clients.forEach((ws) => send(ws, m));
  let version = ''; try { version = fs.readFileSync(path.join(ROOT, 'version.txt'), 'utf8').trim(); } catch { /* sans numéro */ }
  const ext = () => store.data.settings.ext;
  const layout = () => ({ t: 'layout', version, look: store.data.look, remote: store.data.settings.remote, buttons: publicButtons(store.data.buttons, store.data.logos, ext()), ext: ext() });
  const discord = new DiscordLink({ file: path.join(dataDir, 'discord.json'), onChange: () => push(true), onVoice: () => tellVoice(), onNote: (n) => { if (ext().discord) for (const w of wss.clients) if (w.notes) send(w, { t: 'note', note: n }); }, ...discordOptions });
  const obs = new ObsLink({ file: path.join(dataDir, 'obs.json'), onChange: () => { push(true); all(obsView()); }, ...obsOptions });
  let ids = {}; try { ids = JSON.parse(fs.readFileSync(path.join(ROOT, 'update.json'), 'utf8')); } catch { /* sans identifiant fourni */ }
  const spotify = new SpotifyLink({ file: path.join(dataDir, 'spotify.json'), onChange: () => push(true), ...spotifyOptions });
  const twitch = new TwitchLink({ file: path.join(dataDir, 'twitch.json'), defaultId: ids.twitch ?? '', onChange: () => { push(true); all(twitchView()); }, onChat: (m) => { if (ext().twitch) all({ t: 'chat', ...m }); }, ...twitchOptions });
  const kick = new KickLink({ file: path.join(dataDir, 'kick.json'), onChange: () => { push(true); all(kickView()); }, ...kickOptions }), kickView = () => ({ t: 'kick', ...kick.view });
  const twitchView = () => ({ t: 'twitch', ...twitch.view });
  const nowPlaying = () => (player?.playing ?? []).map((p) => p.id);
  const soundsView = () => ({ t: 'sounds', list: store.data.sounds.map(({ id, name, color, file }) => { const p = player?.playing.find((x) => x.id === file); return { id, name, color, ...(p && { dur: p.dur, at: (Date.now() - p.at) / 1000 }) }; }), mic: !!player?.mic.on });
  if (player) { player.onChange = () => { push(true); if (ext().sounds) all(soundsView()); }; player.onError = (error) => all({ t: 'done', ok: false, error }); }
  const setupPlayer = () => Promise.resolve(player?.setup(ext().sounds ? store.data.soundOut : cleanOut())).catch((e) => console.error(`  Sons : ${e.message}`));
  const obsView = () => ({ t: 'obs', ...obs.view });
  // On parle, on se tait : au plus 12 envois par seconde
  let voiceTimer = 0; const voiceView = () => ({ t: 'voice', ...discord.view });
  const tellVoice = () => { voiceTimer ||= setTimeout(() => { voiceTimer = 0; all(voiceView()); }, 80); };
  // Une extension éteinte ne garde aucune liaison ouverte
  function wake() { const e = ext(); if (e.discord) { if (discord.stopped) discord.resume(); } else discord.stop(); if (e.obs) { if (obs.stopped) obs.start(); } else obs.stop(); if (!e.twitch) twitch.want(false); if (!e.kick) kick.want(false); setupPlayer(); }
  const ctx = { slowWin, note: (f, text) => fs.writeFile(path.join(dataDir, f), text, () => {}), win, store, discord, obs, spotify, twitch, kick, player, openApp: async (name) => { const x = (await listApps()).find((y) => y.name.toLowerCase().startsWith(name) || y.process.toLowerCase() === name); if (!x) throw new Error('Medal n\'est pas installé sur ce PC'); await win.run('open', [x.path, ''], 20000); }, loadPreset: (id) => { const name = store.loadPreset(id); all(layout()); all({ t: 'sync' }); refresh(true); findLogos(); return `Preset « ${name} »`; }, fetch: webFetch };
  wake();

  // ----- Minuteurs -----
  const timers = new Map();
  function toggleTimer(b) {
    if (timers.has(b.id)) { clearTimeout(timers.get(b.id).handle); timers.delete(b.id); push(true); return 'Minuteur arrêté'; }
    const ms = b.action.minutes * 60000;
    timers.set(b.id, { end: Date.now() + ms, handle: setTimeout(() => { timers.delete(b.id); push(true); all({ t: 'ring', id: b.id, label: b.label }); win.run('beep').catch(() => {}); }, ms) });
    push(true);
  }

  // ----- État du PC, envoyé seulement quand il change -----
  let state = null, sent = { rest: '', media: null, at: 0 }, polling = false, art = { key: '', buf: null, tag: '' }, shot = { key: '', buf: null, tag: '' }, cpu = 0;
  // Pendant les paroles : lecture plus fréquente, et comparaison avec le compte Spotify. Notée dans data/ pour comprendre un décalage.
  const clock = new SongClock(); let checkAt = 0, checking = false; const singing = () => [...wss.clients].some((w) => w.sing);
  async function checkSong() {
    const m = state?.media; if (checking || !m?.playing || !spotify.linked || Date.now() < checkAt || !singing()) return; checking = true; checkAt = Date.now() + 20000;
    try { const w = await spotify.where(); if (!w || !w.playing || w.title !== state?.media?.title) return; const gap = clock.check(w.pos, w.at); if (gap === null) return; if (clock.gaps.length < 2) checkAt = Date.now() + 3000; noteTiming(`${w.title} | écart Spotify ${gap.toFixed(2)} s | correction ${clock.fix.toFixed(2)} s | mise à jour Windows il y a ${m.upd ? ((m.at - m.upd) / 1000).toFixed(1) : '?'} s`); if (clock.fix) refresh(); }
    catch { /* au prochain passage */ } finally { checking = false; }
  }
  // Service du mot par mot occupé : on redemande un peu plus tard, et la lueur arrive en cours de chanson
  let wordsFor = ''; async function moreWords(song, key) {
    if (wordsFor === key) return; wordsFor = key; const still = () => state?.media && `${state.media.title}|${state.media.artist}` === key;
    try { for (const s of wordPauses) { await new Promise((r) => { setTimeout(r, s).unref(); }); if (!still() || !singing()) return; let r; try { r = await lyrics.retry(song); } catch { continue; } if (!r) return; noteTiming(`${song.title} | ${lyrics.why}`); if (r.level === 'word') for (const w of wss.clients) if (w.sing) send(w, { t: 'lyrics', key, ...r }); return; } } finally { if (wordsFor === key) wordsFor = ''; }
  }
  const timings = []; function noteTiming(text) { timings.push(`${new Date().toISOString().slice(11, 19)} ${text.replace(/[\r\n]+/g, ' ')}`); if (timings.length > 120) timings.shift(); fs.writeFile(path.join(dataDir, 'calage.txt'), timings.join('\n'), () => {}); }
  let songAt = 0; const missed_ = new Set(); lyrics.keep(path.join(dataDir, 'mes-paroles.json'));
  // Titres sans paroles, notés dans data/ pour comprendre pourquoi (jamais envoyés)
  function noteMissing(s) {
    const line = [s.artist, s.title, s.album, `${Math.round(s.dur)} s`].map((x) => String(x ?? '').replace(/[\r\n|]+/g, ' ')).join(' | '); if (missed_.has(line) || missed_.size > 200) return; missed_.add(line);
    fs.appendFile(path.join(dataDir, 'paroles-manquantes.txt'), `${line}\n`, () => {});
  }
  async function loadArt(key, again = true) {
    let buf = null; try { const x = await slowWin.run('art', [], 20000); buf = x ? Buffer.from(x, 'base64') : null; } catch { /* sans pochette */ }
    if (art.key !== key) return;
    const tag = buf && imageType(buf) ? crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) : '';
    // Windows donne parfois encore l'ancienne pochette juste après un changement de titre
    if (again && (!tag || tag === art.tag)) setTimeout(() => art.key === key && loadArt(key, false), 1500);
    art = { key, buf: tag ? buf : null, tag }; push(true);
  }
  // Miniature de la vidéo du navigateur
  async function loadShot(key, again = true) {
    let buf = null; try { const x = await slowWin.run('videoart', [], 20000); buf = x ? Buffer.from(x, 'base64') : null; } catch { /* sans image */ }
    if (shot.key !== key) return; const tag = buf && buf.length < 3e6 && imageType(buf) ? crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16) : '';
    if (again && (!tag || tag === shot.tag)) setTimeout(() => shot.key === key && loadShot(key, false), 1500); shot = { key, buf: tag ? buf : null, tag }; push(true);
  }
  const posNow = (m) => (m.playing ? Math.min(m.dur || Infinity, Math.round((m.pos + (Date.now() - (m.at || state.at)) / 1000) * 100) / 100) : m.pos);
  function message() {
    const { media, video, volume, muted } = state;
    return { t: 'state', at: Date.now(), volume, muted, media: media && { ...media, at: undefined, upd: undefined, pos: posNow(media), art: art.tag }, video: video && { playing: video.playing, title: video.title, artist: video.artist, dur: video.dur, pos: posNow(video), art: shot.tag }, discord: discord.state, spotify: ext().spotify ? spotify.state : { linked: false }, auto: autoFolder(store.data.buttons, state.front), lights: lights(store.data.buttons, state, { discord: discord.state, timers, cpu, gpu: gpu.value, obs: obs.view, ext: ext(), spotify: spotify.state, kick: kick.view, twitch: twitch.view, playing: nowPlaying(), preset: store.data.preset }) };
  }
  function push(force, only) {
    if (!state) return;
    const m = message(); const { pos, ...media } = m.media ?? {}, { pos: vpos, ...video } = m.video ?? {};
    const rest = JSON.stringify({ ...m, at: 0, media, video });
    // La position avance toute seule sur le téléphone : on ne la renvoie que si elle a sauté.
    // « state.at » : elle a été lue à ce moment-là, message() y ajoute le temps passé depuis (sinon les paroles prennent du retard)
    const since = (Date.now() - sent.at) / 1000, expected = sent.pos + (media.playing ? since : 0), slid = Math.abs((vpos ?? 0) - (sent.vpos + (video.playing ? since : 0))) > .7;
    if (!only && !force && rest === sent.rest && !(Math.abs((pos ?? 0) - expected) > .2) && !slid) return;
    if (only) return send(only, m);
    sent = { rest, pos: pos ?? 0, vpos: vpos ?? 0, at: Date.now() }; all(m);
  }
  async function refresh(force, only) {
    if (polling || !wss.clients.size) return;
    polling = true;
    try {
      state = parseState(await win.run('state', [watchedProcesses(store.data.buttons).join('|'), ...(ext().youtube ? ['1'] : [])])); state.at = Date.now();
      if (!ext().spotify) state.media = null;
      if (state.media) { const m = state.media; if (!m.at || Math.abs(m.at - state.at) > 5000) m.at = state.at; m.pos = clock.read(m); if (clock.jumped) checkAt = Date.now() + 1200; }
      if (ext().spotify) spotify.follow(state.media).catch(() => {});
      const key = state.media ? `${state.media.title}|${state.media.artist}` : '';
      if (key !== art.key) { songAt = Date.now(); art = { ...art, key }; if (key) loadArt(key); else art = { key: '', buf: null, tag: '' }; }
      if (!ext().youtube) state.video = null; const vkey = state.video ? `${state.video.title}|${state.video.artist}` : '';
      if (vkey !== shot.key) { shot = { ...shot, key: vkey }; if (vkey) loadShot(vkey); else shot = { key: '', buf: null, tag: '' }; }
      push(force === true, only);
    } catch { /* le prochain passage réessaiera */ } finally { polling = false; }
  }
  setTimeout(() => updater.check(), 5000).unref(); const updates = setInterval(() => updater.check(), 6 * 3600000); updates.unref();
  const load = setInterval(() => { if (wss.clients.size) cpu = cpuLoad(); twitch.want(ext().twitch && wss.clients.size > 0); kick.want(ext().kick && wss.clients.size > 0); gpu.want(wss.clients.size > 0 && showsGpu(store.data.buttons)); }, 2000);

  // Écrans des téléphones et tablettes, montrés dans l'éditeur du PC
  function tellScreens(changed, only) {
    const on = new Set([...wss.clients].filter((w) => w.readyState === 1).map((w) => w.deviceId));
    const list = store.data.devices.filter((d) => d.screen).map((d) => ({ id: d.id, name: d.name, nick: store.nickOf(d), size: store.sizeOf(d), seen: d.seen, online: on.has(d.id), ...d.screen, other: d.other ?? null }));
    for (const w of only ? [only] : wss.clients) if (w.local) send(w, { t: 'screens', list, changed });
  }

  // Curseurs et souris : on garde seulement la dernière valeur si Windows est encore occupé
  const busy = new Map();
  async function latest(name, value, merge, run) {
    const q = busy.get(name);
    if (q) { q.next = q.next === undefined ? value : merge(q.next, value); return; }
    const mine = { next: undefined }; busy.set(name, mine);
    try { await run(value); while (mine.next !== undefined) { const v = mine.next; mine.next = undefined; await run(v); } } finally { busy.delete(name); }
  }
  const newest = (_, b) => b;
  const num = (v, min, max) => { const n = Number(v); if (!Number.isFinite(n)) throw new Error('Valeur invalide'); return Math.min(max, Math.max(min, n)); };
  const REMOTE_KEYS = ['ENTREE', 'RETOUR', 'ECHAP', 'TAB', 'ESPACE', 'GAUCHE', 'DROITE', 'HAUT', 'BAS', 'WIN'];
  const needs = (e) => { if (!ext()[e]) throw new Error('Cette extension est éteinte sur le PC'); };
  const live = {
    volume: (m) => latest('volume', num(m.v, 0, 1), newest, (v) => win.run('volume', ['set', String(v)])),
    appvolume: (m) => { const p = processName(m.p); return latest(`app ${p}`, num(m.v, 0, 1), newest, (v) => win.run('setappvolume', [p, String(v)])); },
    seek: (m) => latest('seek', num(m.v, 0, 86400), newest, (v) => win.run('media', ['seek', String(v)])),
    media: (m) => perform(cleanAction({ type: 'media', cmd: m.cmd }), ctx),
    mute: () => win.run('volume', ['mute', '0']),
    screen: (m, ws) => { if (ws.local || !store.setScreen(ws.deviceId, m)) return; store.dropTab(ws.deviceId, online()); send(ws, layout()); tellScreens(ws.deviceId); },
    // Paroles : cherchées seulement quand un téléphone les affiche
    lyrics: async (m, ws) => {
      // Juste après un changement de titre, Windows donne encore l'ancienne durée
      const wait = songAt + 1800 - Date.now(); if (wait > 0) { await new Promise((r) => setTimeout(r, wait)); await refresh(); }
      const s = state?.media; if (!s?.title) return send(ws, { t: 'lyrics', key: '', none: true });
      const key = `${s.title}|${s.artist}`;
      const song = { title: s.title, artist: s.artist ?? '', album: s.album ?? '', dur: s.dur ?? 0, ...(spotify.now?.key === key && spotify.now.isrc && { isrc: spotify.now.isrc }) };
      try { const r = await lyrics.find(song, m.again === true); if (!r) noteMissing(song); else noteTiming(`${song.title} | paroles ${!r.synced ? 'sans temps' : r.level === 'word' ? 'mot par mot' : 'ligne par ligne'} | ${r.from || 'lrclib'} | versions d'accord ${r.votes ?? 0} | ${lyrics.why || 'ok'}`); send(ws, { t: 'lyrics', key, ...(r ?? { none: true }), later: undefined }); if (r && 'later' in r) moreWords(song, key); }
      catch (e) { send(ws, { t: 'lyrics', key, error: e.message }); }
    },
    sing: (m, ws) => { ws.sing = !!m.on; if (ws.sing) checkAt = Math.min(checkAt, Date.now() + 800); },
    clock: (m, ws) => send(ws, { t: 'clock', a: num(m.a, 0, 1e15), b: Date.now() }),
    // Écrans des extensions
    // Table de sons : le téléphone ne donne que l'identifiant d'un son déjà choisi sur le PC
    pad: (m) => { needs('sounds'); const s = store.data.sounds.find((x) => x.id === m.id); if (!s) throw new Error("Ce son n'existe plus"); return perform(cleanAction({ type: 'sound', file: s.file, name: s.name, volume: s.volume }), ctx); },
    hush: () => { needs('sounds'); return player?.stop(); },
    twitch: async (m, ws) => { const text = await perform(cleanAction({ type: 'twitch', cmd: m.cmd, title: m.title, game: m.game, text: m.text }), ctx); send(ws, { t: 'done', ok: true, id: 'twitch', ...(text && { text }) }); },
    like: async (m, ws) => { needs('spotify'); send(ws, { t: 'done', ok: true, text: await spotify.like() }); },
    library: async (m, ws) => { needs('spotify'); if (m.what === 'search') { const q = String(m.q ?? ''); try { return send(ws, { t: 'library', what: 'search', q, ...(await spotify.search(q)) }); } catch (e) { return send(ws, { t: 'library', what: 'search', q, error: e.message }); } }
      const what = ['queue', 'artists'].includes(m.what) ? m.what : 'playlists'; try { const [list, likes] = await Promise.all([spotify[what](), what === 'playlists' ? spotify.saved() : null]); send(ws, { t: 'library', what, list, ...(likes && { likes }) }); } catch (e) { if (what === 'artists') noteTiming(`abonnements | ${e.message}`); send(ws, { t: 'library', what, error: e.message, ...(e.status === 'scope' && { scope: true }) }); } },
    next: async (m, ws) => { needs('spotify'); await spotify.next(String(m.uri)); send(ws, { t: 'done', ok: true, text: "Ajouté à la file d'attente" }); },
    mylists: async (m, ws) => { needs('spotify'); try { send(ws, { t: 'mylists', list: (await spotify.mine()).map(({ uri, title, img, n }) => ({ uri, title, img, n })) }); } catch (e) { send(ws, { t: 'mylists', error: e.message, ...(e.status === 'scope' && { scope: true }) }); } },
    addto: async (m, ws) => { needs('spotify'); send(ws, { t: 'done', ok: true, text: typeof m.name === 'string' ? await spotify.create(m.name, String(m.uri ?? '')) : await spotify.addTo(String(m.list), String(m.uri ?? '')) }); },
    // Accord en plus demandé par Spotify : la page s'ouvre sur le PC, c'est là qu'on accepte
    spotifyok: async (m, ws) => { needs('spotify'); if (!spotify.linked) throw new Error('Relie ton compte Spotify sur le PC, dans Extensions'); await win.run('open', [spotify.begin(spotify.keys.id, spotifyBack()), ''], 20000); send(ws, { t: 'done', ok: true, text: 'Accepte la demande sur ton PC, dans le navigateur' }); },
    playlist: async (m, ws) => { needs('spotify'); const uri = String(m.uri); if (m.how === 'mix') { if (!/^spotify:playlist:\w+$/.test(uri)) throw new Error('Playlist inconnue'); await win.run('open', [uri, ''], 20000); return send(ws, { t: 'done', ok: true, text: 'Playlist ouverte sur le PC. Clique sur « Mixer » dans Spotify.' }); } if (!(await spotify.play(uri, { ...(typeof m.shuffle === 'boolean' && { shuffle: m.shuffle }), ...(m.at && { at: String(m.at) }) }))) await win.run('open', [uri === LIKES ? 'spotify:collection:tracks' : uri, ''], 20000); send(ws, { t: 'done', ok: true, text: uri.startsWith('spotify:playlist:') ? 'Playlist lancée' : 'Lecture lancée' }); },
    tracks: async (m, ws) => { needs('spotify'); const uri = String(m.uri), offset = Math.round(num(m.offset ?? 0, 0, 20000)); try { send(ws, { t: 'tracks', uri, offset, ...(await spotify.tracks(uri, offset)) }); } catch (e) { send(ws, { t: 'tracks', uri, offset, error: e.message }); } },
    track: async (m) => { needs('spotify'); await spotify.jump(String(m.uri)); },
    love: async (m, ws) => { needs('spotify'); const uri = String(m.uri), on = !!m.on; await spotify.love(uri, on); send(ws, { t: 'loved', uri, on }); },
    kick: async (m, ws) => { const text = await perform(cleanAction({ type: 'kick', cmd: m.cmd, title: m.title, game: m.game, text: m.text }), ctx); send(ws, { t: 'done', ok: true, id: 'kick', ...(text && { text }) }); },
    // Vidéo du navigateur : commandes, position, volume du navigateur, recherche ouverte sur le PC
    video: async (m, ws) => {
      needs('youtube');
      if (m.cmd === 'seek') return latest('video', num(m.v, 0, 86400), newest, (v) => win.run('video', ['seek', String(v)]));
      if (m.cmd === 'search') { const q = String(m.q ?? '').trim().slice(0, 200); if (!q) throw new Error('Écris ce que tu cherches'); await win.run('open', [`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, ''], 20000); return send(ws, { t: 'done', ok: true, text: 'Recherche ouverte sur le PC' }); }
      if (m.cmd === 'volume' || m.cmd === 'look') {
        const name = browserOf(state?.video?.app); if (m.cmd === 'volume') { if (!name) throw new Error('Aucune vidéo dans ton navigateur'); return latest('volume vidéo', num(m.v, 0, 1), newest, (v) => win.run('setappvolume', [name, String(v)])); }
        const row = name && (await win.run('mixer')).split('\n').map((l) => l.split('\t')).find((l) => l[0].toLowerCase() === name); return send(ws, { t: 'videovol', v: row ? Number(row[1]) : null });
      }
      const text = await perform(cleanAction({ type: 'video', cmd: m.cmd }), ctx); if (text) send(ws, { t: 'done', ok: true, text });
    },
    obs: async (m, ws) => { const text = await perform(cleanAction({ type: 'obs', cmd: m.cmd, name: m.name }), ctx); if (text) send(ws, { t: 'done', ok: true, text }); },
    discord: (m) => perform(cleanAction({ type: 'discord', cmd: m.cmd }), ctx),
    // Partage d'écran : les applis ouvertes, montrées en boutons sur le téléphone
    windows: async (m, ws) => { needs('discord'); const [list, shots] = await Promise.all([openWindows(), screens().catch(() => [])]); send(ws, { t: 'windows', sharing: discord.state.sharing, list, screens: shots.map((s, i) => ({ n: i + 1, main: !!s.main, image: /^data:image\/jpeg;base64,/.test(s.image) ? s.image : '' })) }); },
    share: async (m, ws) => {
      needs('discord'); const pid = Math.round(num(m.pid ?? 0, 0, 4294967295)), pick = m.how === 'pick', screen = Math.round(num(m.screen ?? 0, 0, 16)); if (!pick && !screen && m.how !== 'stop' && !shareable.has(pid)) throw new Error("Cette appli n'est plus ouverte");
      if (!discord.keys?.share && discord.ready) { send(ws, { t: 'done', ok: true, text: 'Accepte la demande dans Discord, sur le PC' }); win.run('front', [discordApp]).catch(() => {}); }
      if (pick || screen) await win.run('front', [discordApp]).catch(() => {});
      // Discord ne laisse pas une autre appli choisir l'écran : on ouvre sa fenêtre et on y clique à ta place
      const choose = async () => { const [ok, ...seen] = (await slowWin.run('pickscreen', [discordApp, screen], 40000)).split('\n'); if (ok === 'ok') return true; fs.writeFile(path.join(dataDir, 'partage-ecran.txt'), seen.join('\n'), () => {}); return false; };
      send(ws, { t: 'done', ok: true, text: await discord.share(m.how === 'stop' ? 0 : pick || screen ? undefined : pid, screen ? choose : null, screen ? () => slowWin.run('pickready', [discordApp], 40000) : null) });
    },
    // Notifications Discord : seulement pour les appareils qui les demandent. « ask » : l'interrupteur vient d'être touché.
    notes: async (m, ws) => {
      if (!m.on) { ws.notes = false; return; } if (!ext().discord) { if (m.ask) needs('discord'); return; }
      const tell = () => send(ws, { t: 'notes', on: !!discord.keys?.notes, list: discord.keys?.notes ? discord.notes : [] });
      if (!discord.keys?.notes) { if (!m.ask) return tell(); if (discord.ready) { send(ws, { t: 'done', ok: true, text: 'Accepte la demande dans Discord, sur le PC' }); win.run('front', [discordApp]).catch(() => {}); } try { await discord.allow('notes'); } catch (e) { tell(); throw e; } }
      ws.notes = true; tell();
    },
    goto: async (m, ws) => { needs('discord'); await discord.goTo(String(m.id)); await win.run('front', [discordApp]).catch(() => {}); send(ws, { t: 'done', ok: true, text: 'Ouvert sur le PC' }); },
    person: (m) => { needs('discord'); const id = String(m.id); return m.mute === undefined ? latest(`voix ${id}`, Math.round(num(m.v, 0, 200)), newest, (volume) => discord.person(id, { volume })) : discord.person(id, { mute: !!m.mute }); },
    look: (m, ws) => { const { size, ...l } = Object(m.look); if (size !== undefined && !store.setSize(ws.deviceId, size)) l.size = size; if (size !== undefined) tellScreens(); store.setLook(l); all(layout()); all({ t: 'sync' }); },
    arrange: (m) => { store.arrange(m.id, { size: m.size, cols: m.cols, at: m.at }); all(layout()); all({ t: 'sync' }); },
    appmute: async (m) => { await win.run('appvolume', [processName(m.p), 'mute', '0']); },
    mixer: async (m, ws) => send(ws, { t: 'mixer', apps: (await win.run('mixer')).split('\n').filter(Boolean).map((l) => { const [name, v, mu, nice] = l.split('\t'); const n = name.toLowerCase(); if (!store.data.logos[n] && !noLogo.has(n) && !heard.has(n)) { heard.add(n); findLogos(); } return { name, label: nice?.trim().slice(0, 40) || name[0].toUpperCase() + name.slice(1), volume: Number(v), muted: mu === '1', icon: store.data.logos[n] ?? null }; }) }),
  };
  const remote = {
    move: (m) => latest('move', [num(m.x, -2000, 2000), num(m.y, -2000, 2000)], (a, b) => [a[0] + b[0], a[1] + b[1]], ([x, y]) => win.run('move', [Math.round(x), Math.round(y)])),
    scroll: (m) => latest('scroll', num(m.v, -5000, 5000), (a, b) => a + b, (v) => win.run('scroll', [Math.round(v)])),
    click: (m) => win.run('click', [m.b === 'right' ? 'right' : 'left']),
    type: (m) => win.run('type', [String(m.text ?? '').slice(0, 1000), '0'], 20000),
    key: (m) => { if (!REMOTE_KEYS.includes(m.k)) throw new Error('Touche inconnue'); return win.run('keys', [String(VK[m.k])]); },
  };

  // Personne ne regarde de près (éditeur seul, ou rien ne joue depuis une minute) : une lecture sur deux suffit
  let turn = 0, touched = Date.now();
  const quick = setInterval(() => { if (singing()) { refresh(); checkSong(); } }, Math.min(500, pollMs));
  const poll = setInterval(() => { const phone = [...wss.clients].some((w) => !w.local), calm = Date.now() - touched > 60000 && !state?.media?.playing && !state?.video?.playing; if ((!phone || calm) && turn++ % 2) return; refresh(); }, pollMs);
  const beat = setInterval(() => wss.clients.forEach((ws) => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 15000);

  wss.on('connection', (ws, req, device) => {
    ws.alive = true; ws.deviceId = device?.id; ws.local = isLocal(req);
    ws.on('close', () => { if (!ws.local) tellScreens(); });
    if (ws.local) tellScreens(undefined, ws); else tellScreens();
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => {});
    send(ws, layout()); if (ext().discord) send(ws, voiceView()); if (ext().obs) send(ws, obsView()); if (ext().sounds) send(ws, soundsView()); if (ext().kick) { kick.want(true); send(ws, kickView()); } if (ext().twitch) { twitch.want(true); send(ws, twitchView()); send(ws, { t: 'chat', list: twitch.chat }); }
    push(true, ws); refresh(false, ws);
    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; } touched = Date.now();
      try {
        if (m?.t === 'press') {
          const b = store.find(m.id);
          if (!b) throw new Error("Ce bouton n'existe plus");
          const said = m.long && b.long ? await perform(b.long, ctx) : b.action.type === 'timer' ? toggleTimer(b) : await perform(b.action, ctx);
          send(ws, { t: 'done', id: m.id, ok: true, ...(said && { text: said }) });
        } else if (Object.hasOwn(live, m?.t)) await live[m.t](m, ws);
        else if (Object.hasOwn(remote, m?.t)) {
          if (!store.data.settings.remote) throw new Error("Active la souris dans l'éditeur, sur le PC");
          return void await remote[m.t](m);
        } else return;
      } catch (e) { send(ws, { t: 'done', id: m?.id, ok: false, error: e.message }); }
      setTimeout(refresh, 150);
    });
  });

  // ----- API de l'éditeur (uniquement depuis le PC) -----
  const urls = async () => {
    const port = server.address().port;
    return { stable: `http://${localName()}:${port}`, ips: (await lanAddresses()).map((a) => `http://${a}:${port}`) };
  };
  // Invitation montrée sur le PC : le QR code contient un secret, et le code à 6 chiffres sert quand on ne peut pas scanner.
  // Elle dure 5 minutes, marche une seule fois, et tombe après 10 mauvais codes.
  let invite = null; const invited = (left = 0) => (invite && invite.until - Date.now() > left ? invite : null);
  const same = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const dropDevice = (id) => { store.removeDevice(id); wss.clients.forEach((w) => { if (w.deviceId === id) w.close(4001); }); };
  const session = (req, res, { device: name, uid }, stay) => { const pc = isLocal(req), before = new Set(store.data.devices.map((d) => d.id)); const token = store.addDevice(name, !stay, pc, uid); const now = new Set(store.data.devices.map((d) => d.id)); wss.clients.forEach((w) => { if (before.has(w.deviceId) && !now.has(w.deviceId)) w.close(4001); }); return reply(res, 200, {}, { 'Set-Cookie': `${COOKIE}=${token}; Path=/;${stay ? ' Max-Age=34560000;' : ''} HttpOnly; SameSite=Strict` }); };

  // ----- Logos : on reprend l'icône des applis installées sur ce PC -----
  async function listApps() {
    const seen = new Set();
    return (await slowWin.run('apps', [], 60000)).split('\n').filter(Boolean).map((l) => { const [name, id, proc] = l.split('\t'); return { name, path: `shell:AppsFolder\\${id}`, process: proc ?? '' }; })
      .filter((a) => !seen.has(a.path) && seen.add(a.path)).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }
  const noLogo = new Set(), heard = new Set(); // « heard » : applis vues dans le mélangeur du téléphone
  let logoJob = Promise.resolve();
  const findLogos = () => (logoJob = logoJob.then(async () => {
    const wanted = new Set(); walk(store.data.buttons, (b) => { const n = appOf(b); if (n) wanted.add(n.toLowerCase()); }); Object.values(APPS).forEach((n) => wanted.add(n.toLowerCase())); heard.forEach((n) => wanted.add(n));
    const missing = [...wanted].filter((n) => !store.data.logos[n] && !noLogo.has(n));
    if (!missing.length) return;
    const apps = await listApps(), open = new Map((await slowWin.run('windows', [], 15000).catch(() => '')).split('\n').map((l) => l.split('\t')).filter((l) => l[3]).map((l) => [l[1].toLowerCase(), l[3]])); let found = false;
    for (const n of missing) {
      const app = apps.find((a) => a.name.toLowerCase() === n) ?? apps.find((a) => a.process.toLowerCase() === n) ?? (n === 'medal' ? apps.find((a) => /^medal\b/i.test(a.name)) : null) ?? (open.has(n) ? { path: open.get(n) } : null);
      try {
        const own = { 'obs studio': 'obs.png', twitch: 'twitch.png', discord: 'discord.png', spotify: 'spotify.png', youtube: 'youtube.png', kick: 'kick.png' }[n]; if (!app && own) { store.data.logos[n] = store.addIcon(fs.readFileSync(path.join(PUBLIC, own)), 'png'); found = true; continue; } // logo officiel, même sans l'appli
        if (!app) throw new Error('appli introuvable dans le menu Démarrer');
        store.data.logos[n] = store.addIcon(Buffer.from(await slowWin.run('icon', [app.path], 60000), 'base64'), 'png'); found = true;
      } catch (e) { noLogo.add(n); console.error(`  Logo de ${n} : ${e.message}`); }
    }
    if (found) { store.save(); all(layout()); }
  }).catch((e) => console.error(`  Logos : ${e.message}`)));

  const browserOf = (id) => { const x = String(id ?? ''); return x && (/msedge|edge/i.test(x) ? 'msedge' : /brave/i.test(x) ? 'brave' : /opera/i.test(x) ? 'opera' : /vivaldi/i.test(x) ? 'vivaldi' : /firefox|^[0-9A-F]{16}$/i.test(x) ? 'firefox' : 'chrome'); };
  const kickBack = () => `http://localhost:${server.address().port}/kick`;
  const spotifyBack = () => `http://127.0.0.1:${server.address().port}/spotify`;
  const shareable = new Set(), winIcons = new Map(); let discordApp = 'Discord';
  const HIDDEN = /^(explorer|textinputhost|applicationframehost|systemsettings|shellexperiencehost|searchhost|startmenuexperiencehost|lockapp|nvidia overlay|nvidia app|rtss|stream deck|beludeck)$/i, BROWSERS = /^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|arc|zen)$/i;
  async function openWindows() {
    const rows = (await slowWin.run('windows', [], 15000)).split('\n').filter(Boolean).map((l) => l.split('\t')); shareable.clear(); const out = [];
    for (const [pid, name, title = '', file = '', nice = ''] of rows) {
      if (/^discord(canary|ptb)?$/i.test(name)) { discordApp = name; continue; } if (HIDDEN.test(name)) continue;
      // Un navigateur porte le nom du site ouvert : « Netflix », pas « Chrome »
      const label = BROWSERS.test(name) ? title.replace(/\s+[-–—|]\s+[^-–—|]*(chrome|edge|firefox|brave|opera|vivaldi|arc|zen browser)[^-–—|]*$/i, '').replace(/^\(\d+\)\s*/, '').replace(/ (et|and) \d+ (autres? )?(pages?|more).*$/i, '').replace(/ [-–] (Personnel|Personal|Profil \d+|Profile \d+)$/i, '') || nice || name : nice || title || name;
      if (file && !winIcons.has(file)) try { winIcons.set(file, store.addIcon(Buffer.from(await slowWin.run('icon', [file], 15000), 'base64'), 'png')); } catch { winIcons.set(file, null); }
      shareable.add(Number(pid)); out.push({ pid: Number(pid), label: label.slice(0, 40), icon: winIcons.get(file) ?? null });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label, 'fr'));
  }
  const online = () => new Set([...wss.clients].map((w) => w.deviceId).filter(Boolean));
  const admin = {
    'GET config': async () => ({ buttons: store.data.buttons, logos: store.data.logos, look: store.data.look, settings: store.data.settings, colors: COLORS, keys: Object.keys(VK).filter((k) => !MODIFIERS.includes(k)), modifiers: MODIFIERS }),
    'PUT config': async (req) => {
      const d = await json(req);
      let buttons; try { buttons = store.setButtons(d.buttons); } catch (e) { throw oops(400, e.message); }
      all(layout()); refresh(true); findLogos();
      return { buttons };
    },
    'POST test': async (req) => {
      const a = cleanAction((await json(req)).action);
      if (['timer', 'widget', 'folder', 'panel', 'turn', 'page'].includes(a.type)) throw oops(400, 'Ce bouton se teste depuis le téléphone');
      return { text: await perform(a, ctx) };
    },
    'GET logos': async () => { await findLogos(); return { logos: store.data.logos }; },
    'GET devices': async (req) => ({ me: store.deviceFor(cookie(req)).id, invite: invited()?.id ?? null, urls: await urls(), devices: store.data.devices.map(({ id, name, added, pc, screen }) => ({ id, name, nick: store.nickOf({ name, screen }), added, pc: pc ?? name === 'Ce PC', screen, online: online().has(id) })) }),
    'GET qr': async (req, url) => {
      const u = await urls();
      const base = url.searchParams.get('via') === 'ip' ? u.ips[0] : u.stable;
      if (!base) throw oops(404, 'Aucun réseau trouvé');
      const i = invited(60000) ?? (invite = { id: crypto.randomBytes(6).toString('hex'), secret: crypto.randomBytes(18).toString('base64url'), code: String(crypto.randomInt(1000000)).padStart(6, '0'), until: Date.now() + 5 * 60000, bad: 0 });
      return { invite: i.id, code: i.code, svg: await QRCode.toString(`${base}/#lien=${i.secret}`, { type: 'svg', margin: 1, color: { dark: '#000000ff', light: '#ffffffff' } }) };
    },
    'PUT device': async (req) => { const d = await json(req); let name; try { name = store.rename(d.id, d.name); } catch (e) { throw oops(400, e.message); } tellScreens(); return { name }; },
    'DELETE invite': async () => { invite = null; return {}; },
    'DELETE device': async (req, url) => {
      dropDevice(url.searchParams.get('id'));
      return {};
    },
    'GET apps': async () => ({ apps: await listApps() }),
    'GET running': async () => ({ running: (await slowWin.run('running', [], 60000)).split('\n').filter(Boolean).map((l) => { const [process, title] = l.split('\t'); return { process, title }; }) }),
    'POST appicon': async (req) => {
      const p = String((await json(req)).path ?? '');
      const buf = Buffer.from(await slowWin.run('icon', [p], 60000), 'base64');
      return { name: store.addIcon(buf, 'png') };
    },
    // Fenêtre de Windows pour choisir un dossier : son chemin reste sur le PC
    'POST dossier': async () => { if (!pickFolder) throw oops(400, "Disponible dans l'application Windows"); return { path: await pickFolder() }; },
    'POST icon': async (req) => {
      const buf = await body(req, 3e6);
      const ext = imageType(buf);
      if (!ext) throw oops(400, 'Image non reconnue : utilise un PNG, JPG, WebP ou GIF');
      return { name: store.addIcon(buf, ext) };
    },
    'POST sound': async (req) => {
      const buf = await body(req, 15e6); const head = buf.toString('latin1', 0, 12);
      const ext = head.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0) ? 'mp3' : head.startsWith('RIFF') && head.endsWith('WAVE') ? 'wav' : player && head.startsWith('OggS') ? 'ogg' : null;
      if (!ext) throw oops(400, 'Son non reconnu : utilise un MP3 ou un WAV');
      return { file: store.addSound(buf, ext) };
    },
    // Paroles collées à la main : la chanson en cours, les titres introuvables, et ceux déjà remplis
    'GET paroles': async () => {
      const songs = new Map(), add = (title, artist) => { if (title) songs.set(lyrics.id({ title, artist }), { title, artist, text: lyrics.own[lyrics.id({ title, artist })]?.text ?? '' }); }; const now = state?.media; if (now) add(now.title, now.artist ?? '');
      let old = ''; try { old = fs.readFileSync(path.join(dataDir, 'paroles-manquantes.txt'), 'utf8'); } catch { /* aucun titre manquant */ }
      for (const l of old.split('\n').slice(-60).reverse()) { const [artist, title] = l.split(' | '); if (title && !songs.has(lyrics.id({ title, artist }))) add(title, artist); } for (const o of Object.values(lyrics.own)) add(o.title, o.artist);
      return { songs: [...songs.values()].slice(0, 100) };
    },
    'PUT paroles': async (req) => {
      const d = await json(req), title = String(d.title ?? '').trim().slice(0, 300), artist = String(d.artist ?? '').trim().slice(0, 300), text = String(d.text ?? '').trim(); if (!title) throw oops(400, 'Choisis un titre'); if (text.length > 60000) throw oops(400, 'Ce texte est trop long');
      lyrics.set({ title, artist }, text); all({ t: 'parolesneuves' }); return { ok: true };
    },
    'PUT look': async (req) => { const { device, ...d } = await json(req); if (device && d.size !== undefined && store.setSize(device, d.size)) { delete d.size; tellScreens(); } const look = store.setLook(d); all(layout()); return { look }; },
    'PUT settings': async (req) => { const d = await json(req), was = store.data.settings; store.data.settings = cleanSettings({ ...was, ...d, ext: { ...was.ext, ...Object(d.ext) } }); store.save(); wake(); all(layout()); if (store.data.settings.lang !== was.lang) all({ t: 'langue' }); if (ext().obs) all(obsView()); if (ext().discord) all(voiceView()); if (ext().sounds) all(soundsView()); if (ext().twitch) all(twitchView()); if (ext().kick) all(kickView()); refresh(true); return { settings: store.data.settings }; },
    'GET discord': async () => ({ ...discord.status, redirect: REDIRECT }),
    'POST discord': async (req) => { const d = await json(req); try { await discord.link(String(d.id ?? '').trim(), String(d.secret ?? '').trim()); } catch (e) { throw oops(400, e.message); } return discord.status; },
    'DELETE discord': async () => { discord.unlink(); return discord.status; },
    'GET presets': async () => ({ now: store.data.preset, presets: store.data.presets.map((p) => { let n = 0; walk(p.buttons, (b) => { if (b.action.type !== 'page') n++; }); return { id: p.id, name: p.name, at: p.at, count: n }; }) }),
    'POST presets': async (req) => { const d = await json(req); try { store.savePreset(d.name, d.id); } catch (e) { throw oops(400, e.message); } push(true); return {}; },
    'PUT presets': async (req) => { const d = await json(req); store.renamePreset(d.id, d.name); return {}; },
    'DELETE presets': async (req, url) => { store.removePreset(url.searchParams.get('id')); push(true); return {}; },
    'POST loadpreset': async (req) => { try { return { text: ctx.loadPreset((await json(req)).id) }; } catch (e) { throw oops(400, e.message); } },
    'GET sounds': async (req, url) => ({ sounds: store.data.sounds, out: store.data.soundOut, ready: !!player, mic: player?.mic ?? { on: false }, ...(player && url.searchParams.has('sorties') && { devices: await player.devices() }) }),
    'PUT sounds': async (req) => { const d = await json(req); if (d.sounds) store.data.sounds = cleanSounds(d.sounds); if (d.out) store.data.soundOut = cleanOut(d.out); store.save(); if (d.out) await setupPlayer(); all(soundsView()); return { sounds: store.data.sounds, out: store.data.soundOut }; },
    'GET spotify': async () => { if (spotify.linked && spotify.keys.pic === undefined && !spotify.asked) { spotify.asked = true; await spotify.whoami().catch(() => {}); } return { ...spotify.status, redirect: spotifyBack() }; },
    'POST spotify': async (req) => { try { return { url: spotify.begin(String((await json(req)).id ?? '').trim(), spotifyBack()) }; } catch (e) { throw oops(400, e.message); } },
    'DELETE spotify': async () => { spotify.unlink(); return spotify.status; },
    'GET kick': async () => ({ ...kick.status, redirect: kickBack() }),
    'POST kick': async (req) => { const d = await json(req); try { return { url: kick.begin(String(d.id ?? '').trim(), String(d.secret ?? '').trim(), kickBack()) }; } catch (e) { throw oops(400, e.message); } },
    'DELETE kick': async () => { kick.unlink(); return kick.status; },
    'GET twitch': async () => twitch.status,
    'POST twitch': async (req) => { try { return await twitch.begin(String((await json(req)).id ?? '').trim()); } catch (e) { throw oops(400, e.message); } },
    'DELETE twitch': async () => { twitch.unlink(); return twitch.status; },
    'GET obs': async () => obs.status,
    'POST obs': async (req) => { const d = await json(req); try { await obs.link(d.port, d.password); } catch (e) { throw oops(400, e.message); } return obs.status; },
    'DELETE obs': async () => { obs.unlink(); return obs.status; },
    'GET update': async () => updater.status,
    'POST updatecheck': async () => updater.check(),
    'POST updateapply': async () => { try { return await updater.apply(); } catch (e) { throw oops(400, e.message); } },
    'GET startup': async () => ({ available: !!startup, on: !!startup?.get() }),
    'PUT startup': async (req) => { const { on } = await json(req); if (!startup) throw oops(400, "Disponible dans l'application Windows"); startup.set(!!on); return { on: !!on }; },
  };

  const reply = (res, status, data, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(data)); };
  // Les pages sont compressées une fois et gardées en mémoire. Un appareil qui les a déjà ne les retélécharge pas (304).
  const kept = new Map(), TEXT = /\.(js|css|html|svg|json|webmanifest)$/; let collection = null;
  async function file(req, res, full, cache = 'no-cache') {
    try {
      const s = await fs.promises.stat(full); if (!s.isFile()) throw oops(404, 'Introuvable'); const tag = `"${s.size.toString(36)}-${Math.round(s.mtimeMs).toString(36)}"`, small = TEXT.test(full), head = { 'Content-Type': TYPES[path.extname(full)] ?? 'application/octet-stream', 'Cache-Control': cache, ETag: tag, ...(small && { Vary: 'Accept-Encoding' }) };
      if (req.headers['if-none-match'] === tag) { res.writeHead(304, head); return res.end(); }
      let k = small ? kept.get(full) : null; if (k?.tag !== tag) { const buf = await fs.promises.readFile(full); k = { tag, buf, gz: small ? await gzip(buf) : null }; if (small) kept.set(full, k); }
      const zip = k.gz && /\bgzip\b/.test(req.headers['accept-encoding'] ?? ''); res.writeHead(200, { ...head, ...(zip && { 'Content-Encoding': 'gzip' }) }); res.end(zip ? k.gz : k.buf);
    } catch { if (!res.headersSent) { res.writeHead(404); res.end('Introuvable'); } else res.end(); }
  }

  async function handle(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://cdn.discordapp.com https://*.scdn.co https://*.spotifycdn.com https://static-cdn.jtvnw.net https://kick.com https://*.kick.com; connect-src 'self' ws:; frame-ancestors 'none'");
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (req.method !== 'GET' && !sameOrigin(req)) throw oops(403, 'Refusé');

    if (p === '/api/ping') return reply(res, 200, { app: 'stream-deck-maison', signedIn: allowed(req), account: !!store.account, local: isLocal(req), ...(allowed(req) && { user: store.account.user }) });
    if (p === '/api/signup' && req.method === 'POST') {
      if (!isLocal(req)) throw oops(403, 'Le compte se crée sur le PC');
      if (store.account) throw oops(409, 'Un compte existe déjà');
      const d = await json(req);
      try { await store.createAccount(d.user, d.password); } catch (e) { throw oops(e.code === 'EEXIST' ? 409 : 400, e.code === 'EEXIST' ? 'Un compte existe déjà' : e.message); }
      return session(req, res, d, d.stay !== false);
    }
    // Mot de passe oublié : seulement sur le PC, là où sont déjà les fichiers. Tous les appareils doivent se reconnecter.
    if (p === '/api/forgot' && req.method === 'POST') {
      if (!isLocal(req)) throw oops(403, 'Le mot de passe se change sur le PC');
      if (!store.account) throw oops(409, "Crée d'abord ton compte sur le PC");
      const d = await json(req); try { await store.createAccount(d.user, d.password, true); } catch (e) { throw oops(400, e.message); }
      tries.clear(); invite = null; wss.clients.forEach((w) => w.close(4001)); return session(req, res, d, d.stay !== false);
    }
    if (p === '/api/pair' && req.method === 'POST') {
      const ip = req.socket.remoteAddress; guard(ip);
      const d = await json(req), i = invited(); if (!store.account) throw oops(409, "Crée d'abord ton compte sur le PC");
      if (!i || !(d.secret ? same(d.secret, i.secret) : same(d.code, i.code))) { missed(ip); if (i && ++i.bad >= 10) invite = null; throw oops(403, d.secret ? 'Ce QR code ne marche plus. Tape le code affiché sur le PC, ou scanne le nouveau.' : 'Ce code est faux ou ne marche plus. Regarde celui affiché sur le PC.'); }
      invite = null; tries.delete(ip); // une seule fois
      return session(req, res, d, d.stay !== false);
    }
    if (p === '/api/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress; guard(ip);
      const d = await json(req);
      if (!store.account) throw oops(409, "Crée d'abord ton compte sur le PC");
      missed(ip); // compté avant la vérification, pour que des essais simultanés comptent tous
      if (!(await store.checkLogin(d.user, d.password))) throw oops(403, 'Pseudo ou mot de passe incorrect');
      tries.delete(ip);
      return session(req, res, d, d.stay !== false);
    }
    if (p === '/api/logout' && req.method === 'POST') {
      const dev = store.deviceFor(cookie(req)); if (dev) dropDevice(dev.id);
      return reply(res, 200, {}, { 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict` });
    }
    // Retour de Spotify ou de Kick, dans le navigateur du PC. « state » prouve que la demande vient bien d'ici.
    if ((p === '/spotify' || p === '/kick') && req.method === 'GET') {
      if (!isLocal(req)) throw oops(403, 'Refusé'); let title = "C'est relié", text = "Tu peux fermer cette page et revenir sur Belu'Deck.";
      try { await (p === '/kick' ? kick : spotify).finish(url.searchParams); } catch (e) { title = "Ça n'a pas marché"; text = e.message; }
      const en = store.data.settings.lang === 'en' || (store.data.settings.lang === 'auto' && !/^fr\b/i.test(req.headers['accept-language'] ?? 'fr')); if (en) { title = translate(title); text = translate(text); }
      const safe = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return res.end(`<!doctype html><html lang="${en ? 'en' : 'fr'}"><meta charset="utf-8"><title>Belu'Deck</title><link rel="stylesheet" href="/keys.css"><body style="display:grid;place-content:center;min-height:100vh;text-align:center"><img src="/logo.png" alt="" style="height:64px;margin:auto"><h1 style="margin:20px 0 6px">${safe(title)}</h1><p style="margin:0;color:var(--doux)">${safe(text)}</p>`);
    }
    if (p.startsWith('/api/admin/')) {
      if (!isLocal(req)) throw oops(403, "L'éditeur s'ouvre uniquement sur le PC");
      if (!allowed(req)) throw oops(401, 'Connecte-toi');
      const fn = admin[`${req.method} ${p.slice(11)}`];
      if (!fn) throw oops(404, 'Introuvable');
      return reply(res, 200, await fn(req, url));
    }
    if (req.method !== 'GET') throw oops(405, 'Refusé');
    if (p === '/pochette' || p === '/miniature') {
      const pic = p === '/pochette' ? art : shot; if (!allowed(req) || !pic.buf) throw oops(404, 'Introuvable');
      res.writeHead(200, { 'Content-Type': TYPES[`.${imageType(pic.buf)}`], 'Cache-Control': 'private, max-age=3600' });
      return res.end(pic.buf);
    }
    // Une icône de la grande collection. Lue seulement quand un bouton s'en sert.
    if (p.startsWith('/icone/')) {
      const name = /^\/icone\/([a-z0-9-]{1,40})\.svg$/.exec(p)?.[1]; if (!allowed(req) || !name) throw oops(404, 'Introuvable');
      collection ??= JSON.parse(await fs.promises.readFile(path.join(PUBLIC, 'collection.json'), 'utf8')); if (!Object.hasOwn(collection, name)) throw oops(404, 'Introuvable');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=31536000, immutable' });
      return res.end(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" stroke="#000" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">${collection[name][1]}</svg>`);
    }
    if (p.startsWith('/icones/')) {
      const name = p.slice(8);
      if (!allowed(req) || !/^[a-f0-9]{16}\.(png|jpg|webp|gif)$/.test(name)) throw oops(404, 'Introuvable');
      return file(req, res, path.join(store.icons, name), 'private, max-age=31536000, immutable');
    }
    // Langue choisie sur le PC, lue par la page avant tout le reste. Elle cache la page le temps de traduire.
    if (p === '/langue.js') {
      res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      return res.end(`globalThis.LANGUE = '${store.data.settings.lang}';\nif (LANGUE === 'en' || (LANGUE !== 'fr' && !/^fr\\b/i.test(navigator.language || 'fr'))) { document.documentElement.lang = 'en'; document.documentElement.className = 'attend'; setTimeout(function () { document.documentElement.classList.remove('attend'); }, 2500); }\n`);
    }
    const rel = PAGES[p] ? '/' + PAGES[p] : p;
    if (EDITOR_FILES.has(rel) && !isLocal(req)) throw oops(403, "L'éditeur s'ouvre uniquement sur le PC, à l'adresse http://localhost");
    const full = path.join(PUBLIC, path.normalize(decodeURIComponent(rel)));
    if (!full.startsWith(PUBLIC + path.sep)) throw oops(404, 'Introuvable');
    return file(req, res, full);
  }

  const server = http.createServer((req, res) => handle(req, res).catch((e) => {
    if (!res.headersSent) reply(res, e.status ?? (e instanceof URIError ? 400 : 500), { error: e.message });
    else res.end();
  }));
  server.on('upgrade', (req, socket, head) => {
    const device = store.deviceFor(cookie(req));
    if (req.url !== '/ws' || !sameOrigin(req) || !device) { socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, device));
  });
  const close = () => { clearInterval(poll); clearInterval(quick); clearInterval(load); clearInterval(updates); gpu.stop(); timers.forEach((t) => clearTimeout(t.handle)); discord.stop(); obs.stop(); twitch.want(false); kick.want(false); player?.close?.(); clearTimeout(voiceTimer); clearInterval(beat); wss.clients.forEach((w) => w.terminate()); win.stop?.(); slowWin.stop?.(); server.close(); server.closeAllConnections?.(); };
  return { server, store, close, win, discord, obs, spotify, twitch, kick, findLogos, refresh };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = Number(process.env.PORT) || 4747;
  const editor = `http://localhost:${PORT}/editeur`;
  const quiet = process.argv.includes('--discret');
  const openEditor = () => { if (!quiet && process.platform === 'win32') spawn('explorer.exe', [editor], { detached: true, stdio: 'ignore' }).unref(); };
  const deck = createDeck();
  deck.server.on('error', async (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    const other = await fetch(`http://127.0.0.1:${PORT}/api/ping`).then((r) => r.json()).catch(() => null);
    if (other?.app === 'stream-deck-maison') { console.log("Le deck tourne déjà, j'ouvre l'éditeur."); openEditor(); process.exit(0); }
    console.error(`Le port ${PORT} est déjà pris par un autre programme. Ferme-le, ou lance le deck avec un autre port : set PORT=4848 puis node server.js`);
    process.exit(1);
  });
  deck.server.listen(PORT, '0.0.0.0', () => {
    console.log(`\n  Belu'Deck\n\n  Éditeur : ${editor}\n  Laisse cette fenêtre ouverte (tu peux la réduire). La fermer arrête le deck.\n`);
    if (process.platform === 'win32') deck.win.run('ping', [], 30000).then(() => { console.log('  Contrôle de Windows : prêt'); return deck.findLogos(); }, (e) => console.error(`  Contrôle de Windows : ${e.message}`));
    openEditor();
  });
}
