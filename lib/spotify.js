// Compte Spotify relié (en plus du lecteur de Windows) : liker, playlists, file d'attente.
// Connexion PKCE : seul l'ID client est demandé, jamais de secret.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFolders } from './folders.js';

const SCOPES = 'user-library-read user-library-modify playlist-read-private playlist-read-collaborative user-read-currently-playing user-read-playback-state user-modify-playback-state user-follow-read playlist-modify-public playlist-modify-private';
const b64 = (b) => Buffer.from(b).toString('base64url');
const oops = (m, status) => Object.assign(new Error(m), { status });
const small = (images) => (images ?? []).filter((i) => /^https:\/\/[\w.-]+\.(scdn\.co|spotifycdn\.com)\//.test(i?.url ?? '')).sort((a, b) => (a.width ?? 300) - (b.width ?? 300)).find((i, k, l) => (i.width ?? 300) >= 150 || k === l.length - 1)?.url ?? '';
const track = (t) => ({ uri: t.uri, title: t.name ?? '', artist: (t.artists ?? []).map((a) => a.name).join(', ') || (t.show?.name ?? ''), img: small(t.album?.images ?? t.images), album: t.album?.name ?? '', dur: Math.round((t.duration_ms ?? 0) / 1000) });
// Titres likés : pas une vraie playlist pour Spotify, on lui donne donc un nom à nous
export const LIKES = 'spotify:likes';
const ARTIST = /^spotify:artist:\w+$/, ALBUM = /^spotify:album:\w+$/, plain = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const TRACK = /^spotify:(track|episode):\w+$/, LOCAL = process.platform === 'win32' && process.env.LOCALAPPDATA;
// Là où l'appli Spotify garde ses dossiers : version du Microsoft Store, puis version normale
const PLACES = LOCAL ? [path.join(LOCAL, 'Packages', 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0', 'LocalState', 'Spotify', 'Users'), path.join(LOCAL, 'Spotify', 'Users')] : [];

export class SpotifyLink {
  constructor({ file, onChange = () => {}, accounts = 'https://accounts.spotify.com', api = 'https://api.spotify.com/v1', fetcher = fetch, folders = () => readFolders(PLACES) }) {
    Object.assign(this, { file, onChange, accounts, api, fetcher, folders }); this.known = new Map(); this.pages = new Map(); this.names = new Map(); this.found = new Map(); this.wait = null; this.error = ''; this.now = { key: '', uri: '', liked: null };
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  get linked() { return !!this.keys?.refresh; }
  get status() { return { linked: this.linked, id: this.keys?.id ?? '', name: this.keys?.name ?? '', error: this.error, follow: this.follows && this.adds, account: this.linked && this.keys.name ? { name: this.keys.name, tag: '', pic: this.keys.pic ?? '' } : null }; }
  // Nom et photo du compte, demandés une seule fois
  async whoami() { const me = await this.ask('GET', '/me'); if (!this.keys) return; this.keys.user = me?.id || ''; this.keys.name = me?.display_name || me?.id || ''; this.keys.pic = small(me?.images); this.save(); }
  get follows() { return this.linked && (this.canFollow || /user-follow-read/.test(this.keys.scope ?? '')); }
  get adds() { return this.linked && /playlist-modify/.test(this.keys.scope ?? ''); }
  get state() { return { linked: this.linked, follows: this.follows, adds: this.adds, liked: this.now.liked, uri: this.now.uri, volume: this.vol?.now ?? null }; }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.keys, null, 2), { mode: 0o600 }); }
  unlink() { this.keys = null; this.vol = null; this.lists = this.artists_ = null; this.pages.clear(); this.error = ''; this.now = { key: '', uri: '', liked: null }; fs.rmSync(this.file, { force: true }); this.onChange(); }

  begin(id, redirect) {
    if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error("L'ID client Spotify fait 32 caractères, chiffres et lettres de a à f");
    const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(18)); this.wait = { id, verifier, state, redirect, until: Date.now() + 600000 };
    return `${this.accounts}/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirect, code_challenge_method: 'S256', code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), state, scope: SCOPES, ...(this.linked && { show_dialog: 'true' }) })}`;
  }
  async finish(q) {
    const w = this.wait; if (!w || Date.now() > w.until || q.get('state') !== w.state) throw new Error('Cette demande a expiré, recommence depuis Belu\'Deck'); this.wait = null;
    if (!q.get('code')) throw new Error("Tu n'as pas accepté la demande de Spotify");
    const before = this.keys; this.keys = { id: w.id }; try { await this.token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: w.redirect, code_verifier: w.verifier }); } catch (e) { this.keys = before; throw e; } // la nouvelle demande a échoué : l'ancien lien reste
    this.lists = this.artists_ = null; this.pages.clear();
    this.error = ''; await this.whoami().catch((e) => { this.error = e.message; }); this.save(); this.onChange();
  }
  async token(extra) {
    const r = await this.fetcher(`${this.accounts}/api/token`, { method: 'POST', body: new URLSearchParams({ client_id: this.keys.id, ...extra }), signal: AbortSignal.timeout(15000) }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw oops(j.error === 'invalid_grant' ? 'Spotify demande de relier ton compte à nouveau' : `Spotify a refusé la connexion (${j.error ?? r.status})`, r.status === 400 ? 'over' : r.status);
    Object.assign(this.keys, { access: j.access_token, expires: Date.now() + j.expires_in * 1000, ...(j.refresh_token && { refresh: j.refresh_token }), ...(j.scope && { scope: j.scope }) }); this.save();
  }
  // Un seul renouvellement à la fois : l'ancien jeton peut cesser de marcher
  fresh() { return (this.job ??= this.token({ grant_type: 'refresh_token', refresh_token: this.keys.refresh }).catch((e) => { if (e.status === 'over') { this.error = e.message; delete this.keys.refresh; this.save(); this.onChange(); } throw e; }).finally(() => { this.job = null; })); }
  async ask(method, path, data, again = true) {
    if (!this.keys?.access) throw new Error('Relie ton compte Spotify sur le PC, dans Extensions');
    if (Date.now() > this.keys.expires - 60000) await this.fresh();
    let r; try { r = await this.fetcher(this.api + path, { method, headers: { Authorization: `Bearer ${this.keys.access}`, ...(data && { 'Content-Type': 'application/json' }) }, ...(data && { body: JSON.stringify(data) }), signal: AbortSignal.timeout(12000) }); } catch { throw new Error('Spotify ne répond pas'); }
    if (r.status === 401 && again) { await this.fresh(); return this.ask(method, path, data, false); }
    if (r.status === 204) return null; const text = await r.text(); let j = null; try { j = text ? JSON.parse(text) : null; } catch { /* réponse vide */ }
    if (!r.ok) throw oops(r.status === 429 ? 'Trop de demandes à Spotify, attends un peu' : r.status === 403 ? 'Spotify refuse : Premium est nécessaire, et ton compte doit être dans la liste de ton application' : r.status === 404 ? 'Aucun Spotify ouvert' : `Spotify a refusé (${r.status})`, r.status);
    return j;
  }
  // Position vue par le compte Spotify, au milieu du trajet de la demande
  async where() {
    const t0 = Date.now(), d = await this.ask('GET', '/me/player/currently-playing'), t1 = Date.now(); if (!d?.item || !Number.isFinite(d.progress_ms) || t1 - t0 > 1500) return null;
    return { title: d.item.name, playing: !!d.is_playing, pos: d.progress_ms / 1000, at: (t0 + t1) / 2 };
  }
  // Titre en cours : on retrouve son identifiant, puis on regarde s'il est liké
  async follow(media) {
    const key = media ? `${media.title}|${media.artist}` : ''; if (!this.linked || key === this.now.key) return;
    this.now = { key, uri: '', liked: null }; if (!key) return this.onChange();
    for (const pause of [600, 2500]) {
      await new Promise((r) => setTimeout(r, pause)); if (this.now.key !== key) return;
      try {
        const t = (await this.ask('GET', '/me/player/currently-playing'))?.item; if (this.now.key !== key) return; if (!t || t.name !== media.title || !/^spotify:(track|episode):/.test(t.uri)) continue;
        const [liked] = await this.ask('GET', `/me/library/contains?uris=${encodeURIComponent(t.uri)}`); if (this.now.key !== key) return;
        this.now = { key, uri: t.uri, liked: !!liked, isrc: t.external_ids?.isrc ?? '' }; return this.onChange();
      } catch { return; }
    }
  }
  async like() {
    const n = this.now; if (!this.linked) throw new Error('Relie ton compte Spotify sur le PC, dans Extensions'); if (!n.uri) throw new Error(n.key ? 'Ce titre ne peut pas être liké' : 'Spotify ne joue rien');
    const want = !n.liked; await this.ask(want ? 'PUT' : 'DELETE', `/me/library?uris=${encodeURIComponent(n.uri)}`); this.pages.delete(LIKES); if (this.now === n) { n.liked = want; this.onChange(); }
    return want ? 'Ajouté à tes titres likés' : 'Retiré de tes titres likés';
  }
  // Volume de Spotify lui-même (sa barre bouge), pas celui du mélangeur de Windows.
  // En restant appuyé, les demandes se regroupent : on n'envoie que la dernière valeur.
  async volume(cmd, step) {
    const v = (this.vol ??= { at: 0, now: null, before: 50 });
    if (v.now === null || Date.now() - v.at > 15000) { v.read ??= this.ask('GET', '/me/player').finally(() => { v.read = null; }); const d = (await v.read)?.device; if (!d) throw new Error('Lance un titre dans Spotify, puis réessaie'); if (d.supports_volume === false || !Number.isFinite(d.volume_percent)) throw new Error("L'appareil qui joue Spotify ne laisse pas changer son volume"); if (v.now === null || Date.now() - v.at > 15000) { v.now = d.volume_percent; v.at = Date.now(); } }
    if (cmd === 'mute') { if (v.now) { v.before = v.now; v.now = 0; } else v.now = v.before || 50; } else v.now = Math.max(0, Math.min(100, v.now + (cmd === 'up' ? step : -step)));
    v.at = Date.now(); this.onChange();
    v.job ??= (async () => { let done; try { while (done !== v.now) { done = v.now; await this.ask('PUT', `/me/player/volume?volume_percent=${done}`); await new Promise((r) => setTimeout(r, 120)); } } catch (e) { v.now = null; this.onChange(); throw e; } finally { v.job = null; } })();
    return v.job;
  }
  async playlists() {
    if (this.lists && Date.now() - this.lists.at < 60000) return this.lists.value;
    const out = []; for (let o = 0; o < 200; o += 50) { const j = await this.ask('GET', `/me/playlists?limit=50&offset=${o}`); out.push(...(j?.items ?? []).filter((p) => /^spotify:playlist:\w+$/.test(p?.uri))); if (!j?.next) break; }
    this.lists = { at: Date.now(), value: await this.arrange(out.map((p) => ({ uri: p.uri, title: p.name ?? '', img: small(p.images), n: p.items?.total ?? p.tracks?.total ?? null, own: !!p.owner && p.owner.id !== 'spotify', mine: !!p.collaborative || (!!this.keys?.user && p.owner?.id === this.keys.user) }))) }; return this.lists.value;
  }
  // Range les playlists comme dans Spotify, dossiers compris. Sans dossiers lisibles, la liste reste à plat.
  async arrange(flat) {
    const tree = await Promise.resolve().then(this.folders).catch(() => null); if (!tree) return flat;
    const all = new Map(flat.map((p) => [p.uri, p])), names = (l) => l.flatMap((x) => (x.items ? names(x.items) : [x.uri])), listed = names(tree); if (!listed.some((u) => all.has(u))) return flat; // un autre compte
    await Promise.all(listed.filter((u) => !all.has(u)).slice(0, 12).map(async (u) => { const p = await this.lookup(u); if (p) all.set(u, p); }));
    const used = new Set(), walk = (l) => l.flatMap((x) => { if (x.items) { const items = walk(x.items); return items.length ? [{ id: x.id, title: x.name, items }] : []; } if (!all.has(x.uri) || used.has(x.uri)) return []; used.add(x.uri); return [all.get(x.uri)]; });
    const out = walk(tree); return [...out, ...flat.filter((p) => !used.has(p.uri))];
  }
  // Playlists faites par Spotify (mix…) : l'API ne les liste pas toujours, leur fiche publique donne le nom et l'image
  async lookup(uri) {
    if (this.known.has(uri)) return this.known.get(uri);
    try { const r = await this.fetcher(`https://open.spotify.com/oembed?url=${encodeURIComponent(`https://open.spotify.com/playlist/${uri.split(':')[2]}`)}`, { signal: AbortSignal.timeout(6000) }); if (!r.ok) return null; const j = await r.json(), p = { uri, title: String(j.title ?? '').slice(0, 120), img: small([{ url: j.thumbnail_url, width: 300 }]) }; if (!p.title) return null; this.known.set(uri, p); return p; } catch { return null; }
  }
  async upcoming() { return ((await this.ask('GET', '/me/player/queue'))?.queue ?? []).slice(0, 20).map(track); }
  async queue() {
    const list = await this.upcoming(), uris = [...new Set(list.map((t) => t.uri).filter((u) => TRACK.test(u)))];
    const has = uris.length ? await this.ask('GET', `/me/library/contains?uris=${encodeURIComponent(uris.join(','))}`).catch(() => null) : null;
    return list.map((t) => { const i = uris.indexOf(t.uri); return { ...t, liked: i >= 0 && Array.isArray(has) ? !!has[i] : null }; });
  }
  // Like d'un titre précis de la file
  async love(uri, on) {
    if (!TRACK.test(uri)) throw new Error('Ce titre ne peut pas être liké'); await this.ask(on ? 'PUT' : 'DELETE', `/me/library?uris=${encodeURIComponent(uri)}`);
    this.pages.delete(LIKES); if (this.now.uri === uri) { this.now.liked = on; this.onChange(); }
  }
  // Va à un titre de la file. Proche : on passe les titres un par un, la file reste intacte.
  // Loin : on reprend la même playlist à ce titre, plus rapide ; sinon on passe quand même.
  async jump(uri) {
    if (!TRACK.test(uri)) throw new Error('Titre inconnu'); if (this.jumping) throw new Error('Un titre est déjà en train de se lancer'); this.jumping = true;
    try {
      const i = (await this.upcoming()).findIndex((t) => t.uri === uri); if (i < 0) throw new Error("Ce titre n'est plus dans la file");
      if (i > 5) try { const p = await this.ask('GET', '/me/player'); if (/^spotify:(playlist|album):\w+$/.test(p?.context?.uri ?? '')) { await this.ask('PUT', '/me/player/play', { context_uri: p.context.uri, offset: { uri } }); return; } } catch { /* ce titre ne vient pas de là */ }
      for (let k = 0; k <= i; k++) { if (k) await new Promise((r) => setTimeout(r, 150)); await this.ask('POST', '/me/player/next'); }
    } finally { this.jumping = false; }
  }
  // Lance une playlist. Sans appareil actif, on prend le PC ; sinon l'appelant ouvre Spotify dessus.
  // Titres d'une playlist, par paquets
  async tracks(uri, offset = 0) {
    if (uri === LIKES || ARTIST.test(uri) || ALBUM.test(uri)) return this.page(uri, offset);
    if (!/^spotify:playlist:\w+$/.test(uri)) throw new Error('Playlist inconnue'); let j;
    try { j = await this.ask('GET', `/playlists/${uri.split(':')[2]}/items?limit=40&offset=${offset}`); } catch (e) { if (e.status === 403 || e.status === 404) throw new Error('Spotify ne montre pas les titres de cette playlist aux autres applis. Tu peux quand même la lancer.'); throw e; }
    const list = (j?.items ?? []).map((x) => x?.item ?? x?.track).filter((t) => TRACK.test(t?.uri)).map(track), uris = [...new Set(list.map((t) => t.uri))];
    const has = uris.length ? await this.ask('GET', `/me/library/contains?uris=${encodeURIComponent(uris.join(','))}`).catch(() => null) : null;
    return { list: list.map((t) => ({ ...t, liked: Array.isArray(has) ? !!has[uris.indexOf(t.uri)] : null })), total: j?.total ?? list.length, next: j?.next ? offset + 40 : null };
  }
  // Titres likés et artistes : les pages déjà lues sont gardées, pour lancer la suite à partir d'un titre
  async page(uri, offset) {
    let c = this.pages.get(uri); if (!c || Date.now() - c.at > 600000) this.pages.set(uri, c = { at: Date.now(), map: new Map() }); if (this.pages.size > 12) this.pages.delete(this.pages.keys().next().value);
    if (!c.map.has(offset)) { const job = uri === LIKES ? this.likedPage(offset) : ALBUM.test(uri) ? this.albumPage(uri.split(':')[2]) : this.artistPage(uri.split(':')[2], offset, c); c.map.set(offset, job); job.catch(() => c.map.delete(offset)); } return c.map.get(offset);
  }
  async loaded(uri) { const c = this.pages.get(uri); if (!c) return []; return (await Promise.all([...c.map.keys()].sort((a, b) => a - b).map((k) => c.map.get(k)?.catch?.(() => null)))).flatMap((p) => p?.list ?? []); }
  async likedPage(offset) {
    const j = await this.ask('GET', `/me/tracks?limit=50&offset=${offset}`); return { list: (j?.items ?? []).map((x) => x?.track ?? x?.item).filter((t) => TRACK.test(t?.uri)).map((t) => ({ ...track(t), liked: true })), total: j?.total ?? 0, next: j?.next ? offset + 50 : null };
  }
  async albumPage(id) {
    const a = await this.ask('GET', `/albums/${id}`), l = (a?.tracks?.items ?? []).filter((t) => TRACK.test(t?.uri)).map((t) => track({ ...t, album: { name: a.name, images: a.images } })); return { list: await this.liked(l), total: l.length, next: null };
  }
  // Recherche : titres, artistes et albums en une seule demande (10 de chaque au plus, limite de Spotify)
  async search(q) {
    q = String(q ?? '').trim().slice(0, 120); if (q.length < 2) return { list: [], artists: [], albums: [] }; const k = q.toLowerCase(), hit = this.found.get(k); if (hit && Date.now() - hit.at < 300000) return hit.value;
    const j = await this.ask('GET', `/search?type=track,artist,album&limit=10&q=${encodeURIComponent(q)}`), ok = (x, re) => (x?.items ?? []).filter((y) => re.test(y?.uri));
    const value = { list: await this.liked(ok(j?.tracks, TRACK).map(track)), artists: ok(j?.artists, ARTIST).slice(0, 4).map((x) => { this.names.set(x.uri, x.name); return { uri: x.uri, title: x.name ?? '', img: small(x.images) }; }), albums: ok(j?.albums, ALBUM).slice(0, 6).map((x) => ({ uri: x.uri, title: x.name ?? '', by: (x.artists ?? []).map((a) => a.name).join(', '), img: small(x.images) })) };
    this.found.set(k, { at: Date.now(), value }); if (this.found.size > 30) this.found.delete(this.found.keys().next().value); return value;
  }
  async next(uri) {
    if (!TRACK.test(uri)) throw new Error('Titre inconnu'); try { await this.ask('POST', `/me/player/queue?uri=${encodeURIComponent(uri)}`); } catch (e) { if (e.status === 404) throw new Error("Lance d'abord une musique dans Spotify"); throw e; }
  }
  // Playlists où l'on peut ajouter un titre : les siennes, et celles partagées à plusieurs
  async mine() {
    if (!this.adds) throw oops('Spotify demande ton accord pour ajouter à tes playlists.', 'scope'); if (!this.keys.user) { await this.whoami(); this.lists = null; }
    const flat = (l) => l.flatMap((p) => (p.items ? flat(p.items) : [p])); return flat(await this.playlists()).filter((p) => p.mine);
  }
  async addTo(list, uri) {
    uri ||= this.now.uri; if (!TRACK.test(uri)) throw new Error(this.now.key ? 'Ce titre ne peut pas être ajouté' : 'Spotify ne joue rien'); const p = (await this.mine()).find((x) => x.uri === list); if (!p) throw new Error('Playlist inconnue');
    await this.ask('POST', `/playlists/${list.split(':')[2]}/items`, { uris: [uri] }); this.lists = null; return `Ajouté à ${p.title}`;
  }
  // Nouvelle playlist, privée, avec le titre dedans
  async create(name, uri) {
    uri ||= this.now.uri; if (!TRACK.test(uri)) throw new Error(this.now.key ? 'Ce titre ne peut pas être ajouté' : 'Spotify ne joue rien'); if (!this.adds) throw new Error('Spotify demande ton accord pour ajouter à tes playlists.');
    name = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 100); if (!name) throw new Error('Donne un nom à ta playlist');
    const p = await this.ask('POST', '/me/playlists', { name, public: false }); this.lists = null; if (!/^spotify:playlist:\w+$/.test(p?.uri ?? '')) throw new Error("Spotify n'a pas créé la playlist");
    await this.ask('POST', `/playlists/${p.uri.split(':')[2]}/items`, { uris: [uri] }); return `Ajouté à ${name}`;
  }
  async saved() { const j = await this.ask('GET', '/me/tracks?limit=1').catch(() => null); return { uri: LIKES, title: 'Titres likés', img: '', n: j?.total ?? null }; }
  async liked(list) {
    const uris = [...new Set(list.map((t) => t.uri))], has = new Map(); await Promise.all(Array.from({ length: Math.ceil(uris.length / 40) }, async (_, i) => { const part = uris.slice(i * 40, i * 40 + 40), r = await this.ask('GET', `/me/library/contains?uris=${encodeURIComponent(part.join(','))}`).catch(() => null); if (Array.isArray(r)) part.forEach((u, k) => has.set(u, !!r[k])); }));
    return list.map((t) => ({ ...t, liked: has.get(t.uri) ?? null }));
  }
  // Artistes suivis. Spotify demande un accord en plus pour les voir.
  async artists() {
    if (!this.follows && !this.keys?.scope) throw oops('Spotify demande ton accord pour montrer tes abonnements.', 'scope'); if (this.artists_ && Date.now() - this.artists_.at < 300000) return this.artists_.value;
    const out = []; let after = ''; for (let k = 0; k < 10; k++) { let r; try { r = await this.ask('GET', `/me/following?type=artist&limit=50${after && `&after=${after}`}`); } catch (e) { if (e.status !== 403) throw e; this.canFollow = false; throw oops("Spotify n'a pas donné l'accès à tes abonnements. Redemande-le, puis accepte sur le PC.", 'scope'); } this.canFollow = true; const a = r?.artists; out.push(...(a?.items ?? []).filter((x) => ARTIST.test(x?.uri))); after = a?.cursors?.after; if (!a?.next || !after) break; }
    const value = out.map((x) => ({ uri: x.uri, title: x.name ?? '', img: small(x.images) })).sort((a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base' })); this.artists_ = { at: Date.now(), value }; return value;
  }
  // Titres d'un artiste : les plus écoutés d'abord, puis ses albums et singles, dix sorties à la fois, sans doublon
  async artistPage(id, offset, cache) {
    const mine = (t) => (t.artists ?? []).some((a) => a.id === id), name = this.artists_?.value.find((a) => a.uri === `spotify:artist:${id}`)?.title ?? this.names.get(`spotify:artist:${id}`), before = (await Promise.all([...cache.map].filter(([k]) => k < offset).map(([, p]) => Promise.resolve(p).catch(() => null)))).flatMap((p) => p?.list ?? []), seen = new Set(before.map((t) => plain(t.title)));
    const only = (l) => l.filter((t) => { const k = plain(t.title); if (!TRACK.test(t.uri) || seen.has(k)) return false; seen.add(k); return true; });
    const best = offset || !name ? [] : this.ask('GET', `/search?type=track&limit=10&q=${encodeURIComponent(`artist:"${name.replace(/"/g, '')}"`)}`).then((j) => (j?.tracks?.items ?? []).filter(mine).map(track)).catch(() => []);
    const j = await this.ask('GET', `/artists/${id}/albums?include_groups=album,single&limit=10&offset=${offset}`), ids = (j?.items ?? []).map((a) => a?.id).filter((x) => /^\w+$/.test(x));
    let albums = ids.length && !this.oneByOne ? await this.ask('GET', `/albums?ids=${ids.join(',')}`).then((r) => r?.albums, (e) => { if (![400, 403, 404, 410].includes(e.status)) throw e; this.oneByOne = true; return null; }) : null;
    albums ??= await Promise.all(j?.items?.filter((a) => ids.includes(a?.id)).map(async (a) => ({ ...a, tracks: await this.ask('GET', `/albums/${a.id}/tracks?limit=50`).catch(() => null) })) ?? []);
    const top = only(await best), rest = only(albums.filter(Boolean).flatMap((a) => (a.tracks?.items ?? []).filter(mine).map((t) => track({ ...t, album: { name: a.name, images: a.images } }))));
    if (top.length) { top[0].head = 'Populaires'; if (rest.length) rest[0].head = 'Albums et singles'; } return { list: await this.liked([...top, ...rest]), total: null, next: j?.next ? offset + 10 : null };
  }
  // « shuffle » : vrai = aléatoire, faux = dans l'ordre, absent = on ne touche pas au réglage. « at » : titre de départ.
  async play(uri, { shuffle, at } = {}) {
    const likes = uri === LIKES, artist = ARTIST.test(uri), one = TRACK.test(uri); if (!likes && !artist && !one && !ALBUM.test(uri) && !/^spotify:playlist:\w+$/.test(uri)) throw new Error('Playlist inconnue'); if (at && !TRACK.test(at)) at = '';
    if (likes && !this.keys?.user) await this.whoami().catch(() => {});
    // Depuis un titre : Spotify n'accepte pas de départ choisi chez un artiste, on lui donne donc la suite de la liste
    const from = async () => { let l = (await this.loaded(uri)).map((t) => t.uri); if (!l.length && likes) l = (await this.page(uri, 0)).list.map((t) => t.uri); if (at) { const i = l.indexOf(at); l = i < 0 ? [at] : l.slice(i); } return { uris: [...new Set(l)].slice(0, 100) }; };
    const what = one ? { uris: [uri] } : artist && at ? await from() : { context_uri: likes ? `spotify:user:${this.keys.user}:collection` : uri, ...(at && { offset: { uri: at } }) }, start = (q) => this.ask('PUT', `/me/player/play${q}`, what).catch(async (e) => { if (!likes || e.status === 404 || e.status === 429) throw e; const l = await from(); if (!l.uris.length) throw e; return this.ask('PUT', `/me/player/play${q}`, l); }), mix = (dev) => (shuffle === undefined ? null : this.ask('PUT', `/me/player/shuffle?state=${!!shuffle}${dev}`).catch((e) => { if (e.status !== 404) throw e; }));
    try { await mix(''); await start(''); return true; } catch (e) { if (e.status !== 404) throw e; }
    const d = (await this.ask('GET', '/me/player/devices'))?.devices ?? [], pc = d.find((x) => x.type === 'Computer' && !x.is_restricted) ?? d.find((x) => !x.is_restricted); if (!pc) return false;
    const dev = `device_id=${encodeURIComponent(pc.id)}`; await mix(`&${dev}`); await start(`?${dev}`); return true;
  }
}
