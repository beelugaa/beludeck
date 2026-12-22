// Mises à jour depuis les Releases GitHub. On ne télécharge que les fichiers du programme (quelques
// centaines de Ko), jamais l'appli entière. Rien ne se passe tant que « repo » est vide dans update.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const ASSET = 'mise-a-jour.json.gz';
const MAX = 20e6;
// Seuls ces fichiers peuvent être remplacés : jamais data/, ni update.json, ni rien hors du dossier
const ALLOWED = /^(?:(?:server\.js|package\.json|LISEZMOI\.md|version\.txt)|(?:lib|helper|public|app)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*)$/;
export const safePath = (p) => typeof p === 'string' && ALLOWED.test(p) && !p.includes('..');
const parts = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim())?.slice(1).map(Number) ?? null;
export function newer(a, b) { const x = parts(a), y = parts(b); if (!x || !y) return false; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }

export class Updater {
  constructor({ root, api = 'https://api.github.com', fetcher = fetch }) {
    Object.assign(this, { root, api, fetcher, found: null, error: '', busy: false, checked: 0 });
    const read = (f, def) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return def; } };
    let conf = {}; try { conf = JSON.parse(read('update.json', '{}')); } catch { /* pas de mises à jour */ }
    this.repo = /^[\w.-]+\/[\w.-]+$/.test(conf.repo ?? '') ? conf.repo : ''; this.base = Number(conf.base) || 1; this.version = read('version.txt', '0.0.0').trim();
  }
  get status() { return { version: this.version, ready: !!this.repo, checked: this.checked, error: this.error, busy: this.busy, found: this.found && { version: this.found.version, size: this.found.size, notes: this.found.notes } }; }
  ask(url, accept) { return this.fetcher(url, { headers: { Accept: accept, 'User-Agent': 'BeluDeck' }, signal: AbortSignal.timeout(60000) }); }

  async check() {
    if (!this.repo || this.busy) return this.status;
    try {
      const r = await this.ask(`${this.api}/repos/${this.repo}/releases/latest`, 'application/vnd.github+json');
      this.found = null; this.error = '';
      if (r.status === 404) { this.checked = Date.now(); return this.status; } // encore aucune version publiée
      if (!r.ok) throw new Error(`GitHub répond ${r.status}`);
      const rel = await r.json(), a = rel.assets?.find((x) => x.name === ASSET);
      this.checked = Date.now();
      if (newer(rel.tag_name, this.version) && a) this.found = { version: String(rel.tag_name).replace(/^v/, ''), url: a.browser_download_url, size: a.size, digest: a.digest, notes: String(rel.body ?? '').slice(0, 1500) };
    } catch (e) { this.error = e.name === 'TimeoutError' || e instanceof TypeError ? 'GitHub ne répond pas' : e.message; }
    return this.status;
  }

  async download() {
    const f = this.found; if (!f) throw new Error('Aucune mise à jour à installer');
    if (!f.url?.startsWith(`https://github.com/${this.repo}/releases/download/`)) throw new Error("La mise à jour ne vient pas du bon dépôt");
    if (!/^sha256:[0-9a-f]{64}$/.test(f.digest ?? '')) throw new Error("GitHub n'a pas donné l'empreinte du fichier");
    if (f.size > MAX) throw new Error('Mise à jour trop lourde');
    const r = await this.ask(f.url, 'application/octet-stream'); if (!r.ok) throw new Error(`Téléchargement impossible (${r.status})`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (`sha256:${crypto.createHash('sha256').update(buf).digest('hex')}` !== f.digest) throw new Error('Le fichier téléchargé est abîmé, réessaie');
    const pack = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: 60e6 }).toString('utf8')), names = Object.keys(pack.files ?? {});
    if (pack.version !== f.version || !names.includes('server.js') || !names.includes('app/main.cjs') || !names.every(safePath)) throw new Error('Mise à jour invalide');
    if ((Number(pack.base) || 1) > this.base) throw new Error(`Cette version demande de retélécharger l'appli complète : github.com/${this.repo}/releases`);
    return pack;
  }

  // Copie de secours, puis les fichiers, puis version.txt en dernier : c'est lui qui relance l'appli
  install(pack) {
    const at = (p) => path.join(this.root, p), saved = at('update-backup'), names = Object.keys(pack.files).filter((p) => p !== 'version.txt');
    fs.rmSync(saved, { recursive: true, force: true });
    const had = names.filter((p) => fs.existsSync(at(p)));
    for (const p of [...had, 'version.txt']) if (fs.existsSync(at(p))) { fs.mkdirSync(path.dirname(path.join(saved, p)), { recursive: true }); fs.copyFileSync(at(p), path.join(saved, p)); }
    fs.writeFileSync(path.join(saved, 'en-cours.json'), JSON.stringify({ from: this.version, to: pack.version, files: had }));
    try { for (const p of names) { fs.mkdirSync(path.dirname(at(p)), { recursive: true }); fs.writeFileSync(at(p), Buffer.from(pack.files[p], 'base64')); } }
    catch (e) { for (const p of had) fs.copyFileSync(path.join(saved, p), at(p)); fs.rmSync(saved, { recursive: true, force: true }); throw new Error(`Installation impossible, l'ancienne version est gardée (${e.code ?? e.message})`); }
    fs.writeFileSync(at('version.txt'), `${pack.version}\n`);
  }
  async apply() {
    if (this.busy) throw new Error('Mise à jour déjà en cours');
    this.busy = true; try { this.install(await this.download()); return { version: this.found.version }; } finally { this.busy = false; }
  }
}
