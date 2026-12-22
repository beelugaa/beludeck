// Blocs Musique et Volume, dessinés pareil sur le téléphone et dans l'aperçu du PC.
import { glyph } from './keycap.js';
export const NOW = '<span class="cover"></span><span class="words"><b></b><span></span></span><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="line"><i></i></span>';
export function cover(node, tag) {
  if (node.dataset.a === tag) return; node.dataset.a = tag; node.style.backgroundImage = tag ? `url(/pochette?v=${tag})` : '';
  if (node.classList.contains('cover')) node.replaceChildren(...(tag ? [] : [glyph('music')]));
}
export const position = (m, seenAt) => (m ? Math.min(m.dur, m.pos + (m.playing ? (Date.now() - seenAt) / 1000 : 0)) : 0);
// Sans musique, le grand bloc de l'écran horizontal montre l'heure
export function fillNow(node, m) {
  node.classList.toggle('playing', !!m?.playing); node.classList.toggle('idle', !m);
  const d = new Date();
  node.querySelector('b').textContent = m ? m.title || 'Spotify' : d.toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' });
  node.querySelector('.words span').textContent = m ? m.artist : d.toLocaleDateString('fr-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  cover(node.querySelector('.cover'), m?.art ?? '');
}
export function progress(node, m, seenAt) { const r = m?.dur ? position(m, seenAt) / m.dur : 0; node.querySelector('.line i').style.width = `${r * 100}%`; return r; }

/* Écran horizontal d'un téléphone : des lignes entières qui remplissent la hauteur,
   autant de boutons que possible, et le reste de la largeur pour la musique. */
export const isWide = (w, h) => h <= 480 && w > h;
export const BETWEEN = 16, HEAD = 42, SPACE = 12;
