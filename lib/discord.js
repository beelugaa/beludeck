// Liaison directe avec l'appli Discord du PC (RPC local) : vrai état du micro, sans raccourci clavier.
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const SCOPES = ['rpc', 'rpc.voice.read', 'rpc.voice.write', 'identify'];
const ROOM_EVENTS = ['VOICE_STATE_CREATE', 'VOICE_STATE_UPDATE', 'VOICE_STATE_DELETE', 'SPEAKING_START', 'SPEAKING_STOP'];
const SHARE = ['rpc.screenshare.read', 'rpc.screenshare.write']; // demandés seulement au premier partage d'écran
const NOTES = ['rpc.notifications.read']; // demandé seulement quand on active les notifications sur la tablette
export const REDIRECT = 'http://localhost';
const pipes = () => Array.from({ length: 10 }, (_, i) => (process.platform === 'win32' ? `\\\\?\\pipe\\discord-ipc-${i}` : path.join(process.env.XDG_RUNTIME_DIR ?? os.tmpdir(), `discord-ipc-${i}`)));
const frame = (op, data) => { const b = Buffer.from(JSON.stringify(data)); const h = Buffer.alloc(8); h.writeUInt32LE(op, 0); h.writeUInt32LE(b.length, 4); return Buffer.concat([h, b]); };

