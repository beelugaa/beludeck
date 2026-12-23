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
// Remix, live, accéléré… : ces versions n'ont pas les temps de l'original, même quand la durée est proche
const KINDS = [['remix', /remix|\bmix\b|bootleg|mashup|\bvip\b|\bflip\b|hardstyle|phonk/], ['live', /\blive\b|en concert/], ['vite', /sped|speed|nightcore|accelere/], ['lent', /slowed|reverb|ralenti/], ['doux', /acousti|unplugged|piano|orchestr/], ['muet', /instrumental|karaoke/], ['demo', /\bdemo\b/]];
const extra = (t) => (String(t ?? '').match(/[([][^)\]]*[)\]]|\s[-–—]\s.*$/g) ?? []).join(' ').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
export function sameVersion(a, b) {
  const x = extra(a), y = extra(b), k = (t) => KINDS.filter(([, re]) => re.test(t)).map(([n]) => n).join(); if (k(x) !== k(y)) return false; if (!k(x).includes('remix')) return true;
  const who = (t) => t.match(/[\p{L}\p{N}]+/gu)?.filter((w) => w.length > 2 && !/^(remix|mix|edit|radio|extended|original|version|the|and|feat|bootleg|hardstyle|phonk|vip|flip|mashup)$/.test(w)) ?? [], p = who(x), q = who(y); return (!p.length && !q.length) || p.some((w) => q.includes(w));
}
const people = (artist) => artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).filter(Boolean);
function fits(r, { title, full, artist }) { if (!sameVersion(full, r.trackName)) return false; const ra = plainName(r.artistName); return plainName(bareTitle(String(r.trackName ?? ''))) === plainName(title) && people(artist).some((w) => ra.includes(w) || (ra && w.includes(ra))); }
function pick(list, { title, full = title, artist, duration }) {
  const t = plainName(title), who = artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).filter(Boolean);
  const ok = list.map((r) => {
    const rt = plainName(bareTitle(String(r.trackName ?? ''))), ra = plainName(r.artistName), gap = duration ? Math.abs(r.duration - duration) : 0;
    return rt === t && who.some((w) => ra.includes(w) || (ra && w.includes(ra))) ? { r, gap } : null;
  }).filter(Boolean).sort((a, b) => a.gap - b.gap);
  const near = ok.filter((x) => x.gap <= 4 && sameVersion(full, x.r.trackName)), synced = near.find((x) => x.r.syncedLyrics); if (synced) return shape(synced.r);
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
// Version radio, version album : les lignes ne tombent pas au même moment, mais chaque ligne est chantée pareil.
// On garde donc nos temps de lignes, et on y repose le rythme des mots de l'autre version.
export function graft(own, other) {
  const by = new Map(); for (const l of other) if (l.words) { const k = plainName(l.text); by.set(k, [...(by.get(k) ?? []), l]); }
  const used = new Map(); let n = 0, sung = 0;
  const lines = own.map((l, i) => {
    if (!l.text) return l; sung++; if (l.words) { n++; return l; } const k = plainName(l.text), same = k && by.get(k); if (!same) return l; const u = used.get(k) ?? 0; used.set(k, u + 1);
    const x = same[Math.min(u, same.length - 1)], next = own[i + 1]?.t ?? Infinity, words = x.words.map((w) => ({ ...w, t: +(l.t + w.t - x.t).toFixed(2), ...(w.b && { b: +(l.t + w.b - x.t).toFixed(2) }) }));
    if (words.at(-1).t > next + .3 || words[0].t < l.t - .5) return l; n++; return { ...l, words };
  });
  return n > sung * .4 ? { lines, level: 'word' } : null;
}
const moved = (lines, by) => lines.map((l) => ({ ...l, t: Math.max(0, +(l.t + by).toFixed(2)), ...(l.words && { words: l.words.map((w) => ({ ...w, t: Math.max(0, +(w.t + by).toFixed(2)) })) }) }));

