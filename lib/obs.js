// Liaison avec OBS Studio par son serveur WebSocket intégré (protocole 5), seulement sur ce PC.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { WebSocket } from 'ws';

const sha = (s) => crypto.createHash('sha256').update(s).digest('base64');
const EVENTS = 1 | 2 | 4 | 8 | 64; // général, collections, scènes, sources, sorties
const run = (on, ms = 0, paused = false) => ({ on: !!on, paused, base: on ? ms / 1000 : 0, at: Date.now() });
const spent = (r) => (r.on ? Math.round(r.base + (r.paused ? 0 : (Date.now() - r.at) / 1000)) : 0);

export class ObsLink {
  constructor({ file, onChange = () => {}, retryMs = 5000 }) {
    Object.assign(this, { file, onChange, retryMs }); this.pending = new Map(); this.n = 0; this.ws = null; this.ready = false; this.error = ''; this.stopped = true; this.blank();
    try { this.keys = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { this.keys = null; }
  }
  blank() { this.scene = ''; this.scenes = []; this.inputs = []; this.stream = run(false); this.record = run(false); this.replay = null; this.cam = null; }
  get status() { return { configured: !!this.keys, linked: this.ready, error: this.error, port: this.keys?.port ?? 4455, scenes: this.scenes, inputs: this.inputs.map((i) => i.name) }; }
  get view() { return { configured: !!this.keys, linked: this.ready, error: this.error, scene: this.scene, scenes: this.scenes, inputs: this.inputs, stream: { on: this.stream.on, for: spent(this.stream) }, record: { on: this.record.on, paused: this.record.paused, for: spent(this.record) }, replay: this.replay, cam: this.cam }; }

  start() { this.stopped = false; if (this.keys) this.connect().catch(() => this.later()); }
  stop() { this.stopped = true; clearTimeout(this.timer); this.drop(); }
  later() { clearTimeout(this.timer); if (this.stopped || !this.keys || this.refused) return; this.timer = setTimeout(() => this.start(), this.retryMs); this.timer.unref?.(); }
  drop() { const w = this.ws; this.ws = null; this.ready = false; this.blank(); w?.terminate(); }
  async link(port, password) {
    port = Number(port); if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Le port est un nombre, 4455 en général');
    const before = this.keys; this.stopped = false; clearTimeout(this.timer); this.drop(); this.refused = false; this.keys = { port, password: String(password ?? '') };
    try { await this.connect(); } catch (e) { this.drop(); this.keys = before; if (before) this.later(); throw e; }
    fs.writeFileSync(this.file, JSON.stringify(this.keys), { mode: 0o600 });
  }
  unlink() { clearTimeout(this.timer); this.drop(); this.keys = null; this.error = ''; this.refused = false; fs.rmSync(this.file, { force: true }); this.onChange(); }

  connect() {
    if (this.ws) return Promise.resolve();
    const ws = this.ws = new WebSocket(`ws://127.0.0.1:${this.keys.port}`, { handshakeTimeout: 4000, maxPayload: 8e6 });
    return new Promise((resolve, reject) => {
      const fail = (m) => { this.error = m; reject(new Error(m)); };
      const wait = setTimeout(() => { fail('OBS ne répond pas'); ws.terminate(); }, 8000); wait.unref?.();
      ws.on('error', () => {});
      ws.on('close', (code) => {
        clearTimeout(wait);
        for (const p of this.pending.values()) { clearTimeout(p.timer); p.reject(new Error("OBS s'est fermé")); } this.pending.clear();
        this.refused = code === 4009; // mot de passe refusé : ne pas insister en boucle
        fail(this.refused ? 'OBS refuse le mot de passe' : "OBS n'est pas ouvert, ou son serveur WebSocket n'est pas activé");
        if (this.ws === ws) { this.ws = null; this.ready = false; this.blank(); this.onChange(); this.later(); }
      });
      ws.on('message', async (raw) => {
        let m; try { m = JSON.parse(raw); } catch { return; } const d = m.d ?? {};
        if (m.op === 0) ws.send(JSON.stringify({ op: 1, d: { rpcVersion: 1, eventSubscriptions: EVENTS, ...(d.authentication && { authentication: sha(sha(this.keys.password + d.authentication.salt) + d.authentication.challenge) }) } }));
        if (m.op === 2) { try { await this.load(); if (this.ws !== ws) return; clearTimeout(wait); this.ready = true; this.error = ''; resolve(); this.onChange(); } catch (e) { fail(e.message); ws.terminate(); } }
        if (m.op === 5) this.event(d.eventType, d.eventData ?? {});
        if (m.op === 7) { const p = this.pending.get(d.requestId); if (!p) return; this.pending.delete(d.requestId); clearTimeout(p.timer); d.requestStatus?.result ? p.resolve(d.responseData ?? {}) : p.reject(new Error(`OBS a refusé${d.requestStatus?.comment ? ` : ${d.requestStatus.comment}` : ''}`)); }
      });
    });
  }
  ask(requestType, requestData) {
    if (this.ws?.readyState !== 1) return Promise.reject(new Error("OBS n'est pas relié"));
    const requestId = String(++this.n);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(requestId); reject(new Error('OBS ne répond pas')); }, 6000);
      this.pending.set(requestId, { resolve, reject, timer }); this.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, ...(requestData && { requestData }) } }));
    });
  }
  async readScenes() { const s = await this.ask('GetSceneList'); this.scene = s.currentProgramSceneName ?? ''; this.scenes = [...s.scenes].sort((a, b) => b.sceneIndex - a.sceneIndex).map((x) => x.sceneName); }
  // Seules les sources qui ont du son acceptent la question du muet
  async readInputs() { const { inputs } = await this.ask('GetInputList'); this.inputs = (await Promise.all(inputs.map((i) => this.ask('GetInputMute', { inputName: i.inputName }).then((r) => ({ name: i.inputName, muted: !!r.inputMuted }), () => null)))).filter(Boolean); }
  async load() {
    const soft = (t) => this.ask(t).then((r) => !!r.outputActive, () => null);
    const [, , s, r, replay, cam] = await Promise.all([this.readScenes(), this.readInputs(), this.ask('GetStreamStatus'), this.ask('GetRecordStatus'), soft('GetReplayBufferStatus'), soft('GetVirtualCamStatus')]);
    this.stream = run(s.outputActive, s.outputDuration); this.record = run(r.outputActive, r.outputDuration, !!r.outputPaused); this.replay = replay; this.cam = cam;
  }
  event(type, d) {
    const again = (job) => job.then(() => this.onChange(), () => {});
    switch (type) {
      case 'CurrentProgramSceneChanged': this.scene = d.sceneName; break;
      case 'SceneListChanged': case 'SceneNameChanged': return again(this.readScenes());
      case 'InputCreated': case 'InputRemoved': case 'InputNameChanged': return again(this.readInputs());
      case 'CurrentSceneCollectionChanged': return again(this.load());
      case 'InputMuteStateChanged': { const i = this.inputs.find((x) => x.name === d.inputName); if (!i) return; i.muted = !!d.inputMuted; break; }
      case 'StreamStateChanged': if (!!d.outputActive !== this.stream.on) this.stream = run(d.outputActive); break;
      case 'RecordStateChanged': {
        const paused = /_PAUSED$/.test(d.outputState), resumed = /_RESUMED$/.test(d.outputState);
        if (paused) this.record = { ...this.record, on: true, base: spent(this.record), paused: true }; else if (resumed) this.record = { ...this.record, paused: false, at: Date.now() };
        else if (!!d.outputActive !== this.record.on) this.record = run(d.outputActive); break;
      }
      case 'ReplayBufferStateChanged': this.replay = !!d.outputActive; break;
      case 'VirtualcamStateChanged': this.cam = !!d.outputActive; break;
      default: return;
    }
    if (this.ready) this.onChange();
  }
  async act(cmd, name) {
    if (!this.keys) throw new Error('Relie OBS sur le PC, dans Extensions');
    if (!this.ready) throw new Error("OBS n'est pas ouvert sur le PC");
    switch (cmd) {
      case 'stream': await this.ask('ToggleStream'); return;
      case 'record': await this.ask('ToggleRecord'); return;
      case 'pause': if (!this.record.on) throw new Error("Aucun enregistrement en cours"); await this.ask('ToggleRecordPause'); return;
      case 'cam': await this.ask('ToggleVirtualCam'); return;
      case 'replay':
        if (this.replay === null) throw new Error('Active le tampon de relecture dans OBS : Paramètres, Sortie');
        if (!this.replay) { await this.ask('ToggleReplayBuffer'); return 'Clips prêts. Appuie encore après une action pour la garder.'; }
        await this.ask('SaveReplayBuffer'); return 'Clip enregistré';
      case 'scene': if (!name) throw new Error("Choisis une scène dans l'éditeur"); await this.ask('SetCurrentProgramScene', { sceneName: name }); return;
      case 'input': if (!name) throw new Error("Choisis une source dans l'éditeur"); await this.ask('ToggleInputMute', { inputName: name }); return;
      default: throw new Error('Commande inconnue');
    }
  }
}
