import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { timing } from '../public/karaoke.js';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { Updater, newer } from '../lib/update.js';
import { Lyrics, parseLrc, shortTitle } from '../lib/lyrics.js';
import { BACK, SPAN, layout, settle, keepPlaces, resize } from '../public/layout.js';
import { Gpu, parseGpu } from '../lib/gpu.js';
import { DiscordLink } from '../lib/discord.js';
import { WebSocket, WebSocketServer } from 'ws';
import { createDeck } from '../server.js';
import { cleanButtons, defaultButtons, upgrade, Store, cleanLook } from '../lib/store.js';
import { parseState, lights } from '../lib/actions.js';

// Le deck de Beluga, d'avant les extensions
const B = (label, action, logo = '') => ({ label, icon: { kind: 'set', name: 'star' }, color: 'creme', logo, action });
const oldButtons = () => [B('Micro', { type: 'discord', cmd: 'mute' }, 'Discord'), B('Muet', { type: 'volume', cmd: 'mute' }), B('Lecture', { type: 'media', cmd: 'playpause' }, 'Spotify'), B('Suivant', { type: 'media', cmd: 'next' }, 'Spotify'),
  B('Discord', { type: 'app', mode: 'open', path: 'discord://', process: 'Discord', force: true }, 'Discord'), B('Spotify', { type: 'app', mode: 'open', path: 'spotify:', process: 'Spotify', force: true }, 'Spotify')];
const until = async (ok) => { for (let i = 0; i < 300; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)); } throw new Error('trop long'); };

class FakeWin {
  calls = []; state = '0.5\n0\n1\nDiscord\nchrome\n{"playing":true,"title":"Voyager","artist":"Daft Punk","pos":10,"dur":200,"shuffle":false,"repeat":"None"}';
  async run(cmd, args = []) {
    if (cmd === 'state') return this.state;
    this.calls.push([cmd, ...args]);
    if (cmd === 'close' && args[0] === 'Rien') throw new Error("Rien n'est pas ouvert");
    if (cmd === 'icon') return fs.readFileSync(new URL('../public/icon-180.png', import.meta.url)).toString('base64');
    if (cmd === 'apps') return 'Discord\tcom.disc\tDiscord\nCalculatrice\tcalc!App\t';
    return '';
  }
}
async function setup(t, { fresh = false, ...more } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-'));
  if (!fresh) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ buttons: oldButtons(), settings: { remote: false } }));
  const win = new FakeWin();
  const PASS = 'motdepasse-test';
  const deck = createDeck({ dataDir: dir, win, slowWin: win, startup: null, pollMs: 50, ...more, webFetch: async (u, o) => { win.calls.push(['fetch', u, o.body]); return { ok: true }; } });
  await new Promise((r) => deck.server.listen(0, '127.0.0.1', r));
  // Un fichier peut encore être en train de s'écrire : on réessaie un moment
  t.after(async () => { deck.close(); for (let i = 0; i < 40; i++) try { return fs.rmSync(dir, { recursive: true, force: true }); } catch { await new Promise((r) => setTimeout(r, 50)); } });
  const port = deck.server.address().port;
  const phoneHost = `192.168.1.10:${port}`; // un Host non local suffit à être traité comme un téléphone
  const call = (method, url, { host = `localhost:${port}`, origin = `http://${host}`, body, cookie } = {}) => new Promise((resolve, reject) => {
    const r = http.request({ port, host: '127.0.0.1', method, path: url, headers: { host, ...(origin && { origin }), ...(cookie && { cookie }) } }, (res) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: s, json: () => JSON.parse(s) })); });
    r.on('error', reject); r.end(body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body));
  });
  const jar = (r) => r.headers['set-cookie'][0].split(';')[0];
  const signup = () => call('POST', '/api/signup', { body: { user: 'Beluga', password: PASS, device: 'Ce PC' } });
  const pc = jar(await signup());
  const login = (host = phoneHost, password = PASS, user = 'beluga') => call('POST', '/api/login', { host, body: { user, password, device: 'iPhone' } });
  const pairPhone = async () => jar(await login());
  const pcCall = (m, u, o = {}) => call(m, u, { cookie: pc, ...o });
  const socket = (cookie, origin = `http://${phoneHost}`) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { host: phoneHost, origin, ...(cookie && { cookie }) } });
    const got = []; const waits = [];
    ws.on('message', (m, bin) => { if (bin) return; const j = JSON.parse(m); got.push(j); for (const w of [...waits]) if (w()) waits.splice(waits.indexOf(w), 1); });
    ws.next = (type, ok = () => true) => new Promise((res) => { const look = () => { const i = got.findIndex((x) => x.t === type && ok(x)); if (i >= 0) { res(got.splice(i, 1)[0]); return true; } return false; }; if (!look()) waits.push(look); });
    ws.on('open', () => resolve(ws)); ws.on('error', reject);
  });
  return { deck, win, call, pcCall, pc, jar, signup, login, phoneHost, pairPhone, socket, dir };
}

