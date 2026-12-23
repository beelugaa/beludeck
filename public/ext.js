// Extensions intégrées. Une nouvelle installation démarre sans aucune ; chacun active ce qu'il utilise.
// Fichier partagé entre le serveur, l'éditeur et le téléphone.
export const EXTENSIONS = { spotify: 'Spotify', discord: 'Discord', youtube: 'YouTube', twitch: 'Twitch', kick: 'Kick', sounds: 'Table de sons', obs: 'OBS', medal: 'Medal', cat: 'Petit chat' };
export const PANELS = { music: 'spotify', voice: 'discord', twitch: 'twitch', sounds: 'sounds', obs: 'obs', video: 'youtube', kick: 'kick', notes: 'discord', mixer: '' }; // écran du téléphone : extension dont il dépend
export function extOf(a) {
  if (a?.type === 'media') return a.target === 'any' ? null : 'spotify';
  if (a?.type === 'discord' || a?.type === 'webhook') return 'discord';
  if (a?.type === 'video') return 'youtube';
  if (['obs', 'twitch', 'medal', 'kick'].includes(a?.type)) return a.type;
  if (a?.type === 'widget' && a.show === 'music') return 'spotify';
  if (a?.type === 'panel') return PANELS[a.show] || null;
  return null;
}
export const isOff = (a, ext) => { const e = extOf(a); return !!e && !ext?.[e]; };

// Ce qui se sert d'une extension dans le deck : le bouton lui-même, son appui long ou une étape de sa suite
const steps = (a, id) => a?.type === 'multi' && (a.steps ?? []).some((s) => extOf(s.action) === id);
export function usedBy(list, id, out = []) { for (const b of list) { if ([b.action, b.long].some((a) => extOf(a) === id || steps(a, id))) out.push(b); if (b.children) usedBy(b.children, id, out); } return out; }
// Le même deck sans l'extension. Une suite ou un appui long perd seulement ce qui en dépend.
export function without(list, id) {
  const trim = (a) => (steps(a, id) ? { ...a, steps: a.steps.filter((s) => extOf(s.action) !== id) } : a), gone = (a) => extOf(a) === id || (a?.type === 'multi' && !a.steps.length);
  return list.flatMap((b) => {
    const hit = steps(b.action, id), action = trim(b.action); if (extOf(action) === id || (hit && gone(action))) return [];
    const o = { ...b, action }; if (b.long) { const cut = steps(b.long, id); o.long = trim(b.long); if (extOf(o.long) === id || (cut && gone(o.long))) delete o.long; }
    if (b.children) o.children = without(b.children, id); return [o];
  });
}

// Appli dont un bouton doit montrer la vraie icône. « - » : l'utilisateur n'en veut pas.
export const APPS = { spotify: 'Spotify', discord: 'Discord', twitch: 'Twitch', obs: 'OBS Studio', medal: 'Medal', youtube: 'YouTube', kick: 'Kick' };
export function appOf(b) {
  if (b.logo === '-') return ''; if (b.logo) return b.logo; const a = b.action ?? {};
  return APPS[extOf(a)] ?? (a.type === 'app' || a.type === 'appvolume' ? a.process ?? '' : '');
}
// L'icône de l'appli prend toute la place quand le bouton est cette appli ; sinon elle se met dans le coin.
export const fullLogo = (b) => b.icon?.kind === 'set' && ((b.action?.type === 'folder' && b.face === 'icon' && !!b.logo && b.logo !== '-') || (b.action?.type === 'app') || (b.action?.type === 'panel' && ['twitch', 'obs', 'video', 'kick'].includes(b.action.show)) || (['medal', 'video'].includes(b.action?.type) && b.action.cmd === 'open'));
