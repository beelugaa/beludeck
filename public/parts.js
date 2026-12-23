// Blocs Musique et Volume, dessinés pareil sur le téléphone et dans l'aperçu du PC.
import { glyph } from './keycap.js';
import { LOCALE } from './i18n.js';
export const NOW = '<span class="cover"></span><span class="words"><b></b><span></span></span><span class="bars" aria-hidden="true"><i></i><i></i><i></i></span><span class="line"><i></i></span>';
export function cover(node, tag) {
  if (node.dataset.a === tag) return; node.dataset.a = tag; node.style.backgroundImage = tag ? `url(/pochette?v=${tag})` : '';
  if (node.classList.contains('cover')) node.replaceChildren(...(tag ? [] : [glyph('music')]));
}
export const position = (m, seenAt) => (m ? Math.min(m.dur, m.pos + (m.playing ? (Date.now() - seenAt) / 1000 : 0)) : 0);
// Sans musique, le grand bloc de l'écran horizontal montre l'heure
const put = (n, text) => { if (n.textContent !== text) n.textContent = text; };
export function fillNow(node, m) {
  node.classList.toggle('playing', !!m?.playing); node.classList.toggle('idle', !m);
  const d = new Date();
  put(node.querySelector('b'), m ? m.title || 'Spotify' : d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }));
  put(node.querySelector('.words span'), m ? m.artist : d.toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }));
  cover(node.querySelector('.cover'), m?.art ?? '');
}
export function progress(node, m, seenAt) { const r = m?.dur ? position(m, seenAt) / m.dur : 0; node.querySelector('.line i').style.transform = `scaleX(${r.toFixed(4)})`; return r; }

/* Écran horizontal d'un téléphone : des lignes entières qui remplissent la hauteur,
   autant de boutons que possible, et le reste de la largeur pour la musique. */
export const isWide = (w, h) => h <= 480 && w > h;
export const BETWEEN = 16, HEAD = 42, SPACE = 12;

// Fond du deck : noir, une couleur, un dégradé ou une image. Pareil sur le téléphone et dans l'aperçu du PC.
export function fond(node, look, scope = node.parentElement) {
  const b = look.bg ?? { kind: 'none' }, i = node.firstElementChild ?? node.appendChild(document.createElement('i')); node.hidden = b.kind === 'none' || (b.kind === 'image' && !b.image);
  i.style.background = b.kind === 'color' ? b.a : b.kind === 'two' ? `linear-gradient(145deg, ${b.a}, ${b.b})` : b.kind === 'image' && b.image ? `center / cover url(/icones/${b.image})` : '';
  const image = b.kind === 'image'; node.style.setProperty('--flou', `${image ? b.blur : 0}px`); node.style.setProperty('--voile', image ? b.veil / 100 : 0); scope.style.setProperty('--alpha', `${look.alpha ?? 100}%`);
}