test('un téléphone non relié ne peut rien faire', async (t) => {
  const { call, phoneHost, socket } = await setup(t);
  assert.equal((await call('GET', '/api/ping', { host: phoneHost })).json().signedIn, false);
  await assert.rejects(socket());
  await assert.rejects(socket('deck=' + 'a'.repeat(64)));
});
test("l'éditeur est fermé au réseau, même pour un téléphone relié", async (t) => {
  const { call, phoneHost, pairPhone } = await setup(t);
  const cookie = await pairPhone();
  for (const u of ['/editeur', '/editor.js', '/api/admin/config', '/api/admin/devices']) assert.equal((await call('GET', u, { host: phoneHost, cookie })).status, 403, u);
  assert.equal((await call('PUT', '/api/admin/config', { host: phoneHost, cookie, body: { buttons: [] } })).status, 403);
  assert.equal((await call('GET', '/editeur')).status, 200);
});
test('un autre site ouvert sur le PC ne peut pas commander le deck', async (t) => {
  const { call, pairPhone, socket } = await setup(t);
  for (const origin of ['https://mechant.example', null]) assert.equal((await call('POST', '/api/admin/test', { origin, body: { action: { type: 'lock' } } })).status, 403);
  await assert.rejects(socket(await pairPhone(), 'https://mechant.example'));
});
test('même sur le PC, il faut être connecté', async (t) => {
  const { call, pcCall } = await setup(t);
  assert.equal((await call('GET', '/api/admin/config')).status, 401);
  assert.equal((await call('PUT', '/api/admin/config', { body: { buttons: [] } })).status, 401);
  assert.equal((await pcCall('GET', '/api/admin/config')).status, 200);
});
test('un seul compte, créé sur le PC, mot de passe jamais écrit en clair', async (t) => {
  const { call, phoneHost, signup, dir, pcCall } = await setup(t);
  assert.equal((await signup()).status, 409);
  const f = path.join(dir, 'compte.json');
  assert.ok(!fs.readFileSync(f, 'utf8').includes('motdepasse'));
  fs.rmSync(f);
  assert.equal((await pcCall('GET', '/api/admin/config')).status, 401);
  assert.equal((await call('POST', '/api/signup', { host: phoneHost, body: { user: 'x', password: 'abcdefgh' } })).status, 403);
  assert.equal((await call('POST', '/api/signup', { body: { user: 'x', password: 'court' } })).status, 400);
  assert.equal((await signup()).status, 200);
});
test('rester connecté : choisi, la connexion survit au redémarrage ; sinon elle est oubliée', async (t) => {
  const { call, dir, phoneHost } = await setup(t);
  const go = async (stay) => (await call('POST', '/api/login', { host: phoneHost, body: { user: 'beluga', password: 'motdepasse-test', device: 'x', stay } })).headers['set-cookie'][0];
  const tok = (c) => c.split(';')[0].slice(5), yes = await go(true); assert.match(yes, /Max-Age=/); assert.ok(new Store(dir).deviceFor(tok(yes)));
  const no = await go(false); assert.doesNotMatch(no, /Max-Age=/); assert.equal(new Store(dir).deviceFor(tok(no)), null);
});
test('taille et apparence : changées au téléphone, visibles sur le PC, et gardées', async (t) => {
  const { dir, socket, pairPhone, pcCall } = await setup(t);
  const ws = await socket(await pairPhone()); const { buttons, look } = await ws.next('layout'); assert.equal(look.size, 2);
  ws.send(JSON.stringify({ t: 'arrange', id: buttons[1].id, size: 'wide', cols: 4, at: [2, 8] })); await ws.next('sync');
  ws.send(JSON.stringify({ t: 'look', look: { size: 0, style: 'color', gap: 'x' } })); await ws.next('sync');
  let c = (await pcCall('GET', '/api/admin/config')).json();
  assert.equal(c.buttons[1].size, 'wide'); assert.deepEqual(c.buttons[1].pos, { 4: [2, 8] }); assert.deepEqual([Object.values(new Store(dir).data.sizes)[0], c.look.style, c.look.gap], [0, 'color', 1]);
  assert.equal(c.buttons.length, buttons.length); assert.deepEqual(new Store(dir).data.look, c.look);
  await pcCall('PUT', '/api/admin/look', { body: { round: 2 } }); assert.ok(await ws.next('layout', (x) => x.look.round === 2 && x.look.size === 0));
  ws.send(JSON.stringify({ t: 'arrange', id: 'nope', size: 'big' })); assert.equal((await ws.next('done')).ok, false);
  ws.send(JSON.stringify({ t: 'arrange', id: buttons[1].id, size: 'enorme', cols: 4, at: [99, -5] })); await ws.next('sync'); c = (await pcCall('GET', '/api/admin/config')).json(); assert.equal(c.buttons[1].size, 'wide'); assert.deepEqual(c.buttons[1].pos[4], [4, 0]);
  ws.close();
});
test("l'écran du téléphone arrive sur le PC, suit la rotation et reste connu hors ligne", async (t) => {
  const { deck, pc, socket, pairPhone } = await setup(t); const port = deck.server.address().port;
  const ed = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { host: `localhost:${port}`, origin: `http://localhost:${port}`, cookie: pc } });
  let last = null; ed.on('message', (m) => { const j = JSON.parse(m); if (j.t === 'screens') last = j.list; }); await new Promise((r) => ed.on('open', r));
  const until = async (ok) => { while (!(last && ok(last))) await new Promise((r) => setTimeout(r, 10)); return last[0]; };
  const ws = await socket(await pairPhone()); await ws.next('layout');
  const scr = (w, h) => ({ t: 'screen', w, h, grid: { x: 14, y: 200, w: w - 28, h: h - 200 }, music: null, volume: null });
  ws.send(JSON.stringify(scr(390, 844))); assert.equal((await until((l) => l.length === 1)).online, true);
  ws.send(JSON.stringify(scr(844, 390))); await until((l) => l[0].w === 844);
  ws.send(JSON.stringify({ t: 'screen', w: 'x' })); assert.equal((await ws.next('done')).ok, false);
  ws.close(); assert.equal((await until((l) => !l[0].online)).w, 844); ed.close();
});
test('placement libre : cases vides gardées, échange, jamais de superposition', () => {
  const make = (...sizes) => sizes.map((size, i) => ({ id: `b${i}`, size }));
  const clash = (list, places, cols) => { const seen = new Set(); for (const b of list) { const [w, h] = SPAN[b.size], [c, r] = places[b.id]; assert.ok(c >= 0 && r >= 0 && c + w <= cols * 2, `${b.id} sort de la grille`); for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) { assert.ok(!seen.has(`${x},${y}`), `${b.id} en chevauche un autre`); seen.add(`${x},${y}`); } } };
  let l = make('normal', 'normal', 'normal', 'normal'); assert.deepEqual(layout(l, 3).b3, [0, 2]);
  keepPlaces(l, 3, settle(l, 3, 'b1', [2, 10])); let p = layout(l, 3); assert.deepEqual([p.b0, p.b1, p.b2], [[0, 0], [2, 10], [4, 0]], 'la case du milieu reste vide');
  assert.deepEqual(layout(l, 5).b1, [2, 0], "l'autre sens garde son rangement");
  keepPlaces(l, 3, settle(l, 3, 'b0', p.b2)); p = layout(l, 3); assert.deepEqual([p.b0, p.b2], [[4, 0], [0, 0]], 'échange');
  l.push({ id: 'neuf', size: 'normal' }); assert.ok(layout(l, 3).neuf[1] >= 10, 'un nouveau bouton ne bouche pas un vide');
  let seed = 7; const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; }; const S = Object.keys(SPAN);
  for (let t = 0; t < 400; t++) {
    const cols = 2 + rnd(6), list = make(...Array.from({ length: 1 + rnd(14) }, () => S[rnd(4)]));
    for (let k = 0; k < 6; k++) { const b = list[rnd(list.length)]; if (rnd(3)) keepPlaces(list, cols, settle(list, cols, b.id, [rnd(16) - 2, rnd(20) - 2])); else resize(list, b.id, S[rnd(4)]); clash(list, layout(list, cols), cols); assert.deepEqual(layout(cleanButtons(list.map((x) => ({ ...x, id: `aaaa${x.id}`, action: { type: 'lock' } }))), cols)[`aaaa${b.id}`], layout(list, cols)[b.id]); }
  }
});
test('paroles mot par mot : temps exacts ou estimés, dans l\'ordre et sans déborder', () => {
  assert.deepEqual(parseLrc('[00:10.00]<00:10.00>un <00:10.60>deux')[0], { t: 10, text: 'un deux', words: [{ t: 10, text: 'un' }, { t: 10.6, text: 'deux' }] });
  const exact = timing({ t: 10, text: 'un deux', words: [{ t: 10, text: 'un' }, { t: 10.6, text: 'deux' }] }, 14); assert.deepEqual(exact.map((w) => w.a), [10, 10.6]); assert.equal(exact[0].b, 10.6);
  for (const [text, end] of [['une ligne normale avec plusieurs mots', 13], ['vite vite vite vite vite vite', 10.8], ['long silence après', 40], ['日本語の歌詞', 13], ['ok', 10.1]]) {
    const w = timing({ t: 10, text }, end); w.forEach((x, i) => { assert.ok(x.b > x.a); assert.equal(x.a, i ? w[i - 1].b : 10); }); assert.ok(w.at(-1).b <= Math.max(end, 10.3)); if (end === 40) assert.ok(w.at(-1).b < 14, 'ne traîne pas pendant le silence');
  }
});
test('paroles : temps, titres à rallonge, recherche de secours, absence et panne', async () => {
  assert.deepEqual(parseLrc('[ar:X]\n[offset:+500]\n[00:12.50][01:00.00]la la\n[00:05.1]\nsans temps'), [{ t: 4.6, text: '' }, { t: 12, text: 'la la' }, { t: 59.5, text: 'la la' }]);
  assert.equal(shortTitle('Demo (feat. Untel) - Remastered 2011'), 'Demo'); assert.equal(shortTitle('Allô - la suite'), 'Allô - la suite');
  const asked = []; let mode = 'ok';
const db = [{ id: 1, trackName: 'Demo', artistName: 'Autre', duration: 200, syncedLyrics: '[00:01.00]mauvais artiste' }, { id: 2, trackName: 'Demo', artistName: 'Élan', duration: 260, syncedLyrics: '[00:01.00]mauvaise durée' }, { id: 5, trackName: 'Demolition', artistName: 'Élan', duration: 200, syncedLyrics: '[00:01.00]mauvais titre' }, { id: 3, trackName: 'Demo', artistName: 'Élan', duration: 199, plainLyrics: 'texte' }, { id: 4, trackName: 'Demo (Live)', artistName: 'Elan', duration: 202, syncedLyrics: '[00:01.00]bon' }];
  const fetcher = async (u) => { asked.push(new URL(u)); if (mode === 'panne') throw new Error('x'); return u.includes('/search') ? { ok: true, status: 200, json: async () => (mode === 'vide' ? [] : mode === 'large' ? (u.includes('q=') ? db : []) : mode === 'version' ? [db[1]] : db) } : { ok: false, status: 404 }; };
  const l = new Lyrics({ fetcher }); const song = { title: 'Demo - Live', artist: 'Élan, Untel', album: 'A', dur: 200.4 };
  { const x = await l.find(song); assert.deepEqual([x.lines, x.synced], [[{ t: 1, text: 'bon' }], true]); }
  assert.equal(asked[0].searchParams.get('duration'), '200'); const n = asked.length; await l.find(song); assert.equal(asked.length, n, 'gardé en mémoire');
  const l2 = new Lyrics({ fetcher }); mode = 'large'; assert.equal((await l2.find(song)).lines[0].text, 'bon', 'trouvé par la recherche large');
  const l3 = new Lyrics({ fetcher }); mode = 'version'; assert.deepEqual(await l3.find(song), { lines: [{ text: 'mauvaise durée' }], synced: false, instrumental: false }, 'autre version : texte sans les temps');
  mode = 'vide'; assert.equal(await l.find({ ...song, title: 'Rien' }), null); mode = 'ok'; assert.equal(await l.find({ ...song, title: 'Rien' }), null, 'absence gardée un moment'); const k = asked.length; await l.find({ ...song, title: 'Rien' }, true); assert.ok(asked.length > k, 'Réessayer relance vraiment');
  mode = 'panne'; await assert.rejects(l.find({ ...song, title: 'Panne' }), /ne répond pas/); mode = 'ok'; assert.ok(await l.find({ ...song, title: 'Demo', dur: 201 }), 'une panne ne reste pas en mémoire');
});
test('paroles : deuxième service, limite respectée, paroles collées', async (t) => {
  const asked = []; let mode = 'ok'; const hit = { track: { title: 'Rare', artist: 'Petit Groupe', duration: 100 }, meta: { level: 'line', source: { id: 'deezer' } }, lines: [{ text: 'trouvé', start: 2000, end: 4000 }] };
  const fetcher = async (u, o) => { asked.push([u, o.headers['User-Agent']]); if (!u.includes('lrcmux')) { if (mode === 'panne') throw new Error('x'); return { ok: true, status: 200, json: async () => [] }; } if (mode === 'limite') return { ok: false, status: 429, headers: new Map([['retry-after', '60']]) }; return { ok: true, status: 200, json: async () => ({ ...hit, ...(mode === 'autre' && { track: { ...hit.track, artist: 'Quelqu’un' } }) }) }; };
  const song = { title: 'Rare', artist: 'Petit Groupe', album: '', dur: 100 }, L = () => new Lyrics({ fetcher }), more = () => asked.filter(([u]) => u.includes('lrcmux')).length;
  assert.equal((await L().find(song)).lines[0].text, 'trouvé'); assert.match(asked.at(-1)[1], /^BeluDeck/); mode = 'autre'; assert.equal(await L().find(song), null, 'mauvais artiste refusé'); mode = 'panne'; assert.equal((await L().find(song)).synced, true, 'LRCLIB en panne : le second prend le relais');
  mode = 'limite'; const l = L(); assert.equal(await l.find(song), null); const n = more(); await l.find({ ...song, title: 'Autre' }); assert.equal(more(), n, 'on attend la fin de la limite');
  const { pcCall, call, socket, pairPhone, dir } = await setup(t, { lyrics: new Lyrics({ fetcher }) }), cookie = await pairPhone(), ws = await socket(cookie);
  assert.equal((await pcCall('GET', '/api/admin/paroles')).json().songs[0].title, 'Voyager'); assert.equal((await pcCall('PUT', '/api/admin/paroles', { body: { title: 'Voyager', artist: 'Daft Punk', text: 'un\ndeux' } })).status, 200); await ws.next('parolesneuves');
  ws.send('{"t":"lyrics"}'); assert.deepEqual((await ws.next('lyrics')).lines, [{ text: 'un' }, { text: 'deux' }]); await pcCall('PUT', '/api/admin/paroles', { body: { title: 'Voyager', artist: 'Daft Punk', text: '[00:03.00]calé' } }); ws.send('{"t":"lyrics"}'); assert.equal((await ws.next('lyrics')).synced, true);
  assert.equal((await pcCall('GET', '/api/admin/paroles')).json().songs[0].text, '[00:03.00]calé'); await pcCall('PUT', '/api/admin/paroles', { body: { title: 'Voyager', artist: 'Daft Punk', text: '' } }); ws.send('{"t":"lyrics"}'); assert.equal((await ws.next('lyrics')).none, true); ws.close();
});
test('mise à jour GitHub : trouvée, vérifiée, installée sans toucher aux données', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maj-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const put = (p, s) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), s); }; const get = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  put('version.txt', '2.9.0\n'); put('server.js', 'vieux'); put('app/main.cjs', 'vieux'); put('data/compte.json', 'à moi'); put('update.json', '{"repo":"a/b","base":1}');
  const pack = (over = {}, files = {}) => zlib.gzipSync(JSON.stringify({ version: '2.10.0', base: 1, files: Object.fromEntries(Object.entries({ 'server.js': 'neuf', 'app/main.cjs': 'neuf', 'lib/x.js': 'ajout', 'version.txt': '2.10.0', ...files }).map(([k, v]) => [k, Buffer.from(v).toString('base64')])), ...over }));
  let buf = pack(), rel = {}; const sha = (b) => `sha256:${crypto.createHash('sha256').update(b).digest('hex')}`;
  const fetcher = async (u) => (u.includes('api.') ? { ok: true, status: 200, json: async () => ({ tag_name: 'v2.10.0', body: 'Nouveautés', assets: [{ name: 'autre.zip' }, { name: 'mise-a-jour.json.gz', size: buf.length, digest: sha(buf), browser_download_url: 'https://github.com/a/b/releases/download/v2.10.0/mise-a-jour.json.gz', ...rel }] }) } : { ok: true, status: 200, arrayBuffer: async () => buf });
  const make = () => new Updater({ root, fetcher }); const attempt = async () => { const u = make(); await u.check(); return u.apply(); };
  assert.equal((await make().check()).found.version, '2.10.0');
  for (const bad of [() => { rel = { digest: sha(Buffer.from('x')) }; }, () => { rel = { digest: undefined }; }, () => { rel = { browser_download_url: 'https://mechant.example/x' }; }, () => { rel = {}; buf = pack({}, { '../dehors.js': 'x' }); }, () => { buf = pack({}, { 'data/compte.json': 'volé' }); }, () => { buf = pack({}, { 'update.json': '{}' }); }, () => { buf = pack({ base: 2 }); }, () => { buf = pack({ version: '9.9.9' }); }]) { bad(); await assert.rejects(attempt()); assert.equal(get('server.js'), 'vieux'); assert.equal(get('version.txt'), '2.9.0\n'); }
  buf = pack(); await attempt(); assert.deepEqual([get('server.js'), get('lib/x.js'), get('version.txt'), get('data/compte.json'), get('update-backup/server.js')], ['neuf', 'ajout', '2.10.0\n', 'à moi', 'vieux']);
  assert.equal((await make().check()).found, null, 'à jour'); assert.ok(newer('2.10.0', '2.9.9') && !newer('v2.6.1', '2.6.1') && !newer('beta', '1.0.0'));
  put('update.json', '{"repo":""}'); let called = false; const off = new Updater({ root, fetcher: async () => { called = true; } }); await off.check(); assert.ok(!off.status.ready && !called, 'endormi sans dépôt');
});
test('5 erreurs, même simultanées, bloquent la connexion', async (t) => {
  const { login, phoneHost } = await setup(t);
  const r = await Promise.all(Array.from({ length: 5 }, () => login(phoneHost, 'mauvais-mdp')));
  assert.ok(r.every((x) => x.status === 403));
  assert.equal((await login()).status, 429);
});
test('se déconnecter puis se reconnecter garde les boutons', async (t) => {
  const { call, pcCall, pc, jar, login, phoneHost } = await setup(t);
  await pcCall('PUT', '/api/admin/config', { body: { buttons: [{ label: 'À moi', action: { type: 'lock' } }] } });
  await pcCall('POST', '/api/logout', { body: {} });
  assert.equal((await pcCall('GET', '/api/admin/config')).status, 401);
  const again = jar(await login(phoneHost.replace(/^[^:]+/, 'localhost')));
  assert.notEqual(again, pc);
  assert.equal((await call('GET', '/api/admin/config', { cookie: again })).json().buttons[0].label, 'À moi');
});
test('le logo vient de l\'appli installée ; une appli absente prend le logo officiel fourni', async (t) => {
  const { deck, socket, pairPhone } = await setup(t);
  await deck.findLogos();
  const ws = await socket(await pairPhone()); const { buttons } = await ws.next('layout');
  assert.match(buttons.find((b) => b.label === 'Micro').badge, /\.png$/);
  assert.equal(buttons.find((b) => b.label === 'Discord').icon.kind, 'file');
  assert.match(buttons.find((b) => b.label === 'Lecture').badge, /\.png$/);
  ws.close();
});
test('Spotify est visé seul, et le téléphone ne voit ni chemins ni raccourcis', async (t) => {
  const { win, socket, pairPhone } = await setup(t);
  const ws = await socket(await pairPhone());
  const { buttons } = await ws.next('layout');
  assert.ok(!/discord:\/\/|spotify:|CTRL/.test(JSON.stringify(buttons)));
  const press = async (label) => { const b = buttons.find((x) => x.label === label); ws.send(JSON.stringify({ t: 'press', id: b.id })); return ws.next('done', (d) => d.id === b.id); };
  await press('Lecture'); await press('Suivant'); await press('Micro'); await press('Discord');
  assert.deepEqual(win.calls.filter((c) => !['apps', 'icon', 'art'].includes(c[0])), [['media', 'playpause', ''], ['media', 'next', ''], ['keys', '17,18,16,77'], ['open', 'discord://', '']]);
  assert.ok(!win.calls.some((c) => c[0] === 'keys' && c[1] === '179'), 'jamais la touche multimédia globale');
  ws.send(JSON.stringify({ t: 'press', id: 'inconnu' }));
  assert.equal((await ws.next('done')).ok, false);
  assert.equal((await ws.next('state')).media.title, 'Voyager');
  ws.close();
});
test("la souris est refusée tant qu'elle n'est pas activée sur le PC", async (t) => {
  const { win, socket, pairPhone, pcCall } = await setup(t);
  const ws = await socket(await pairPhone()); await ws.next('layout');
  ws.send(JSON.stringify({ t: 'type', text: 'pirate' })); assert.equal((await ws.next('done')).ok, false);
  assert.ok(!win.calls.some((c) => c[0] === 'type'));
  await pcCall('PUT', '/api/admin/settings', { body: { remote: true } });
  assert.equal((await ws.next('layout')).remote, true);
  ws.send(JSON.stringify({ t: 'type', text: 'salut' })); ws.send(JSON.stringify({ t: 'mixer' })); await ws.next('mixer');
  assert.ok(win.calls.some((c) => c[0] === 'type' && c[1] === 'salut'));
  ws.send(JSON.stringify({ t: 'key', k: 'constructor' })); assert.equal((await ws.next('done')).ok, false);
  ws.send(JSON.stringify({ t: 'volume', v: 'abc' })); assert.equal((await ws.next('done')).ok, false);
  ws.close();
});
test('suite, appui long, webhook, minuteur, dossier automatique', async (t) => {
  const { win, socket, pairPhone, pcCall } = await setup(t);
  const hook = 'https://discord.com/api/webhooks/123/abc-DEF';
  const r = await pcCall('PUT', '/api/admin/config', { body: { buttons: [
    { id: 'aaaa1', label: 'Suite', action: { type: 'multi', steps: [{ wait: 0, action: { type: 'lock' } }, { wait: 0.05, action: { type: 'text', text: 'ok', enter: true } }] }, long: { type: 'webhook', url: hook, message: '@everyone coucou' } },
    { id: 'bbbb1', label: 'Min', action: { type: 'timer', minutes: 5 } },
    { id: 'cccc1', label: 'Off', action: { type: 'power', cmd: 'shutdown' } },
    { id: 'dddd1', label: 'Jeu', action: { type: 'folder', auto: 'Chrome.exe' }, children: [] },
  ] } });
  assert.equal(r.status, 200, r.text);
  const ws = await socket(await pairPhone()); const { buttons } = await ws.next('layout');
  assert.equal(buttons[2].confirm, 'always'); assert.equal(buttons[0].long, true); assert.ok(!JSON.stringify(buttons).includes('webhooks'));
  const go = async (id, long) => { ws.send(JSON.stringify({ t: 'press', id, long })); return ws.next('done', (d) => d.id === id); };
  await go('aaaa1'); await go('aaaa1', true);
  const c = win.calls.filter((x) => ['lock', 'type', 'fetch'].includes(x[0]));
  assert.deepEqual(c.slice(0, 2), [['lock'], ['type', 'ok', '1']]); assert.equal(c[2][1], hook); assert.deepEqual(JSON.parse(c[2][2]).allowed_mentions, { parse: [] });
  await go('bbbb1'); const st = await ws.next('state', (x) => x.lights.bbbb1); assert.ok(st.lights.bbbb1.left > 290);
  assert.deepEqual(st.auto, ['dddd1']);
  assert.equal((await go('bbbb1')).text, 'Minuteur arrêté');
  for (const action of [{ type: 'webhook', url: 'https://mechant.example/api/webhooks/1/a' }, { type: 'multi', steps: [{ action: { type: 'multi', steps: [] } }] }, { type: 'multi', steps: [{ action: { type: 'folder' } }] }]) assert.equal((await pcCall('PUT', '/api/admin/config', { body: { buttons: [{ label: 'x', action }] } })).status, 400);
  ws.close();
});
test('liaison Discord : autorisation, état, couper, raccrocher', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-')); const pipe = path.join(dir, 'ipc'); const seen = []; const voice = { mute: false, deaf: false };
  const fr = (d) => { const b = Buffer.from(JSON.stringify(d)); const h = Buffer.alloc(8); h.writeUInt32LE(1, 0); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };
  const srv = net.createServer((s) => { let buf = Buffer.alloc(0); s.on('error', () => {}); s.on('data', (d) => { buf = Buffer.concat([buf, d]); while (buf.length >= 8) { const op = buf.readUInt32LE(0), n = buf.readUInt32LE(4); if (buf.length < 8 + n) return; const m = JSON.parse(buf.toString('utf8', 8, 8 + n)); buf = buf.subarray(8 + n);
    if (op === 0) { const x = fr({ cmd: 'DISPATCH', evt: 'READY', data: {} }); s.write(x.subarray(0, 5)); setTimeout(() => s.write(x.subarray(5)), 5); continue; }
    seen.push([m.cmd, m.args]); if (m.cmd === 'SET_VOICE_SETTINGS') Object.assign(voice, m.args);
    s.write(fr({ cmd: m.cmd, nonce: m.nonce, data: m.cmd === 'AUTHORIZE' ? { code: 'c' } : m.cmd.includes('VOICE_SETTINGS') ? voice : m.cmd === 'GET_SELECTED_VOICE_CHANNEL' ? { name: 'Général', voice_states: [] } : {} })); } }); });
  await new Promise((r) => srv.listen(pipe, r));
  const api = http.createServer((q, r) => { r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ access_token: 'AT', refresh_token: 'RT', expires_in: 604800 })); });
  await new Promise((r) => api.listen(0, '127.0.0.1', r));
  const file = path.join(dir, 'discord.json'); const opt = { file, paths: () => [pipe], api: `http://127.0.0.1:${api.address().port}` };
  const d = new DiscordLink(opt); await d.link('123456789012345678', 'x'.repeat(32));
  assert.deepEqual(d.state, { linked: true, mute: false, deaf: false, channel: 'Général', sharing: false, volume: null });
  await d.act('mute'); assert.equal(d.state.mute, true); await d.act('mute'); assert.equal(voice.mute, false);
  await d.act('hangup'); assert.deepEqual(seen.at(-1), ['SELECT_VOICE_CHANNEL', { channel_id: null }]); await assert.rejects(d.act('hangup'));
  d.stop();
  const again = new DiscordLink(opt); await again.connect(false); assert.ok(again.state.linked); assert.equal(seen.filter((x) => x[0] === 'AUTHORIZE').length, 1);
  // Premier partage : l'ancienne connexion finit de se fermer après l'ouverture de la nouvelle (cas réel sous Windows)
  const lent = again.sock, vrai = lent.destroy.bind(lent), dial = again.dial.bind(again); lent.destroy = () => {}; again.dial = async () => { const x = await dial(); vrai(); return x; };
  const go = again.connect.bind(again); again.connect = async (k) => { setTimeout(() => lent.emit('close'), 1); return go(k); };
  assert.equal(await again.share(), 'Choisis ton écran dans Discord, sur le PC'); assert.ok(again.keys.share); assert.ok(again.state.linked); assert.equal(seen.filter((x) => x[0] === 'AUTHORIZE').length, 2); assert.equal(seen.at(-1)[0], 'TOGGLE_SCREENSHARE'); again.stop();
  again.unlink(); assert.ok(!fs.existsSync(file)); again.stop(); srv.close(); api.close(); api.closeAllConnections(); fs.rmSync(dir, { recursive: true, force: true });
});
test('un deck de la version 1 est repris sans rien perdre', () => {
  const b = cleanButtons(upgrade([{ id: 'abcd12', label: 'Mon mute', icon: { kind: 'set', name: 'mic' }, color: 'corail', logo: 'Discord', action: { type: 'hotkey', keys: ['CTRL', 'ALT', 'SHIFT', 'M'] } }, { id: 'abcd13', label: 'Lecture', logo: 'Spotify', action: { type: 'media', cmd: 'playpause' } }]));
  assert.deepEqual([b[0].id, b[0].label, b[0].color, b[0].action.type], ['abcd12', 'Mon mute', 'corail', 'discord']); assert.equal(b[1].action.target, 'spotify');
});
test('toutes les idées de la galerie sont valides', async () => {
  const { IDEAS } = await import('../public/ideas.js'); const { ICONS } = await import('../public/icons.js');
  for (const [, l] of IDEAS) for (const [label, icon, color, action, logo, long] of l) { assert.ok(ICONS[icon], `${label} : ${icon}`); const [c] = cleanButtons([{ label, color, icon: { kind: 'set', name: icon }, action, logo, long }]); assert.equal(c.color, color); if (long) assert.ok(c.long, label); }
});
test('modifier le deck met à jour le téléphone, retirer un appareil le coupe', async (t) => {
  const { deck, pcCall, socket, pairPhone } = await setup(t);
  const cookie = await pairPhone(); const ws = await socket(cookie); await ws.next('layout');
  assert.equal((await pcCall('PUT', '/api/admin/config', { body: { buttons: [{ label: 'Site', action: { type: 'url', url: 'https://kairobot.fr' } }] } })).status, 200);
  assert.equal((await ws.next('layout')).buttons[0].label, 'Site');
  const closed = new Promise((r) => ws.on('close', r));
  await pcCall('DELETE', `/api/admin/device?id=${deck.store.data.devices[1].id}`); await closed;
  await assert.rejects(socket(cookie));
});
test('une config invalide est refusée et ne remplace pas la bonne', async (t) => {
  const { deck, pcCall } = await setup(t); const before = JSON.stringify(deck.store.data.buttons);
  for (const action of [{ type: 'url', url: 'javascript:alert(1)' }, { type: 'hotkey', keys: ['constructor'] }, { type: 'app', mode: 'close', process: '..\\x' }, { type: 'zzz' }]) assert.equal((await pcCall('PUT', '/api/admin/config', { body: { buttons: [{ label: 'x', action }] } })).status, 400);
  assert.equal(JSON.stringify(deck.store.data.buttons), before);
});
test('images : vérifiées par leur contenu, et pas de sortie du dossier', async (t) => {
  const { pcCall } = await setup(t);
  assert.equal((await pcCall('POST', '/api/admin/icon', { body: Buffer.from('<svg onload=alert(1)>') })).status, 400);
  const png = fs.readFileSync(new URL('../public/icon-180.png', import.meta.url));
  const { name } = (await pcCall('POST', '/api/admin/icon', { body: png })).json();
  assert.equal((await pcCall('GET', `/icones/${name}`)).status, 200);
  for (const u of ['/..%2fserver.js', '/%2e%2e/data/config.json', '/icones/..%2fconfig.json']) assert.equal((await pcCall('GET', u)).status, 404, u);
});
test('config abîmée : une copie est gardée', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-')); fs.writeFileSync(path.join(dir, 'config.json'), '{cassé');
  const s = new Store(dir); assert.ok(s.data.buttons.length); assert.ok(fs.readdirSync(dir).some((f) => f.includes('abime'))); fs.rmSync(dir, { recursive: true });
});
test('carte graphique : lecture en continu, et arrêt quand plus aucun bouton ne la montre', async () => {
  assert.deepEqual(parseGpu('37, 61, 3072, 12288'), { use: 0.37, temp: 61, vram: 0.25 });
  assert.equal(parseGpu('[N/A], 50, 1, 2').use, null);
  const g = new Gpu({ command: process.execPath, args: ['-e', "setInterval(() => console.log('37, 61, 3072, 12288'), 20)"] });
  g.want(true); while (!g.value) await new Promise((r) => setTimeout(r, 10));
  const b = cleanButtons(['gpu', 'gputemp', 'vram'].map((show) => ({ action: { type: 'widget', show } })));
  assert.deepEqual(Object.values(lights(b, parseState(''), { gpu: g.value })).map((x) => x.text), ['37 %', '61 °C', '25 %']);
  assert.equal(Object.values(lights(b, parseState('')))[0].text, '–');
  g.want(false); assert.equal(g.child, null);
  const none = new Gpu({ command: 'introuvable-xyz' }); none.want(true); await new Promise((r) => setTimeout(r, 50)); assert.equal(none.value, null);
});
test('voyants : muet, volume, pause Spotify', () => {
  const b = cleanButtons(oldButtons()); const l = lights(b, parseState('0.2\n1\n\nspotify\n\n{"playing":false,"title":"a","artist":"b","pos":1,"dur":2,"shuffle":false,"repeat":"None"}'));
  assert.equal(l[b.find((x) => x.label === 'Muet').id].on, true);
  assert.equal(l[b.find((x) => x.label === 'Lecture').id].icon, 'play');
  assert.equal(l[b.find((x) => x.label === 'Spotify').id].on, true);
  assert.equal(parseState('0.2\n1\n\n\n\n{cassé').media, null);
});

