// Configuration du deck : lecture, validation, écriture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { VK, MODIFIERS, MEDIA } from './keys.js';
import { EXTENSIONS, PANELS } from '../public/ext.js';
import { KINDS } from '../public/phone.js';
import { MAX_ROW, settle, keepPlaces, resize, keys, isPage, withBack, barOf, barSizes } from '../public/layout.js';

export const COLORS = ['creme', 'corail', 'moutarde', 'menthe', 'ciel', 'lilas', 'ardoise'];
const scrypt = promisify(crypto.scrypt);
export const SIZES = ['small', 'normal', 'wide', 'big'];
const newId = () => crypto.randomBytes(6).toString('hex');
const text = (v, max) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const fail = (m) => { throw new Error(m); };
const oneOf = (v, list, what) => (list.includes(v) ? v : fail(`${what} invalide`));
const step = (v) => Math.min(50, Math.max(1, Math.round(Number(v) || 5)));
// Un seul émoji, rien d'autre
export const isEmoji = (v) => typeof v === 'string' && v.length <= 24 && [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(v)].length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[\d#*]\uFE0F?\u20E3/u.test(v) && !/[<>&"'\w\s]/.test(v.replace(/^[\d#*]\uFE0F?\u20E3$/u, ''));
export const processName = (v) => {
  const p = text(v, 100).replace(/\.exe$/i, '');
  if (/[\\/:*?"<>|]/.test(p)) fail('Nom de programme invalide');
  return p;
};

const SOUND = /^[a-f0-9]{16}\.(mp3|wav|ogg)$/;
const LONGABLE = ['hotkey', 'media', 'mic', 'app', 'dir', 'url', 'lock', 'discord', 'text', 'power', 'output', 'sound', 'webhook', 'multi', 'obs', 'twitch', 'preset', 'medal', 'video', 'kick'];
const number = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };

export function cleanAction(a, inside = false) {
  if (inside && !(LONGABLE.includes(a?.type) || a?.type === 'volume' || a?.type === 'appvolume')) fail('Action impossible ici');
  switch (a?.type) {
    case 'folder': return { type: 'folder', auto: processName(a.auto) };
    case 'hotkey': {
      const keys = Array.isArray(a.keys) ? a.keys.slice(0, 5) : [];
      if (!keys.every((k) => Object.hasOwn(VK, k))) fail('Touche inconnue');
      const mods = MODIFIERS.filter((m) => keys.includes(m));
      return { type: 'hotkey', keys: [...mods, ...keys.filter((k) => !MODIFIERS.includes(k)).slice(0, 1)] };
    }
    case 'media': {
      const target = a.target === 'any' ? 'any' : 'spotify';
      return { type: 'media', target, cmd: oneOf(a.cmd, target === 'any' ? Object.keys(MEDIA) : ['playpause', 'next', 'prev', 'stop', 'shuffle', 'repeat', 'back', 'forward', 'like'], 'Commande') };
    }
    case 'discord': return { type: 'discord', cmd: oneOf(a.cmd, ['mute', 'deafen', 'hangup', 'share'], 'Commande') };
    case 'volume': return { type: 'volume', cmd: oneOf(a.cmd, ['up', 'down', 'mute'], 'Commande'), step: step(a.step) };
    case 'appvolume': return { type: 'appvolume', cmd: oneOf(a.cmd, ['up', 'down', 'mute'], 'Commande'), step: step(a.step), process: processName(a.process) };
    case 'mic': case 'lock': case 'output': return { type: a.type };
    case 'app': return { type: 'app', mode: oneOf(a.mode, ['open', 'close', 'toggle'], 'Mode'), path: text(a.path, 500), args: text(a.args, 500), process: processName(a.process), force: !!a.force };
    case 'dir': return { type: 'dir', path: text(a.path, 500).replace(/"/g, '') };
    case 'url': {
      const url = text(a.url, 1000);
      if (url && !/^https?:\/\/[^\s"]+$/i.test(url)) fail('Le lien doit commencer par http:// ou https://');
      return { type: 'url', url };
    }
    case 'text': return { type: 'text', text: String(a.text ?? '').slice(0, 2000), enter: !!a.enter };
    case 'power': return { type: 'power', cmd: oneOf(a.cmd, ['sleep', 'screenoff', 'shutdown', 'restart'], 'Commande') };
    case 'sound': return { type: 'sound', file: SOUND.test(a.file ?? '') ? a.file : '', name: text(a.name, 80), volume: number(a.volume, 0, 100, 80) };
    case 'webhook': {
      const url = text(a.url, 300);
      if (url && !/^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(url)) fail('Colle un lien de webhook Discord complet');
      return { type: 'webhook', url, message: String(a.message ?? '').slice(0, 1900) };
    }
    case 'obs': return { type: 'obs', cmd: oneOf(a.cmd, ['stream', 'record', 'pause', 'replay', 'cam', 'scene', 'input'], 'Commande'), name: String(a.name ?? '').slice(0, 200) };
    case 'twitch': return { type: 'twitch', cmd: oneOf(a.cmd, ['clip', 'marker', 'title', 'say'], 'Commande'), title: text(a.title, 140), game: text(a.game, 100), text: text(a.text, 500) };
    case 'kick': return { type: 'kick', cmd: oneOf(a.cmd, ['title', 'say'], 'Commande'), title: text(a.title, 140), game: text(a.game, 100), text: text(a.text, 500) };
    case 'video': return { type: 'video', cmd: oneOf(a.cmd, ['playpause', 'next', 'prev', 'forward', 'back', 'open'], 'Commande') };
    case 'medal': { const cmd = oneOf(a.cmd, ['clip', 'record', 'shot', 'open'], 'Commande'); return { type: 'medal', cmd, keys: cmd === 'open' ? [] : cleanAction({ type: 'hotkey', keys: a.keys }).keys }; }
    case 'page': return { type: 'page' };
    case 'turn': return { type: 'turn', to: oneOf(a.to, ['next', 'prev'], 'Sens') };
    case 'preset': return { type: 'preset', id: /^[a-z0-9]{4,24}$/.test(a.id ?? '') ? a.id : '', name: text(a.name, 40) };
    case 'panel': return { type: 'panel', show: oneOf(a.show, Object.keys(PANELS), 'Écran') };
    case 'timer': return { type: 'timer', minutes: number(a.minutes, 0.1, 600, 5) };
    case 'widget': return { type: 'widget', show: oneOf(a.show, ['clock', 'cpu', 'ram', 'gpu', 'gputemp', 'vram', 'music', 'volume'], 'Affichage') };
    case 'multi': return { type: 'multi', steps: (Array.isArray(a.steps) ? a.steps : []).slice(0, 15).map((s) => {
      if (s?.action?.type === 'multi') fail('Une suite ne peut pas en contenir une autre');
      return { wait: number(s?.wait, 0, 60, 0), action: cleanAction(s?.action, true) };
    }) };
    default: return fail('Action inconnue');
  }
}

function cleanPlaces(pos) {
  const out = {};
  for (const [cols, p] of Object.entries(pos ?? {}).slice(0, 12)) if (/^([2-9]|[1-3]\d)$/.test(cols) && Array.isArray(p) && Number.isInteger(p[0]) && Number.isInteger(p[1]) && p[0] >= 0 && p[0] < cols * 2 && p[1] >= 0 && p[1] <= MAX_ROW) out[cols] = [p[0], p[1]];
  return out;
}

export function cleanButtons(list, depth = 0, seen = new Set()) {
  if (!Array.isArray(list)) fail('Configuration illisible');
  if (depth > 6) fail('Trop de dossiers imbriqués (5 maximum)');
  if (list.length > 60) fail('60 boutons maximum par dossier');
  return list.map((b) => {
    let id = /^[a-z0-9]{4,24}$/.test(b?.id) ? b.id : newId();
    if (seen.has(id)) id = newId();
    seen.add(id);
    const icon = b.icon?.kind === 'file' && /^[a-f0-9]{16}\.(png|jpg|webp|gif)$/.test(b.icon.name) ? { kind: 'file', name: b.icon.name } : b.icon?.kind === 'emoji' && isEmoji(b.icon.name) ? { kind: 'emoji', name: b.icon.name }
      : { kind: 'set', name: /^[a-z0-9-]{1,40}$/.test(b.icon?.name ?? '') ? b.icon.name : 'star' };
    const out = { id, label: text(b.label, 40), icon, color: COLORS.includes(b.color) ? b.color : 'creme', logo: b.logo === '-' ? '-' : processName(b.logo), size: SIZES.includes(b.size) ? b.size : 'normal', pos: cleanPlaces(b.pos), action: cleanAction(b.action) };
    const bar = barOf(out); if (bar) out.size = barSizes(bar).some(([v]) => v === b.size) ? b.size : 'full';
    if (b.face === 'icon' && out.action.type === 'folder') out.face = 'icon';
    if (b.long && LONGABLE.includes(out.action.type)) out.long = cleanAction(b.long, true);
    if (out.action.type === 'page' && depth) fail('Une page ne va pas dans un dossier');
    if (['folder', 'page'].includes(out.action.type)) out.children = cleanButtons(b.children ?? [], depth + 1, seen);
    return out;
  });
}

// Extension Jeux et « Voir un stream » retirés : leurs boutons partent, le reste du deck ne bouge pas
const isGame = (a) => a?.type === 'game' || (a?.type === 'panel' && ['games', 'stream'].includes(a.show));
const noGames = (list) => (Array.isArray(list) ? list : fail('Configuration illisible')).filter((x) => !isGame(x?.action)).map((x) => {
  const o = { ...x }; if (isGame(o.long)) delete o.long; for (const k of ['action', 'long']) if (o[k]?.type === 'multi') o[k] = { ...o[k], steps: (o[k].steps ?? []).filter((s) => !isGame(s?.action)) };
  if (o.children) o.children = noGames(o.children); return o;
});

// Decks des versions précédentes : logos évidents, et boutons Discord reliés directement
export function upgrade(buttons) {
  buttons = noGames(buttons);
  walk(buttons, (x) => {
    if (x.logo === undefined) x.logo = /discord/i.test(x.label) ? 'Discord' : x.action?.type === 'media' || /spotify/i.test(x.label) ? 'Spotify' : '';
    if (x.action?.type === 'hotkey' && x.logo === 'Discord') {
      const k = [...(x.action.keys ?? [])].sort().join('+');
      if (k === 'ALT+CTRL+M+SHIFT') x.action = { type: 'discord', cmd: 'mute' };
      if (k === 'ALT+CTRL+D+SHIFT') x.action = { type: 'discord', cmd: 'deafen' };
    }
  });
  return buttons;
}

const b = (label, icon, color, action, logo = '', children) => ({ id: newId(), label, icon: { kind: 'set', name: icon }, color, logo, action, ...(children && { children }) });
// Point de départ sans extension : seulement ce que Windows sait faire
export const defaultButtons = (name = (x) => x) => named(name, [
  b('Moins fort', 'volume-1', 'creme', { type: 'volume', cmd: 'down', step: 4 }),
  b('Muet', 'volume-x', 'corail', { type: 'volume', cmd: 'mute', step: 5 }),
  b('Plus fort', 'volume-2', 'creme', { type: 'volume', cmd: 'up', step: 4 }),
  b('Heure', 'clock', 'creme', { type: 'widget', show: 'clock' }),
  b('Processeur', 'cpu', 'ciel', { type: 'widget', show: 'cpu' }),
  b('Système', 'monitor', 'ciel', { type: 'folder' }, '', [
    b('Verrouiller', 'lock', 'corail', { type: 'lock' }),
    b('Capture', 'camera', 'ciel', { type: 'hotkey', keys: ['SHIFT', 'WIN', 'S'] }),
    b('Bureau', 'monitor', 'creme', { type: 'hotkey', keys: ['WIN', 'D'] }),
    b('Sortie son', 'speaker', 'moutarde', { type: 'output' }),
  ]),
]);
function named(name, list) { walk(list, (x) => { x.label = name(x.label); }); return list; }

export function walk(list, fn) { for (const x of list) { fn(x); if (x.children) walk(x.children, fn); } }

// Apparence partagée entre le PC, le téléphone et la tablette
const level = (v, max, def) => (Number.isInteger(v) && v >= 0 && v <= max ? v : def);
// Fond du deck. L'image est une de celles gardées dans data/icons, jamais un lien.
const percent = (v, def, max = 100) => (Number.isFinite(v) ? Math.round(Math.max(0, Math.min(max, v))) : def), hex = (v, def) => (/^#[0-9a-f]{6}$/i.test(v ?? '') ? v.toLowerCase() : def);
const cleanBg = (b) => ({ kind: ['color', 'two', 'image'].includes(b?.kind) ? b.kind : 'none', a: hex(b?.a, '#0b1d3a'), b: hex(b?.b, '#6a1b9a'), image: /^[a-f0-9]{16}\.(png|jpg|webp|gif)$/.test(b?.image ?? '') ? b.image : '', veil: percent(b?.veil, 30, 90), blur: percent(b?.blur, 0, 40) });
export const cleanLook = (l = {}) => ({ size: level(l?.size, 3, 2), gap: level(l?.gap, 2, 1), round: level(l?.round, 2, 1), style: ['dark', 'color', 'line'].includes(l?.style) ? l.style : 'dark', music: ['bottom', 'off'].includes(l?.music) ? l.music : 'top', volume: ['bottom', 'off'].includes(l?.volume) ? l.volume : 'top', names: l?.names !== false, glow: l?.glow !== false, alpha: percent(l?.alpha, 100), bg: cleanBg(l?.bg) });

// Écran d'un appareil : taille, et place de chaque zone, en pixels de cet appareil
export function cleanScreen(s) {
  const n = (v, min, max) => { if (!Number.isFinite(v) || v < min || v > max) fail('Écran invalide'); return Math.round(v); };
  const rect = (r) => ({ x: n(r?.x, -50, 5000), y: n(r?.y, -50, 5000), w: n(r?.w, 0, 5000), h: n(r?.h, 0, 5000) });
  return { w: n(s?.w, 200, 5000), h: n(s?.h, 200, 5000), grid: rect(s?.grid), music: s?.music ? rect(s.music) : null, volume: s?.volume ? rect(s.volume) : null, area: s?.area ? rect(s.area) : null, kind: KINDS.includes(s?.kind) ? s.kind : 'other', model: text(s?.model, 40), sw: n(s?.sw ?? s.w, 200, 5000), sh: n(s?.sh ?? s.h, 200, 5000), top: n(s?.top ?? 0, 0, 300) };
}

export const cleanSettings = (s) => ({ remote: !!s?.remote, lang: ['fr', 'en'].includes(s?.lang) ? s.lang : 'auto', ext: Object.fromEntries(Object.keys(EXTENSIONS).map((k) => [k, s?.ext?.[k] === true])) });
// Un deck d'avant les extensions se servait déjà de tout : elles restent actives
const oldSettings = (s) => cleanSettings({ ...s, ext: { ...Object.fromEntries(Object.keys(EXTENSIONS).map((k) => [k, true])), cat: false, ...s?.ext } }); // (celles ajoutées depuis aussi, sauf le chat, qui s'installe)
// Table de sons : les sons, et où ils sortent
export const cleanSounds = (l) => (Array.isArray(l) ? l : []).filter((s) => SOUND.test(s?.file ?? '')).slice(0, 120).map((s) => ({ id: /^[a-z0-9]{4,24}$/.test(s.id ?? '') ? s.id : newId(), name: text(s.name, 40) || 'Son', file: s.file, volume: number(s.volume, 0, 100, 80), color: COLORS.includes(s.color) ? s.color : 'moutarde' }));
export const cleanOut = (o) => ({ hear: o?.hear !== false, out: text(o?.out, 200), cable: text(o?.cable, 200), mic: text(o?.mic, 200) });

// L'éditeur du PC ne compte pas comme un appareil. Avant, seul son nom le disait.
const nickKey = (d) => [d.name.replace(/ \(.*$/, ''), ...[d.screen?.sw ?? d.screen?.w ?? 0, d.screen?.sh ?? d.screen?.h ?? 0].sort((a, b) => a - b)].join(' ');
const cleanNicks = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(-20).map(([k, v]) => [k.slice(0, 80), text(v, 30)]).filter(([, v]) => v));
const cleanSizes = (o) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).slice(-20).map(([k, v]) => [k.slice(0, 80), level(v, 3, 2)]));
const isPc = (d) => d.pc ?? d.name === 'Ce PC';
// Plusieurs téléphones et tablettes à la fois. Au-delà de 8, le plus ancien laisse sa place.
const MAX_PHONES = 8;
function fewPhones(list) { const phones = list.filter((d) => !isPc(d)).sort((a, b) => String(b.seen ?? b.added).localeCompare(String(a.seen ?? a.added))).slice(0, MAX_PHONES); return list.filter((d) => isPc(d) || phones.includes(d)); }
const cleanUid = (v) => (/^[a-f0-9]{24}$/.test(v ?? '') ? v : '');

// Presets : des decks entiers gardés sous un nom. « auto » retient le deck d'avant le dernier changement.
const cleanPresets = (l) => (Array.isArray(l) ? l : []).slice(0, 41).flatMap((p) => { try { return [{ id: /^[a-z0-9]{4,24}$/.test(p.id ?? '') ? p.id : newId(), name: text(p.name, 40) || 'Preset', at: text(p.at, 30), buttons: cleanButtons(upgrade(p.buttons)) }]; } catch { return []; } });

export class Store {
  constructor(dir, name) {
    this.name = name;
    this.dir = dir;
    this.icons = path.join(dir, 'icons');
    this.file = path.join(dir, 'config.json');
    this.accountFile = path.join(dir, 'compte.json'); // à part : le supprimer suffit en cas d'oubli du mot de passe
    this.sounds = path.join(dir, 'sons');
    fs.mkdirSync(this.icons, { recursive: true }); fs.mkdirSync(this.sounds, { recursive: true });
    if (fs.existsSync(this.file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        this.data = { buttons: cleanButtons(upgrade(raw.buttons)), settings: oldSettings(raw.look?.cat === true && raw.settings ? { ...raw.settings, ext: { cat: true, ...raw.settings.ext } } : raw.settings), look: cleanLook(raw.look), devices: fewPhones(Array.isArray(raw.devices) ? raw.devices.filter((d) => !d.temp) : []), logos: raw.logos ?? {}, sounds: cleanSounds(raw.sounds), soundOut: cleanOut(raw.soundOut), nicks: cleanNicks(raw.nicks), sizes: cleanSizes(raw.sizes), presets: cleanPresets(raw.presets), preset: text(raw.preset, 24) };
      } catch (e) {
        // On garde l'original de côté plutôt que de l'écraser
        const copy = `${this.file}.abime-${Date.now()}`;
        fs.copyFileSync(this.file, copy);
        console.error(`Configuration illisible (${e.message}). Copie gardée ici : ${copy}`);
      }
    }
    if (!this.data) { this.data = { buttons: cleanButtons(defaultButtons(this.name)), settings: cleanSettings(), look: cleanLook(), devices: [], logos: {}, sounds: [], soundOut: cleanOut(), nicks: {}, sizes: {}, presets: [], preset: '' }; this.save(); }
  }
  save() {
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  setScreen(id, raw) {
    const d = this.data.devices.find((x) => x.id === id), screen = cleanScreen(raw);
    if (!d || JSON.stringify(d.screen) === JSON.stringify(screen)) return false;
    // Garder aussi l'autre sens, pour pouvoir le modifier sans tourner le téléphone
    if (d.screen && (d.screen.w > d.screen.h) !== (screen.w > screen.h)) d.other = d.screen;
    d.screen = screen; d.seen = new Date().toISOString(); this.save(); return true;
  }
  // La taille des boutons est propre à chaque appareil ; tout le reste est commun
  sizeOf(d) { return this.data.sizes[nickKey(d)] ?? this.data.look.size; }
  lookFor(id) { const d = this.data.devices.find((x) => x.id === id); return d && !isPc(d) ? { ...this.data.look, size: this.sizeOf(d) } : this.data.look; }
  setSize(id, size) { const d = this.data.devices.find((x) => x.id === id && !isPc(x)); if (!d) return false; this.data.sizes[nickKey(d)] = level(size, 3, 2); this.save(); return true; }
  // Belu'Deck ajouté à l'écran d'accueil : la page du navigateur, sur le même appareil, ne sert plus
  dropTab(id, online) { const d = this.data.devices.find((x) => x.id === id); if (!d || !/\(/.test(d.name)) return; const k = nickKey(d), n = this.data.devices.length; this.data.devices = this.data.devices.filter((x) => x === d || isPc(x) || online.has(x.id) || /\(/.test(x.name) || nickKey(x) !== k); if (n !== this.data.devices.length) this.save(); }
  setLook(l) { this.data.look = cleanLook({ ...this.data.look, ...l }); this.save(); return this.data.look; }
  // Depuis le téléphone : taille et place d'un bouton, rien d'autre
  arrange(id, { size, cols, at }) {
    const seek = (list, inside = false) => { if (list.some((x) => x.id === id)) return withBack(keys(list), inside); for (const x of list) if (x.children) { const r = seek(x.children, !isPage(x)); if (r) return r; } return null; };
    const list = seek(this.data.buttons); if (!list?.some((x) => x.id === id && !x.back)) fail("Ce bouton n'existe plus");
    const bar = barOf(list.find((x) => x.id === id)); if (bar ? barSizes(bar).some(([v]) => v === size) : SIZES.includes(size)) resize(list, id, size);
    if (Number.isInteger(cols) && cols >= 2 && cols <= 39 && Array.isArray(at) && at.every(Number.isInteger)) keepPlaces(list, cols, settle(list, cols, id, [at[0], at[1]]));
    this.save();
  }
  savePreset(name, id) {
    const old = id && this.data.presets.find((p) => p.id === id), n = text(name, 40) || old?.name; if (!n) fail('Donne un nom à ce preset');
    if (id && !old) fail("Ce preset n'existe plus"); if (!old && this.data.presets.filter((p) => p.id !== 'auto').length >= 40) fail('40 presets maximum');
    const p = { id: old?.id ?? newId(), name: n, at: new Date().toISOString(), buttons: structuredClone(this.data.buttons) }; if (old) Object.assign(old, p); else this.data.presets.push(p); this.data.preset = p.id; this.save(); return p;
  }
  renamePreset(id, name) { const p = this.data.presets.find((x) => x.id === id), n = text(name, 40); if (p && n) { p.name = n; this.save(); } }
  removePreset(id) { this.data.presets = this.data.presets.filter((p) => p.id !== id); if (this.data.preset === id) this.data.preset = ''; this.save(); }
  loadPreset(id) {
    const p = this.data.presets.find((x) => x.id === id); if (!p) fail("Ce preset n'existe plus"); const next = structuredClone(p.buttons), now = structuredClone(this.data.buttons);
    // Si le deck actuel n'est enregistré nulle part, on le garde de côté
    const kept = JSON.stringify(now), safe = this.data.presets.some((x) => JSON.stringify(x.buttons) === kept); if (!safe) { this.data.presets = this.data.presets.filter((x) => x.id !== 'auto'); this.data.presets.push({ id: 'auto', name: 'Deck précédent', at: new Date().toISOString(), buttons: now }); }
    this.data.buttons = next; this.data.preset = id; this.save(); return p.name;
  }
  setButtons(list) { this.data.buttons = cleanButtons(list); this.save(); return this.data.buttons; }
  find(id) { let r = null; walk(this.data.buttons, (x) => { if (x.id === id) r = x; }); return r; }
  addIcon(buf, ext) { return this.addFile(this.icons, buf, ext); }
  addSound(buf, ext) { return this.addFile(this.sounds, buf, ext); }
  addFile(dir, buf, ext) {
    const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}.${ext}`;
    fs.writeFileSync(path.join(dir, name), buf);
    return name;
  }
  get account() { try { return JSON.parse(fs.readFileSync(this.accountFile, 'utf8')); } catch { return null; } }
  // replace : mot de passe oublié ou changé, demandé depuis le PC
  async createAccount(user, password, replace = false) {
    const name = text(user, 40);
    if (!name) fail('Choisis un pseudo');
    if (typeof password !== 'string' || password.length < 8 || password.length > 200) fail('Le mot de passe doit faire au moins 8 caractères');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scrypt(password, salt, 32)).toString('hex');
    const body = JSON.stringify({ user: name, salt, hash }, null, 2);
    if (replace) { fs.writeFileSync(`${this.accountFile}.tmp`, body); fs.renameSync(`${this.accountFile}.tmp`, this.accountFile); } else fs.writeFileSync(this.accountFile, body, { flag: 'wx' });
    this.data.devices = []; this.save(); // nouveau compte : les anciennes connexions tombent
  }
  async checkLogin(user, password) {
    const a = this.account; if (!a) return false;
    const h = await scrypt(String(password ?? '').slice(0, 200), a.salt, 32);
    return crypto.timingSafeEqual(h, Buffer.from(a.hash, 'hex')) && text(user, 40).toLowerCase() === a.user.toLowerCase();
  }
  // Seule l'empreinte du jeton est gardée sur le disque
  static hash(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
  // temp : connexion sans « Rester connecté », oubliée au redémarrage du deck ou après 12 h
  // uid : identifiant du navigateur. Le même appareil qui se reconnecte remplace son ancienne connexion.
  addDevice(name, temp = false, pc = false, uid = '') {
    const token = crypto.randomBytes(32).toString('hex');
    const label = text(name, 40) || 'Appareil', me = cleanUid(uid);
    if (me) this.data.devices = this.data.devices.filter((d) => d.uid !== me && !(!pc && !d.uid && !isPc(d) && d.name === label));
    this.data.devices.push({ id: newId(), name: label, ...(me && { uid: me }), hash: Store.hash(token), added: new Date().toISOString(), pc, ...(temp && { temp: true }) });
    this.data.devices = fewPhones(this.data.devices); this.save();
    return token;
  }
  deviceFor(token) { if (!token || !fs.existsSync(this.accountFile)) return null; const h = Store.hash(token); return this.data.devices.find((d) => d.hash === h && !(d.temp && Date.now() - Date.parse(d.added) > 12 * 3600000)) ?? null; }
  // Nom choisi pour un appareil. Il est retenu par modèle et taille d'écran : il revient même après une reconnexion.
  nickOf(d) { return this.data.nicks[nickKey(d)] ?? ''; }
  rename(id, name) { const d = this.data.devices.find((x) => x.id === id && !isPc(x)); if (!d) fail("Cet appareil n'est plus connecté"); const n = text(name, 30).trim(), k = nickKey(d); if (n) this.data.nicks[k] = n; else delete this.data.nicks[k]; this.save(); return n; }
  removeDevice(id) { this.data.devices = this.data.devices.filter((d) => d.id !== id); this.save(); }
}
