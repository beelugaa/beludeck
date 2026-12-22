// Guide « Sur l'écran d'accueil », adapté à l'appareil et au navigateur.
import { glyph } from './keycap.js';
import { standalone } from './login.js';
const ua = navigator.userAgent;
const ipad = /iPad/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const iphone = /iPhone|iPod/.test(ua), android = /Android/.test(ua), tab = android && !/Mobile/.test(ua);
const full = 'Ouvre l\'icône Belu\'Deck : c\'est en plein écran. Reconnecte-toi une fois si c\'est demandé.';
const short = 'Ouvre l\'icône Belu\'Deck. Si la barre du navigateur reste visible, touche ••• puis Plein écran : le deck s\'en souviendra.';
const GUIDES = {
  iphone: ['ton iPhone', [['share', 'Dans Safari, touche Partager, en bas de l\'écran. Si tu ne le vois pas, touche d\'abord •••.'], ['square-plus', 'Fais défiler et choisis « Sur l\'écran d\'accueil ».'], ['check', 'Laisse « Ouvrir comme app web » activé si tu le vois, puis touche Ajouter.'], ['smartphone', full]]],
  ipad: ['ton iPad', [['share', 'Dans Safari, touche Partager, en haut à droite.'], ['square-plus', 'Choisis « Sur l\'écran d\'accueil ». Il peut être sous « Plus ».'], ['check', 'Laisse « Ouvrir comme app web » activé si tu le vois, puis touche Ajouter.'], ['tablet', full]]],
  firefox: [`${tab ? 'ta tablette' : 'ton téléphone'}`, [['ellipsis-vertical', 'Dans Firefox, touche les trois points.'], ['square-plus', 'Choisis « Ajouter à l\'écran d\'accueil ». Il peut être sous « Plus ».'], ['check', 'Confirme avec Ajouter.'], ['smartphone', short]]],
  chrome: [`${tab ? 'ta tablette' : 'ton téléphone'}`, [['ellipsis-vertical', 'Touche les trois points, en haut à droite.'], ['square-plus', 'Choisis « Ajouter à l\'écran d\'accueil ».'], ['check', 'Confirme avec Ajouter ou Créer un raccourci.'], ['smartphone', short]]],
  samsung: [`${tab ? 'ta tablette' : 'ton téléphone'} Samsung`, [['menu', 'Touche le menu à trois traits, en bas à droite.'], ['square-plus', 'Choisis « Ajouter la page à », puis « Écran d\'accueil ».'], ['check', 'Confirme avec Ajouter.'], ['smartphone', short]]],
};
const mine = ipad ? 'ipad' : iphone ? 'iphone' : /SamsungBrowser/.test(ua) ? 'samsung' : /Firefox/.test(ua) ? 'firefox' : 'chrome';
const store = { get: (s, k) => { try { return s().getItem(k); } catch { return null; } }, set: (s, k) => { try { s().setItem(k, '1'); } catch { /* tant pis */ } } };
export const mobile = ipad || iphone || android;
const dialog = document.getElementById('install');

function draw(which) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  document.getElementById('installTitle').textContent = `Mets le deck sur ${GUIDES[which][0]}`; // seulement les étapes de cet appareil
  const other = (iphone || ipad) && /CriOS|FxiOS|EdgiOS/.test(ua) ? [el('p', { className: 'note', textContent: 'Tu n\'es pas dans Safari. Si tu ne trouves pas le bouton, ouvre cette adresse dans Safari : ' }, el('b', { textContent: location.origin }))] : [];
  dialog.querySelector('.guide').replaceChildren(...other, el('ol', {}, ...GUIDES[which][1].map(([icon, text]) => el('li', {}, glyph(icon), el('span', { textContent: text })))));
}
export function showInstall() { draw(mine); dialog.showModal(); }
// Proposé une fois par ouverture, jusqu'à ce que ce soit fait ou refusé
export function offerInstall() {
  if (!mobile || standalone || document.querySelector('dialog[open]') || store.get(() => localStorage, 'sansAccueil') || store.get(() => sessionStorage, 'accueilVu')) return;
  store.set(() => sessionStorage, 'accueilVu'); showInstall();
}
document.getElementById('never').onclick = () => { store.set(() => localStorage, 'sansAccueil'); dialog.close(); };