/* ---------- Extensions ---------- */
test('extensions : éteintes sur une nouvelle installation, gardées sur un deck existant', async (t) => {
  const a = await setup(t, { fresh: true }), cfg = (await a.pcCall('GET', '/api/admin/config')).json();
  assert.deepEqual(cfg.settings.ext, { spotify: false, discord: false, twitch: false, sounds: false, obs: false, medal: false, youtube: false, kick: false, cat: false }); assert.ok(a.deck.discord.stopped && a.deck.obs.stopped);
  assert.ok(cfg.buttons.every((b) => !['media', 'discord', 'obs', 'game'].includes(b.action.type)));
  const b = await setup(t); assert.deepEqual((await b.pcCall('GET', '/api/admin/config')).json().settings.ext, { spotify: true, discord: true, twitch: true, sounds: true, obs: true, medal: true, youtube: true, kick: true, cat: false });
  // Éteindre une extension : son bouton reste, grisé, et explique quoi faire
  const ws = await b.socket(await b.pairPhone()); await ws.next('layout');
  assert.equal((await b.pcCall('PUT', '/api/admin/settings', { body: { ext: { spotify: false } } })).json().settings.ext.discord, true);
  const { buttons } = await ws.next('layout'), x = buttons.find((k) => k.label === 'Lecture'); assert.equal(x.off, true);
  ws.send(JSON.stringify({ t: 'press', id: x.id })); assert.match((await ws.next('done')).error, /Spotify/); assert.equal((await ws.next('state', (s) => !s.media)).media, null);
  await b.pcCall('PUT', '/api/admin/settings', { body: { remote: true } }); assert.equal(b.deck.store.data.settings.ext.spotify, false); ws.close();
});
test('vocal Discord : arrivées, parole, volume de chacun, changement de salon', async (t) => {
  const d = new DiscordLink({ file: '/nulle-part' }), sent = []; d.keys = { access: 'x' }; d.me = '1'; d.ready = true; d.sock = { destroy() {} };
  const who = (id, username, more = {}) => ({ user: { id, username, avatar: null }, nick: '', volume: 100, mute: false, voice_state: { self_mute: false, self_deaf: false, mute: false, deaf: false }, ...more }); let chan = { id: 'A', name: 'Général', voice_states: [who('2', 'zed'), who('1', 'moi')] };
  d.cmd = async (c, a, e) => { sent.push([c, a, e]); return c === 'GET_SELECTED_VOICE_CHANNEL' ? chan : {}; }; const ev = (evt, data) => d.receive({ cmd: 'DISPATCH', evt, data });
  ev('VOICE_CHANNEL_SELECT', { channel_id: 'A' }); await until(() => d.room); assert.deepEqual(d.view.members.map((m) => [m.name, m.me]), [['moi', true], ['zed', false]]); assert.equal(sent.filter((x) => x[0] === 'SUBSCRIBE' && x[1].channel_id === 'A').length, 5);
  ev('SPEAKING_START', { user_id: '2' }); assert.equal(d.view.members[1].talk, true); ev('VOICE_STATE_UPDATE', who('2', 'zed', { nick: 'Zed', voice_state: { self_mute: true } })); assert.deepEqual([d.view.members[1].name, d.view.members[1].mic, d.view.members[1].talk], ['Zed', false, true]); ev('SPEAKING_STOP', { user_id: '2' }); assert.equal(d.view.members[1].talk, false);
  ev('VOICE_STATE_CREATE', who('3', 'ana')); assert.equal(d.view.members.length, 3); ev('VOICE_STATE_DELETE', who('3', 'ana')); assert.equal(d.view.members.length, 2);
  await d.person('2', { volume: 150 }); assert.deepEqual(sent.at(-1).slice(0, 2), ['SET_USER_VOICE_SETTINGS', { user_id: '2', volume: 150 }]); await assert.rejects(d.person('9', { volume: 1 }));
  chan = { id: 'B', name: '', voice_states: [who('1', 'moi')] }; ev('VOICE_CHANNEL_SELECT', { channel_id: 'B' }); await until(() => d.room?.id === 'B'); assert.equal(sent.filter((x) => x[0] === 'UNSUBSCRIBE' && x[1].channel_id === 'A').length, 5); assert.equal(d.channel, 'Appel');
  ev('VOICE_CHANNEL_SELECT', { channel_id: null }); await until(() => !d.channel); assert.deepEqual(d.view.members, []); d.stop();
});
test('OBS : mot de passe, scènes, live, enregistrement, sources, fermeture', async (t) => {
  const h = (s) => crypto.createHash('sha256').update(s).digest('base64'), want = h(h('secret-obs' + 'sel') + 'defi'); const o = { scene: 'Jeu', stream: false, record: false, muted: { Micro: false }, replay: false }; let sock; const asked = [];
  const srv = new WebSocketServer({ port: 0, host: '127.0.0.1' }); await new Promise((r) => srv.on('listening', r)); const ev = (eventType, eventData) => sock.send(JSON.stringify({ op: 5, d: { eventType, eventData } }));
  srv.on('connection', (s) => { sock = s; s.send(JSON.stringify({ op: 0, d: { rpcVersion: 1, authentication: { salt: 'sel', challenge: 'defi' } } })); s.on('message', (raw) => { const { op, d } = JSON.parse(raw); if (op === 1) return d.authentication === want ? s.send('{"op":2,"d":{}}') : s.close(4009, 'non');
    const a = d.requestData ?? {}; asked.push(d.requestType); let r = {}, ok = true; switch (d.requestType) {
      case 'GetSceneList': r = { currentProgramSceneName: o.scene, scenes: [{ sceneIndex: 0, sceneName: 'Pause' }, { sceneIndex: 1, sceneName: 'Jeu' }] }; break; case 'GetInputList': r = { inputs: [{ inputName: 'Micro' }, { inputName: 'Image' }] }; break;
      case 'GetInputMute': ok = a.inputName in o.muted; r = { inputMuted: o.muted[a.inputName] }; break; case 'GetStreamStatus': r = { outputActive: o.stream, outputDuration: 0 }; break; case 'GetRecordStatus': r = { outputActive: true, outputPaused: false, outputDuration: 65000 }; break; case 'GetReplayBufferStatus': r = { outputActive: o.replay }; break; case 'GetVirtualCamStatus': ok = false; break;
      case 'ToggleStream': o.stream = !o.stream; ev('StreamStateChanged', { outputActive: o.stream, outputState: 'OBS_WEBSOCKET_OUTPUT_STARTED' }); break; case 'SetCurrentProgramScene': ev('CurrentProgramSceneChanged', { sceneName: a.sceneName }); break; case 'ToggleInputMute': o.muted[a.inputName] = !o.muted[a.inputName]; ev('InputMuteStateChanged', { inputName: a.inputName, inputMuted: o.muted[a.inputName] }); break; case 'ToggleReplayBuffer': ev('ReplayBufferStateChanged', { outputActive: true }); break; }
    s.send(JSON.stringify({ op: 7, d: { requestType: d.requestType, requestId: d.requestId, requestStatus: { result: ok, code: ok ? 100 : 604 }, responseData: r } })); }); });
  const { deck, pcCall, socket, pairPhone, dir } = await setup(t, { obs: { retryMs: 30 } }); t.after(() => { srv.clients.forEach((c) => c.terminate()); srv.close(); }); const port = srv.address().port;
  const no = await pcCall('POST', '/api/admin/obs', { body: { port, password: 'faux' } }); assert.equal(no.status, 400); assert.match(no.json().error, /mot de passe/); assert.ok(!fs.existsSync(path.join(dir, 'obs.json')));
  const yes = await pcCall('POST', '/api/admin/obs', { body: { port, password: 'secret-obs' } }); assert.deepEqual([yes.json().linked, yes.json().scenes, yes.json().inputs], [true, ['Jeu', 'Pause'], ['Micro']]); assert.ok(!yes.text.includes('secret-obs'));
  await pcCall('PUT', '/api/admin/config', { body: { buttons: [B('Live', { type: 'obs', cmd: 'stream' }), B('Pause', { type: 'obs', cmd: 'scene', name: 'Pause' })] } });
  const ws = await socket(await pairPhone()), { buttons } = await ws.next('layout'); assert.equal(buttons[0].confirm, 'always'); const v = await ws.next('obs'); assert.ok(v.record.on && v.record.for >= 65 && v.cam === null); assert.ok(!JSON.stringify(v).includes('secret'));
  ws.send(JSON.stringify({ t: 'press', id: buttons[0].id })); await ws.next('state', (s) => s.lights[buttons[0].id].on); ws.send('{"t":"obs","cmd":"scene","name":"Pause"}'); await ws.next('state', (s) => s.lights[buttons[1].id].on); ws.send('{"t":"obs","cmd":"input","name":"Micro"}'); await ws.next('obs', (x) => x.inputs[0].muted);
  ws.send('{"t":"obs","cmd":"replay"}'); assert.match((await ws.next('done', (x) => x.text)).text, /Clips prêts/); ev('RecordStateChanged', { outputActive: false, outputState: 'OBS_WEBSOCKET_OUTPUT_PAUSED' }); assert.equal((await ws.next('obs', (x) => x.record.paused)).record.on, true);
  sock.close(); await ws.next('obs', (x) => !x.linked); await ws.next('obs', (x) => x.linked); // OBS relancé : la liaison revient seule
  await pcCall('PUT', '/api/admin/settings', { body: { ext: { obs: false } } }); assert.equal(deck.obs.ws, null); await pcCall('DELETE', '/api/admin/obs'); assert.ok(!fs.existsSync(path.join(dir, 'obs.json'))); ws.close();
});

test('désinstaller : trouve ce qui sert encore, et ne retire que ça', async () => {
  const { usedBy, without } = await import('../public/ext.js'); const mic = { type: 'discord', cmd: 'mute' }, pc = { type: 'mic' }, W = (action) => ({ wait: 0, action });
  const list = [B('Micro', mic), { ...B('Verrou', { type: 'lock' }), long: mic }, B('Mixte', { type: 'multi', steps: [W(mic), W(pc)] }), B('Seulement', { type: 'multi', steps: [W(mic)] }), B('Vide', { type: 'multi', steps: [] }), { ...B('Dossier', { type: 'folder' }), children: [B('Vocal', { type: 'panel', show: 'voice' }), B('Site', { type: 'url', url: '' })] }], copy = structuredClone(list);
  assert.deepEqual(usedBy(list, 'discord').map((b) => b.label), ['Micro', 'Verrou', 'Mixte', 'Seulement', 'Vocal']); assert.equal(usedBy(list, 'obs').length, 0);
  const r = without(list, 'discord'); assert.deepEqual(r.map((b) => b.label), ['Verrou', 'Mixte', 'Vide', 'Dossier']); assert.equal(r[0].long, undefined); assert.equal(r[1].action.steps.length, 1); assert.deepEqual(r[3].children.map((b) => b.label), ['Site']); assert.deepEqual(list, copy); assert.equal(usedBy(r, 'discord').length, 0);
});

test('extension Jeux retirée : ses boutons partent, le reste du deck est intact', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'deck-')); t.after(() => fs.rmSync(dir, { recursive: true })); const game = { type: 'game', path: 'steam://rungameid/1', name: 'x', process: '' }, panel = { type: 'panel', show: 'games' };
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ look: { size: 1 }, settings: { ext: { spotify: true, discord: true, games: true, obs: true } }, buttons: [B('Mes jeux', panel), B('Vocal', { type: 'panel', show: 'voice' }), { ...B('Verrou', { type: 'lock' }), long: game }, B('Suite', { type: 'multi', steps: [{ wait: 0, action: game }, { wait: 0, action: { type: 'mic' } }] }), { ...B('Dossier', { type: 'folder' }), children: [B('Forza', game), B('Micro', { type: 'mic' })] }] }));
  const s = new Store(dir); assert.ok(!fs.readdirSync(dir).some((f) => f.includes('abime'))); assert.deepEqual(s.data.buttons.map((b) => b.label), ['Vocal', 'Verrou', 'Suite', 'Dossier']); assert.equal(s.data.buttons[1].long, undefined); assert.equal(s.data.buttons[2].action.steps.length, 1); assert.deepEqual(s.data.buttons[3].children.map((b) => b.label), ['Micro']); assert.deepEqual(s.data.settings.ext, { spotify: true, discord: true, twitch: true, sounds: true, obs: true, medal: true, youtube: true, kick: true, cat: false }); assert.equal(s.data.look.size, 1);
});