export class Lyrics {
  constructor({ api = 'https://lrclib.net/api', more = 'https://api.lrcmux.dev', fetcher = fetch, file = '' } = {}) {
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
    if (!r.ok) throw Object.assign(new Error(`réponse ${r.status}`), { status: r.status });
    return r.json();
  }
  // Les deux services en même temps : le premier a plusieurs versions du même titre, le second donne le temps de chaque mot
  async look(song) {
    const [a, b] = await Promise.allSettled([this.first(song), this.exact(song)]), own = a.value ?? null, word = b.value ?? null;
    this.why = b.reason ? `mot par mot : ${b.reason.message}` : word ? '' : Date.now() < this.pause ? 'mot par mot : limite atteinte' : 'mot par mot : introuvable'; if (word) this.why = `mot par mot : ${word.synced ? word.level : 'sans temps'} ${word.from ?? ''}`; this.why += a.reason ? ` | lrclib : ${a.reason.message}` : ` | lrclib : ${this.seen ?? ''}`;
    const value = this.join(own, word); if (a.status === 'rejected' && !word) throw a.reason;
    // Le service du mot par mot était occupé ou en panne : on affiche déjà ce qu'on a, et on lui redemandera
    return value && b.reason && value.level !== 'word' ? { ...value, later: own } : value;
  }
  // Nouvel essai, seulement pour le temps des mots
  async retry(song) {
    const hit = this.cache.get(this.keyOf(song)); if (!hit?.value || !('later' in hit.value)) return null; const word = await this.exact(song), { later: own } = hit.value, value = this.join(own, word) ?? hit.value;
    this.why = `mot par mot, nouvel essai : ${word?.level ?? 'introuvable'} ${word?.from ?? ''}`; if (value === hit.value) delete value.later; hit.value = value; return value;
  }
  keyOf(song) { return `${song.title}|${song.artist}|${Math.round(song.dur)}`; }
  join(own, word) {
    if (word?.synced) {
      if (!own?.synced) return word; const d = offset(own.lines, word.lines);
      // Même enregistrement, mais décalé d'un bloc : si plusieurs versions sont d'accord entre elles, elles ont raison
      if (d && Math.abs(d.by) > .35 && own.votes > 0) { if (d.spread < .5) return { ...word, lines: moved(word.lines, d.by), votes: own.votes }; const g = graft(own.lines, word.lines); return g ? { ...own, ...g, from: word.from } : own; }
      return word.level === 'word' || !own.votes ? { ...word, votes: own.votes } : own;
    }
    if (own?.synced && word?.beat) { const g = graft(own.lines, word.beat); if (g) return { ...own, ...g, from: word.from }; }
    if (own?.synced || own?.instrumental) return own;
    if (word) delete word.beat;
    return own ?? word;
  }
  // Limite de 45 demandes par heure, donc une seule par titre
  async exact({ title, artist, album, dur, isrc }) {
    if (!this.more || Date.now() < this.pause) return null;
    const j = await this.ask('get', { title: shortTitle(title), artist: artist.split(/,\s*|\s+&\s+|;/)[0], album, isrc, duration: dur > 0 ? Math.round(dur) : 0, level: 'word', format: 'json' }, this.more); if (!j) return null;
    const names = `${plainName(j.track?.artist)}`, t = plainName(bareTitle(String(j.track?.title ?? ''))); if (!isrc && (t !== plainName(bareTitle(title)) || !artist.split(/,\s*|\s+&\s+|;|\s+(?:feat|ft)\.?\s+/i).map(plainName).some((w) => w && (names.includes(w) || (names && w.includes(names)))))) return null;
    if (j.meta?.instrumental) return { ...EMPTY, instrumental: true };
    const sec = (v) => Math.round(v / 10) / 100, clean = (x) => String(x ?? '').replace(/\s+/g, ' ').trim(), all = (Array.isArray(j.lines) ? j.lines : []).slice(0, 2000), same = sameVersion(title, j.track?.title), far = !same || (dur > 0 && j.track?.duration > 0 && Math.abs(j.track.duration - dur) > 3);
    const lines = []; let end = 0;
    for (const l of all) {
      if (!Number.isFinite(l.start) || !clean(l.text)) continue; const at = sec(l.start), words = (l.words ?? []).filter((w) => clean(w.text) && Number.isFinite(w.start)).map((w) => ({ t: sec(w.start), ...(w.end > w.start && { b: sec(w.end) }), text: clean(w.text).slice(0, 60) }));
      if (end && at - end > 5) lines.push({ t: end, text: '' }); lines.push({ t: at, text: clean(l.text).slice(0, 300), ...(words.length > 1 && { words }) }); end = l.end > l.start ? sec(l.end) : words.at(-1)?.b ?? 0;
    }
    const from = j.meta?.source?.id ?? ''; if (far || j.meta?.level === 'none') { const text = all.map((l) => ({ text: clean(l.text).slice(0, 300) })); return text.some((l) => l.text) ? { lines: text, synced: false, instrumental: false, from, ...(same && lines.some((l) => l.words) && { beat: lines }) } : null; }
    return lines.length ? { lines, synced: true, instrumental: false, level: lines.filter((l) => l.words).length > lines.length * .4 ? 'word' : 'line', from } : null;
  }
  // Version accélérée ou ralentie sans paroles à elle : ce sont celles de l'original, jouées plus vite ou plus lentement
  stretch(list, { title, full, artist, duration }) {
    const k = extra(full), fast = KINDS[2][1].test(k), slow = KINDS[3][1].test(k); if (!duration || fast === slow || KINDS[0][1].test(k) || KINDS[1][1].test(k)) return null;
    const ok = list.filter((x) => x.syncedLyrics && fits(x, { title, full: title, artist })).map((x) => ({ x, by: duration / x.duration })).filter(({ by }) => (fast ? by > .6 && by < .97 : by > 1.03 && by < 1.6)); if (!ok.length) return null;
    // La durée la plus courante est celle de l'original
    const near = (a) => ok.filter((b) => Math.abs(a.x.duration - b.x.duration) <= 2).length, main = ok.reduce((a, b) => (near(b) > near(a) ? b : a)), group = ok.filter((b) => Math.abs(main.x.duration - b.x.duration) <= 2), a = agree(group.map(({ x }) => ({ ...shape(x), gap: Math.abs(x.duration - main.x.duration), dur: x.duration })).filter((x) => x.synced)); if (!a) return null;
    const by = duration / a.best.dur; this.seen = `original x${(1 / by).toFixed(2)}`; return { lines: a.best.lines.map((l) => ({ ...l, t: +(l.t * by).toFixed(2), ...(l.words && { words: l.words.map((w) => ({ ...w, t: +(w.t * by).toFixed(2) })) }) })), synced: true, instrumental: false, votes: a.votes };
  }
  // Toutes les versions trouvées, pas seulement la première : on compare leurs temps
  async first({ title, artist, album, dur }) {
    const duration = dur > 0 ? Math.round(dur) : 0, first = artist.split(/,\s*|\s+&\s+|;/)[0], short = shortTitle(title), bare = bareTitle(title), song = { title: bare, full: title, artist, duration }, seen = new Map(), add = (l) => { for (const x of l) if (x) seen.set(x.id ?? `n${seen.size}`, x); };
    const vote = (tol = 2.5) => { const l = [...seen.values()].filter((x) => x.syncedLyrics && fits(x, song) && (!duration || Math.abs(x.duration - duration) <= tol)).map((x) => ({ ...shape(x), gap: duration ? Math.abs(x.duration - duration) : 0 })).filter((x) => x.synced); const a = agree(l); return a && { lines: a.best.lines, synced: true, instrumental: false, votes: a.votes }; };
    const get = await this.ask('get', { track_name: title, artist_name: artist, album_name: album, duration }); add([get]); if (get?.instrumental && sameVersion(title, get.trackName)) return shape(get);
    // Recherches de plus en plus larges, jusqu'à avoir de quoi comparer
    for (const q of [{ track_name: short, artist_name: first }, { q: `${bare} ${first}` }, { track_name: bare }]) {
      let list; try { list = await this.ask('search', q); } catch (e) { if (!seen.size) throw e; break; } add(Array.isArray(list) ? list : []); const v = vote(); if (v?.votes) { this.seen = `${seen.size} trouvées`; return v; }
    }
    const v = vote(); this.seen = `${seen.size} trouvées, ${[...seen.values()].filter((x) => x.syncedLyrics && fits(x, song)).map((x) => Math.round(x.duration - duration)).slice(0, 12).join(' ')}`; if (v) return v;
    const paced = this.stretch([...seen.values()], song); if (paced) return paced;
    // Aucune version de la même durée : à moins de 10 s près c'est presque toujours le même enregistrement, avec une fin plus courte
    const close = vote(10); if (close) { this.seen += ' | durée approchée'; return close; }
    if (get && sameVersion(title, get.trackName)) { const x = shape(get); if (x) return x; } return pick([...seen.values()], song);
  }
  async find(song, again = false) {
    const own = this.mine(song); if (own) return own;
    const key = this.keyOf(song), hit = this.cache.get(key);
    if (hit && !(again && !hit.value) && (hit.value || Date.now() - hit.at < 600000)) return hit.value;
    let value; try { value = await this.look(song); } catch { throw new Error('Le service de paroles ne répond pas'); }
    this.cache.set(key, { value, at: Date.now() }); if (this.cache.size > 60) this.cache.delete(this.cache.keys().next().value);
    return value;
  }
}
