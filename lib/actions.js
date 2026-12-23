// Traduit un bouton en commande, et l'état du PC en voyants sur les boutons.
import { barOf } from '../public/layout.js';
import os from 'node:os';
import path from 'node:path';
import { VK, MEDIA, MODIFIERS } from './keys.js';
import { walk } from './store.js';
import { EXTENSIONS, extOf, isOff, appOf, fullLogo } from '../public/ext.js';

const need = (v, m) => { if (!v) throw new Error(m); return v; };
const pause = (s) => new Promise((r) => setTimeout(r, s * 1000));
const FALLBACK = { mute: 'M', deafen: 'D' }; // raccourcis utilisés tant que Discord n'est pas relié
const vks = (keys) => keys.map((k) => VK[k]).join(',');

const isSpotify = (a) => a.type === 'appvolume' && a.process.toLowerCase() === 'spotify';
const isDiscord = (a) => a.type === 'appvolume' && /^discord(canary|ptb)?$/i.test(a.process);
// Renvoie parfois un petit texte à montrer sur le téléphone
export async function perform(a, ctx) {
  const { win, discord, store, obs } = ctx;
  need(!isOff(a, store.data.settings.ext), `Active l'extension ${EXTENSIONS[extOf(a)]} sur le PC, dans Extensions`);
  switch (a.type) {
    case 'hotkey':
      need(a.keys.some((k) => !MODIFIERS.includes(k)), "Choisis une touche pour ce raccourci dans l'éditeur");
      await win.run('keys', [vks(a.keys)]); return;
    case 'media': {
      if (a.cmd === 'like') return ctx.spotify.like();
      if (a.target === 'any') { await win.run('keys', [String(MEDIA[a.cmd])]); return; }
      const [cmd, value] = a.cmd === 'back' ? ['jump', '-15'] : a.cmd === 'forward' ? ['jump', '15'] : [a.cmd, ''];
      try { await win.run('media', [cmd, value]); } catch (e) {
        if (e.code !== 'NO_SPOTIFY' || cmd !== 'playpause') throw e;
        await win.run('open', ['spotify:', ''], 20000);
        return "J'ouvre Spotify. Lance un titre, le bouton prendra le relais.";
      }
      return;
    }
    // YouTube et les autres vidéos du navigateur : par les commandes multimédia que le navigateur donne à Windows
    case 'video': {
      if (a.cmd === 'open') { await win.run('open', ['https://www.youtube.com/', ''], 20000); return; }
      if (a.cmd === 'next' || a.cmd === 'prev') {
        const [ok, ...why] = (await (ctx.slowWin ?? win).run('skipvideo', [a.cmd], 30000)).split('\n'); if (ok === 'ok') return;
        ctx.note?.('video.txt', why.join('\n')); throw new Error(a.cmd === 'next' ? "La vidéo n'a pas changé. Garde l'onglet YouTube affiché dans ton navigateur." : 'Pas de vidéo précédente (YouTube ne le permet que dans une playlist)');
      }
      const [cmd, value] = a.cmd === 'back' ? ['jump', '-10'] : a.cmd === 'forward' ? ['jump', '10'] : [a.cmd, ''];
      try { await win.run('video', [cmd, value]); } catch (e) {
        if (e.code === 'MEDIA_REFUSED') throw new Error('Cette vidéo ne le permet pas (une pub, un direct, ou rien après)');
        if (e.code !== 'NO_VIDEO' || cmd !== 'playpause') throw e; await win.run('open', ['https://www.youtube.com/', ''], 20000); return "J'ouvre YouTube. Lance une vidéo, le bouton prendra le relais.";
      }
      return;
    }
    case 'kick': return ctx.kick.act(a);
    case 'discord':
      if (discord?.state.linked) return discord.act(a.cmd);
      need(FALLBACK[a.cmd], "Relie Discord dans l'éditeur pour utiliser ce bouton");
      await win.run('keys', [vks(['CTRL', 'ALT', 'SHIFT', FALLBACK[a.cmd]])]); return;
    case 'volume': await win.run('volume', [a.cmd, String(a.step / 100)]); return;
    case 'appvolume': if (isDiscord(a) && discord?.state.linked && store.data.settings.ext.discord) { await discord.volume(a.cmd, a.step); return; } if (isSpotify(a) && ctx.spotify?.linked && store.data.settings.ext.spotify) { await ctx.spotify.volume(a.cmd, a.step); return; } await win.run('appvolume', [need(a.process, "Choisis l'appli dans l'éditeur"), a.cmd, String(a.step / 100)]); return;
    case 'mic': await win.run('mic'); return;
    case 'lock': await win.run('lock'); return;
    case 'output': return `Sortie : ${await win.run('output')}`;
    case 'power': await win.run('power', [a.cmd]); return a.cmd === 'shutdown' ? 'Le PC s\'éteint' : a.cmd === 'restart' ? 'Le PC redémarre' : undefined;
    case 'text': await win.run('type', [need(a.text, "Écris le texte dans l'éditeur"), a.enter ? '1' : '0'], 20000); return;
    case 'sound': if (ctx.player) { const f = need(a.file, "Choisis un son dans l'éditeur"); await ctx.player.play(f, path.join(store.sounds, f), a.volume); return; } await win.run('sound', [path.join(store.sounds, need(a.file, "Choisis un son dans l'éditeur")), String(a.volume)]); return;
    case 'webhook': {
      need(a.url && a.message, "Ajoute le lien et le message dans l'éditeur");
      const r = await (ctx.fetch ?? fetch)(a.url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: a.message, allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(10000) });
      need(r.ok, `Discord a refusé le message (${r.status})`);
      return 'Message envoyé';
    }
    case 'url': await win.run('open', [need(a.url, "Ajoute le lien dans l'éditeur"), ''], 20000); return;
    case 'dir': await win.run('opendir', [need(a.path, "Choisis le dossier dans l'éditeur")], 20000); return;
    case 'app': {
      let mode = a.mode;
      if (mode === 'toggle') {
        need(a.process, "Indique le programme à fermer dans l'éditeur");
        mode = parseState(await win.run('state', [a.process])).running.has(a.process.toLowerCase()) ? 'close' : 'open';
      }
      if (mode === 'close') await win.run('close', [need(a.process, "Indique le programme à fermer dans l'éditeur"), a.force ? '1' : '0']);
      else await win.run('open', [need(a.path, "Choisis l'appli dans l'éditeur"), a.args], 20000);
      return;
    }
    case 'obs': return obs.act(a.cmd, a.name);
    case 'twitch': return ctx.twitch.act(a);
    // Medal se commande par ses raccourcis, ceux choisis dans ses réglages
    case 'medal':
      if (a.cmd === 'open') return ctx.openApp('medal');
      need(a.keys.some((k) => !MODIFIERS.includes(k)), "Choisis le raccourci de Medal dans l'éditeur");
      need(parseState(await win.run('state', ['Medal'])).running.has('medal'), "Medal n'est pas ouvert sur le PC");
      await win.run('keys', [vks(a.keys)]); return a.cmd === 'clip' ? 'Clip demandé à Medal' : undefined;
    case 'turn': throw new Error('Ce bouton se touche sur le téléphone');
    case 'preset': return ctx.loadPreset(need(a.id, "Choisis un preset dans l'éditeur"));
    case 'multi': {
      need(a.steps.length, "Ajoute des étapes dans l'éditeur");
      let said;
      for (const [i, s] of a.steps.entries()) {
        if (s.wait) await pause(s.wait);
        try { said = (await perform(s.action, ctx)) ?? said; } catch (e) { throw new Error(`Étape ${i + 1} : ${e.message}`); }
      }
      return said;
    }
    default: throw new Error('Ce bouton ne lance rien');
  }
}