test('plusieurs appareils : ils restent connectés ensemble, le même navigateur se remplace', async (t) => {
  const { deck, call, jar, socket, phoneHost, pairPhone } = await setup(t), S = deck.store, uid = (c) => c.repeat(24), enter = async (device, id) => jar(await call('POST', '/api/login', { host: phoneHost, body: { user: 'beluga', password: 'motdepasse-test', device, uid: id } })), phones = () => S.data.devices.filter((d) => !d.pc);
  await pairPhone(); const a = await enter('iPhone', uid('a')); assert.equal(phones().length, 1); const w1 = await socket(a), b = await enter('iPad', uid('b')), w2 = await socket(b); await w1.next('layout'); await w2.next('layout'); assert.equal(w1.readyState, 1); assert.equal(phones().length, 2);
  const gone = new Promise((r) => w1.on('close', r)), a2 = await enter('iPhone', uid('a')); assert.equal(await gone, 4001); await assert.rejects(socket(a)); assert.equal(phones().length, 2); assert.equal(w2.readyState, 1); w2.close();
  for (let i = 0; i < 9; i++) await enter('Navigateur', String(i).repeat(24)); assert.equal(phones().length, 8); assert.ok(a2);
});
test('taille des boutons propre à chaque appareil, le reste commun', async (t) => {
  const { deck, call, jar, socket, phoneHost, pcCall } = await setup(t), S = deck.store, enter = async (device, c) => socket(jar(await call('POST', '/api/login', { host: phoneHost, body: { user: 'beluga', password: 'motdepasse-test', device, uid: c.repeat(24) } }))), scr = (w, h, kind) => JSON.stringify({ t: 'screen', w, h, sw: w, sh: h, kind, grid: { x: 0, y: 0, w, h } });
  const tel = await enter('iPhone', 'a'), tab = await enter('iPad', 'b'); tel.send(scr(390, 844, 'iphone')); tab.send(scr(810, 1080, 'ipad')); const wait = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(f()); }; await wait(() => S.data.devices.filter((d) => d.screen).length === 2);
  tab.send(JSON.stringify({ t: 'look', look: { size: 3 } })); const id = (n) => S.data.devices.find((d) => d.name === n).id; await wait(() => S.lookFor(id('iPad')).size === 3); assert.equal(S.lookFor(id('iPhone')).size, 2); assert.equal(S.data.look.size, 2);
  await pcCall('PUT', '/api/admin/look', { body: { size: 0, device: id('iPhone') } }); await tel.next('layout', (m) => m.look.size === 0); assert.equal(S.lookFor(id('iPad')).size, 3); await pcCall('PUT', '/api/admin/look', { body: { gap: 2 } }); await tab.next('layout', (m) => m.look.gap === 2 && m.look.size === 3); tel.close(); tab.close();
});
test('QR code et code à 6 chiffres : une fois, 5 minutes, jamais devinables', async (t) => {
  const { call, pcCall, phoneHost, socket, jar } = await setup(t), pair = (body) => call('POST', '/api/pair', { host: phoneHost, body: { device: 'iPhone', ...body } }), qr = async () => (await pcCall('GET', '/api/admin/qr')).json();
  assert.equal((await pair({ code: '000000' })).status, 403); const q = await qr(); assert.match(q.code, /^\d{6}$/); assert.equal((await qr()).code, q.code); assert.equal((await pair({ secret: 'x'.repeat(24) })).status, 403); assert.equal((await pair({})).status, 403);
  const ok = await pair({ code: q.code }); assert.equal(ok.status, 200); const ws = await socket(jar(ok)); await ws.next('layout'); ws.close(); assert.equal((await pair({ code: q.code })).status, 403); assert.equal((await pcCall('GET', '/api/admin/devices')).json().invite, null);
  const n = await qr(); assert.notEqual(n.invite, q.invite); await pcCall('DELETE', '/api/admin/invite'); assert.equal((await pair({ code: n.code })).status, 403); assert.equal((await call('GET', '/api/admin/qr', { host: phoneHost })).status, 403);
  const now = Date.now, last = await qr(); Date.now = () => now() + 5 * 60000 + 1; try { assert.equal((await pair({ code: last.code })).status, 403); } finally { Date.now = now; }
  let s; for (let i = 0; i < 6; i++) s = (await pair({ code: 'abcdef' })).status; assert.equal(s, 429);
});
test('appareils reconnus : iPhone, iPad, Android, et inconnus', async () => {
  const { identify, describe, BEZEL } = await import('../public/phone.js'); const D = (ua, pf, to, w, h, top = 0) => { const s = { ...identify(ua, pf, to), w, h, sw: w, sh: h, top }, r = describe(s); assert.ok(BEZEL[r.look]); return [r.name, r.look]; };
  const ip = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)'; assert.deepEqual(D(ip, 'iPhone', 5, 852, 393), ['iPhone 14 Pro, 15 ou 16', 'island']); assert.deepEqual(D(ip, 'iPhone', 5, 375, 667), ['iPhone SE ou 8', 'home']); assert.deepEqual(D(ip, 'iPhone', 5, 411, 901, 62), ['iPhone', 'island']);
  assert.deepEqual(D('Mozilla/5.0 (Macintosh; Intel Mac OS X)', 'MacIntel', 5, 820, 1180), ['iPad ou iPad Air', 'tablet']); assert.deepEqual(D('Mozilla/5.0 (Linux; Android 16; SM-S938B Build/X) Mobile', '', 5, 412, 915), ['Samsung Galaxy (SM-S938B)', 'punch']); assert.deepEqual(D('Mozilla/5.0 (Linux; Android 10; K) Chrome/140 Mobile', '', 5, 412, 915), ['Téléphone Android', 'punch']); assert.deepEqual(D('Mozilla/5.0 (Linux; Android 15; SM-X710)', '', 5, 800, 1280), ['Samsung Galaxy Tab (SM-X710)', 'androidtab']); assert.equal(D('Mozilla/5.0 (Windows NT 10.0)', 'Win32', 0, 1200, 800)[0], '');
});
const R = (j, status = 200) => ({ ok: status < 300, status, text: async () => (j === null ? '' : JSON.stringify(j)), json: async () => j });
test('Spotify relié : PKCE, like, playlists, jeton renouvelé et expiré', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')); t.after(() => fs.rmSync(dir, { recursive: true })); const seen = []; let liked = false, dead = false, active = false;
  const fetcher = async (u, o) => { const b = o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : null; seen.push([o.method, u.replace(/^https:..[^/]+/, ''), b, o.body]);
    if (u.endsWith('/api/token')) return dead ? R({ error: 'invalid_grant' }, 400) : R({ access_token: `A${seen.length}`, refresh_token: 'R', expires_in: 3600 }); if (u.endsWith('/me')) return R({ display_name: 'Beluga' });
    if (u.includes('currently-playing')) return R({ item: { name: 'Voyager', uri: 'spotify:track:abc' } }); if (u.includes('/contains')) return R([liked]); if (u.includes('/me/library')) { liked = o.method === 'PUT'; return R(null); }
    if (u.includes('/me/playlists')) return R({ items: [{ uri: 'spotify:playlist:p1', name: 'Route', images: [{ url: 'https://i.scdn.co/image/x', width: 300 }] }, { uri: 'mal', name: 'x' }, { uri: 'spotify:playlist:p2', name: 'Sans', images: [{ url: 'http://pirate/x' }] }] }); if (u.includes('/player/play?')) return R(null, 204); if (u.includes('/player/play')) return active ? R(null, 204) : R({}, 404); if (u.includes('/devices')) return R({ devices: [{ id: 'pc1', type: 'Computer' }] }); return R({ queue: [{ uri: 'u', name: 'Suite', artists: [{ name: 'A' }], album: { images: [] } }] }); };
  const { deck, pcCall, call, socket, pairPhone, phoneHost } = await setup(t, { spotify: { file: path.join(dir, 's.json'), fetcher } }); assert.equal((await pcCall('POST', '/api/admin/spotify', { body: { id: 'non' } })).status, 400);
  const url = new URL((await pcCall('POST', '/api/admin/spotify', { body: { id: 'a'.repeat(32) } })).json().url), st = url.searchParams.get('state'); assert.match(url.searchParams.get('redirect_uri'), /^http:..127\.0\.0\.1:\d+.spotify$/); assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.match((await call('GET', '/spotify?code=x&state=faux')).text, /pas marché/); assert.equal((await call('GET', `/spotify?code=x&state=${st}`, { host: phoneHost })).status, 403); assert.ok(!deck.spotify.linked); assert.match((await call('GET', `/spotify?code=x&state=${st}`)).text, /relié/);
  const v = seen.find((x) => x[2]?.code_verifier)[2].code_verifier; assert.equal(crypto.createHash('sha256').update(v).digest('base64url'), url.searchParams.get('code_challenge')); assert.equal((await pcCall('GET', '/api/admin/spotify')).json().name, 'Beluga');
  const ws = await socket(await pairPhone()); await ws.next('state', (s) => s.spotify.liked === false); ws.send('{"t":"like"}'); assert.match((await ws.next('done')).text, /Ajouté/); await ws.next('state', (s) => s.spotify.liked); assert.ok(liked);
  ws.send('{"t":"library","what":"playlists"}'); const { list } = await ws.next('library'); assert.deepEqual(list.map((x) => [x.title, !!x.img]), [['Route', true], ['Sans', false]]); ws.send('{"t":"playlist","uri":"spotify:playlist:p1"}'); assert.equal((await ws.next('done')).ok, true); assert.ok(seen.some((x) => x[1].includes('device_id=pc1'))); ws.send('{"t":"playlist","uri":"calc.exe"}'); assert.equal((await ws.next('done')).ok, false);
  deck.spotify.keys.expires = 0; const n = seen.length; await Promise.all([deck.spotify.queue(), deck.spotify.queue()]); assert.equal(seen.slice(n).filter((x) => x[1] === '/api/token').length, 1); deck.spotify.keys.expires = 0; dead = true; await assert.rejects(deck.spotify.queue(), /à nouveau/); assert.equal(deck.spotify.linked, false); ws.close();
});
test('Twitch : code, live, chat, message effacé, titre, clip, déplacement de la liaison', async (t) => {
  const srv = new WebSocketServer({ port: 0, host: '127.0.0.1' }); await new Promise((r) => srv.on('listening', r)); t.after(() => { srv.clients.forEach((c) => c.terminate()); srv.close(); }); let sock, ok = false, live = true, subs = []; const seen = []; srv.on('connection', (s) => { sock = s; s.send(JSON.stringify({ metadata: { message_type: 'session_welcome' }, payload: { session: { id: 'S', keepalive_timeout_seconds: 10 } } })); });
  const fetcher = async (u, o) => { const b = typeof o.body === 'string' ? JSON.parse(o.body) : null; seen.push([o.method, u, b]);
    if (u.endsWith('/device')) return R({ device_code: 'D', user_code: 'ABCD-EFGH', verification_uri: 'https://www.twitch.tv/activate?x=1', expires_in: 1800, interval: 1 }); if (u.endsWith('/token')) return ok ? R({ access_token: 'A', refresh_token: 'R', expires_in: 14000 }) : R({ message: 'authorization_pending' }, 400);
    if (u.includes('/users')) return R({ data: [{ id: '42', display_name: 'Beluga' }] }); if (u.includes('/streams/markers')) return R({ data: [{}] }); if (u.includes('/streams')) return R({ data: live ? [{ viewer_count: 7, started_at: new Date(Date.now() - 65000).toISOString() }] : [] }); if (u.includes('/channels') && o.method === 'GET') return R({ data: [{ title: 'Mon live', game_name: 'BeamNG' }] }); if (u.includes('/channels')) return R(null, 204);
    if (u.includes('/search/')) return R({ data: [{ id: '1', name: 'Just Chatting 2' }, { id: '9', name: 'Just Chatting' }] }); if (u.includes('/eventsub/')) { subs.push(b.type); return R({}, 202); } if (u.includes('/clips')) return live ? R({ data: [{ id: 'c' }] }, 202) : R({ message: 'offline' }, 404); return R({ data: [{ is_sent: true }] }); };
  const { deck, pcCall, socket, pairPhone } = await setup(t, { twitch: { fetcher, events: `ws://127.0.0.1:${srv.address().port}`, stepMs: 5 } }); assert.equal((await pcCall('POST', '/api/admin/twitch', { body: { id: 'x' } })).status, 400);
  const r = (await pcCall('POST', '/api/admin/twitch', { body: { id: 'a1'.repeat(15) } })).json(); assert.equal(r.asking.code, 'ABCD-EFGH'); const ws = await socket(await pairPhone()); assert.equal((await ws.next('twitch')).linked, false); ok = true; const v = await ws.next('twitch', (x) => x.live && x.chatOn); assert.deepEqual([v.name, v.live.viewers, v.title, v.game], ['Beluga', 7, 'Mon live', 'BeamNG']); assert.ok(v.live.for >= 65); assert.deepEqual(subs, ['channel.chat.message', 'channel.chat.message_delete']);
  const say = (id, text, color) => sock.send(JSON.stringify({ metadata: { message_type: 'notification', subscription_type: 'channel.chat.message' }, payload: { event: { message_id: id, chatter_user_name: 'zed', color, message: { text } } } })); say('m1', 'salut <b>', '#FF0000'); assert.deepEqual((await ws.next('chat', (x) => x.add)).add, { id: 'm1', name: 'zed', color: '#FF0000', text: 'salut <b>' }); say('m2', 'x', 'red;'); assert.equal((await ws.next('chat', (x) => x.add?.id === 'm2')).add.color, ''); sock.send(JSON.stringify({ metadata: { message_type: 'notification', subscription_type: 'channel.chat.message_delete' }, payload: { event: { message_id: 'm1' } } })); await ws.next('chat', (x) => x.del === 'm1'); assert.deepEqual(deck.twitch.chat.map((x) => x.id), ['m2']);
  ws.send('{"t":"twitch","cmd":"title","title":"Nouveau","game":"just chatting"}'); assert.equal((await ws.next('done')).text, 'Catégorie : Just Chatting'); assert.deepEqual(seen.find((x) => x[0] === 'PATCH')[2], { title: 'Nouveau', game_id: '9' }); ws.send('{"t":"twitch","cmd":"say","text":"coucou"}'); assert.equal((await ws.next('done')).ok, true); live = false; ws.send('{"t":"twitch","cmd":"clip"}'); assert.match((await ws.next('done')).error, /en live/);
  const before = sock; sock.close(); await until(() => sock !== before && deck.twitch.ws?.ok); assert.ok(!(await pcCall('GET', '/api/admin/twitch')).text.includes('"R"')); await pcCall('PUT', '/api/admin/settings', { body: { ext: { twitch: false } } }); assert.equal(deck.twitch.ws, null); ws.close();
});
test('table de sons : jouée, coupée, montrée en cours, réglages gardés', async (t) => {
  const calls = [], player = { playing: [], mic: { on: false }, play: async (id, f, v) => { calls.push([id, path.basename(f), v]); player.playing = [{ id, dur: 3, at: Date.now() }]; player.onChange(); }, stop: async () => { player.playing = []; player.onChange(); }, setup: async (c) => { calls.push(c); }, devices: async () => ({ out: ['CABLE Input (VB)'], mic: ['Micro'] }), close() {} };
  const { deck, pcCall, socket, pairPhone } = await setup(t, { player }); const { file } = (await pcCall('POST', '/api/admin/sound', { body: Buffer.from('OggS............') })).json(); assert.match(file, /\.ogg$/);
  await pcCall('PUT', '/api/admin/sounds', { body: { sounds: [{ name: 'Klaxon', file, volume: 40, color: 'corail' }, { name: 'Pirate', file: '../../x.mp3' }], out: { hear: false, cable: 'CABLE Input (VB)', mic: 'Micro' } } }); assert.equal(deck.store.data.sounds.length, 1); assert.deepEqual(calls.at(-1), { hear: false, out: '', cable: 'CABLE Input (VB)', mic: 'Micro' }); assert.deepEqual((await pcCall('GET', '/api/admin/sounds?sorties')).json().devices.mic, ['Micro']);
  const ws = await socket(await pairPhone()), first = await ws.next('sounds'); assert.deepEqual(first.list.map((s) => [s.name, s.dur]), [['Klaxon', undefined]]); ws.send(JSON.stringify({ t: 'pad', id: first.list[0].id })); assert.equal((await ws.next('sounds', (s) => s.list[0].dur)).list[0].dur, 3); assert.deepEqual(calls.at(-1), [file, file, 40]); ws.send('{"t":"hush"}'); await ws.next('sounds', (s) => !s.list[0].dur); assert.equal(new Store(deck.store.dir).data.sounds[0].name, 'Klaxon');
  await pcCall('PUT', '/api/admin/settings', { body: { ext: { sounds: false } } }); assert.equal(calls.at(-1).cable, ''); ws.send(JSON.stringify({ t: 'pad', id: first.list[0].id })); assert.equal((await ws.next('done')).ok, false); ws.close();
});
test('partage d\'écran : applis ouvertes, autorisation, départ, changement, arrêt, refus', async (t) => {
  const { deck, win, socket, pairPhone } = await setup(t); const run = win.run.bind(win); win.run = async (c, a) => (c === 'windows' ? '10\tchrome\tNetflix - Google Chrome\tC:\\c.exe\tGoogle Chrome\n11\tobs64\tOBS 32\tC:\\o.exe\tOBS Studio\n12\tDiscordCanary\tx\t\t\n13\texplorer\ty\t\t\n14\tmsedge\t(3) Twitch et 2 pages de plus - Personnel – Microsoft\u200b Edge\tC:\\e.exe\tMicrosoft Edge' : run(c, a));
  const d = deck.discord, sent = []; d.stopped = false; d.keys = { access: 'x', id: '1', share: true }; d.ready = true; d.channel = 'Général'; d.sock = { destroy() {} }; let game = true; d.cmd = async (c, a) => { sent.push([c, a]); if (c === 'TOGGLE_SCREENSHARE' && (game || d.sharing)) setTimeout(() => d.receive({ cmd: 'DISPATCH', evt: 'SCREENSHARE_STATE_UPDATE', data: { active: !d.sharing } }), 5); return {}; };
  const ws = await socket(await pairPhone()); ws.send('{"t":"share","pid":10}'); assert.equal((await ws.next('done')).ok, false); ws.send('{"t":"windows"}'); const { list } = await ws.next('windows'); assert.deepEqual(list.map((w) => w.label), ['Netflix', 'OBS Studio', 'Twitch']); assert.ok(list[0].icon); assert.ok(!JSON.stringify(list).includes('exe'));
  ws.send('{"t":"share","pid":10}'); assert.equal((await ws.next('done')).text, 'Partage lancé'); assert.deepEqual(sent, [['TOGGLE_SCREENSHARE', { pid: 10 }]]); ws.send('{"t":"share","pid":11}'); await ws.next('done'); assert.deepEqual(sent.slice(1), [['TOGGLE_SCREENSHARE', {}], ['TOGGLE_SCREENSHARE', { pid: 11 }]]); ws.send('{"t":"share","how":"stop"}'); assert.equal((await ws.next('done')).text, 'Partage arrêté'); ws.send('{"t":"share","how":"pick"}'); assert.match((await ws.next('done')).text, /Choisis/); assert.deepEqual(win.calls.filter((c) => c[0] === 'front'), [['front', 'DiscordCanary']]);
  d.sharing = false; game = false; await new Promise((r) => setTimeout(r, 30)); d.sharing = false; d.shared = async () => false; await assert.rejects(d.share(10), /pas voulu/); ws.close();
});

test('presets : enregistrer, changer depuis le téléphone, ne jamais perdre le deck actuel', async (t) => {
  const { deck, pcCall, socket, pairPhone } = await setup(t); const put = (labels, more = []) => pcCall('PUT', '/api/admin/config', { body: { buttons: [...labels.map((l) => B(l, { type: 'lock' })), ...more] } }), list = async () => (await pcCall('GET', '/api/admin/presets')).json();
  assert.equal((await pcCall('POST', '/api/admin/presets', { body: { name: '  ' } })).status, 400); await put(['Jeu 1', 'Jeu 2']); await pcCall('POST', '/api/admin/presets', { body: { name: 'Jeu' } }); const { presets: [jeu] } = await list(); assert.deepEqual([jeu.name, jeu.count], ['Jeu', 2]);
  await put(['Montage'], [B('Aller au jeu', { type: 'preset', id: jeu.id, name: 'Jeu' })]); const ws = await socket(await pairPhone()), { buttons } = await ws.next('layout'); ws.send(JSON.stringify({ t: 'press', id: buttons[1].id })); assert.equal((await ws.next('done')).text, 'Preset « Jeu »'); assert.deepEqual((await ws.next('layout')).buttons.map((b) => b.label), ['Jeu 1', 'Jeu 2']);
  let l = await list(); assert.equal(l.now, jeu.id); assert.deepEqual(l.presets.map((p) => p.name), ['Jeu', 'Deck précédent']); await pcCall('POST', '/api/admin/loadpreset', { body: { id: 'auto' } }); assert.equal(deck.store.data.buttons[0].label, 'Montage'); assert.equal((await list()).presets.length, 2);
  await pcCall('POST', '/api/admin/presets', { body: { id: jeu.id } }); await pcCall('PUT', '/api/admin/presets', { body: { id: jeu.id, name: 'Boulot' } }); const s = new Store(deck.store.dir); assert.deepEqual([s.data.presets[0].name, s.data.presets[0].buttons[0].label], ['Boulot', 'Montage']); await pcCall('DELETE', `/api/admin/presets?id=${jeu.id}`); assert.equal((await pcCall('POST', '/api/admin/loadpreset', { body: { id: jeu.id } })).status, 400); ws.close();
});

