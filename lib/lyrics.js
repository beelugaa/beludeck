// Paroles synchronisées : LRCLIB (https://lrclib.net), puis LRCMux (https://lrcmux.dev), qui cherche dans
// plusieurs services, puis les paroles collées à la main par l'utilisateur, qui passent avant tout. Seuls le titre, l'artiste, l'album et la durée
// sont envoyés, et seulement quand on ouvre les paroles. Seules les paroles collées sont écrites sur le disque.
import fs from 'node:fs';

const AGENT = 'BeluDeck/2 (https://github.com/beelugaa/beludeck)';
const EMPTY = { lines: [], synced: false, instrumental: false };

export function parseLrc(text) {
  const lines = []; let shift = 0;
  for (const raw of String(text).split(/\r?\n/).slice(0, 2000)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(raw); if (off) { shift = Number(off[1]) / 1000; continue; }
    const tags = [...raw.matchAll(/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g)]; if (!tags.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, ''), clean = (x) => x.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    // Certains fichiers donnent le temps de chaque mot : <mm:ss.xx>mot
    const words = [...body.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)>([^<]*)/g)].map(([, m, s, w]) => ({ t: Number(m) * 60 + Number(s), text: w.trim().slice(0, 60) })).filter((w) => w.text);
    for (const [, m, s, f = '0'] of tags) lines.push({ t: Number(m) * 60 + Number(s) + Number(`0.${f}`), text: clean(body), ...(tags.length === 1 && words.length > 1 && { words }) });
  }
  // offset positif = paroles plus tôt
  const at = (t) => Math.max(0, Math.round((t - shift) * 100) / 100);
  return lines.map((l) => ({ ...l, t: at(l.t), ...(l.words && { words: l.words.map((w) => ({ ...w, t: at(w.t) })) }) })).sort((a, b) => a.t - b.t);
}
// « Titre - Remastered 2011 », « Titre (feat. X) » : le service connaît souvent le titre court
export const shortTitle = (t) => t.replace(/\s*[([](?:feat|ft|with|avec)\.?\s[^)\]]*[)\]]/gi, '').replace(/\s+-\s+(?:\d{4}\s+)?(?:remaster|radio edit|single version|album version|live|mono|stereo|bonus)[^-]*$/i, '').trim() || t;
// Sans parenthèses ni suffixe après un tiret
export const bareTitle = (t) => t.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+[-–—]\s+.*$/, '').trim() || t;
const plainName = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}+/gu, '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

function shape(r) {
  if (!r) return null;
  if (r.instrumental) return { ...EMPTY, instrumental: true };
  const synced = r.syncedLyrics ? parseLrc(r.syncedLyrics) : [];
  if (synced.length) return { lines: synced, synced: true, instrumental: false };
  const plain = String(r.plainLyrics ?? '').split(/\r?\n/).slice(0, 2000).map((text) => ({ text: text.trim().slice(0, 300) }));
  return plain.some((l) => l.text) ? { lines: plain, synced: false, instrumental: false } : null;
}

// La bonne chanson : même titre, un artiste en commun, durée proche
function pick(list, { title, artist, duration }) {
  const t = plainName(title), who = artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).filter(Boolean);
  const ok = list.map((r) => {
    const rt = plainName(bareTitle(String(r.trackName ?? ''))), ra = plainName(r.artistName), gap = duration ? Math.abs(r.duration - duration) : 0;
    return rt === t && who.some((w) => ra.includes(w) || (ra && w.includes(ra))) ? { r, gap } : null;
  }).filter(Boolean).sort((a, b) => a.gap - b.gap);
  const near = ok.filter((x) => x.gap <= 4), synced = near.find((x) => x.r.syncedLyrics); if (synced) return shape(synced.r);
  const plain = near.find((x) => x.r.plainLyrics || x.r.instrumental); if (plain) return shape(plain.r);
  // Autre version du morceau : le texte est bon, mais les temps ne le seraient pas
  const other = ok.find((x) => x.r.plainLyrics || x.r.syncedLyrics); if (!other) return null;
  const s = shape(other.r); return s && { ...s, synced: false, instrumental: false, lines: s.lines.map(({ text }) => ({ text })) };
}