export function watchedProcesses(buttons) {
  const s = new Set();
  walk(buttons, (b) => { if (b.action.type === 'app' && b.action.process) s.add(b.action.process); });
  return [...s];
}

export function parseState(raw) {
  const [vol = '-1', muted = '0', mic = '', on = '', front = '', media = '', video = ''] = raw.split('\n');
  const read = (x) => { try { return x.trim() ? JSON.parse(x) : null; } catch { return null; } }, m = read(media); // lecteur illisible : on fait sans
  return { volume: Number(vol), muted: muted === '1', mic: mic === '' ? null : mic === '1', running: new Set(on.split('|').filter(Boolean).map((x) => x.toLowerCase())), front: front.trim(), media: m, video: read(video) };
}

let last = null;
export function cpuLoad() {
  const t = os.cpus().reduce((s, c) => { const all = Object.values(c.times).reduce((x, y) => x + y, 0); return { all: s.all + all, idle: s.idle + c.times.idle }; }, { all: 0, idle: 0 });
  const load = last && t.all > last.all ? 1 - (t.idle - last.idle) / (t.all - last.all) : 0;
  last = t; return Math.max(0, Math.min(1, load));
}

function obsLight(a, o) {
  if (!o?.linked) return { sub: 'OBS fermé' };
  switch (a.cmd) {
    case 'stream': return { on: o.stream.on, tone: 'alert', sub: o.stream.on ? 'En direct' : 'Hors ligne' };
    case 'record': return { on: o.record.on, tone: 'alert', sub: o.record.paused ? 'En pause' : o.record.on ? 'En cours' : 'Arrêté' };
    case 'pause': return { on: o.record.paused, tone: 'live', sub: o.record.paused ? 'En pause' : '' };
    case 'replay': return { on: !!o.replay, tone: 'live', sub: o.replay ? 'Prêt' : 'Éteint' };
    case 'cam': return { on: !!o.cam, tone: 'live', sub: o.cam ? 'Active' : 'Éteinte' };
    case 'scene': return { on: !!a.name && o.scene === a.name, tone: 'live', sub: o.scene === a.name ? "À l'antenne" : '' };
    default: { const i = o.inputs.find((x) => x.name === a.name); return i ? { on: i.muted, tone: 'alert', sub: i.muted ? 'Coupé' : 'Actif', ...(i.muted && { icon: 'mic-off' }) } : { sub: 'Introuvable' }; }
  }
}