test('Medal : clip par son raccourci, seulement si Medal est ouvert', async (t) => {
  const { win, pcCall } = await setup(t), go = (action) => pcCall('POST', '/api/admin/test', { body: { action } }); assert.match((await go({ type: 'medal', cmd: 'clip', keys: ['F8'] })).json().error, /pas ouvert/);
  win.state = win.state.replace('Discord', 'Discord|Medal'); assert.equal((await go({ type: 'medal', cmd: 'clip', keys: ['F8'] })).json().text, 'Clip demandé à Medal'); await go({ type: 'medal', cmd: 'record', keys: ['ALT', 'F7'] }); assert.deepEqual(win.calls.filter((c) => c[0] === 'keys'), [['keys', '119'], ['keys', '18,118']]); assert.match((await go({ type: 'medal', cmd: 'shot', keys: [] })).json().error, /raccourci/); assert.match((await go({ type: 'medal', cmd: 'open' })).json().error, /installé/);
});

test('pages : cachées de l\'accueil, dans l\'ordre, en boucle, rangement à part', async (t) => {
  const { turnTo, pages, keys } = await import('../public/layout.js'); const P = (id, children) => ({ id, label: 'Page', action: { type: 'page' }, children }), next = { type: 'turn', to: 'next' };
  const { deck, pcCall, socket, pairPhone } = await setup(t); assert.equal((await pcCall('PUT', '/api/admin/config', { body: { buttons: [B('A', { type: 'lock' }), P('page2', [B('B', { type: 'mic' }), { ...B('Suite', next), id: 'suite1' }]), P('page3', []), B('C', { type: 'lock' })] } })).status, 200);
  const ws = await socket(await pairPhone()), { buttons } = await ws.next('layout'); assert.deepEqual(keys(buttons).map((b) => b.label), ['A', 'C']); assert.deepEqual(pages(buttons), [null, 'page2', 'page3']); assert.equal(buttons[1].children[1].turn, 'next');
  assert.deepEqual([turnTo(buttons, undefined, 'next'), turnTo(buttons, 'page2', 'next'), turnTo(buttons, 'page3', 'next'), turnTo(buttons, undefined, 'prev'), turnTo(buttons, 'page2', 'prev')], ['page2', 'page3', null, 'page3', null]);
  ws.send(JSON.stringify({ t: 'arrange', id: buttons[3].id, cols: 4, at: [4, 0] })); await ws.next('sync'); const d = deck.store.data.buttons; assert.deepEqual(d[3].pos['4'], [4, 0]); assert.deepEqual(d[1].pos, {}); ws.send('{"t":"press","id":"suite1"}'); assert.equal((await ws.next('done')).ok, false);
  assert.equal((await pcCall('PUT', '/api/admin/config', { body: { buttons: [{ ...B('D', { type: 'folder' }), children: [P('p', [])] }] } })).status, 400); ws.close();
});

test('volume de Spotify : dans Spotify si le compte est relié, regroupé, sinon le mélangeur', async (t) => {
  const { SpotifyLink } = await import('../lib/spotify.js'); const { deck, win, pcCall } = await setup(t), go = (cmd) => pcCall('POST', '/api/admin/test', { body: { action: { type: 'appvolume', cmd, step: 10, process: 'Spotify' } } });
  await go('up'); assert.deepEqual(win.calls.at(-1), ['appvolume', 'Spotify', 'up', '0.1']); const n = win.calls.length, sent = []; deck.spotify.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15 }; let player = { device: { volume_percent: 50, supports_volume: true } };
  deck.spotify.ask = async (m, p) => { sent.push([m, p]); await new Promise((r) => setTimeout(r, 20)); return m === 'GET' ? player : null; };
  const r = await Promise.all([go('up'), go('up'), go('up')]); assert.ok(r.every((x) => x.status === 200)); assert.equal(sent.filter((x) => x[0] === 'GET').length, 1); assert.equal(sent.at(-1)[1], '/me/player/volume?volume_percent=80'); assert.equal(win.calls.length, n); assert.equal(deck.spotify.state.volume, 80);
  await go('mute'); assert.match(sent.at(-1)[1], /=0$/); await go('mute'); assert.match(sent.at(-1)[1], /=80$/); player = null; deck.spotify.vol = null; assert.match((await go('down')).json().error, /Lance un titre/);
});

test('vraies icônes : automatiques selon l\'appli, jamais imposées', async (t) => {
  const { appOf } = await import('../public/ext.js'); const { deck, win, pcCall, socket, pairPhone } = await setup(t); const run = win.run.bind(win); win.run = async (c, a) => (c === 'windows' ? '5\tchrome\tx\tC:\\chrome.exe\tGoogle Chrome' : c === 'mixer' ? 'chrome\t0.5\t0\ninconnu\t1\t0' : run(c, a));
  assert.deepEqual([appOf(B('x', { type: 'panel', show: 'twitch' })), appOf(B('x', { type: 'panel', show: 'sounds' })), appOf(B('x', { type: 'appvolume', process: 'chrome' })), appOf(B('x', { type: 'medal', cmd: 'clip' }, '-')), appOf(B('x', { type: 'lock' }))], ['Twitch', '', 'chrome', '', '']);
  const icon = { kind: 'file', name: '0123456789abcdef.png' }; await pcCall('PUT', '/api/admin/config', { body: { buttons: [B('Twitch', { type: 'panel', show: 'twitch' }), B('Clip', { type: 'twitch', cmd: 'clip' }), B('Sans', { type: 'obs', cmd: 'stream' }, '-'), B('Chrome plus', { type: 'appvolume', cmd: 'up', step: 5, process: 'chrome' }), { ...B('À moi', { type: 'app', mode: 'open', path: 'x', process: 'Discord' }), icon }] } }); await deck.findLogos();
  const ws = await socket(await pairPhone()), { buttons: b } = await ws.next('layout'); assert.equal(b[0].icon.kind, 'file'); assert.ok(!b[0].badge); assert.ok(b[1].badge && b[1].icon.kind === 'set'); assert.equal(b[2].badge, undefined); assert.ok(b[3].badge); assert.deepEqual(b[4].icon, icon);
  ws.send('{"t":"mixer"}'); const { apps } = await ws.next('mixer'); assert.ok(apps[0].icon); assert.equal(apps[1].icon, null); ws.close();
});

/* ---------- Contrôle général : chaque bouton proposé agit sur la bonne cible, et sur elle seule ---------- */
test('tous les boutons proposés visent la bonne appli', async (t) => {
  const { IDEAS } = await import('../public/ideas.js'); const { deck, win, pcCall } = await setup(t); const log = []; const run = win.run.bind(win); win.run = async (c, a) => { if (!['state', 'apps', 'icon', 'art', 'windows'].includes(c)) log.push(`windows:${c} ${(a ?? []).join(' ')}`.trim()); if (c === 'output') return 'Casque'; if (c === 'skipvideo') return 'ok'; if (c === 'apps') return 'Medal\tmedal\tMedal\nDiscord\td\tDiscord'; return run(c, a); };
  win.state = win.state.replace('Discord', 'Discord|Medal|Spotify');
  const S = deck.spotify, D = deck.discord, O = deck.obs, T = deck.twitch; S.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15 }; S.now = { key: 'k', uri: 'spotify:track:a', liked: false }; S.ask = async (m, p) => { log.push(`spotify:${m} ${p.split('?')[0]}`); return m === 'GET' ? { device: { volume_percent: 50 } } : null; };
  D.stopped = false; D.keys = { access: 'x' }; D.ready = true; D.sock = { destroy() {} }; D.channel = 'Général'; D.voice = { mute: false, deaf: false, out: 100 }; D.cmd = async (c, a) => { log.push(`discord:${c}`); return a; }; O.keys = {}; O.ready = true; O.replay = true; O.record = { on: true }; O.ask = async (c) => { log.push(`obs:${c}`); return {}; }; T.keys = { id: 'x', refresh: 'r', expires: 9e15, user: { id: '1' } }; T.ask = async (m, p) => { log.push(`twitch:${m} ${p.split('?')[0]}`); return { data: [{ is_sent: true, id: '1', name: 'x' }] }; };
  deck.kick.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15, user: { id: 1 } }; deck.kick.ask = async (m, p) => { log.push(`kick:${m} ${p}`); return { data: [] }; };
  const allowed = { video: /^windows:((skip)?video |open https:\/\/www\.youtube\.com)/, kick: /^kick:/, media: /^spotify:|^windows:media /, discord: /^discord:/, obs: /^obs:/, twitch: /^twitch:/, medal: /^windows:(keys (119|18,118)|open )/, volume: /^windows:volume /, mic: /^windows:mic/, output: /^windows:output/, lock: /^windows:lock/, power: /^windows:power /, hotkey: /^windows:keys /, app: /^windows:(open|close) / }, needs = /(Choisis|Ajoute|Écris|Relie|Active|Indique)/; let n = 0;
  for (const x of IDEAS.flatMap(([, l]) => l)) for (const a of [x[3], x[5]].filter(Boolean)) {
    if (['timer', 'widget', 'panel', 'turn', 'folder'].includes(a.type) || a.cmd === 'share') continue; n++; D.channel = 'Général'; log.length = 0; const r = await pcCall('POST', '/api/admin/test', { body: { action: a } }), what = `${x[0]} (${a.type} ${a.cmd ?? ''})`;
    if (r.status !== 200) { assert.match(r.json().error, needs, `${what} : ${r.text}`); continue; }
    assert.ok(log.length, `${what} ne fait rien`); const ok = a.type === 'appvolume' ? { Spotify: /^spotify:/, Discord: /^discord:SET_VOICE_SETTINGS/ }[a.process] : a.type === 'media' && a.target === 'any' ? /^windows:keys 179$/ : allowed[a.type]; assert.ok(ok, what); for (const l of log) assert.match(l, ok, what);
  }
  assert.ok(n > 60, String(n)); assert.equal(D.state.volume !== null, true);
});
test('volume de Discord : dans Discord, regroupé, borné, muet et retour', async () => {
  const d = new DiscordLink({ file: '/nulle-part' }); d.ready = true; d.voice = d.pick({ output: { volume: 190 } }); const sent = []; d.cmd = async (c, a) => { sent.push(a); await new Promise((r) => setTimeout(r, 10)); return a; };
  await Promise.all([d.volume('up', 5), d.volume('up', 5), d.volume('up', 5)]); assert.equal(d.state.volume, 200); assert.ok(sent.length <= 2); await d.volume('mute'); assert.equal(d.state.volume, 0); await d.volume('mute'); assert.equal(d.state.volume, 200); d.receive({ cmd: 'DISPATCH', evt: 'VOICE_SETTINGS_UPDATE', data: { mute: false, deaf: false, output: { volume: 80 } } }); assert.equal(d.state.volume, 80);
});

