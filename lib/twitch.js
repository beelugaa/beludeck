// Chaîne Twitch : en direct ou non, spectateurs, chat, clips, titre et catégorie.
// Connexion par code (application « publique ») : seul l'ID client est nécessaire.
import fs from 'node:fs';
import { WebSocket } from 'ws';

const SCOPES = 'clips:edit channel:manage:broadcast user:read:chat user:write:chat';
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const oops = (m, status) => Object.assign(new Error(m), { status });

export class TwitchLink {
  constructor({ file, defaultId = '', onChange = () => {}, onChat = () => {}, id = 'https://id.twitch.tv/oauth2', api = 'https://api.twitch.tv/helix', events = 'wss://eventsub.wss.twitch.tv/ws', fetcher = fetch, pollMs = 30000, stepMs = 1000 }) {
    Object.assign(this, { file, defaultId, onChange, onChat, idUrl: id, api, events, fetcher, pollMs, stepMs }); this.ws = null; this.wanted = false; this.error = ''; this.asking = null; this.blank();
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  blank() { this.live = null; this.title = ''; this.game = ''; this.chat = []; }
  get linked() { return !!this.keys?.refresh; }
  get status() { return { linked: this.linked, name: this.keys?.user?.name ?? '', id: this.keys?.id ?? this.defaultId, account: this.linked && this.keys.user ? { name: this.keys.user.name, tag: '', pic: this.keys.user.pic ?? '' } : null, needsId: !this.defaultId, asking: this.asking && { code: this.asking.code, url: this.asking.url }, error: this.error }; }
  get view() { return { linked: this.linked, name: this.keys?.user?.name ?? '', live: this.live && { viewers: this.live.viewers, for: Math.max(0, Math.round((Date.now() - this.live.since) / 1000)) }, title: this.title, game: this.game, chatOn: !!this.ws?.ok, error: this.error }; }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.keys, null, 2), { mode: 0o600 }); }
  unlink() { this.asking = null; this.quiet(); this.keys = null; this.error = ''; this.blank(); fs.rmSync(this.file, { force: true }); this.onChange(); }

  async post(path, data) { let r; try { r = await this.fetcher(`${this.idUrl}/${path}`, { method: 'POST', body: new URLSearchParams(data), signal: AbortSignal.timeout(12000) }); } catch { throw new Error('Twitch ne répond pas'); } return [r, await r.json().catch(() => ({}))]; }
  async begin(id) {
    id = id || this.defaultId; if (!/^[a-z0-9]{20,40}$/.test(id)) throw new Error("L'ID client Twitch fait 30 caractères, chiffres et lettres minuscules");
    const [r, j] = await this.post('device', { client_id: id, scopes: SCOPES }); if (!r.ok) throw new Error(/client/i.test(j.message ?? '') ? 'Twitch ne connaît pas cet ID client, ou ton application n\'est pas de type « Public »' : `Twitch a refusé (${j.message ?? r.status})`);
    const mine = this.asking = { code: j.user_code, url: /^https:\/\/www\.twitch\.tv\//.test(j.verification_uri) ? j.verification_uri : 'https://www.twitch.tv/activate' }; this.error = ''; this.wait(mine, id, j); return this.status;
  }
  async wait(mine, id, j) {
    const end = Date.now() + j.expires_in * 1000;
    try {
      while (this.asking === mine) {
        await later((j.interval ?? 5) * this.stepMs); if (this.asking !== mine) return; if (Date.now() > end) throw new Error('Le code a expiré, recommence');
        const [r, t] = await this.post('token', { client_id: id, scopes: SCOPES, device_code: j.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }).catch(() => [null, {}]); if (!r || (!r.ok && /pending|slow/i.test(t.message ?? ''))) continue; if (this.asking !== mine) return;
        if (!r.ok) throw new Error(`Twitch a refusé (${t.message ?? r.status})`);
        this.keys = { id, access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000 };
        const u = (await this.ask('GET', '/users'))?.data?.[0]; if (!u) throw new Error('Compte Twitch introuvable'); this.keys.user = { id: u.id, name: u.display_name || u.login, pic: /^https:\/\/static-cdn\.jtvnw\.net\//.test(u.profile_image_url ?? '') ? u.profile_image_url : '' }; this.save(); this.asking = null; this.wake(); this.onChange(); return;
      }
    } catch (e) { if (this.asking === mine) { this.asking = null; this.keys = null; this.error = e.message; this.onChange(); } }
  }
  // Jeton de renouvellement à usage unique : un seul renouvellement à la fois
  fresh() {
    return (this.job ??= (async () => {
      const [r, j] = await this.post('token', { client_id: this.keys.id, grant_type: 'refresh_token', refresh_token: this.keys.refresh });
      if (!r.ok) { if (r.status === 400 || r.status === 401) { this.error = 'Twitch demande de relier ton compte à nouveau'; delete this.keys.refresh; this.save(); this.quiet(); this.onChange(); } throw new Error(this.error || 'Twitch ne répond pas'); }
      Object.assign(this.keys, { access: j.access_token, refresh: j.refresh_token ?? this.keys.refresh, expires: Date.now() + j.expires_in * 1000 }); this.save();
    })().finally(() => { this.job = null; }));
  }
  async ask(method, path, data, again = true) {
    if (!this.keys?.refresh) throw new Error('Relie ta chaîne Twitch sur le PC, dans Extensions');
    if (Date.now() > this.keys.expires - 120000) await this.fresh();
    let r; try { r = await this.fetcher(this.api + path, { method, headers: { Authorization: `Bearer ${this.keys.access}`, 'Client-Id': this.keys.id, ...(data && { 'Content-Type': 'application/json' }) }, ...(data && { body: JSON.stringify(data) }), signal: AbortSignal.timeout(12000) }); } catch { throw new Error('Twitch ne répond pas'); }
    if (r.status === 401 && again) { await this.fresh(); return this.ask(method, path, data, false); }
    if (r.status === 204) return null; const j = await r.json().catch(() => ({})); if (!r.ok) throw oops(`Twitch a refusé (${j.message || r.status})`, r.status); return j;
  }

  // Rien ne tourne tant qu'aucun écran n'est connecté
  want(on) { if (on === this.wanted) return; this.wanted = on; if (on) this.wake(); else this.quiet(); }
  wake() { if (!this.wanted || !this.linked) return; clearInterval(this.timer); this.timer = setInterval(() => this.look(), this.pollMs); this.timer.unref?.(); this.look(); this.listen(); }
  quiet() { clearInterval(this.timer); clearTimeout(this.retry); clearTimeout(this.pulse); const w = this.ws; this.ws = null; w?.terminate(); }
  async look() {
    if (!this.linked || !this.keys.user) return; const id = this.keys.user.id;
    try { const [s, c] = await Promise.all([this.ask('GET', `/streams?user_id=${id}`), this.ask('GET', `/channels?broadcaster_id=${id}`)]); const l = s.data?.[0], ch = c.data?.[0]; this.live = l ? { viewers: l.viewer_count, since: Date.parse(l.started_at) } : null; this.title = ch?.title ?? ''; this.game = ch?.game_name ?? ''; this.error = ''; } catch (e) { this.error = e.message; }
    this.onChange();
  }
  listen(url = this.events, old = null) {
    if (this.ws && !old) return; const ws = new WebSocket(url, { handshakeTimeout: 8000, maxPayload: 1e6 }); if (!old) this.ws = ws; let every = 30000;
    const alive = () => { clearTimeout(this.pulse); this.pulse = setTimeout(() => ws.terminate(), every); this.pulse.unref?.(); };
    ws.on('error', () => {}); ws.on('close', () => { if (this.ws !== ws) return; this.ws = null; clearTimeout(this.pulse); this.onChange(); if (this.wanted && this.linked) { this.retry = setTimeout(() => this.listen(), 5 * this.stepMs); this.retry.unref?.(); } });
    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return; } const type = m.metadata?.message_type, p = m.payload ?? {}; if (this.ws === ws) alive();
      if (type === 'session_welcome') {
        every = ((p.session.keepalive_timeout_seconds ?? 10) + 10) * 1000;
        if (old) { if (this.ws !== old) return ws.terminate(); this.ws = ws; ws.ok = true; old.terminate(); return alive(); }
        const me = this.keys?.user?.id; try { for (const t of ['channel.chat.message', 'channel.chat.message_delete']) await this.ask('POST', '/eventsub/subscriptions', { type: t, version: '1', condition: { broadcaster_user_id: me, user_id: me }, transport: { method: 'websocket', session_id: p.session.id } }); ws.ok = true; this.onChange(); } catch { ws.terminate(); }
      }
      if (type === 'session_reconnect' && /^wss:\/\/[\w.-]+\.twitch\.tv\//.test(p.session?.reconnect_url ?? '')) this.listen(p.session.reconnect_url, ws);
      if (type === 'notification') {
        const e = p.event ?? {};
        if (m.metadata.subscription_type === 'channel.chat.message') { const x = { id: String(e.message_id), name: String(e.chatter_user_name ?? '?').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(e.color ?? '') ? e.color : '', text: String(e.message?.text ?? '').slice(0, 500) }; this.chat = [...this.chat, x].slice(-80); this.onChat({ add: x }); }
        else if (m.metadata.subscription_type === 'channel.chat.message_delete') { this.chat = this.chat.filter((x) => x.id !== e.message_id); this.onChat({ del: e.message_id }); }
      }
    });
  }

  async act(a) {
    const id = this.keys?.user?.id;
    switch (a.cmd) {
      case 'clip': try { await this.ask('POST', `/clips?broadcaster_id=${id}`); return 'Clip créé, il arrive dans ton tableau de bord Twitch'; } catch (e) { throw e.status === 404 ? new Error('Tu dois être en live pour faire un clip') : e; }
      case 'marker': try { await this.ask('POST', '/streams/markers', { user_id: id }); return 'Moment marqué'; } catch (e) { throw e.status === 404 ? new Error('Tu dois être en live, avec les rediffusions activées') : e; }
      case 'title': {
        const change = {}; let game; if (a.title?.trim()) change.title = a.title.trim().slice(0, 140);
        if (a.game?.trim()) { const q = a.game.trim(), list = (await this.ask('GET', `/search/categories?query=${encodeURIComponent(q)}`))?.data ?? []; game = list.find((x) => x.name.toLowerCase() === q.toLowerCase()) ?? list[0]; if (!game) throw new Error(`Twitch ne connaît pas « ${q} »`); change.game_id = game.id; }
        if (!Object.keys(change).length) throw new Error('Écris un titre ou une catégorie'); await this.ask('PATCH', `/channels?broadcaster_id=${id}`, change); if (change.title) this.title = change.title; if (game) this.game = game.name; this.onChange(); return game ? `Catégorie : ${game.name}` : 'Titre changé';
      }
      case 'say': { const message = String(a.text ?? '').trim().slice(0, 500); if (!message) throw new Error('Écris un message'); const r = (await this.ask('POST', '/chat/messages', { broadcaster_id: id, sender_id: id, message }))?.data?.[0]; if (r && !r.is_sent) throw new Error(`Twitch n'a pas envoyé le message (${r.drop_reason?.message ?? 'refusé'})`); return; }
      default: throw new Error('Commande inconnue');
    }
  }
}
