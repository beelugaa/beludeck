// Affiche l'appli en anglais quand il le faut. Le français reste dans le code ; ici on remplace
// les textes au moment où ils arrivent dans la page. Sans page (serveur, tests), rien ne change.
const page = typeof document !== 'undefined', want = globalThis.LANGUE ?? 'auto';
export const EN = page && (want === 'en' || (want !== 'fr' && !/^fr\b/i.test(navigator.language ?? 'fr')));
const { translate, RECORD } = EN ? await import('./en.js') : {}; // 53 Ko que le français ne charge pas
export const LOCALE = EN ? (/^en/i.test(navigator.language) ? navigator.language : 'en-GB') : 'fr-BE';
export const tr = (s) => (EN ? translate(s) : s);
// Nom donné à un nouveau bouton : « Enregistrer » y veut dire filmer, pas sauvegarder
export const trName = (s) => (EN ? RECORD[s] ?? translate(s) : s);

if (EN) {
  // Ce que l'utilisateur ou les autres ont écrit ne se traduit pas
  const THEIRS = '.key .label, .now .words, #player .head h2, #player .head p, .roll:not(.note), .chat, .song .words b, .person b, .vtitle, .vby, .vapps b, .nrow b, .ntext, #note, .pickone b, textarea', NAMES = ['aria-label', 'placeholder', 'title', 'alt'], done = new WeakMap();
  const text = (n) => {
    const s = n.data, el = n.parentElement; if (!s.trim() || done.get(n) === s || !el || /^(SCRIPT|STYLE)$/.test(el.tagName) || el.closest(THEIRS)) return;
    const word = RECORD[s.trim()], out = word && el.closest('#hub') ? word : translate(s); done.set(n, out); if (out !== s) n.data = out;
  };
  const attrs = (el) => {
    if (el.closest('.key, .chat')) return; let seen = done.get(el);
    for (const a of NAMES) { const s = el.getAttribute(a); if (!s || seen?.[a] === s) continue; const out = translate(s); if (!seen) done.set(el, seen = {}); seen[a] = out; if (out !== s) el.setAttribute(a, out); }
  };
  const walk = (n) => { if (n.nodeType === 3) return text(n); if (n.nodeType !== 1) return; attrs(n); for (const c of n.childNodes) walk(c); };
  walk(document.body);
  new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') text(m.target); else if (m.type === 'attributes') attrs(m.target); else m.addedNodes.forEach(walk); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: NAMES });
}
if (page) document.documentElement.classList.remove('attend');
