// Reconnaître l'appareil pour dessiner le bon sur le PC. Apple ne donne pas le modèle : on le déduit de la taille de l'écran.
const IPHONES = { '320x568': ['iPhone SE (1re génération)', 'home'], '375x667': ['iPhone SE ou 8', 'home'], '414x736': ['iPhone 8 Plus', 'home'], '375x812': ['iPhone X, 11 Pro, 12 mini ou 13 mini', 'notch'], '414x896': ['iPhone XR, 11 ou 11 Pro Max', 'notch'], '390x844': ['iPhone 12, 13 ou 14', 'notch'], '428x926': ['iPhone 13 Pro Max ou 14 Plus', 'notch'],
  '393x852': ['iPhone 14 Pro, 15 ou 16', 'island'], '430x932': ['iPhone 15 Plus, 15 Pro Max ou 16 Plus', 'island'], '402x874': ['iPhone 16 Pro ou 17', 'island'], '420x912': ['iPhone Air', 'island'], '440x956': ['iPhone 16 Pro Max ou 17 Pro Max', 'island'] };
const IPADS = { '744x1133': ['iPad mini', 'tablet'], '768x1024': ['iPad', 'tabhome'], '810x1080': ['iPad', 'tabhome'], '834x1112': ['iPad Air ou Pro 10,5"', 'tabhome'], '820x1180': ['iPad ou iPad Air', 'tablet'], '834x1194': ['iPad Pro 11"', 'tablet'], '834x1210': ['iPad Pro 11"', 'tablet'], '1024x1366': ['iPad Pro ou Air 13"', 'tablet'], '1032x1376': ['iPad Pro 13"', 'tablet'] };
export const KINDS = ['iphone', 'ipad', 'android', 'androidtab', 'other'];
export function identify(ua = navigator.userAgent, platform = navigator.platform, touch = navigator.maxTouchPoints) {
  const kind = /iPhone|iPod/.test(ua) ? 'iphone' : /iPad/.test(ua) || (platform === 'MacIntel' && touch > 1) ? 'ipad' : /Android/.test(ua) ? (/Mobile/.test(ua) ? 'android' : 'androidtab') : 'other';
  const m = /Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(ua)?.[1]?.trim() ?? ''; // Chrome cache souvent le modèle derrière « K »
  return { kind, model: m.length > 1 && !/^(wv|Mobile|Tablet|rv:)/i.test(m) ? m.slice(0, 40) : '' };
}
const BRANDS = [[/^SM-[TX]/i, 'Samsung Galaxy Tab'], [/^SM-/i, 'Samsung Galaxy'], [/^Pixel/i, 'Google'], [/^(Redmi|POCO|M\d{4}|2\d{3,})/i, 'Xiaomi'], [/^CPH|^RMX/i, 'Oppo ou Realme'], [/^(ONEPLUS|KB20|LE21|NE22)/i, 'OnePlus']];
// Nom à montrer et forme à dessiner
export function describe(s) {
  const size = [s.sw || s.w, s.sh || s.h].sort((a, b) => a - b).join('x');
  if (s.kind === 'iphone') { const f = IPHONES[size]; return f ? { name: f[0], look: f[1] } : { name: 'iPhone', look: s.top >= 54 ? 'island' : s.top >= 40 ? 'notch' : Math.max(s.sw || s.w, s.sh || s.h) < 740 ? 'home' : 'island' }; }
  if (s.kind === 'ipad') { const f = IPADS[size]; return f ? { name: f[0], look: f[1] } : { name: 'iPad', look: 'tablet' }; }
  if (s.kind === 'android' || s.kind === 'androidtab') { const b = BRANDS.find(([re]) => re.test(s.model ?? ''))?.[1]; return { name: s.model ? (b && !s.model.toLowerCase().startsWith(b.toLowerCase()) ? `${b} (${s.model})` : s.model) : s.kind === 'android' ? 'Téléphone Android' : 'Tablette Android', look: s.kind === 'android' ? 'punch' : 'androidtab' }; }
  return { name: '', look: Math.min(s.w, s.h) >= 600 ? 'tablet' : 'notch' };
}
// Épaisseur du bord : haut, droite, bas, gauche, appareil à la verticale
export const BEZEL = { island: [12, 12, 12, 12], notch: [14, 14, 14, 14], home: [74, 13, 74, 13], punch: [10, 9, 13, 9], tablet: [28, 28, 28, 28], tabhome: [62, 24, 62, 24], androidtab: [24, 24, 24, 24] };
export const turned = ([t, r, b, l], across) => (across ? [r, b, l, t] : [t, r, b, l]);