export class DiscordLink {
  constructor({ file, onChange = () => {}, onVoice = () => {}, onNote = () => {}, api = 'https://discord.com/api', paths = pipes, retryMs = 5000 }) {
    Object.assign(this, { file, onChange, onVoice, onNote, api, paths, retryMs });
    this.pending = new Map(); this.sock = null; this.ready = false; this.error = ''; this.stopped = true;
    this.voice = { mute: false, deaf: false }; this.channel = null; this.room = null; this.turn = 0; this.me = null; this.sharing = null; this.notes = []; // en mémoire seulement, jamais écrites sur le disque
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  get status() { return { configured: !!this.keys?.access, linked: this.ready, error: this.error, id: this.keys?.id ?? '', account: this.account }; }
  get account() { const u = this.keys?.access && this.keys.user; return u ? { name: u.name, tag: u.tag, pic: u.avatar ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=80` : '' } : null; }
  get state() { return { linked: this.ready, mute: this.voice.mute || this.voice.deaf, deaf: this.voice.deaf, channel: this.channel, sharing: !!this.sharing, volume: this.voice.out ?? null }; }
  // Le salon vocal en cours, tel que le téléphone le montre
  get view() { return { configured: !!this.keys?.access, linked: this.ready, mute: this.state.mute, deaf: this.voice.deaf, channel: this.channel, members: this.room ? [...this.room.members.values()].map((m) => ({ ...m, me: m.id === this.me })).sort((a, b) => b.me - a.me || a.name.localeCompare(b.name, 'fr')) : [] }; }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.keys, null, 2), { mode: 0o600 }); }

  start() { if (this.keys?.access && !this.stopped) this.connect(false).catch(() => this.later()); }
  later() { clearTimeout(this.timer); if (!this.stopped && this.keys?.access) { this.timer = setTimeout(() => this.start(), this.retryMs); this.timer.unref?.(); } }
  resume() { this.stopped = false; this.start(); }
  stop() { this.stopped = true; clearTimeout(this.timer); this.drop(); }

  async link(id, secret) {
    if (!/^\d{15,22}$/.test(id)) throw new Error("L'ID de l'application est un nombre de 17 à 20 chiffres");
    if (!/^[\w-]{20,60}$/.test(secret)) throw new Error('Le secret client ne ressemble pas à un secret Discord');
    this.stopped = false; this.drop(); this.keys = { id, secret };
    try { await this.connect(true); } catch (e) { this.drop(); this.keys = null; throw e; }
  }
  unlink() { this.drop(); clearTimeout(this.timer); this.keys = null; this.notes = []; this.error = ''; fs.rmSync(this.file, { force: true }); this.onChange(); }
  drop() { const s = this.sock; this.sock = null; this.ready = false; this.channel = null; this.room = null; this.turn++; if (s) { this.forget(s); s.destroy(); } }
  forget(sock) { for (const [k, p] of this.pending) if (p.sock === sock) { clearTimeout(p.timer); this.pending.delete(k); p.reject(new Error("Discord s'est fermé")); } }

  async connect(interactive) {
    if (this.sock) return;
    const sock = await this.dial();
    this.sock = sock; let buf = Buffer.alloc(0), why = '';
    // Tout reste propre à cette connexion : une ancienne qui finit de se fermer ne doit pas toucher à la nouvelle
    let fail; const hello = new Promise((res, rej) => { this.hello = res; fail = rej; });
    hello.catch(() => {});
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const op = buf.readUInt32LE(0), n = buf.readUInt32LE(4);
        if (buf.length < 8 + n) break;
        let m; try { m = JSON.parse(buf.toString('utf8', 8, 8 + n)); } catch { m = {}; }
        buf = buf.subarray(8 + n);
        if (op === 3) sock.write(frame(4, m)); else if (op === 2) { why = m.message ?? ''; sock.destroy(); } else if (this.sock === sock) this.receive(m);
      }
    });
    sock.on('error', () => {});
    sock.on('close', () => {
      fail(new Error(why || 'Discord a fermé la liaison')); this.forget(sock);
      if (this.sock === sock) { this.sock = null; this.ready = false; this.channel = null; this.room = null; this.turn++; this.onChange(); this.onVoice(); this.later(); }
    });
    try {
      const wait = setTimeout(() => fail(new Error('Discord ne répond pas')), 8000);
      sock.write(frame(0, { v: 1, client_id: this.keys.id }));
      await hello.finally(() => clearTimeout(wait));
      const want = { share: this.keys.share || interactive === 'share', notes: this.keys.notes || interactive === 'notes' };
      if (interactive) {
        const { code } = await this.cmd('AUTHORIZE', { client_id: this.keys.id, scopes: [...SCOPES, ...(want.share ? SHARE : []), ...(want.notes ? NOTES : [])] }, null, 120000);
        await this.tokens({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT }); if (interactive === 'share' || interactive === 'notes') { this.keys[interactive] = true; this.save(); }
      } else if (Date.now() > this.keys.expires - 86400000) await this.tokens({ grant_type: 'refresh_token', refresh_token: this.keys.refresh });
      const u = (await this.cmd('AUTHENTICATE', { access_token: this.keys.access }))?.user; this.me = u?.id ?? null;
      if (u?.id) { const who = { id: String(u.id), name: String(u.global_name || u.username || '').slice(0, 60), tag: String(u.username ?? '').slice(0, 60), avatar: /^\w+$/.test(u.avatar ?? '') ? u.avatar : null }; if (JSON.stringify(who) !== JSON.stringify(this.keys.user)) { this.keys.user = who; this.save(); } }
      this.voice = this.pick(await this.cmd('GET_VOICE_SETTINGS'));
      await this.cmd('SUBSCRIBE', {}, 'VOICE_SETTINGS_UPDATE');
      await this.cmd('SUBSCRIBE', {}, 'VOICE_CHANNEL_SELECT').catch(() => {});
      this.sharing = null; if (this.keys.share) await this.cmd('SUBSCRIBE', {}, 'SCREENSHARE_STATE_UPDATE').catch(() => {});
      if (this.keys.notes) await this.cmd('SUBSCRIBE', {}, 'NOTIFICATION_CREATE').catch(() => {});
      await this.enter(true);
      this.ready = true; this.error = ''; this.onChange(); this.onVoice();
    } catch (e) { this.error = e.message; if (this.sock === sock) this.drop(); throw e; }
  }
  async dial() {
    for (const p of this.paths()) {
      const s = await new Promise((res) => { const c = net.connect(p); c.once('connect', () => res(c)); c.once('error', () => res(null)); });
      if (s) return s;
    }
    throw new Error("Discord n'est pas ouvert sur le PC");
  }
  async tokens(extra) {
    const r = await fetch(`${this.api}/oauth2/token`, { method: 'POST', body: new URLSearchParams({ client_id: this.keys.id, client_secret: this.keys.secret, ...extra }), signal: AbortSignal.timeout(15000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === 'invalid_client' ? 'Discord refuse le secret client. Vérifie-le ou régénère-le.' : /redirect/i.test(JSON.stringify(j)) ? `Ajoute ${REDIRECT} dans OAuth2, Redirects, puis enregistre.` : `Discord a refusé la connexion (${j.error ?? r.status})`);
    Object.assign(this.keys, { access: j.access_token, refresh: j.refresh_token, expires: Date.now() + j.expires_in * 1000 }); this.save();
  }
  pick = (v) => ({ mute: !!v.mute, deaf: !!v.deaf, out: Number.isFinite(v.output?.volume) ? v.output.volume : this.voice?.out ?? null });
  receive(m) {
    if (m.cmd === 'DISPATCH') {
      if (m.evt === 'READY') this.hello();
      if (m.evt === 'VOICE_SETTINGS_UPDATE') { this.voice = this.pick(m.data); this.onChange(); }
      if (m.evt === 'SCREENSHARE_STATE_UPDATE') { this.sharing = !!m.data?.active; this.onChange(); }
      if (m.evt === 'NOTIFICATION_CREATE') this.noted(m.data);
      if (m.evt === 'VOICE_CHANNEL_SELECT') this.enter(!!m.data?.channel_id);
      const id = m.data?.user?.id ?? m.data?.user_id, room = this.room;
      if (room && id) {
        if (m.evt === 'VOICE_STATE_CREATE' || m.evt === 'VOICE_STATE_UPDATE') { this.put(m.data); this.onVoice(); }
        if (m.evt === 'VOICE_STATE_DELETE') { room.members.delete(id); this.onVoice(); }
        if ((m.evt === 'SPEAKING_START' || m.evt === 'SPEAKING_STOP') && room.members.has(id)) { room.members.get(id).talk = m.evt === 'SPEAKING_START'; this.onVoice(); }
      }
      return;
    }
    const p = this.pending.get(m.nonce); if (!p) return;
    this.pending.delete(m.nonce); clearTimeout(p.timer);
    m.evt === 'ERROR' ? p.reject(new Error(`Discord : ${m.data?.message ?? 'refusé'}`)) : p.resolve(m.data);
  }
  // Notification que Discord vient de montrer : nom, texte, image
  noted(d) {
    const cut = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n), n = { id: crypto.randomUUID(), at: Date.now(), title: cut(d?.title, 120), body: cut(d?.body, 300), icon: /^https:\/\/cdn\.discordapp\.com\/[\w\-./?=&%]+$/.test(d?.icon_url ?? '') ? d.icon_url : '', channel: /^\d{15,22}$/.test(d?.channel_id ?? '') ? d.channel_id : '' };
    if (!n.title && !n.body) return; this.notes = [n, ...this.notes].slice(0, 30); this.onNote(n);
  }
  async goTo(id) { const n = this.notes.find((x) => x.id === id); if (!n?.channel) throw new Error('Cette conversation ne peut pas être ouverte'); await this.cmd('SELECT_TEXT_CHANNEL', { channel_id: n.channel }, null, 15000); }
  cmd(cmd, args = {}, evt = null, timeout = 8000) {
    if (!this.sock) return Promise.reject(new Error("Discord n'est pas relié"));
    const nonce = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(nonce); reject(new Error('Discord ne répond pas')); }, timeout);
      this.pending.set(nonce, { resolve, reject, timer, sock: this.sock });
      this.sock.write(frame(1, { cmd, args, nonce, ...(evt && { evt }) }));
    });
  }
  put({ user, nick, volume, mute, voice_state: v = {} }) {
    const m = this.room.members, talk = m.get(user.id)?.talk ?? false;
    m.set(user.id, { id: user.id, name: nick || user.global_name || user.username || '?', avatar: /^[\w]+$/.test(user.avatar ?? '') ? user.avatar : null, volume: Number.isFinite(volume) ? Math.round(volume) : 100, muted: !!mute, mic: !(v.mute || v.self_mute || v.suppress), ear: !(v.deaf || v.self_deaf), talk });
  }
  // Arrivée dans un salon, changement ou départ : on suit ceux qui s'y trouvent
  async enter(inside) {
    const turn = ++this.turn, old = this.room; this.room = null; this.channel = null;
    if (old) for (const e of ROOM_EVENTS) this.cmd('UNSUBSCRIBE', { channel_id: old.id }, e).catch(() => {});
    const c = inside ? await this.cmd('GET_SELECTED_VOICE_CHANNEL').catch(() => null) : null;
    if (turn !== this.turn) return;
    this.channel = c ? c.name || 'Appel' : null;
    if (c?.id) {
      this.room = { id: c.id, members: new Map() }; for (const s of c.voice_states ?? []) if (s.user?.id) this.put(s);
      for (const e of ROOM_EVENTS) this.cmd('SUBSCRIBE', { channel_id: c.id }, e).catch(() => {});
    }
    if (this.ready) { this.onChange(); this.onVoice(); }
  }
  // Son d'une personne, seulement pour toi : volume de 0 à 200, ou muet
  async person(id, change) {
    const m = this.room?.members.get(id); if (!m) throw new Error("Cette personne n'est plus dans le salon");
    await this.cmd('SET_USER_VOICE_SETTINGS', { user_id: id, ...change });
    if (change.volume !== undefined) m.volume = change.volume; if (change.mute !== undefined) m.muted = change.mute; this.onVoice();
  }
  // Volume de sortie dans Discord (0 à 200 %). Les appuis rapprochés se regroupent.
  async volume(cmd, step) {
    if (!this.ready) throw new Error("Discord n'est pas relié"); if (!Number.isFinite(this.voice.out)) throw new Error('Discord ne donne pas son volume');
    let v = this.vol ?? this.voice.out; if (cmd === 'mute') { if (v > 0) { this.volBefore = v; v = 0; } else v = this.volBefore || 100; } else v = Math.max(0, Math.min(200, v + (cmd === 'up' ? step : -step)));
    this.vol = v; this.volJob ??= (async () => { let done; try { while (done !== this.vol) { done = this.vol; this.voice = this.pick({ ...this.voice, ...(await this.cmd('SET_VOICE_SETTINGS', { output: { volume: done } })), }); this.voice.out = done; this.onChange(); } } finally { this.vol = null; this.volJob = null; } })();
    return this.volJob;
  }
  // Partage d'écran : Discord demande une autorisation de plus, une seule fois, dans sa fenêtre
  allowShare() { return this.allow('share'); }
  async allow(what) {
    if (!this.ready) throw new Error("Relie Discord sur le PC, dans Extensions"); if (this.keys[what]) return;
    this.asking ??= (async () => { clearTimeout(this.timer); this.drop(); this.onChange(); try { await this.connect(what); for (let i = 0; what === 'share' && i < 15 && this.sharing === null; i++) await new Promise((r) => setTimeout(r, 60)); } catch (e) { this.later(); throw /refus|denied|declin|cancel/i.test(e.message) ? new Error("Tu n'as pas accepté la demande dans Discord") : e; } finally { this.asking = null; } })();
    return this.asking;
  }
  async share(pid, choose = null, ready = null) {
    await this.allowShare(); if (!this.channel) throw new Error('Rejoins un salon vocal avant de partager');
    if (this.sharing) { await this.cmd('TOGGLE_SCREENSHARE', {}); await this.shared(false, 3000); if (pid === 0) return 'Partage arrêté'; await new Promise((r) => setTimeout(r, 600)); } else if (pid === 0) throw new Error("Rien n'est partagé en ce moment");
    await ready?.().catch(() => {}); await this.cmd('TOGGLE_SCREENSHARE', pid ? { pid } : {});
    if (choose) { if ((await choose().catch(() => false)) && (await this.shared(true, 6000))) return 'Partage lancé'; if (this.sharing) return 'Discord a lancé le partage, mais je n\'ai pas pu choisir l\'écran'; throw new Error("Je n'ai pas réussi à cliquer dans Discord. Choisis ton écran sur le PC."); }
    if (!pid) return 'Choisis ton écran dans Discord, sur le PC';
    if (!(await this.shared(true, 6000))) throw new Error("Discord n'a pas voulu partager cette appli. Passe par « Écran entier » et choisis-la sur le PC."); return 'Partage lancé';
  }
  async shared(want, ms) { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (!!this.sharing === want) return true; return false; }
  async act(what) {
    if (what === 'share') throw new Error('Ce bouton se touche sur le téléphone');
    if (what === 'hangup') { if (!this.channel) throw new Error("Tu n'es pas dans un salon vocal"); await this.cmd('SELECT_VOICE_CHANNEL', { channel_id: null }); await this.enter(false); return; }
    const v = this.voice;
    const next = what === 'deafen' ? { deaf: !v.deaf } : v.mute || v.deaf ? { mute: false, ...(v.deaf && { deaf: false }) } : { mute: true };
    this.voice = this.pick({ ...v, ...(await this.cmd('SET_VOICE_SETTINGS', next)) }); this.onChange();
  }
}