/* ---------- Spotify : dossiers, file d'attente ; partage : choix de l'écran ---------- */
test('dossiers Spotify : base lue (table compressée et journal), le plus récent gagne, dossiers imbriqués', async () => {
  const { readFolders, tree, snappy } = await import('../lib/folders.js'); const vi = (n) => { const o = []; while (n > 127) { o.push((n & 127) | 128); n = Math.floor(n / 128); } o.push(n); return Buffer.from(o); }, item = (s) => Buffer.concat([Buffer.from([10]), vi(s.length), Buffer.from(s), Buffer.from([18, 2, 16, 1])]);
  const A = `spotify:playlist:${'a'.repeat(22)}`, C = `spotify:playlist:${'c'.repeat(22)}`, blob = (n) => Buffer.concat([Buffer.from([0, 8, 1]), item(A), item(`spotify:start-group:0123456789abcdef:${n}`), item('spotify:start-group:11:Caf%C3%A9'), item(C), item('spotify:end-group:11'), item('spotify:end-group:0123456789abcdef')]);
  assert.deepEqual(tree(blob('Mes+sons')), [{ uri: A }, { id: '0123456789abcdef', name: 'Mes sons', items: [{ id: '11', name: 'Café', items: [{ uri: C }] }] }]);
  assert.equal(snappy(Buffer.from([8, 4, 97, 98, 9, 2])).toString(), 'abababab'); assert.throws(() => snappy(Buffer.from([8, 17, 9])));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')), db = path.join(dir, 'moi-user', 'primary.ldb'); fs.mkdirSync(db, { recursive: true }); const name = 'spotify:user:moi:rootlist', key = Buffer.concat([Buffer.from('!pl#slc#'), Buffer.from([name.length]), Buffer.from(name), Buffer.from('#')]);
  const ik = (s) => { const t = Buffer.alloc(8); t.writeBigUInt64LE((BigInt(s) << 8n) | 1n); return Buffer.concat([key, t]); }, blk = (k, v) => Buffer.concat([vi(0), vi(k.length), vi(v.length), k, v, Buffer.from([0, 0, 0, 0, 1, 0, 0, 0])]), pack = (d) => { const out = [vi(d.length)]; for (let i = 0; i < d.length; i += 60) { const p = d.subarray(i, i + 60); out.push(Buffer.from([(p.length - 1) << 2]), p); } return Buffer.concat(out); };
  const data = pack(blk(ik(5), blob('Vieux'))), at = data.length + 5, idx = blk(ik(5), Buffer.concat([vi(0), vi(data.length)])), foot = Buffer.alloc(48); Buffer.concat([vi(0), vi(0), vi(at), vi(idx.length)]).copy(foot); Buffer.from('57fb808b247547db', 'hex').copy(foot, 40);
  fs.writeFileSync(path.join(db, '1.ldb'), Buffer.concat([data, Buffer.from([1, 0, 0, 0, 0]), idx, Buffer.alloc(5), foot])); fs.writeFileSync(path.join(db, '2.ldb'), 'abîmé'); assert.equal((await readFolders(['/nulle-part', dir]))[1].name, 'Vieux');
  const val = blob('Neuf'), h = Buffer.alloc(12); h.writeBigUInt64LE(9n); h.writeUInt32LE(1, 8); const rec = Buffer.concat([h, Buffer.from([1]), vi(key.length), key, vi(val.length), val]), rh = Buffer.alloc(7); rh.writeUInt16LE(rec.length, 4); rh[6] = 1; fs.writeFileSync(path.join(db, '3.log'), Buffer.concat([rh, rec])); assert.equal((await readFolders([dir]))[1].name, 'Neuf'); assert.equal(await readFolders([]), null); fs.rmSync(dir, { recursive: true, force: true });
});
test('playlists rangées en dossiers, titre de la file lancé et liké', async (t) => {
  const pl = (c) => `spotify:playlist:${c.repeat(22)}`, calls = []; const { deck, socket, pairPhone } = await setup(t); const S = deck.spotify; S.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15 };
  S.folders = async () => [{ id: '1', name: 'Soirée', items: [{ uri: pl('b') }, { uri: pl('m') }, { uri: pl('z') }] }, { id: '2', name: 'Vide', items: [{ uri: pl('z') }] }]; S.fetcher = async (u) => ({ ok: u.includes('mmmm'), json: async () => ({ title: 'Mix', thumbnail_url: 'https://pirate/x' }) });
  let ctx = null; S.ask = async (m, p, d) => { calls.push([m, p.split('?')[0], d]); if (p.startsWith('/me/playlists')) return { items: [{ uri: pl('a'), name: 'Seule' }, { uri: pl('b'), name: 'Dedans' }] }; if (p === '/me/player/queue') return { queue: Array.from({ length: 9 }, (_, i) => ({ uri: `spotify:track:t${i}`, name: `T${i}`, duration_ms: 61000, album: { name: 'Al' } })) }; if (p.includes('/contains')) return Array.from({ length: 9 }, (_, i) => i === 1); if (p === '/me/player') return { context: ctx }; return null; };
  const ws = await socket(await pairPhone()); ws.send('{"t":"library","what":"playlists"}'); const { list } = await ws.next('library'); assert.deepEqual(list.map((x) => [x.title, x.items?.map((y) => y.title)]), [['Soirée', ['Dedans', 'Mix']], ['Seule', undefined]]);
  ws.send('{"t":"library","what":"queue"}'); const q = (await ws.next('library')).list; assert.deepEqual([q[0].liked, q[1].liked, q[0].dur, q[0].album], [false, true, 61, 'Al']);
  ws.send('{"t":"love","uri":"spotify:track:t0","on":true}'); assert.deepEqual(await ws.next('loved'), { t: 'loved', uri: 'spotify:track:t0', on: true }); ws.send('{"t":"love","uri":"x&y","on":true}'); assert.equal((await ws.next('done')).ok, false);
  calls.length = 0; await S.jump('spotify:track:t2'); assert.equal(calls.filter((c) => c[1] === '/me/player/next').length, 3); ctx = { uri: pl('a') }; calls.length = 0; await S.jump('spotify:track:t8'); assert.deepEqual(calls.at(-1), ['PUT', '/me/player/play', { context_uri: pl('a'), offset: { uri: 'spotify:track:t8' } }]); await assert.rejects(S.jump('spotify:track:absent'), /plus dans la file/); ws.close();
});
test('partage : chaque écran a son bouton, choisi à ta place dans Discord', async (t) => {
  const { deck, win, socket, pairPhone } = await setup(t, { screens: async () => [{ main: true, image: 'data:image/jpeg;base64,AA' }, { main: false, image: 'javascript:x' }] }); const picks = [], run = win.run.bind(win); let ok = true; const d = deck.discord; d.stopped = false; d.keys = { access: 'x', id: '1', share: true }; d.ready = true; d.channel = 'Général'; d.sock = { destroy() {} }; d.cmd = async (c, a) => { picks.push([c, a]); return {}; };
  win.run = async (c, a) => { if (c === 'windows') return ''; if (c === 'pickscreen') { picks.push([c, a]); if (ok) d.sharing = true; return ok ? 'ok' : 'non\nButton Truc'; } return run(c, a); };
  const ws = await socket(await pairPhone()); ws.send('{"t":"windows"}'); assert.deepEqual((await ws.next('windows')).screens, [{ n: 1, main: true, image: 'data:image/jpeg;base64,AA' }, { n: 2, main: false, image: '' }]);
  ws.send('{"t":"share","screen":2}'); assert.equal((await ws.next('done')).text, 'Partage lancé'); assert.deepEqual(picks, [['TOGGLE_SCREENSHARE', {}], ['pickscreen', ['Discord', 2]]]); d.sharing = false; ok = false; ws.send('{"t":"share","screen":1}'); const r = await ws.next('done'); assert.equal(r.ok, false); assert.match(r.text ?? r.error, /sur le PC/); ws.close();
});
test('playlist dépliée : titres par paquets, lecture dans l\'ordre, aléatoire, depuis un titre, playlist cachée', async (t) => {
  const uri = `spotify:playlist:${'a'.repeat(22)}`, calls = []; const { deck, win, socket, pairPhone } = await setup(t); const S = deck.spotify; S.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15 }; let dead = false, hidden = false;
  S.ask = async (m, p, d) => { calls.push([m, p, d]); if (hidden) throw Object.assign(new Error('non'), { status: 403 }); if (p.includes('/items?')) return { total: 41, next: p.includes('offset=0') ? 'x' : null, items: [{ item: { uri: 'spotify:track:a', name: 'Un' } }, { track: { uri: 'spotify:track:b', name: 'Deux' } }, { item: null }, { item: { uri: 'spotify:local:x', name: 'Fichier' } }] }; if (p.includes('/contains')) return [false, true]; if (p.includes('/devices')) return { devices: [{ id: 'pc', type: 'Computer' }] }; if (dead && !p.includes('device_id')) throw Object.assign(new Error('x'), { status: 404 }); return null; };
  const ws = await socket(await pairPhone()), ask = async (m) => { calls.length = 0; ws.send(JSON.stringify(m)); }; await ask({ t: 'tracks', uri, offset: 0 }); let r = await ws.next('tracks'); assert.deepEqual([r.list.map((x) => [x.title, x.liked]), r.next, r.total], [[['Un', false], ['Deux', true]], 40, 41]);
  await ask({ t: 'tracks', uri, offset: 40 }); assert.equal((await ws.next('tracks')).next, null);
  await ask({ t: 'playlist', uri, shuffle: false }); await ws.next('done'); assert.deepEqual(calls, [['PUT', '/me/player/shuffle?state=false', undefined], ['PUT', '/me/player/play', { context_uri: uri }]]);
  dead = true; await ask({ t: 'playlist', uri, shuffle: true }); await ws.next('done'); assert.deepEqual(calls.slice(-2).map((c) => c[1]), ['/me/player/shuffle?state=true&device_id=pc', '/me/player/play?device_id=pc']); dead = false;
  await ask({ t: 'playlist', uri, at: 'spotify:track:b' }); await ws.next('done'); assert.deepEqual(calls, [['PUT', '/me/player/play', { context_uri: uri, offset: { uri: 'spotify:track:b' } }]]);
  const opened = [], run = win.run.bind(win); win.run = async (c, a) => { if (c === 'open') { opened.push(a[0]); return ''; } return run(c, a); }; await ask({ t: 'playlist', uri, how: 'mix' }); assert.match((await ws.next('done')).text, /Mixer/); await ask({ t: 'playlist', uri: 'calc.exe', how: 'mix' }); assert.equal((await ws.next('done')).ok, false); assert.deepEqual(opened, [uri]);
  hidden = true; await ask({ t: 'tracks', uri, offset: 0 }); r = await ws.next('tracks'); assert.match(r.error, /quand même la lancer/); ws.close();
});
test('styles des panneaux : cloisonnés, ils ne touchent ni les paroles ni le deck', () => {
  const css = fs.readFileSync(new URL('../public/hub.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '');
  for (const [, sel] of css.matchAll(/([^{}]+)\{[^{}]*\}/g)) for (const s of sel.split(/,(?![^(]*\))/)) assert.match(s.trim(), /#hub/, s);
});
test('position de la musique : le temps passé depuis la lecture est compté', async (t) => {
  const { deck, win, socket, pairPhone } = await setup(t), run = win.run.bind(win); win.run = async (c, a) => { const r = await run(c, a); return c === 'state' ? r.replace(/\{.*\}$/s, JSON.stringify({ playing: true, title: 'A', artist: 'B', album: '', pos: 10, dur: 200, shuffle: false, repeat: 'None' })) : r; };
  const ws = await socket(await pairPhone()); const first = (await ws.next('state', (s) => s.media?.title === 'A')).media.pos; assert.ok(first >= 10 && first < 10.5, String(first)); clearInterval(0); win.run = async (c, a) => (c === 'state' ? new Promise(() => {}) : run(c, a)); await new Promise((r) => setTimeout(r, 1300)); deck.discord.onChange(); const later = (await ws.next('state', (s) => s.media?.pos > 11)).media.pos; assert.ok(later > 11, String(later)); ws.close();
});
test('dossier : « Retour » tient la première case, rien ne la prend, l\'ancien rangement se décale', () => {
  const { store } = { store: new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'rt-'))) }, kid = (id, pos) => ({ ...B(id, { type: 'lock' }), id, ...(pos && { pos: { 3: pos } }) });
  store.setButtons([{ id: 'dos', label: 'D', icon: { kind: 'set', name: 'folder' }, color: 'creme', logo: '', action: { type: 'folder' }, children: [kid('aaaaaaaaaaaa', [0, 0]), kid('bbbbbbbbbbbb', [2, 0]), kid('cccccccccccc', [4, 0])] }]);
  const kids = () => [BACK, ...store.data.buttons[0].children], at = () => layout(kids(), 3); assert.deepEqual(at(), { retour: [0, 0], aaaaaaaaaaaa: [2, 0], bbbbbbbbbbbb: [4, 0], cccccccccccc: [0, 2] });
  store.arrange('cccccccccccc', { cols: 3, at: [0, 0] }); assert.deepEqual(at().cccccccccccc, [0, 2], 'la case Retour est refusée'); store.arrange('cccccccccccc', { cols: 3, at: [2, 0] }); assert.deepEqual([at().retour, at().cccccccccccc, at().aaaaaaaaaaaa], [[0, 0], [2, 0], [0, 2]]);
  store.arrange('aaaaaaaaaaaa', { size: 'big' }); const p = at(), used = new Set(); for (const b of kids()) { const [w, h] = SPAN[b.size ?? 'normal']; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = `${p[b.id][0] + x},${p[b.id][1] + y}`; assert.ok(!used.has(k)); used.add(k); } }
  assert.deepEqual(p.retour, [0, 0]); assert.equal(BACK.pos, undefined); assert.ok(!JSON.stringify(store.data.buttons).includes('retour')); assert.throws(() => store.arrange('retour', { size: 'big' }));
});

test('ancien bouton « Voir un stream » : retiré tout seul, le reste du deck est gardé', () => {
  const old = B('Voir un stream', { type: 'panel', show: 'stream' }); assert.deepEqual(cleanButtons(upgrade([old, B('Vocal', { type: 'panel', show: 'voice' }), { ...B('D', { type: 'folder' }), children: [old, B('V', { type: 'lock' })] }])).map((b) => [b.label, b.children?.length]), [['Vocal', undefined], ['D', 1]]);
});

/* ---------- YouTube et Kick ---------- */
test('YouTube : état, miniature, commandes, position, volume du navigateur, recherche', async (t) => {
  const { deck, win, pcCall, socket, pairPhone } = await setup(t), run = win.run.bind(win), calls = []; let video = { playing: true, title: 'Ma vidéo', artist: 'Chaîne', dur: 600, pos: 100, app: 'MSEdge' }, fail = null, skip = 'ok'; const jpg = Buffer.concat([Buffer.from([255, 216, 255, 224]), Buffer.alloc(60)]);
  win.run = async (c, a = []) => { if (c === 'state') return `${(await run(c, a)).split('\n').slice(0, 5).join('\n')}\n\n${a[1] && video ? JSON.stringify(video) : ''}`; if (c === 'videoart') return jpg.toString('base64'); if (c === 'mixer') return 'chrome\t0.9\t0\nmsedge\t0.4\t0'; if (c === 'skipvideo') { calls.push([c, ...a]); return skip; } if (['video', 'open', 'setappvolume'].includes(c)) { calls.push([c, ...a]); if (fail) throw Object.assign(new Error('x'), { code: fail }); return ''; } return run(c, a); };
  const cookie = await pairPhone(), ws = await socket(cookie), s = await ws.next('state', (m) => m.video?.art); assert.deepEqual([s.video.title, s.video.artist, s.video.dur, s.video.app, s.media], ['Ma vidéo', 'Chaîne', 600, undefined, null]); assert.ok(s.video.pos >= 100 && s.video.pos < 102);
  assert.equal((await pcCall('GET', `/miniature?v=${s.video.art}`)).status, 200); const go = async (m) => { calls.length = 0; ws.send(JSON.stringify({ t: 'video', ...m })); await until(() => calls.length); return calls[0]; };
  assert.deepEqual(await go({ cmd: 'forward' }), ['video', 'jump', '10']); assert.deepEqual(await go({ cmd: 'back' }), ['video', 'jump', '-10']); assert.deepEqual(await go({ cmd: 'playpause' }), ['video', 'playpause', '']); assert.deepEqual(await go({ cmd: 'seek', v: 42.5 }), ['video', 'seek', '42.5']); assert.deepEqual(await go({ cmd: 'volume', v: .3 }), ['setappvolume', 'msedge', '0.3']);
  assert.deepEqual(await go({ cmd: 'search', q: 'a & b "c' }), ['open', 'https://www.youtube.com/results?search_query=a%20%26%20b%20%22c', '']); ws.send('{"t":"video","cmd":"look"}'); assert.equal((await ws.next('videovol')).v, .4);
  await ws.next('done'); assert.deepEqual(await go({ cmd: 'next' }), ['skipvideo', 'next']); skip = 'non\nbouton False'; ws.send('{"t":"video","cmd":"next"}'); assert.match((await ws.next('done')).error, /n'a pas changé/); ws.send('{"t":"video","cmd":"prev"}'); assert.match((await ws.next('done')).error, /playlist/);
  fail = 'MEDIA_REFUSED'; ws.send('{"t":"video","cmd":"forward"}'); assert.match((await ws.next('done')).error, /ne le permet pas/); fail = null; ws.send('{"t":"video","cmd":"nimporte"}'); assert.equal((await ws.next('done')).ok, false);
  video = null; assert.equal((await ws.next('state', (m) => m.video === null)).video, null); await pcCall('PUT', '/api/admin/settings', { body: { ext: { youtube: false } } }); ws.send('{"t":"video","cmd":"next"}'); assert.match((await ws.next('done')).error, /éteinte/); ws.close();
});
test('Kick : connexion, retour refusé sans la bonne demande, live, titre, message, jetons renouvelés, déliaison', async (t) => {
  const seen = []; let dead = false, live = true, n = 0; const R = (j, s = 200) => ({ ok: s < 400, status: s, json: async () => j });
  const fetcher = async (u, o) => { seen.push([o.method, u.replace(/^https:\/\/[^/]+/, ''), o.body && String(o.body)]); if (u.includes('/oauth/token')) return dead ? R({ error: 'invalid_grant' }, 400) : R({ access_token: `A${++n}`, refresh_token: `R${n}`, expires_in: '7200' }); if (u.includes('/v1/users')) return R({ data: [{ user_id: 7, name: 'Beluga', profile_picture: 'https://files.kick.com/x.webp' }] }); if (u.includes('/v2/categories')) return R({ data: [{ id: 3, name: 'BeamNG Mods' }, { id: 4, name: 'BeamNG.drive' }] }); if (u.includes('/v1/chat')) return R({ data: { is_sent: true } }); if (o.method === 'PATCH') return R(null, 204); return R({ data: [{ slug: 'beluga', stream_title: 'Mon live', category: { name: 'Jeux' }, stream: { is_live: live, viewer_count: 12, start_time: new Date(Date.now() - 65000).toISOString() } }] }); };
  const { deck, pcCall, call, socket, pairPhone } = await setup(t, { kick: { fetcher, pollMs: 40 } }), K = deck.kick; assert.equal((await pcCall('POST', '/api/admin/kick', { body: { id: 'x', secret: 'y' } })).status, 400);
  const url = new URL((await pcCall('POST', '/api/admin/kick', { body: { id: 'client-0123456789', secret: 's'.repeat(40) } })).json().url), q = url.searchParams; assert.equal(q.get('code_challenge_method'), 'S256'); assert.match(q.get('redirect_uri'), /^http:\/\/localhost:\d+\/kick$/); assert.ok(!url.href.includes('sss'));
  assert.match((await pcCall('GET', '/kick?code=c&state=faux')).text, /pas marché/); assert.ok(!K.linked); assert.match((await pcCall('GET', `/kick?code=c&state=${q.get('state')}`)).text, /relié/); const st = (await pcCall('GET', '/api/admin/kick')).json(); assert.deepEqual([st.linked, st.account.name, st.account.pic], [true, 'Beluga', 'https://files.kick.com/x.webp']); assert.ok(!JSON.stringify(st).includes('sss'));
  const ws = await socket(await pairPhone()), v = await ws.next('kick', (m) => m.live); assert.deepEqual([v.live.viewers, v.title, v.game, v.slug], [12, 'Mon live', 'Jeux', 'beluga']); assert.ok(!JSON.stringify(v).includes('A1'));
  ws.send('{"t":"kick","cmd":"title","title":"Neuf","game":"beamng.drive"}'); assert.equal((await ws.next('done')).text, 'Catégorie : BeamNG.drive'); assert.deepEqual(JSON.parse(seen.find((x) => x[0] === 'PATCH')[2]), { stream_title: 'Neuf', category_id: 4 }); ws.send('{"t":"kick","cmd":"say","text":" Salut "}'); assert.equal((await ws.next('done')).ok, true); assert.deepEqual(JSON.parse(seen.find((x) => x[1].includes('/chat'))[2]), { type: 'user', content: 'Salut', broadcaster_user_id: 7 });
  K.keys.expires = 0; await Promise.all([K.look(), K.look()]); assert.equal(K.keys.refresh, 'R2'); live = false; await ws.next('kick', (m) => !m.live); dead = true; K.keys.expires = 0; await K.look(); assert.ok(!K.linked); assert.match(K.error, /à nouveau/); await pcCall('DELETE', '/api/admin/kick'); assert.ok(!fs.existsSync(path.join(deck.store.dir, 'kick.json'))); ws.close();
});
test('anglais : tous les textes de la page sont traduits, et la langue se choisit', async (t) => {
  const { translate, known } = await import('../public/en.js'), { EN, tr } = await import('../public/i18n.js'); assert.equal(EN, false); assert.equal(tr('Retour'), 'Retour');
  assert.equal(translate('Étape 2 : Discord ne répond pas'), "Step 2: Discord isn't responding"); assert.equal(translate('Un texte à moi'), 'Un texte à moi'); assert.equal(translate(' Rester connecté'), ' Stay signed in');
  const same = /^(Belu'Deck|Extensions|OAuth2|Pages|Port|Presets|Public|Redirect URIs|Version|Volume|Web API|Français|English|http.*|[\w.]+\.(com|tv)\/.*)$/;
  for (const f of ['deck.html', 'editor.html']) { const s = fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8'); for (const [, a, b] of s.matchAll(/>([^<>]*[A-Za-zÀ-ÿ]{2}[^<>]*)<|(?:aria-label|placeholder|title|alt)="([^"]+)"/g)) { const x = (a ?? b).trim(); assert.ok(same.test(x) || known(x), `${f}, à traduire dans en.js : ${x}`); } }
  const { deck, call, pcCall, socket, pairPhone } = await setup(t); assert.match((await call('GET', '/langue.js')).text, /LANGUE = 'auto'/); const ws = await socket(await pairPhone()); await ws.next('layout');
  await pcCall('PUT', '/api/admin/settings', { body: { lang: 'en' } }); await ws.next('langue'); assert.match((await call('GET', '/langue.js')).text, /LANGUE = 'en'/); await pcCall('PUT', '/api/admin/settings', { body: { lang: "x';" } }); assert.equal(deck.store.data.settings.lang, 'auto'); ws.close();
});
test('fond du deck et transparence : valeurs nettoyées, jamais un lien', async () => {
  const l = cleanLook({ alpha: 40, bg: { kind: 'image', image: 'https://x/y.png', veil: 500, blur: -3, a: 'red' } }); assert.deepEqual([l.alpha, l.bg], [40, { kind: 'image', a: '#0b1d3a', b: '#6a1b9a', image: '', veil: 90, blur: 0 }]);
  assert.deepEqual([cleanLook().alpha, cleanLook().bg.kind], [100, 'none']); assert.equal(cleanLook({ bg: { kind: 'image', image: 'ab12ab12ab12ab12.jpg' } }).bg.image, 'ab12ab12ab12ab12.jpg');
});
test('ouvrir un dossier : seulement un dossier, son chemin ne va jamais au téléphone', async (t) => {
  const { win, pcCall, socket, pairPhone } = await setup(t, { pickFolder: async () => 'D:\\Jeux' }); assert.equal((await pcCall('POST', '/api/admin/dossier', { body: {} })).json().path, 'D:\\Jeux');
  await pcCall('PUT', '/api/admin/config', { body: { buttons: [B('Mes jeux', { type: 'dir', path: 'D:\\Je"ux' })] } }); const ws = await socket(await pairPhone()), { buttons } = await ws.next('layout'); assert.ok(!JSON.stringify(buttons).includes('D:'));
  win.calls.length = 0; ws.send(JSON.stringify({ t: 'press', id: buttons[0].id })); assert.equal((await ws.next('done')).ok, true); assert.deepEqual(win.calls.find((c) => c[0] === 'opendir'), ['opendir', 'D:\\Jeux']); ws.close();
});

test('le chat est une extension : absent au départ, gardé par ceux qui l’avaient déjà', async (t) => {
  const mk = (raw) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); if (raw) fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify(raw)); return new Store(d).data.settings.ext.cat; };
  assert.equal(mk(), false); assert.equal(mk({ buttons: [], look: {} }), false); assert.equal(mk({ buttons: [], look: {}, settings: { ext: { spotify: true } } }), false);
  assert.equal(mk({ buttons: [], look: { cat: true }, settings: { ext: { spotify: true } } }), true); assert.equal(mk({ buttons: [], look: { cat: false }, settings: {} }), false); assert.equal(mk({ buttons: [], look: { cat: true }, settings: { ext: { cat: false } } }), false);
});
test('les fichiers sont compressés, et pas renvoyés quand l’appareil les a déjà', async (t) => {
  const { deck } = await setup(t), port = deck.server.address().port, get = (headers) => new Promise((ok) => http.get({ port, host: '127.0.0.1', path: '/deck.js', headers }, (r) => { const l = []; r.on('data', (x) => l.push(x)); r.on('end', () => ok({ s: r.statusCode, h: r.headers, b: Buffer.concat(l) })); }));
  const raw = await get({}), zip = await get({ 'accept-encoding': 'gzip, deflate' }); assert.equal(raw.h['content-encoding'], undefined); assert.equal(zip.h['content-encoding'], 'gzip'); assert.ok(zip.b.length < raw.b.length / 2); assert.deepEqual(zlib.gunzipSync(zip.b), raw.b);
  const again = await get({ 'if-none-match': raw.h.etag }); assert.equal(again.s, 304); assert.equal(again.b.length, 0);
});

