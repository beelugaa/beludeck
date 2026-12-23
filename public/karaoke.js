// Temps de chaque mot dans une ligne. Exact si la source le donne, sinon réparti selon les syllabes.
const weight = (w) => Math.max(1, (w.normalize('NFD').match(/[aeiouyœæ]+/gi) ?? []).length) + .35;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
export const cut = (text) => (CJK.test(text) ? [...text].filter((c) => c.trim()) : text.split(/\s+/).filter(Boolean));
export function timing(line, end) {
  if (!line.text) return [{ text: '', a: line.t, b: Math.max(line.t + .5, end) }];
  if (line.words?.length) return line.words.map((w, i, all) => ({ text: w.text, a: w.t, b: Math.max(w.t + .08, Math.min(all[i + 1]?.t ?? end + .9, w.b ?? w.t + weight(w.text) * .7)) }));
  const words = cut(line.text), total = words.reduce((s, w) => s + weight(w), 0), gap = Math.max(.3, end - line.t);
  // Le chant remplit la ligne, sans traîner pendant un long silence
  const long = Math.min(gap * .92, Math.max(total * .12, Math.min(gap * .92, total * .42))); let t = line.t;
  return words.map((text) => { const a = t; t += (long * weight(text)) / total; return { text, a, b: t }; });
}
export const joined = (text) => (CJK.test(text) ? '' : ' ');
// Lignes sans temps pour les mots : on y met le rythme mesuré sur les autres lignes de la chanson
export function fillIn(lines, end) {
  const pace = lines.filter((l) => l.words?.length > 2).map((l) => { const w = l.words.slice(0, -1); return (l.words.at(-1).t - w[0].t) / w.reduce((s, x) => s + weight(x.text), 0); }).filter((x) => x > 0).sort((a, b) => a - b); let mid = pace[pace.length >> 1];
  // Aucun mot mesuré : les lignes qui s'enchaînent sans silence donnent la vitesse du chant. Chaque ligne repart de son vrai temps.
  if (pace.length < 4) { const g = lines.map((l, i) => (l.text && lines[i + 1] ? (lines[i + 1].t - l.t) / cut(l.text).reduce((s, w) => s + weight(w), 0) : 0)).filter((x) => x > 0).sort((a, b) => a - b); if (g.length < 4) return; mid = Math.max(.1, Math.min(.32, g[Math.floor(g.length * .2)] * .85)); }
  lines.forEach((l, i) => {
    if (!l.text || l.words) return; const words = cut(l.text), total = words.reduce((s, w) => s + weight(w), 0) * mid, room = (lines[i + 1]?.t ?? end ?? l.t + total) - l.t, k = mid * Math.min(1, Math.max(.2, room * .85) / total); let t = l.t;
    l.words = words.map((text) => { const w = { t, text }; t += weight(text) * k; w.b = t; return w; });
  });
}
