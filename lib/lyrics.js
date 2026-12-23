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
const people = (artist) => artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).filter(Boolean);
function fits(r, { title, artist }) { const ra = plainName(r.artistName); return plainName(bareTitle(String(r.trackName ?? ''))) === plainName(title) && people(artist).some((w) => ra.includes(w) || (ra && w.includes(ra))); }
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

// Décalage médian entre deux versions des paroles, sur les lignes qui ont le même texte. « spread » : est-il constant ?
export function offset(a, b) {
  const at = new Map(), twice = new Set(); for (const l of b) { const k = plainName(l.text); if (k.length < 4) continue; if (at.has(k)) twice.add(k); at.set(k, l.t); }
  const seen = new Set(), d = []; for (const l of a) { const k = plainName(l.text); if (seen.has(k) || twice.has(k) || !at.has(k)) continue; seen.add(k); d.push(l.t - at.get(k)); }
  if (d.length < 3) return null; d.sort((x, y) => x - y); const mid = d[d.length >> 1]; return { by: mid, spread: d.map((x) => Math.abs(x - mid)).sort((x, y) => x - y)[Math.floor(d.length * .7)] };
}
// Plusieurs personnes ont calé ce titre : on garde la version sur laquelle le plus de monde est d'accord
export function agree(list) {
  const votes = list.map((x) => list.filter((y) => y !== x && Math.abs(offset(x.lines, y.lines)?.by ?? 9) < .35).length), top = Math.max(0, ...votes);
  return list.length ? { best: list.map((x, i) => ({ x, i })).filter(({ i }) => votes[i] === top).sort((a, b) => a.x.gap - b.x.gap)[0].x, votes: top } : null;
}
const moved = (lines, by) => lines.map((l) => ({ ...l, t: Math.max(0, +(l.t + by).toFixed(2)), ...(l.words && { words: l.words.map((w) => ({ ...w, t: Math.max(0, +(w.t + by).toFixed(2)) })) }) }));

