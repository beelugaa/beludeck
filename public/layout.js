// Place des boutons, calculée pareil sur le PC, le téléphone et le serveur.
// La grille est en demi-cases : un bouton normal en prend 2 sur 2. Les places sont gardées
// par nombre de boutons par ligne (pos[4] = à 4 par ligne), donc chaque sens a son rangement.
import { tr } from './i18n.js';
export const SPAN = { small: [1, 1], normal: [2, 2], wide: [4, 2], big: [4, 4] };
export const MAX_ROW = 120;
const span = (b) => SPAN[b.size] ?? SPAN.normal;

function board(W) {
  const taken = new Set();
  const each = (b, [c, r], f) => { const [w, h] = span(b); for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (f(`${x},${y}`) === false) return false; return true; };
  return {
    free: (b, at) => at[0] >= 0 && at[1] >= 0 && at[0] + span(b)[0] <= W && each(b, at, (k) => !taken.has(k)),
    put: (b, at) => { each(b, at, (k) => { taken.add(k); }); return at; },
  };
}
// Dans un dossier, la première case est toujours « Retour ». Ce bouton n'est pas enregistré : il est ajouté à l'affichage.
export const BACK = { id: 'retour', back: true, label: tr('Retour'), icon: { kind: 'set', name: 'chevron-left' }, color: 'creme', size: 'normal', logo: '', action: { type: 'back' } };
export const withBack = (list, inside) => (inside ? [BACK, ...list] : list);
const stepOf = (b) => (b.size === 'small' ? 1 : 2);
function firstFree(g, b, W, from) { const s = stepOf(b); for (let r = from + (s === 2 ? from % 2 : 0); ; r += s) for (let c = 0; c + span(b)[0] <= W; c += s) if (g.free(b, [c, r])) return [c, r]; }

// { id: [colonne, ligne] } pour tous les boutons d'un dossier
// Une page de plus est rangée comme un dossier au bout de l'écran d'accueil, mais ne s'y affiche pas
export const isPage = (b) => b.page === true || b.action?.type === 'page';
export const keys = (list) => list.filter((b) => !isPage(b));
export const pages = (list) => [null, ...list.filter(isPage).map((b) => b.id)]; // null : la première
export function turnTo(list, now, to) { const l = pages(list), i = Math.max(0, l.indexOf(now ?? null)); return l[(i + (to === 'prev' ? l.length - 1 : 1)) % l.length]; }
export function layout(list, cols) {
  const W = cols * 2, g = board(W), out = {}; let last = 0;
  if (list[0]?.back) {
    const at = (b) => b.pos?.[cols], rest = list.slice(1); out[BACK.id] = g.put(BACK, [0, 0]);
    // Rangement fait avant que « Retour » existe : tout se décale d'une case, dans le même ordre
    if (rest.some((b) => at(b) && at(b)[0] < 2 && at(b)[1] < 2)) { for (const b of [...rest].sort((a, b) => (at(a)?.[1] ?? 1e6) - (at(b)?.[1] ?? 1e6) || (at(a)?.[0] ?? 0) - (at(b)?.[0] ?? 0))) out[b.id] = g.put(b, firstFree(g, b, W, 0)); return out; }
    list = rest;
  }
  for (const b of list) { const p = b.pos?.[cols]; if (p && g.free(b, p)) { out[b.id] = g.put(b, p); last = Math.max(last, p[1]); } }
  for (const b of list) if (!out[b.id]) out[b.id] = g.put(b, firstFree(g, b, W, last));
  return out;
}

// Pose un bouton à une place : ceux qu'il recouvre prennent son ancienne place, ou la plus proche
export function settle(list, cols, id, at) {
  const W = cols * 2, old = layout(list, cols), me = list.find((b) => b.id === id);
  if (!me) return old;
  const want = at ?? old[id], [w] = span(me);
  const g = board(W), out = {}, spot = [Math.max(0, Math.min(W - w, want[0])), Math.max(0, Math.min(MAX_ROW, want[1]))];
  if (list[0]?.back) { out[BACK.id] = g.put(BACK, [0, 0]); if (me.back || !g.free(me, spot)) return old; } // la case « Retour » ne se prend pas
  out[id] = g.put(me, spot);
  const moved = [];
  for (const b of list) if (b !== me && !b.back) { if (g.free(b, old[b.id])) out[b.id] = g.put(b, old[b.id]); else moved.push(b); }
  moved.sort((a, b) => old[a.id][1] - old[b.id][1] || old[a.id][0] - old[b.id][0]);
  for (const b of moved) {
    const from = old[b.id], s = stepOf(b), dir = [old[id][0] + from[0] - out[id][0], old[id][1] + from[1] - out[id][1]];
    let best = g.free(b, dir) ? dir : g.free(b, old[id]) ? old[id] : null, score = Infinity;
    if (!best) for (let r = s === 2 ? from[1] % 2 : 0; r <= from[1] + 40; r += s) for (let c = 0; c + span(b)[0] <= W; c += s) {
      const d = Math.abs(c - from[0]) + Math.abs(r - from[1]) * 1.1 + (r < from[1] ? .5 : 0);
      if (d < score && g.free(b, [c, r])) { score = d; best = [c, r]; }
    }
    out[b.id] = g.put(b, best ?? firstFree(g, b, W, from[1]));
  }
  return out;
}
export function keepPlaces(list, cols, places) { for (const b of list) if (places[b.id] && !b.back) b.pos = { ...b.pos, [cols]: places[b.id] }; }
// Changer la taille d'un bouton pousse ses voisins, dans chaque rangement déjà fait
export function resize(list, id, size) {
  const b = list.find((x) => x.id === id); if (!b) return;
  const kept = Object.keys(b.pos ?? {}).map((cols) => [Number(cols), layout(list, Number(cols))[id]]); b.size = size;
  for (const [cols, at] of kept) keepPlaces(list, cols, settle(list, cols, id, at));
}

/* ---------- Dans la page ---------- */
export function setCells(grid, list, places) {
  for (const k of grid.querySelectorAll('.key')) { const b = list.find((x) => x.id === k.dataset.id), p = places[k.dataset.id]; if (b && p) { const [w, h] = span(b); k.style.gridArea = `${p[1] + 1} / ${p[0] + 1} / span ${h} / span ${w}`; } }
}
// Repère de la grille à l'écran, pour savoir quelle case est sous le doigt ou la souris
export function ruler(grid, list, places, key) {
  const b = list.find((x) => x.id === key.dataset.id), r = key.getBoundingClientRect(), [w] = span(b), style = getComputedStyle(grid);
  const ratio = parseFloat(style.getPropertyValue('--g')) / parseFloat(style.getPropertyValue('--u')), u = b.size === 'small' ? r.width / ((1 - ratio) / 2) : r.width / (w / 2 + (w / 2 - 1) * ratio);
  const pitch = u * (1 + ratio) / 2, scroll = grid.scrollTop, zoom = r.height / key.offsetHeight || 1;
  const x0 = r.left - places[b.id][0] * pitch, y0 = r.top - places[b.id][1] * pitch;
  const top = () => y0 - (grid.scrollTop - scroll) * zoom;
  return { pitch, cell: (x, y) => [Math.round((x - x0) / pitch), Math.round((y - top()) / pitch)], over: (x, y) => list.find((o) => { const [c, l] = places[o.id], [ow, oh] = span(o), fx = ((x - x0) / pitch - c) / ow, fy = ((y - top()) / pitch - l) / oh; return fx > .22 && fx < .78 && fy > .22 && fy < .78; }) };
}