export class Lyrics {
  constructor({ api = 'https://lrclib.net/api', more = 'https://api.lrcmux.dev/compat/lrclib/api', fetcher = fetch, file = '' } = {}) {
    Object.assign(this, { api, more, fetcher, cache: new Map(), pause: 0 }); if (file) this.keep(file);
  }
  // Paroles collées sur le PC : gardées dans data/, jamais envoyées
  keep(file) { this.file = file; try { this.own = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.own = {}; } }
  id({ title, artist }) { return `${plainName(title) || title}|${plainName(artist) || artist}`; }
  mine(song) {
    const text = this.own?.[this.id(song)]?.text; if (!text) return null; const timed = parseLrc(text);
    return timed.length ? { lines: timed, synced: true, instrumental: false } : shape({ plainLyrics: text });
  }
  set({ title, artist }, text) {
    const id = this.id({ title, artist }); if (text) this.own[id] = { title, artist, text }; else delete this.own[id];
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.own)); fs.renameSync(`${this.file}.tmp`, this.file); this.cache.clear();
  }
  async ask(path, query, api = this.api) {
    const q = new URLSearchParams(Object.entries(query).filter(([, v]) => v));
    const r = await this.fetcher(`${api}/${path}?${q}`, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(12000) });
    if (r.status === 404) return null;
    if (r.status === 429 && api === this.more) this.pause = Date.now() + Math.min(3600, Number(r.headers?.get('retry-after')) || 600) * 1000;
    if (!r.ok) throw new Error(`réponse ${r.status}`);
    return r.json();
  }
  // Deuxième service seulement si le premier n'a pas de paroles calées : sa limite est de 45 demandes par heure
  async look(song) {
    let best = null, down = null; try { best = await this.first(song); } catch (e) { down = e; }
    if (best?.synced || best?.instrumental) return best;
    if (this.more && Date.now() > this.pause) try {
      const { title, artist, dur } = song, duration = dur > 0 ? Math.round(dur) : 0, r = await this.ask('get', { track_name: shortTitle(title), artist_name: artist.split(/,\s*|\s+&\s+|;/)[0], duration }, this.more);
      const x = r && pick([r], { title: bareTitle(title), artist, duration }); if (x && (!best || x.synced)) return x;
    } catch { /* service en plus : son absence ne bloque rien */ }
    if (down) throw down; return best;
  }
  async first({ title, artist, album, dur }) {
    const duration = dur > 0 ? Math.round(dur) : 0, first = artist.split(/,\s*|\s+&\s+|;/)[0], short = shortTitle(title), bare = bareTitle(title);
    let best = null; const better = (r) => { if (r && (!best || (r.synced && !best.synced))) best = r; return best?.synced || best?.instrumental; };
    if (better(shape(await this.ask('get', { track_name: title, artist_name: artist, album_name: album, duration })))) return best;
    if (better(shape(await this.ask('get', { track_name: short, artist_name: first, duration })))) return best;
    // Recherches de plus en plus larges, puis on trie nous-mêmes
    const seen = new Map();
    for (const q of [{ track_name: short, artist_name: first }, { q: `${bare} ${first}` }, { track_name: bare }]) {
      const list = await this.ask('search', q); for (const r of Array.isArray(list) ? list : []) seen.set(r.id ?? seen.size, r);
      if (better(pick([...seen.values()], { title: bare, artist, duration }))) return best;
    }
    return best;
  }
  async find(song, again = false) {
    const own = this.mine(song); if (own) return own;
    const key = `${song.title}|${song.artist}|${Math.round(song.dur)}`, hit = this.cache.get(key);
    if (hit && !(again && !hit.value) && (hit.value || Date.now() - hit.at < 600000)) return hit.value;
    let value; try { value = await this.look(song); } catch { throw new Error('Le service de paroles ne répond pas'); }
    this.cache.set(key, { value, at: Date.now() }); if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    return value;
  }
}