export class Lyrics {
  constructor({ api = 'https://lrclib.net/api', more = 'https://api.lrcmux.dev', fetcher = fetch, file = '' } = {}) {
    Object.assign(this, { api, more, fetcher, cache: new Map(), pause: 0 }); if (file) this.keep(file);
  }
  // Paroles collées sur le PC : gardées dans data/, jamais envoyées
  keep(file) { this.file = file; try { this.own = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.own = {}; } }
  // Calage fait à l'oreille, gardé pour chaque titre. « ref » : première ligne d'alors, si la source change un jour
  get shifts() { if (!this.shifts_) try { this.shifts_ = JSON.parse(fs.readFileSync(this.file.replace(/[^/\\]+$/, 'calages.json'), 'utf8')); } catch { this.shifts_ = {}; } return this.shifts_; }
  shiftOf(song, lines) { const x = this.file && this.shifts[this.id(song)]; if (!x) return 0; const d = (lines?.[0]?.t ?? x.ref) - x.ref; return Math.abs(d) > 5 ? 0 : Math.max(-20, Math.min(20, +(x.by + d).toFixed(2))); }
  setShift(song, by, ref) {
    const id = this.id(song), n = Number(by); if (!Number.isFinite(n) || !this.file) return; delete this.shifts[id]; if (Math.abs(n) >= .05) this.shifts[id] = { by: +Math.max(-20, Math.min(20, n)).toFixed(2), ref: Number(ref) || 0 };
    const keys = Object.keys(this.shifts); if (keys.length > 500) delete this.shifts[keys[0]]; const f = this.file.replace(/[^/\\]+$/, 'calages.json'); fs.writeFileSync(`${f}.tmp`, JSON.stringify(this.shifts)); fs.renameSync(`${f}.tmp`, f);
  }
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
  // Les deux services en même temps : le premier a plusieurs versions du même titre, le second donne le temps de chaque mot
  async look(song) {
    const [a, b] = await Promise.allSettled([this.first(song), this.exact(song)]), own = a.value ?? null, word = b.value ?? null;
    if (word?.synced) {
      if (!own?.synced) return word; const d = offset(own.lines, word.lines);
      // Même enregistrement, mais décalé d'un bloc : si plusieurs versions sont d'accord entre elles, elles ont raison
      if (d && Math.abs(d.by) > .35 && own.votes > 0) { if (d.spread < .5) return { ...word, lines: moved(word.lines, d.by), votes: own.votes }; return own; }
      return word.level === 'word' || !own.votes ? { ...word, votes: own.votes } : own;
    }
    if (own?.synced || own?.instrumental) return own;
    if (a.status === 'rejected' && !word) throw a.reason; return own ?? word;
  }
  // Limite de 45 demandes par heure, donc une seule par titre
  async exact({ title, artist, album, dur, isrc }) {
    if (!this.more || Date.now() < this.pause) return null;
    const j = await this.ask('get', { title: shortTitle(title), artist: artist.split(/,\s*|\s+&\s+|;/)[0], album, isrc, duration: dur > 0 ? Math.round(dur) : 0, level: 'word', format: 'json' }, this.more); if (!j) return null;
    const names = `${plainName(j.track?.artist)}`, t = plainName(bareTitle(String(j.track?.title ?? ''))); if (!isrc && (t !== plainName(bareTitle(title)) || !artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).some((w) => w && (names.includes(w) || (names && w.includes(names)))))) return null;
    if (j.meta?.instrumental) return { ...EMPTY, instrumental: true };
    const sec = (v) => Math.round(v / 10) / 100, clean = (x) => String(x ?? '').replace(/\s+/g, ' ').trim(), all = (Array.isArray(j.lines) ? j.lines : []).slice(0, 2000), far = dur > 0 && j.track?.duration > 0 && Math.abs(j.track.duration - dur) > 3;
    if (far || j.meta?.level === 'none') { const lines = all.map((l) => ({ text: clean(l.text).slice(0, 300) })); return lines.some((l) => l.text) ? { lines, synced: false, instrumental: false } : null; }
    const lines = []; let end = 0;
    for (const l of all) {
      if (!Number.isFinite(l.start) || !clean(l.text)) continue; const at = sec(l.start), words = (l.words ?? []).filter((w) => clean(w.text) && Number.isFinite(w.start)).map((w) => ({ t: sec(w.start), ...(w.end > w.start && { b: sec(w.end) }), text: clean(w.text).slice(0, 60) }));
      if (end && at - end > 5) lines.push({ t: end, text: '' }); lines.push({ t: at, text: clean(l.text).slice(0, 300), ...(words.length > 1 && { words }) }); end = l.end > l.start ? sec(l.end) : words.at(-1)?.b ?? 0;
    }
    return lines.length ? { lines, synced: true, instrumental: false, level: lines.filter((l) => l.words).length > lines.length * .4 ? 'word' : 'line', from: j.meta?.source?.id ?? '' } : null;
  }
  // Toutes les versions trouvées, pas seulement la première : on compare leurs temps
  async first({ title, artist, album, dur }) {
    const duration = dur > 0 ? Math.round(dur) : 0, first = artist.split(/,\s*|\s+&\s+|;/)[0], short = shortTitle(title), bare = bareTitle(title), song = { title: bare, artist, duration }, seen = new Map(), add = (l) => { for (const x of l) if (x) seen.set(x.id ?? `n${seen.size}`, x); };
    const vote = () => { const l = [...seen.values()].filter((x) => x.syncedLyrics && fits(x, song) && (!duration || Math.abs(x.duration - duration) <= 2.5)).map((x) => ({ ...shape(x), gap: duration ? Math.abs(x.duration - duration) : 0 })).filter((x) => x.synced); const a = agree(l); return a && { lines: a.best.lines, synced: true, instrumental: false, votes: a.votes }; };
    const get = await this.ask('get', { track_name: title, artist_name: artist, album_name: album, duration }); add([get]); if (get?.instrumental) return shape(get);
    // Recherches de plus en plus larges, jusqu'à avoir de quoi comparer
    for (const q of [{ track_name: short, artist_name: first }, { q: `${bare} ${first}` }, { track_name: bare }]) {
      let list; try { list = await this.ask('search', q); } catch (e) { if (!seen.size) throw e; break; } add(Array.isArray(list) ? list : []); const v = vote(); if (v) return v;
    }
    if (get) { const x = shape(get); if (x) return x; } return pick([...seen.values()], song);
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