test('mot de passe oublié : seulement sur le PC, garde les boutons, déconnecte tout le monde', async (t) => {
  const { deck, call, pcCall, phoneHost, pairPhone, socket, dir } = await setup(t), before = JSON.stringify(deck.store.data.buttons), phone = await pairPhone(), ws = await socket(phone); await ws.next('layout'); const gone = new Promise((r) => ws.on('close', r)), body = { user: 'Beluga', password: 'nouveau-secret', device: 'Ce PC' };
  assert.equal((await call('POST', '/api/forgot', { host: phoneHost, body })).status, 403); assert.equal((await call('POST', '/api/forgot', { origin: 'http://pirate.test', body })).status, 403); assert.equal((await call('POST', '/api/forgot', { body: { ...body, password: 'court' } })).status, 400); assert.equal((await pcCall('GET', '/api/admin/config')).status, 200);
  const r = await call('POST', '/api/forgot', { body }); assert.equal(r.status, 200); assert.equal(await gone, 4001); assert.equal((await pcCall('GET', '/api/admin/config')).status, 401); assert.equal(JSON.stringify(deck.store.data.buttons), before); assert.ok(!fs.readFileSync(path.join(dir, 'compte.json'), 'utf8').includes('nouveau-secret'));
  assert.equal((await call('POST', '/api/login', { host: phoneHost, body: { user: 'Beluga', password: 'motdepasse-test' } })).status, 403); assert.equal((await call('POST', '/api/login', { host: phoneHost, body: { user: 'beluga', password: 'nouveau-secret' } })).status, 200);
});
test('nom d’un appareil : gardé après une reconnexion, vide pour revenir au nom trouvé', async (t) => {
  const { deck, pcCall, pairPhone, dir } = await setup(t), scr = { w: 390, h: 844, sw: 390, sh: 844, kind: 'iphone', grid: { x: 0, y: 0, w: 390, h: 600 } }, S = deck.store, phone = async () => { await pairPhone(); const d = S.data.devices.find((x) => !x.pc); S.setScreen(d.id, scr); return d.id; };
  let id = await phone(); assert.equal((await pcCall('PUT', '/api/admin/device', { body: { id, name: '  iPhone de Léa  ' } })).json().name, 'iPhone de Léa'); id = await phone(); const list = (await pcCall('GET', '/api/admin/devices')).json().devices; assert.equal(list.find((d) => d.id === id).nick, 'iPhone de Léa'); assert.equal(new Store(dir).nickOf(S.data.devices.find((d) => d.id === id)), 'iPhone de Léa');
  await pcCall('PUT', '/api/admin/device', { body: { id, name: '' } }); assert.equal(S.nickOf(S.data.devices.find((d) => d.id === id)), ''); assert.equal((await pcCall('PUT', '/api/admin/device', { body: { id: 'x', name: 'y' } })).status, 400);
});
test('decks du guide : aucun nom inconnu, et rien qui demande une extension absente', async () => {
  const { DECKS, ideasFor, toButton } = await import('../public/guide.js'), { IDEAS } = await import('../public/ideas.js'), { isOff, EXTENSIONS } = await import('../public/ext.js'), refs = new Set(IDEAS.flatMap(([, l]) => l.map((x) => x.ref))), full = Object.fromEntries(Object.keys(EXTENSIONS).map((k) => [k, true]));
  for (const [k, [, , l]] of Object.entries(DECKS)) { for (const r of l.flatMap((x) => x.split('|'))) assert.ok(refs.has(r), r); for (const ext of [{}, full, { spotify: true }]) { const b = ideasFor(k, ext).map((x, i) => toButton(x, `bouton${i}`)); assert.ok(b.length >= 5, k); assert.ok(b.every((x) => !isOff(x.action, ext))); cleanButtons(b); } }
});

test('barres musique et volume parmi les boutons : tailles, places, et jamais plus large que l’écran', async () => {
  const { layout, settle, barOf } = await import('../public/layout.js'), mk = (show, size) => ({ id: `barre${show}`, label: '', icon: { name: 'music' }, color: 'creme', size, action: { type: 'widget', show } }), n = (i) => ({ id: `bouton${i}`, label: 'x', icon: { name: 'star' }, color: 'creme', action: { type: 'lock' } });
  const l = cleanButtons([mk('music', 'full'), n(1), n(2), mk('volume', 'big'), n(3)]); assert.deepEqual(l.map((b) => b.size), ['full', 'normal', 'normal', 'full', 'normal']); assert.equal(barOf(l[0]), 'music'); assert.equal(cleanButtons([mk('music', 'big')])[0].size, 'big');
  for (const cols of [2, 3, 7]) { const p = layout(l, cols); assert.deepEqual(p.barremusic, [0, 0]); assert.equal(p.barrevolume[0], 0); assert.ok(p.bouton1[1] >= 2); const s = settle(l, cols, 'barremusic', [3, 2]); assert.equal(s.barremusic[0], 0); assert.equal(new Set(Object.values(s).map(String)).size, 5); }
  assert.deepEqual([cleanLook({ music: 'off', volume: 'x' }).music, cleanLook({ music: 'off', volume: 'x' }).volume], ['off', 'top']);
});
test('icônes au choix : dossier, émoji, grande collection', async (t) => {
  const f = (o) => cleanButtons([{ id: 'dossier1', label: 'D', color: 'creme', action: { type: 'folder' }, children: [], ...o }])[0];
  assert.deepEqual(f({ face: 'icon', icon: { kind: 'emoji', name: '🏎️' } }).icon, { kind: 'emoji', name: '🏎️' }); assert.equal(f({ face: 'icon' }).face, 'icon'); assert.equal(f({ face: 'x' }).face, undefined);
  for (const e of ['👨‍👩‍👧‍👦', '🇧🇪', '1️⃣', '❤️']) assert.equal(f({ icon: { kind: 'emoji', name: e } }).icon.kind, 'emoji', e); for (const e of ['<b>', 'a', '🚗🚗', '', '1', '"', 'x🚗']) assert.equal(f({ icon: { kind: 'emoji', name: e } }).icon.kind, 'set', e);
  const { call, phoneHost, pairPhone } = await setup(t), cookie = await pairPhone(), get = (p, o = {}) => call('GET', p, { host: phoneHost, cookie, ...o }), r = await get('/icone/ph-car.svg'); assert.equal(r.status, 200); assert.match(r.text, /^<svg/); assert.equal((await get('/icone/ph-nope.svg')).status, 404); assert.equal((await get('/icone/constructor.svg')).status, 404); assert.equal((await call('GET', '/icone/ph-car.svg', { host: phoneHost })).status, 404); assert.equal((await get('/collection.json')).status, 403);
});

test('insérer puis enlever une barre remet les boutons exactement comme avant', async () => {
  const { layout, insertRow, removeRow } = await import('../public/layout.js'), l = Array.from({ length: 7 }, (_, i) => ({ id: `b${i}`, size: i === 3 ? 'wide' : 'normal', pos: {} })), before = layout(l, 3), bar = { id: 'barre', size: 'full', pos: {}, action: { type: 'widget', show: 'music' } }; l.unshift(bar);
  insertRow(l, 3, bar, 3); const mid = layout(l, 3); assert.equal(mid.barre[1] % 2, 0); for (const b of l.slice(1)) assert.equal(mid[b.id][1], before[b.id][1] + (before[b.id][1] >= mid.barre[1] ? 2 : 0)); removeRow(l, bar); l.shift(); assert.deepEqual(layout(l, 3), before);
});