// Voyants : { idBouton: { on, tone, level, text, icon, art, left } }
export function lights(buttons, st, { discord, timers = new Map(), now = Date.now(), cpu = 0, gpu = null, obs = null, ext = null, spotify = null, twitch = null, kick = null, playing = [], preset = '' } = {}) {
  const out = {}; const pct = (v) => `${Math.round(v * 100)} %`;
  const ram = 1 - os.freemem() / os.totalmem();
  const gauge = (v, text = pct) => (v === null || v === undefined ? { text: '–' } : { text: text(v), level: v });
  const widgets = { clock: () => ({ clock: true }), cpu: () => gauge(cpu), ram: () => gauge(ram), gpu: () => gauge(gpu?.use), vram: () => gauge(gpu?.vram), gputemp: () => gauge(gpu?.temp == null ? null : Math.min(1, gpu.temp / 100), () => `${Math.round(gpu.temp)} °C`) };
  walk(buttons, ({ id, action: a }) => {
    if (ext && isOff(a, ext)) return;
    const m = a.type === 'media' && a.target !== 'any' ? st.media : null;
    if (a.type === 'volume' && a.cmd === 'mute') out[id] = { on: st.muted, tone: 'alert', sub: st.muted ? 'Son coupé' : 'Son actif' };
    else if (a.type === 'volume' && st.volume >= 0) out[id] = { level: st.volume, sub: pct(st.volume) };
    else if (isDiscord(a) && discord?.linked && Number.isFinite(discord.volume)) out[id] = a.cmd === 'mute' ? { on: !discord.volume, tone: 'alert', sub: discord.volume ? 'Son actif' : 'Son coupé' } : { level: Math.min(1, discord.volume / 200), sub: pct(discord.volume / 100) };
    else if (isSpotify(a) && spotify?.linked && spotify.volume !== null) out[id] = a.cmd === 'mute' ? { on: !spotify.volume, tone: 'alert', sub: spotify.volume ? 'Son actif' : 'Son coupé' } : { level: spotify.volume / 100, sub: pct(spotify.volume / 100) };
    else if (a.type === 'mic' && st.mic !== null) out[id] = { on: st.mic, tone: 'alert', sub: st.mic ? 'Coupé' : 'Actif', ...(st.mic && { icon: 'mic-off' }) };
    else if (a.type === 'discord' && discord?.linked) out[id] = a.cmd === 'share' ? { on: discord.sharing, tone: 'alert', sub: discord.sharing ? 'En partage' : '' } : a.cmd === 'hangup' ? { on: !!discord.channel, tone: 'live', sub: discord.channel ?? 'Hors vocal' } : { on: a.cmd === 'mute' ? discord.mute : discord.deaf, tone: 'alert', sub: (a.cmd === 'mute' ? discord.mute : discord.deaf) ? 'Coupé' : 'Actif', ...((a.cmd === 'mute' ? discord.mute : discord.deaf) && { icon: a.cmd === 'mute' ? 'mic-off' : 'headphone-off' }) };
    else if (a.type === 'app' && a.process) out[id] = { on: st.running.has(a.process.toLowerCase()), tone: 'live', sub: st.running.has(a.process.toLowerCase()) ? 'Ouvert' : 'Fermé' };
    else if (m && a.cmd === 'playpause') out[id] = { icon: m.playing ? 'pause' : 'play', art: true, sub: [m.title, m.artist].filter(Boolean).join(', ') };
    else if (a.type === 'media' && a.cmd === 'like') out[id] = spotify?.linked ? { on: !!spotify.liked, tone: 'live', sub: spotify.liked === null ? '' : spotify.liked ? 'Titre liké' : 'Pas liké' } : { sub: 'Pas relié' };
    else if (a.type === 'sound' && a.file && playing.includes(a.file)) out[id] = { on: true, tone: 'live', sub: 'En cours' };
    else if (a.type === 'panel' && a.show === 'twitch' && twitch?.linked) out[id] = twitch.live ? { on: true, tone: 'live', sub: `${twitch.live.viewers} spectateur${twitch.live.viewers > 1 ? 's' : ''}` } : { sub: 'Hors ligne' };
    else if (a.type === 'panel' && a.show === 'kick' && kick?.linked) out[id] = kick.live ? { on: true, tone: 'live', sub: `${kick.live.viewers} spectateur${kick.live.viewers > 1 ? 's' : ''}` } : { sub: 'Hors ligne' };
    else if (st.video && ((a.type === 'video' && a.cmd === 'playpause') || (a.type === 'panel' && a.show === 'video'))) out[id] = { ...(a.type === 'video' && { icon: st.video.playing ? 'pause' : 'play' }), on: st.video.playing, tone: 'live', sub: st.video.title };
    else if (m && a.cmd === 'shuffle') out[id] = { on: m.shuffle, tone: 'live', sub: m.shuffle ? 'Activé' : 'Désactivé' };
    else if (m && a.cmd === 'repeat') out[id] = { on: m.repeat !== 'None', tone: 'live', sub: { None: 'Désactivé', Track: 'Ce titre' }[m.repeat] ?? 'Tout', ...(m.repeat === 'Track' && { icon: 'repeat-1' }) };
    else if (a.type === 'preset' && a.id) out[id] = { on: preset === a.id, tone: 'live', sub: preset === a.id ? 'Chargé' : '' };
    else if (a.type === 'obs') { const l = obsLight(a, obs); if (l) out[id] = l; }
    else if (a.type === 'panel' && a.show === 'voice' && discord?.channel) out[id] = { on: true, tone: 'live', sub: discord.channel };
    else if (a.type === 'widget') { const w = widgets[a.show]; if (w) out[id] = w(); }
    else if (a.type === 'timer' && timers.has(id)) out[id] = { on: true, tone: 'live', left: Math.max(0, Math.round((timers.get(id).end - now) / 1000)), level: Math.max(0, Math.min(1, (timers.get(id).end - now) / (a.minutes * 60000))) };
  });
  return out;
}

