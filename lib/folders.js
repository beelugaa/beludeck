// Dossiers de playlists. L'API de Spotify ne les donne pas : on lit la copie que l'appli Spotify garde sur le PC.
// Lecture seule. Le fichier est une base LevelDB ; on n'ouvre que les blocs qui peuvent contenir la liste.
import fs from 'node:fs/promises';
import path from 'node:path';

const MAGIC = Buffer.from('57fb808b247547db', 'hex');
const varint = (b, o) => { let v = 0, m = 1; for (;;) { if (o >= b.length) throw new Error('fin'); const x = b[o++]; v += (x & 127) * m; if (x < 128) return [v, o]; m *= 128; } };

export function snappy(b) {
  let [n, i] = varint(b, 0), o = 0; if (n > 64e6) throw new Error('trop grand'); const out = Buffer.alloc(n);
  while (i < b.length) {
    const t = b[i++], k = t & 3; let len, off;
    if (!k) { len = t >> 2; if (len > 59) { const w = len - 59; len = b.readUIntLE(i, w); i += w; } len++; if (i + len > b.length || o + len > n) throw new Error('abîmé'); b.copy(out, o, i, i + len); i += len; o += len; continue; }
    if (k === 1) { len = ((t >> 2) & 7) + 4; off = ((t >> 5) << 8) | b[i++]; } else { len = (t >> 2) + 1; const w = k === 2 ? 2 : 4; off = b.readUIntLE(i, w); i += w; }
    if (!off || off > o || o + len > n) throw new Error('abîmé'); for (let j = 0; j < len; j++, o++) out[o] = out[o - off];
  }
  return out;
}
function* entries(b) {
  const end = b.length - 4 - 4 * b.readUInt32LE(b.length - 4); let o = 0, key = Buffer.alloc(0);
  while (o < end) { let s, n, v; [s, o] = varint(b, o); [n, o] = varint(b, o); [v, o] = varint(b, o); key = Buffer.concat([key.subarray(0, s), b.subarray(o, o + n)]); o += n; yield [key, b.subarray(o, o + v)]; o += v; }
}
async function block(f, off, len) {
  if (len > 64e6) throw new Error('trop grand'); const b = Buffer.alloc(len + 1); await f.read(b, 0, len + 1, off); const d = b.subarray(0, len);
  if (b[len] === 0) return d; if (b[len] === 1) return snappy(d); throw new Error('compression inconnue');
}
const seq = (k) => k.readBigUInt64LE(k.length - 8) >> 8n;
// Clé de la liste d'un compte : « !pl#slc# », longueur du nom, puis le nom
const keyOf = (user) => { const n = Buffer.from(`spotify:user:${user}:rootlist`); return Buffer.concat([Buffer.from('!pl#slc#'), Buffer.from([n.length]), n, Buffer.from('#')]); };
async function table(file, want, found) {
  const f = await fs.open(file, 'r');
  try {
    const { size } = await f.stat(); if (size < 48) return; const foot = Buffer.alloc(48); await f.read(foot, 0, 48, size - 48); if (!foot.subarray(40).equals(MAGIC)) return;
    let o = 0, a, n; [, o] = varint(foot, o); [, o] = varint(foot, o); [a, o] = varint(foot, o); [n, o] = varint(foot, o);
    for (const [last, h] of entries(await block(f, a, n))) {
      if (Buffer.compare(last.subarray(0, -8), want) < 0) continue; const [x, p] = varint(h, 0), [y] = varint(h, p);
      for (const [k, v] of entries(await block(f, x, y))) if (k.subarray(0, -8).equals(want)) found(seq(k), k[k.length - 8] === 1 ? v : null);
      if (Buffer.compare(last.subarray(0, -8), want) > 0) break;
    }
  } finally { await f.close(); }
}
// Journal : les derniers changements, pas encore rangés dans une table
async function log(file, want, found) {
  const b = await fs.readFile(file); let part = [];
  const batch = (d) => { let s = d.readBigUInt64LE(0), o = 12, n; while (o < d.length) { const put = d[o++] === 1; [n, o] = varint(d, o); const k = d.subarray(o, o + n); o += n; let v = null; if (put) { [n, o] = varint(d, o); v = d.subarray(o, o + n); o += n; } if (k.equals(want)) found(s, v); s++; } };
  for (let o = 0; o + 7 <= b.length;) {
    if (32768 - (o % 32768) < 7) { o += 32768 - (o % 32768); continue; }
    const n = b.readUInt16LE(o + 4), t = b[o + 6], d = b.subarray(o + 7, o + 7 + n); o += 7 + n; if (!t) { o += (32768 - (o % 32768)) % 32768; continue; }
    if (t < 3) part = []; part.push(d); if (t === 1 || t === 4) { try { batch(Buffer.concat(part)); } catch { /* fin de journal incomplète */ } part = []; }
  }
}
// Arbre : [{ uri }] pour une playlist, [{ id, name, items }] pour un dossier
export function tree(blob) {
  const root = [], stack = [root], t = blob.toString('latin1'), re = /spotify:(?:playlist:([A-Za-z0-9]{22})|start-group:([0-9a-f]{1,32}):([^\x00-\x1f\x7f-\xff]*)|end-group:([0-9a-f]{1,32}))/g;
  for (let m; (m = re.exec(t));) {
    if (m[1]) stack.at(-1).push({ uri: `spotify:playlist:${m[1]}` });
    else if (m[2]) {
      // La longueur est écrite juste avant : elle dit où le nom s'arrête
      let name = m[3]; const b = blob, end = m.index; for (const w of [1, 2]) try { const [n, o] = varint(b, end - w); if (o === end && n > 21 && n <= m[0].length) { name = name.slice(0, name.length - (m[0].length - n)); break; } } catch { /* longueur illisible */ }
      try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* nom brut */ }
      const d = { id: m[2], name: name.slice(0, 80) || 'Dossier', items: [] }; stack.at(-1).push(d); stack.push(d.items);
    } else if (stack.length > 1) stack.pop();
  }
  return root;
}
export async function readFolders(places) {
  for (const place of places) {
    let users; try { users = (await fs.readdir(place)).filter((u) => u.endsWith('-user')); } catch { continue; }
    let best = null, at = 0;
    for (const u of users) { try { const dir = path.join(place, u, 'primary.ldb'), when = (await fs.stat(dir)).mtimeMs; if (when > at) { at = when; best = { dir, user: u.slice(0, -5) }; } } catch { /* ancien compte */ } }
    if (!best) continue;
    let last = null; const found = (s, v) => { if (!last || s > last.s) last = { s, v: v && Buffer.from(v) }; }, want = keyOf(best.user);
    for (const f of await fs.readdir(best.dir)) try { if (f.endsWith('.ldb')) await table(path.join(best.dir, f), want, found); else if (f.endsWith('.log')) await log(path.join(best.dir, f), want, found); } catch { /* fichier occupé ou en cours de rangement */ }
    if (last?.v) return tree(last.v);
  }
  return null;
}