test('paroles : la version sur laquelle le plus de monde est d’accord, et le temps de chaque mot', async () => {
  const { offset, agree } = await import('../lib/lyrics.js'), text = ['premier vers', 'second vers ici', 'troisième vers', 'quatrième vers', 'dernier vers'], lrc = (by) => text.map((x, i) => `[00:${(10 + i * 4 + by).toFixed(2).padStart(5, '0')}]${x}`).join('\n'), row = (id, by, duration = 200) => ({ id, trackName: 'Titre', artistName: 'Groupe', duration, syncedLyrics: lrc(by) });
  assert.equal(offset(parseLrc(lrc(2)), parseLrc(lrc(0))).by, 2); assert.equal(agree([]), null);
  const word = (by) => ({ track: { title: 'Titre', artist: 'Groupe', duration: 200 }, meta: { level: 'word', source: { id: 'deezer' } }, lines: text.map((x, i) => { const a = (10 + i * 4 + by) * 1000, w = x.split(' '); return { text: x, start: a, end: a + 2000, words: w.map((y, k) => ({ text: y, start: a + k * 500, end: a + k * 500 + 400 })) }; }) });
  const find = async (rows, w) => new Lyrics({ fetcher: async (u) => (u.includes('lrcmux') ? (w ? { ok: true, status: 200, json: async () => w } : { ok: false, status: 404 }) : u.includes('/search') ? { ok: true, status: 200, json: async () => rows } : { ok: true, status: 200, json: async () => rows[0] }) }).find({ title: 'Titre', artist: 'Groupe', album: '', dur: 200 });
  assert.equal((await find([row(1, 3), row(2, 0), row(3, .1), row(4, 0, 201)], null)).lines[0].t, 10, 'la première trouvée est fausse, les autres sont d’accord');
  let x = await find([row(1, 0), row(2, .1)], word(0)); assert.equal(x.lines[0].words[1].t, 10.5); assert.equal(x.lines[0].words[1].b, 10.9);
  x = await find([row(1, 0), row(2, .1)], word(1.5)); assert.ok(Math.abs(x.lines[0].words[0].t - 10) < .2, 'mots recalés sur les versions d’accord'); x = await find([row(1, 3)], word(0)); assert.equal(x.lines[0].t, 10, 'une seule version contre le mot par mot : elle perd');
});
test('horloge de la musique : pause, reprise, avance et gros écart avec Spotify', async () => {
  const { SongClock } = await import('../lib/clock.js'), c = new SongClock(), T = 1e12, near = (a, b, m) => assert.ok(Math.abs(a - b) < .35, `${m} : ${a} au lieu de ${b}`); let upd = T, base = 50;
  const win = (s, playing) => c.read({ title: 'a', artist: 'b', playing, at: T + s * 1000, upd, pos: playing ? base + (T + s * 1000 - upd) / 1000 : base });
  near(win(0, true), 50, 'départ'); near(win(4, true), 54, 'lecture'); near(win(4.5, false), 54.25, 'pause sans mise à jour de Windows'); near(win(14.5, false), 54.25, 'toujours en pause'); near(win(15, true), 54.5, 'reprise : la pause ne compte pas'); near(win(20, true), 59.5, 'suite');
  upd = T + 21000; base = 60.5; near(win(22, true), 61.5, 'Windows à jour : on le croit'); upd = T + 23000; base = 120; near(win(23.5, true), 120.5, 'avance dans le titre'); assert.equal(c.jumped, true);
  c.check(121.2, T + 24000); near(win(24.5, true), 121.5, 'petit écart : rien ne bouge'); c.check(124, T + 25000); c.check(125.1, T + 26000); near(win(26, true), 125, 'grand écart confirmé : corrigé'); assert.equal(c.read({ title: 'z', artist: 'b', playing: true, at: T + 27000, upd: T + 27000, pos: 0 }), 0);
});
test('horloge de la musique : les petites erreurs de Windows ne font pas trembler les paroles', async () => {
  const { SongClock } = await import('../lib/clock.js'), c = new SongClock(), T = 1e12, wrong = [0, .1, -.1, .4, 0, -.4, .1, .3, -.1, 0]; let worst = 0, last = -1;
  for (let i = 0; i < 100; i++) { const k = Math.floor(i / 10), at = T + i * 500, p = c.read({ title: 'a', artist: 'b', playing: true, at, upd: T + k * 5000, pos: i * .5 + wrong[k] }); worst = Math.max(worst, Math.abs(p - i * .5)); assert.ok(p > last, 'jamais en arrière'); last = p; }
  assert.ok(worst <= .1501, `écart ${worst}`);
});
test('paroles : version radio, le rythme des mots vient de la version longue', async () => {
  const text = ['premier vers', 'second vers ici', 'troisième vers', 'premier vers'], own = { id: 1, trackName: 'T', artistName: 'G', duration: 170, syncedLyrics: text.map((x, i) => `[00:${10 + i * 5}.00]${x}`).join('\n') };
  const long = { track: { title: 'T', artist: 'G', duration: 196 }, meta: { level: 'word', source: { id: 'deezer' } }, lines: text.map((x, i) => ({ text: x, start: 30000 + i * 7000, end: 32000 + i * 7000, words: x.split(' ').map((y, k) => ({ text: y, start: 30000 + i * 7000 + k * 600, end: 30500 + i * 7000 + k * 600 })) })) };
  const L = (rows) => new Lyrics({ fetcher: async (u) => ({ ok: true, status: 200, json: async () => (u.includes('lrcmux') ? long : u.includes('/search') ? rows : rows[0] ?? null) }) }).find({ title: 'T', artist: 'G', album: '', dur: 170 });
  const x = await L([own]); assert.equal(x.level, 'word'); assert.deepEqual(x.lines.map((l) => l.t), [10, 15, 20, 25]); assert.deepEqual(x.lines[1].words.map((w) => w.t), [15, 15.6, 16.2]); assert.equal(x.lines[1].words[2].b, 16.7);
  const y = await L([]); assert.equal(y.synced, false, 'sans nos temps de lignes : texte seul'); assert.equal(y.beat, undefined);
});
test('paroles : version accélérée, temps de l’original resserrés', async () => {
  const o = (id, duration) => ({ id, trackName: 'T', artistName: 'G', duration, syncedLyrics: '[00:20.00]un vers\n[00:40.00]deux vers\n[01:00.00]trois vers' }), fetcher = async (u) => (u.includes('/search') ? { ok: true, status: 200, json: async () => [o(1, 240), o(2, 240), o(3, 210)] } : { ok: false, status: 404 }), find = (title, dur) => new Lyrics({ fetcher }).find({ title, artist: 'G', album: '', dur });
  assert.deepEqual((await find('T - Sped Up', 192)).lines.map((l) => l.t), [16, 32, 48]); assert.deepEqual((await find('T (slowed + reverb)', 300)).lines.map((l) => l.t), [25, 50, 75]); assert.equal((await find('T - Sped Up', 238)).synced, false, 'durée impossible'); assert.equal((await find('T - Untel Remix', 192)).synced, false); assert.equal((await find('T', 232)).synced, true, 'fin plus courte'); assert.equal((await find('T', 225)).synced, false, 'trop loin');
});
test('paroles : service du mot par mot en panne, la lueur arrive au nouvel essai', async (t) => {
  let down = true; const text = ['premier vers', 'second vers ici', 'troisième vers'], fetcher = async (u) => {
    if (!u.includes('lrcmux')) return { ok: true, status: 200, json: async () => { const x = { id: 1, trackName: 'Voyager', artistName: 'Daft Punk', duration: 227, syncedLyrics: text.map((l, i) => `[00:${10 + i * 5}.00]${l}`).join('\n') }; return u.includes('/search') ? [x] : x; } };
    if (down) { down = false; return { ok: false, status: 503 }; } return { ok: true, status: 200, json: async () => ({ track: { title: 'Voyager', artist: 'Daft Punk', duration: 227 }, meta: { level: 'word', source: { id: 'deezer' } }, lines: text.map((l, i) => ({ text: l, start: 10000 + i * 5000, end: 12000 + i * 5000, words: l.split(' ').map((w, k) => ({ text: w, start: 10000 + i * 5000 + k * 400, end: 10300 + i * 5000 + k * 400 })) })) }) };
  }, { socket, pairPhone } = await setup(t, { lyrics: new Lyrics({ fetcher }), wordPauses: [50] }), ws = await socket(await pairPhone()); ws.send('{"t":"sing","on":true}'); ws.send('{"t":"lyrics"}');
  const a = await ws.next('lyrics'); assert.equal(a.synced, true); assert.equal(a.level, undefined); assert.equal(a.later, undefined); const b = await ws.next('lyrics'); assert.equal(b.level, 'word'); assert.equal(b.lines[1].words[1].t, 15.4); ws.close();
});
test('paroles : mots retrouvés même si les phrases sont coupées autrement, et sped up sans tiret', async () => {
  const { graft, sameVersion } = await import('../lib/lyrics.js'), w = (s, t0) => s.split(' ').map((text, k) => ({ text, t: t0 + k * .5, b: t0 + k * .5 + .4 })), own = [{ t: 10, text: 'un deux trois' }, { t: 12, text: 'quatre cinq (oh) six' }, { t: 20, text: '' }, { t: 21, text: 'autre chose ici' }];
  const g = graft(own, [{ t: 40, words: w('un deux trois quatre cinq', 40) }, { t: 42.5, words: w('six', 42.5) }]); assert.equal(g.level, 'word'); assert.deepEqual(g.lines[0].words.map((x) => x.t), [10, 10.5, 11]); assert.deepEqual(g.lines[1].words.map((x) => x.t), [12, 12.5, 12.75, 13]); assert.equal(g.lines[3].words, undefined);
  assert.deepEqual(graft(own.slice(0, 1), [{ t: 40, words: w('un deux trois', 40) }], .8).lines[0].words.map((x) => x.t), [10, 10.4, 10.8]); for (const [a, b, ok] of [["eyes don't lie sped up", "eyes don't lie", false], ["eyes don't lie sped up", "Eyes Don't Lie (Sped Up)", true], ['T - Sped Up Version', 'T sped up', true], ['Slowed Down', 'Slowed Down', true]]) assert.equal(sameVersion(a, b), ok, a);
  const { bareTitle } = await import('../lib/lyrics.js'); assert.equal(bareTitle("eyes don't lie sped up"), "eyes don't lie"); assert.equal(bareTitle('T - Sped Up'), 'T'); assert.equal(bareTitle('T (sped up)'), 'T'); const end = timing({ t: 1, text: 'a b', words: [{ t: 1, text: 'a' }, { t: 1.5, b: 2.4, text: 'b' }] }, 2); assert.equal(end[1].b, 2.4, 'le dernier mot va au bout');
});
test('paroles : un remix ne prend pas les temps de l’original', async () => {
  const { sameVersion } = await import('../lib/lyrics.js'); for (const [a, b, ok] of [['T - Untel & Machin Remix', 'T', false], ['T - Untel Remix', 'T (Untel Remix)', true], ['T - Untel Remix', 'T (Autre Remix)', false], ['T - Remastered 2011', 'T', true], ['T (feat. X)', 'T', true], ['T (sped up)', 'T', false], ['T', 'T (Live)', false], ['T - Live', 'T (Live at Lyon)', true], ['Alive', 'Alive', true], ['T - Radio Edit', 'T', true]]) assert.equal(sameVersion(a, b), ok, `${a} / ${b}`);
  const orig = (id) => ({ id, trackName: 'T', artistName: 'G', duration: 200, syncedLyrics: '[00:01.00]un vers\n[00:05.00]deux vers\n[00:09.00]trois vers', plainLyrics: 'un vers' }), fetcher = async (u) => (u.includes('/search') ? { ok: true, status: 200, json: async () => [orig(1), orig(2)] } : { ok: false, status: 404 });
  const x = await new Lyrics({ fetcher }).find({ title: 'T - Untel Remix', artist: 'G', album: '', dur: 200 }); assert.equal(x.synced, false); assert.ok(x.lines.length); assert.equal((await new Lyrics({ fetcher }).find({ title: 'T', artist: 'G', album: '', dur: 200 })).synced, true);
});
test('paroles : deux appareils, une seule demande ; phrases d’un mot', async () => {
  const { graft } = await import('../lib/lyrics.js'); let n = 0; const l = new Lyrics({ fetcher: async () => { n++; await new Promise((r) => setTimeout(r, 20)); return { ok: false, status: 404 }; } }), s = { title: 'A', artist: 'B', album: '', dur: 100 }; await l.find(s); const one = n, k = new Lyrics({ fetcher: l.fetcher }); n = 0; await Promise.all([k.find(s), k.find(s)]); assert.equal(n, one);
  const g = graft([{ t: 5, text: 'encore' }, { t: 8, text: 'toi et moi' }], [{ t: 50, text: 'encore' }, { t: 53, words: ['toi', 'et', 'moi'].map((text, i) => ({ text, t: 53 + i })) }]); assert.equal(g.lines[0].words.length, 1); assert.equal(g.lines[1].words[2].t, 10);
});
test('horloge du PC donnée à la tablette', async (t) => {
  const { socket, pairPhone } = await setup(t), a = await socket(await pairPhone()); a.send('{"t":"clock","a":5}'); const k = await a.next('clock'); assert.equal(k.a, 5); assert.ok(Math.abs(k.b - Date.now()) < 1000); a.close();
});
test('titres likés et abonnements : listes, titres d\'un artiste sans doublon, lecture, accord de Spotify', async (t) => {
  const { SpotifyLink, LIKES } = await import('../lib/spotify.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sa-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const calls = [], S = new SpotifyLink({ file: path.join(dir, 's.json'), folders: () => null }), tk = (id, name, who = 'A1') => ({ uri: `spotify:track:${id}`, name, artists: [{ id: who, name: who }], duration_ms: 1000 });
  S.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15, user: 'moi' }; let batch = true, ctx = true;
  S.ask = async (m, p, d) => {
    calls.push([m, p, d]); if (p === '/me/tracks?limit=1') return { total: 60 };
    if (p.startsWith('/me/tracks')) return { total: 60, next: p.endsWith('=0') ? 'x' : null, items: p.endsWith('=0') ? [{ track: tk('l1', 'Un') }, { track: tk('l2', 'Deux') }] : [{ track: tk('l3', 'Trois') }] };
    if (p.startsWith('/me/following')) return { artists: p.includes('after') ? { items: [{ uri: 'spotify:artist:A1', name: 'Élan' }], next: null } : { items: [{ uri: 'spotify:artist:B2', name: 'Zed' }, { uri: 'mal' }], next: 'x', cursors: { after: 'B2' } } };
    if (p.startsWith('/search')) return { tracks: { items: [tk('p1', 'Tube'), tk('z', 'Autre', 'B2')] } }; if (p.startsWith('/artists/')) return { items: [{ id: 'al1', name: 'Album', images: [] }, { id: 'al2', name: 'Single', images: [] }], next: null };
    if (p.startsWith('/albums?')) { if (!batch) throw Object.assign(new Error('non'), { status: 403 }); return { albums: [{ name: 'Album', tracks: { items: [tk('p1b', 'TUBE'), tk('n1', 'Neuf')] } }, { name: 'Single', tracks: { items: [tk('n1b', 'Neuf'), tk('n2', 'Dix')] } }] }; }
    if (p.startsWith('/albums/')) return { items: [tk(p.includes('al1') ? 'n1' : 'n2', p.includes('al1') ? 'Neuf' : 'Dix')] }; if (p.includes('/contains')) return decodeURIComponent(p.split('=')[1]).split(',').map((u) => u.endsWith('n1')); if (p.startsWith('/me/player/play') && d.context_uri?.includes('collection') && !ctx) throw Object.assign(new Error('non'), { status: 400 }); return null;
  };
  await assert.rejects(S.artists(), { status: 'scope' }); assert.equal(S.state.follows, false); S.keys.scope = 'user-library-read'; { const ask = S.ask; S.ask = async () => { throw Object.assign(new Error('non'), { status: 403 }); }; await assert.rejects(S.artists(), { status: 'scope' }); S.ask = ask; assert.equal((await S.artists()).length, 2, 'accord non annoncé mais accès réel'); assert.equal(S.state.follows, true); S.artists_ = null; S.canFollow = false; } S.keys.scope = 'user-library-read user-follow-read'; assert.deepEqual((await S.artists()).map((a) => a.title), ['Élan', 'Zed']);
  assert.equal((await S.saved()).n, 60); let r = await S.tracks(LIKES); assert.deepEqual([r.list.map((x) => [x.title, x.liked]), r.next], [[['Un', true], ['Deux', true]], 50]); await S.tracks(LIKES, 50);
  r = await S.tracks('spotify:artist:A1'); assert.deepEqual(r.list.map((x) => [x.title, x.head, x.liked]), [['Tube', 'Populaires', false], ['Neuf', 'Albums et singles', true], ['Dix', undefined, false]]); assert.equal(r.next, null);
  batch = false; S.pages.clear(); r = await S.tracks('spotify:artist:A1'); assert.deepEqual(r.list.map((x) => x.title), ['Tube', 'Neuf', 'Dix'], 'album par album si le lot est refusé');
  const last = async (...a) => { await S.play(...a); return calls.at(-1)[2]; };
  assert.deepEqual(await last('spotify:artist:A1', { shuffle: false }), { context_uri: 'spotify:artist:A1' }); assert.deepEqual(await last('spotify:artist:A1', { at: 'spotify:track:n1' }), { uris: ['spotify:track:n1', 'spotify:track:n2'] });
  assert.deepEqual(await last(LIKES, { at: 'spotify:track:l2' }), { context_uri: 'spotify:user:moi:collection', offset: { uri: 'spotify:track:l2' } }); await S.tracks(LIKES); await S.tracks(LIKES, 50); ctx = false; assert.deepEqual(await last(LIKES, { at: 'spotify:track:l2' }), { uris: ['spotify:track:l2', 'spotify:track:l3'] }, 'si Spotify refuse la collection');
  await assert.rejects(S.play('calc.exe'), /inconnue/); const url = new URL(S.begin('a'.repeat(32), 'http://x')); assert.match(url.searchParams.get('scope'), /user-follow-read/);
  S.fetcher = async () => ({ ok: false, status: 400, json: async () => ({ error: 'x' }) }); await assert.rejects(S.finish(new URLSearchParams({ code: 'c', state: url.searchParams.get('state') }))); assert.equal(S.keys.user, 'moi', 'un refus ne coupe pas le lien existant');
});
test('paroles : le rythme mesuré complète les lignes sans temps', async () => {
  const { fillIn } = await import('../public/karaoke.js'), L = Array.from({ length: 6 }, (_, i) => ({ t: i * 4, text: 'la la la la', ...(i !== 2 && { words: [0, 1, 2, 3].map((k) => ({ t: i * 4 + k * .5, text: 'la' })) }) })); fillIn(L, 30); assert.deepEqual(L[2].words.map((w) => +w.t.toFixed(2)), [8, 8.5, 9, 9.5]);
  const none = Array.from({ length: 8 }, (_, i) => ({ t: i * 3 + (i > 4 ? 20 : 0), text: 'la vie est belle' })); fillIn(none, 60); for (const [i, l] of none.entries()) { assert.equal(l.words[0].t, l.t, 'chaque ligne repart de son vrai temps'); assert.ok(l.words.at(-1).b <= (none[i + 1]?.t ?? 99)); } assert.ok(none[4].words.at(-1).b - none[4].t < 3.2, 'ne traîne pas pendant un long silence');
});
test('recherche Spotify, à suivre, ajout à une playlist à soi', async (t) => {
  const { SpotifyLink } = await import('../lib/spotify.js'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sr-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); const calls = [], S = new SpotifyLink({ file: path.join(dir, 's.json'), folders: () => null }), T = 'spotify:track:t1';
  S.keys = { id: 'x', access: 'a', refresh: 'r', expires: 9e15, user: 'moi' }; let idle = false;
  S.ask = async (m, p, d) => {
    calls.push([m, p, d]); if (p.startsWith('/search')) return { tracks: { items: [{ uri: T, name: 'Un', artists: [{ name: 'A' }] }, null] }, artists: { items: [{ uri: 'spotify:artist:A1', name: 'A' }] }, albums: { items: [{ uri: 'spotify:album:B1', name: 'Alb', artists: [{ name: 'A' }] }] } };
    if (p.startsWith('/me/library/contains')) return [true]; if (p.startsWith('/albums/')) return { name: 'Alb', tracks: { items: [{ uri: T, name: 'Un' }] } }; if (p.startsWith('/me/player/queue') && idle) throw Object.assign(new Error('x'), { status: 404 });
    if (p === '/me/playlists') return { uri: 'spotify:playlist:neuve' }; if (p.startsWith('/me/playlists')) return { items: [{ uri: 'spotify:playlist:p1', name: 'À moi', owner: { id: 'moi' } }, { uri: 'spotify:playlist:p2', name: 'Autre', owner: { id: 'x' } }, { uri: 'spotify:playlist:p3', name: 'À nous', owner: { id: 'x' }, collaborative: true }] }; return null;
  };
  assert.deepEqual(await S.search('a'), { list: [], artists: [], albums: [] }); assert.equal(calls.length, 0); const r = await S.search(' Un & deux '); assert.deepEqual([r.list[0].title, r.list[0].liked, r.artists[0].title, r.albums[0].by], ['Un', true, 'A', 'A']); assert.match(calls[0][1], /limit=10&q=Un%20%26%20deux$/); const n = calls.length; await S.search('un & DEUX'); assert.equal(calls.length, n, 'gardé en mémoire');
  assert.equal((await S.tracks('spotify:album:B1')).list[0].album, 'Alb'); await S.play(T); assert.deepEqual(calls.at(-1)[2], { uris: [T] }); await S.play('spotify:album:B1', { at: T }); assert.deepEqual(calls.at(-1)[2], { context_uri: 'spotify:album:B1', offset: { uri: T } });
  await S.next(T); assert.match(calls.at(-1)[1], /queue\?uri=spotify%3Atrack%3At1/); idle = true; await assert.rejects(S.next(T), /Lance d'abord/); await assert.rejects(S.next('x'), /inconnu/);
  await assert.rejects(S.addTo('spotify:playlist:p1', T), { status: 'scope' }); S.keys.scope = 'playlist-modify-private'; assert.deepEqual((await S.mine()).map((p) => p.title), ['À moi', 'À nous']); assert.equal(await S.addTo('spotify:playlist:p1', T), 'Ajouté à À moi'); assert.deepEqual(calls.at(-1), ['POST', '/playlists/p1/items', { uris: [T] }]);
  await assert.rejects(S.addTo('spotify:playlist:p2', T), /inconnue/); await assert.rejects(S.addTo('spotify:playlist:p1', ''), /ne joue rien/); assert.equal(await S.create('  Été  2026 ', T), 'Ajouté à Été 2026'); assert.deepEqual(calls.slice(-2), [['POST', '/me/playlists', { name: 'Été 2026', public: false }], ['POST', '/playlists/neuve/items', { uris: [T] }]]); const k = calls.length; await assert.rejects(S.create(' ', T), /nom/); assert.equal(calls.length, k); S.now = { key: 'k', uri: T }; await S.addTo('spotify:playlist:p1', ''); assert.deepEqual(calls.at(-1)[2], { uris: [T] });
});
test('notifications Discord : accord, appareils qui les veulent, rien d’écrit sur le disque', async (t) => {
  const { deck, socket, pairPhone, pcCall, win, dir } = await setup(t), D = deck.discord, cookie = await pairPhone(), a = await socket(cookie), b = await socket(cookie), asked = []; D.keys = { access: 'x', id: '1' }; D.ready = true; D.stopped = false; D.sock = { destroy() {} };
  D.allow = async (w) => { asked.push(w); D.keys.notes = true; }; D.cmd = async (c, x) => { asked.push([c, x]); }; a.send('{"t":"notes","on":true}'); assert.equal((await a.next('notes')).on, false, 'pas de demande sans toucher l’interrupteur'); assert.equal(asked.length, 0);
  a.send('{"t":"notes","on":true,"ask":true}'); assert.equal((await a.next('notes')).on, true); assert.deepEqual(asked, ['notes']);
  D.receive({ cmd: 'DISPATCH', evt: 'NOTIFICATION_CREATE', data: { channel_id: '123456789012345678', title: 'Léa', body: 'salut\n  toi', icon_url: 'https://cdn.discordapp.com/avatars/1/a.png?size=64' } }); const { note } = await a.next('note'); assert.deepEqual([note.title, note.body, note.icon], ['Léa', 'salut toi', 'https://cdn.discordapp.com/avatars/1/a.png?size=64']);
  D.receive({ cmd: 'DISPATCH', evt: 'NOTIFICATION_CREATE', data: { title: 'X', body: 'y', icon_url: 'https://mal.example/x.png', channel_id: 'x' } }); const x = (await a.next('note')).note; assert.deepEqual([x.icon, x.channel], ['', '']); a.send(JSON.stringify({ t: 'goto', id: note.id })); await a.next('done', (m) => /Ouvert/.test(m.text)); assert.deepEqual(asked.at(-1), ['SELECT_TEXT_CHANNEL', { channel_id: '123456789012345678' }]); a.send(JSON.stringify({ t: 'goto', id: x.id })); await a.next('done', (m) => m.ok === false);
  assert.ok(!b.seen?.some?.((m) => m.t === 'note')); for (const f of fs.readdirSync(dir)) if (fs.statSync(path.join(dir, f)).isFile()) assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('salut toi'), f); D.allow = async () => { throw new Error('Tu n\'as pas accepté'); }; D.keys.notes = false; b.send('{"t":"notes","on":true,"ask":true}'); assert.equal((await b.next('notes')).on, false); a.close(); b.close();
});
test('volume par appli : vrais noms, couper le son', async (t) => {
  const { win, socket, pairPhone } = await setup(t), run = win.run.bind(win), seen = []; win.run = async (c, a) => { if (c === 'mixer') return 'chrome\t0.5\t0\tGoogle Chrome\njeu\t1\t1\n'; if (c === 'appvolume') { seen.push(a); return ''; } return run(c, a); };
  const ws = await socket(await pairPhone()); ws.send('{"t":"mixer"}'); assert.deepEqual((await ws.next('mixer')).apps.map((x) => [x.name, x.label, x.muted]), [['chrome', 'Google Chrome', false], ['jeu', 'Jeu', true]]); ws.send('{"t":"appmute","p":"chrome"}'); await new Promise((r) => setTimeout(r, 100)); assert.deepEqual(seen, [['chrome', 'mute', '0']]); ws.close();
});
