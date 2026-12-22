// Chaîne Kick : en direct ou non, spectateurs, titre, catégorie, écrire dans le chat. API officielle (docs.kick.com).
// Lire le chat demande un serveur public (webhooks) : la tablette ouvre donc la page de chat de Kick.
import fs from 'node:fs';
import crypto from 'node:crypto';

const SCOPES = 'user:read channel:read channel:write chat:write', b64 = (b) => Buffer.from(b).toString('base64url');
const oops = (m, status) => Object.assign(new Error(m), { status });

export class KickLink {
  constructor({ file, onChange = () => {}, id = 'https://id.kick.com', api = 'https://api.kick.com/public', fetcher = fetch, pollMs = 30000 }) {
    Object.assign(this, { file, onChange, idUrl: id, api, fetcher, pollMs }); this.wanted = false; this.error = ''; this.pending = null; this.blank();
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  blank() { this.live = null; this.title = ''; this.game = ''; }
  get linked() { return !!this.keys?.refresh; }
  get account() { const u = this.linked && this.keys.user; return u ? { name: u.name, tag: '', pic: u.pic ?? '' } : null; }
  get status() { return { linked: this.linked, id: this.keys?.id ?? '', account: this.account, error: this.error }; }
  get view() { return { linked: this.linked, name: this.keys?.user?.name ?? '', slug: this.keys?.user?.slug ?? '', live: this.live && { viewers: this.live.viewers, for: Math.max(0, Math.round((Date.now() - this.live.since) / 1000)) }, title: this.title, game: this.game, error: this.error }; }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.keys, null, 2), { mode: 0o600 }); }
  unlink() { this.quiet(); this.keys = null; this.pending = null; this.error = ''; this.blank(); fs.rmSync(this.file, { force: true }); this.onChange(); }

  begin(id, secret, redirect) {
    if (!/^[\w-]{10,80}$/.test(id)) throw new Error("Colle l'ID client de ton application Kick"); if (!/^[\w-]{20,200}$/.test(secret)) throw new Error('Colle le secret client de ton application Kick');
    const verifier = b64(crypto.randomBytes(48)), state = b64(crypto.randomBytes(18)); this.pending = { id, secret, verifier, state, redirect, until: Date.now() + 600000 }; this.error = '';
    return `${this.idUrl}/oauth/authorize?${new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: redirect, scope: SCOPES, code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256', state })}`;
  }
  async finish(q) {
    const w = this.pending; if (!w || Date.now() > w.until || q.get('state') !== w.state) throw new Error("Cette demande a expiré, recommence depuis Belu'Deck"); this.pending = null;
    if (!q.get('code')) throw new Error("Tu n'as pas accepté la demande de Kick"); const old = this.keys; this.keys = { id: w.id, secret: w.secret };
    try {
      await this.token({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: w.redirect, code_verifier: w.verifier }, false); const u = (await this.ask('GET', '/v1/users'))?.data?.[0], c = (await this.ask('GET', '/v1/channels'))?.data?.[0]; if (!u) throw new Error('Compte Kick introuvable');
      this.keys.user = { id: u.user_id, name: String(u.name ?? '').slice(0, 60), pic: /^https:\/\/([\w-]+\.)*kick\.com\//.test(u.profile_picture ?? '') ? u.profile_picture : '', slug: /^[\w-]{1,60}$/.test(c?.slug ?? '') ? c.slug : '' };
    } catch (e) { this.keys = old; this.error = e.message; this.onChange(); throw e; }
    this.error = ''; this.save(); this.wake(); this.onChange();
  }
  async token(data, keep = true) {
    let r; try { r = await this.fetcher(`${this.idUrl}/oauth/token`, { method: 'POST', body: new URLSearchParams({ client_id: this.keys.id, client_secret: this.keys.secret, ...data }), signal: AbortSignal.timeout(12000) }); } catch { throw new Error('Kick ne répond pas'); }
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw oops(`Kick a refusé la connexion (${String(j.error ?? r.status).slice(0, 80)})`, r.status);
    Object.assign(this.keys, { access: j.access_token, refresh: j.refresh_token || this.keys.refresh, expires: Date.now() + (Number(j.expires_in) || 3600) * 1000 }); if (keep) this.save();
  }
  // Les deux jetons changent à chaque renouvellement : un seul à la fois
  fresh() { return (this.job ??= this.token({ grant_type: 'refresh_token', refresh_token: this.keys.refresh }).catch((e) => { if ((e.status === 400 || e.status === 401) && this.keys) { this.error = 'Kick demande de relier ton compte à nouveau'; delete this.keys.refresh; this.save(); this.quiet(); this.onChange(); throw new Error(this.error); } throw e; }).finally(() => { this.job = null; })); }
  async ask(method, path, data, again = true) {
    if (!this.keys?.access) throw new Error('Relie ta chaîne Kick sur le PC, dans Extensions'); if (Date.now() > this.keys.expires - 120000 && this.keys.refresh) await this.fresh();
    let r; try { r = await this.fetcher(this.api + path, { method, headers: { Authorization: `Bearer ${this.keys.access}`, Accept: 'application/json', ...(data && { 'Content-Type': 'application/json' }) }, ...(data && { body: JSON.stringify(data) }), signal: AbortSignal.timeout(12000) }); } catch { throw new Error('Kick ne répond pas'); }
    if (r.status === 401 && again && this.keys?.refresh) { await this.fresh(); return this.ask(method, path, data, false); }
    if (r.status === 204) return null; const j = await r.json().catch(() => ({})); if (!r.ok) throw oops(r.status === 429 ? 'Trop de demandes à Kick, attends un peu' : `Kick a refusé (${String(j.message || r.status).slice(0, 80)})`, r.status); return j;
  }

  // Rien ne tourne tant qu'aucun écran n'est connecté
  want(on) { if (on === this.wanted) return; this.wanted = on; if (on) this.wake(); else this.quiet(); }
  wake() { if (!this.wanted || !this.linked) return; clearInterval(this.timer); this.timer = setInterval(() => this.look(), this.pollMs); this.timer.unref?.(); this.look(); }
  quiet() { clearInterval(this.timer); }
  async look() {
    if (!this.linked) return;
    try { const c = (await this.ask('GET', '/v1/channels'))?.data?.[0], s = c?.stream; this.live = s?.is_live ? { viewers: Number(s.viewer_count) || 0, since: Date.parse(s.start_time) || Date.now() } : null; this.title = String(c?.stream_title ?? '').slice(0, 200); this.game = String(c?.category?.name ?? '').slice(0, 100); this.error = ''; } catch (e) { this.error = e.message; }
    this.onChange();
  }
  async act(a) {
    if (!this.linked) throw new Error('Relie ta chaîne Kick sur le PC, dans Extensions');
    if (a.cmd === 'title') {
      const change = {}; let game; if (a.title?.trim()) change.stream_title = a.title.trim().slice(0, 140);
      if (a.game?.trim()) { const q = a.game.trim(); if (q.length < 3) throw new Error('Écris au moins 3 lettres pour la catégorie'); const list = (await this.ask('GET', `/v2/categories?limit=25&name=${encodeURIComponent(q.replace(/,/g, ' '))}`))?.data ?? []; game = list.find((x) => x.name.toLowerCase() === q.toLowerCase()) ?? list[0]; if (!game) throw new Error(`Kick ne connaît pas « ${q} »`); change.category_id = game.id; }
      if (!Object.keys(change).length) throw new Error('Écris un titre ou une catégorie'); await this.ask('PATCH', '/v1/channels', change); if (change.stream_title) this.title = change.stream_title; if (game) this.game = game.name; this.onChange(); return game ? `Catégorie : ${game.name}` : 'Titre changé';
    }
    if (a.cmd === 'say') { const content = String(a.text ?? '').trim().slice(0, 500); if (!content) throw new Error('Écris un message'); const r = await this.ask('POST', '/v1/chat', { type: 'user', content, broadcaster_user_id: this.keys.user.id }); if (r?.data?.is_sent === false) throw new Error("Kick n'a pas envoyé le message"); return 'Message envoyé'; }
    throw new Error('Commande inconnue');
  }
}