// Dossier à ouvrir tout seul selon l'appli au premier plan : chemin d'identifiants, ou null
export function autoFolder(buttons, front, trail = []) {
  if (!front) return null;
  for (const b of buttons) if (b.children) {
    const here = [...trail, b.id];
    const deep = autoFolder(b.children, front, here); if (deep) return deep;
    if (b.action.auto && b.action.auto.toLowerCase() === front.toLowerCase()) return here;
  }
  return null;
}

// Bouton d'appli : le logo est l'icône. Autres boutons : petit logo à côté du symbole.
export const withLogo = (b, logos) => {
  const name = appOf(b).toLowerCase(), file = name && logos[name];
  if (!file) return {};
  if (b.icon?.kind !== 'set' && ['app', 'folder'].includes(b.action.type)) return {}; // image choisie à la main
  return fullLogo(b) ? { icon: { kind: 'file', name: file } } : { badge: file };
};

// Demander un deuxième appui avant ce qui fait perdre quelque chose
const asks = (a) => (a.type === 'obs' && a.cmd === 'stream' ? 'always' : a.type === 'power' && ['shutdown', 'restart'].includes(a.cmd) ? 'always' : a.type === 'app' && a.force && a.mode !== 'open' ? (a.mode === 'close' ? 'always' : 'on')
  : a.type === 'multi' && a.steps.some((s) => asks(s.action)) ? 'always' : undefined);

// Ce que voit le téléphone : jamais les chemins, les liens ni les raccourcis
export const publicButtons = (list, logos, ext) => list.map((b) => ({
  id: b.id, label: b.label, icon: b.icon, ...withLogo(b, logos), color: b.color, size: b.size, pos: b.pos, confirm: asks(b.action),
  hold: ['volume', 'appvolume'].includes(b.action.type) && b.action.cmd !== 'mute',
  still: b.action.type === 'widget' && !barOf(b), ...(barOf(b) && { bar: barOf(b) }), ...(b.face && { face: b.face }), long: !!b.long, ...(b.action.type === 'page' && { page: true }), ...(b.action.type === 'turn' && { turn: b.action.to }), ...(b.action.type === 'panel' && { panel: b.action.show }), ...(b.action.type === 'discord' && b.action.cmd === 'share' && { share: true }), ...(ext && isOff(b.action, ext) && { off: true }), confirmLong: b.long && !!asks(b.long),
  ...(b.children && { children: publicButtons(b.children, logos, ext) }),
}));

export const showsGpu = (buttons) => { let yes = false; walk(buttons, (b) => { if (b.action.type === 'widget' && ['gpu', 'gputemp', 'vram'].includes(b.action.show)) yes = true; }); return yes; };
