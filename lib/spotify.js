// Compte Spotify relié (en plus du lecteur de Windows) : liker, playlists, file d'attente.
// Connexion PKCE : seul l'ID client est demandé, jamais de secret.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFolders } from './folders.js';

const SCOPES = 'user-library-read user-library-modify playlist-read-private playlist-read-collaborative user-read-currently-playing user-read-playback-state user-modify-playback-state';
const b64 = (b) => Buffer.from(b).toString('base64url');
const oops = (m, status) => Object.assign(new Error(m), { status });
const small = (images) => (images ?? []).filter((i) => /^https:\/\/[\w.-]+\.(scdn\.co|spotifycdn\.com)\//.test(i?.url ?? '')).sort((a, b) => (a.width ?? 300) - (b.width ?? 300)).find((i, k, l) => (i.width ?? 300) >= 150 || k === l.length - 1)?.url ?? '';
const track = (t) => ({ uri: t.uri, title: t.name ?? '', artist: (t.artists ?? []).map((a) => a.name).join(', ') || (t.show?.name ?? ''), img: small(t.album?.images ?? t.images), album: t.album?.name ?? '', dur: Math.round((t.duration_ms ?? 0) / 1000) });
const TRACK = /^spotify:(track|episode):\w+$/, LOCAL = process.platform === 'win32' && process.env.LOCALAPPDATA;
// Là où l'appli Spotify garde ses dossiers : version du Microsoft Store, puis version normale
const PLACES = LOCAL ? [path.join(LOCAL, 'Packages', 'SpotifyAB.SpotifyMusic_zpdnekdrzrea0', 'LocalState', 'Spotify', 'Users'), path.join(LOCAL, 'Spotify', 'Users')] : [];

export class SpotifyLink {
  constructor({ file, onChange = () => {}, accounts = 'https://accounts.spotify.com', api = 'https://api.spotify.com/v1', fetcher = fetch, folders = () => readFolders(PLACES) }) {
    Object.assign(this, { file, onChange, accounts, api, fetcher, folders }); this.known = new Map(); this.wait = null; this.error = ''; this.now = { key: '', uri: '', liked: null };
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  get linked() { return !!this.keys?.refresh; }
  get status() { return { linked: this.linked, id: this.keys?.id ?? '', name: this.keys?.name ?? '', error: this.error, account: this.linked && this.keys.name ? { name: this.keys.name, tag: '', pic: this.keys.pic ?? '' } : null }; }
  // Nom et photo du compte, demandés une seule fois
  async whoami() { const me = await this.ask('GET', '/me'); if (!this.keys) return; this.keys.name = me?.display_name || me?.id || ''; this.keys.pic = small(me?.images); this.save(); }
  get state() { return { linked: this.linked, liked: this.now.liked, volume: this.vol?.now ?? null }; }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.keys, null, 2), { mode: 0o600 }); }
  unlink() { this.keys = null; this.vol = null; this.error = ''; this.now = { key: '', uri: '', liked: null }; fs.rmSync(this.file, { force: true }); this.onChange(); }

  begin(id, redirect) {
    if (!/^[0-9a-f]{32}$/i.test(id)) throw new Error("L'ID client Spotify fait 32 caractères, chiffres et lettres de a à f");
    const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(18)); this.wait = { id, verifier, state, redirect, until: Date.now() + 600000 };
    return `${this.accounts}/authorize?${new URLSearchParams({ client_id: id, response_type: 'code', redirect_uri: redirect, code_challenge_method: 'S256', code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), state, scope: SCOPES })}`;
  }
  async finish(q) {
    const w = this.wait; if (!w || Date.now() > w.until || q.get('state') !== w.state) throw new Error('Cette demande a expiré, recommence depuis Belu\'Deck'); this.wait = null;
    if (!q.get('code')) throw new Error("Tu n'as pas accepté la demande de Spotify");
    this.keys = { id: w.id }; try { await this.token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: w.redirect, code_verifier: w.verifier }); } catch (e) { this.keys = null; throw e; }
    this.error = ''; await this.whoami().catch((e) => { this.error = e.message; }); this.save(); this.onChange();
  }
  async token(extra) {
    const r = await this.fetcher(`${this.accounts}/api/token`, { method: 'POST', body: new URLSearchParams({ client_id: this.keys.id, ...extra }), signal: AbortSignal.timeout(15000) }), j = await r.json().catch(() => ({}));
    if (!r.ok) throw oops(j.error === 'invalid_grant' ? 'Spotify demande de relier ton compte à nouveau' : `Spotify a refusé la connexion (${j.error ?? r.status})`, r.status === 400 ? 'over' : r.status);
    Object.assign(this.keys, { access: j.access_token, expires: Date.now() + j.expires_in * 1000, ...(j.refresh_token && { refresh: j.refresh_token }) }); this.save();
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
    const want = !n.liked; await this.ask(want ? 'PUT' : 'DELETE', `/me/library?uris=${encodeURIComponent(n.uri)}`); if (this.now === n) { n.liked = want; this.onChange(); }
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
    this.lists = { at: Date.now(), value: await this.arrange(out.map((p) => ({ uri: p.uri, title: p.name ?? '', img: small(p.images), n: p.items?.total ?? p.tracks?.total ?? null, own: !!p.owner && p.owner.id !== 'spotify' }))) }; return this.lists.value;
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
    if (this.now.uri === uri) { this.now.liked = on; this.onChange(); }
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
    if (!/^spotify:playlist:\w+$/.test(uri)) throw new Error('Playlist inconnue'); let j;
    try { j = await this.ask('GET', `/playlists/${uri.split(':')[2]}/items?limit=40&offset=${offset}`); } catch (e) { if (e.status === 403 || e.status === 404) throw new Error('Spotify ne montre pas les titres de cette playlist aux autres applis. Tu peux quand même la lancer.'); throw e; }
    const list = (j?.items ?? []).map((x) => x?.item ?? x?.track).filter((t) => TRACK.test(t?.uri)).map(track), uris = [...new Set(list.map((t) => t.uri))];
    const has = uris.length ? await this.ask('GET', `/me/library/contains?uris=${encodeURIComponent(uris.join(','))}`).catch(() => null) : null;
    return { list: list.map((t) => ({ ...t, liked: Array.isArray(has) ? !!has[uris.indexOf(t.uri)] : null })), total: j?.total ?? list.length, next: j?.next ? offset + 40 : null };
  }
  // « shuffle » : vrai = aléatoire, faux = dans l'ordre, absent = on ne touche pas au réglage. « at » : titre de départ.
  async play(uri, { shuffle, at } = {}) {
    if (!/^spotify:playlist:\w+$/.test(uri)) throw new Error('Playlist inconnue');
    const what = { context_uri: uri, ...(at && TRACK.test(at) && { offset: { uri: at } }) }, mix = (dev) => (shuffle === undefined ? null : this.ask('PUT', `/me/player/shuffle?state=${!!shuffle}${dev}`).catch((e) => { if (e.status !== 404) throw e; }));
    try { await mix(''); await this.ask('PUT', '/me/player/play', what); return true; } catch (e) { if (e.status !== 404) throw e; }
    const d = (await this.ask('GET', '/me/player/devices'))?.devices ?? [], pc = d.find((x) => x.type === 'Computer' && !x.is_restricted) ?? d.find((x) => !x.is_restricted); if (!pc) return false;
    const dev = `device_id=${encodeURIComponent(pc.id)}`; await mix(`&${dev}`); await this.ask('PUT', `/me/player/play?${dev}`, what); return true;
  }
}
