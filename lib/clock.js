// Où en est vraiment la musique. Windows donne une position et l'heure de sa dernière mise à jour ; Spotify ne la
// rafraîchit pas toujours à la pause ou à la reprise, et la position calculée part alors en avance ou en retard.
// On corrige ces cas, puis on compare de temps en temps avec le compte Spotify, quand les paroles sont affichées.
export class SongClock {
  constructor() { this.reset(); }
  reset(key = '') { this.key = key; this.prev = null; this.hold = null; this.fix = 0; this.gaps = []; this.marks = []; }
  // m : { title, artist, playing, pos, at, upd } ; renvoie la position corrigée au moment m.at
  read(m) {
    const key = `${m.title}|${m.artist}`; if (key !== this.key) this.reset(key);
    const p = this.prev, same = p && m.upd && p.upd === m.upd; if (!same) this.hold = null;
    if (same && p.playing !== m.playing) { // changement sans nouvelle position de Windows : on garde notre propre compte
      const half = (m.at - p.at) / 2000, here = p.raw + half; this.hold = m.playing ? { pos: p.raw, at: m.at - half * 1000 } : { pos: here };
    }
    let raw = this.hold ? this.hold.pos + (m.playing ? (m.at - this.hold.at) / 1000 : 0) : m.pos;
    this.jumped = !p || Math.abs(raw - (p.raw + (p.playing ? (m.at - p.at) / 1000 : 0))) > 1.2 || p.playing !== m.playing; // nouveau titre, avance, pause : à revérifier
    if (this.jumped) { this.fix = 0; this.gaps = []; this.marks = []; }
    // Chaque mise à jour de Windows tombe un peu à côté (jusqu'à 0,4 s) : on suit la médiane des cinq dernières, sinon les paroles avancent et reculent
    if (m.playing && m.upd && !this.hold) { if (!same || !this.marks.length) this.marks = [...this.marks, raw - m.at / 1000].slice(-5); const l = [...this.marks].sort((a, b) => a - b), h = l.length >> 1; raw = m.at / 1000 + (l.length % 2 ? l[h] : (l[h - 1] + l[h]) / 2); }
    this.prev = { playing: m.playing, at: m.at, upd: m.upd, raw };
    return Math.max(0, raw + this.fix);
  }
  // Position donnée par le compte Spotify à l'instant « at ». Un petit écart est normal ; un grand, vu deux fois, est une vraie erreur.
  check(pos, at) {
    const p = this.prev; if (!p) return null; const gap = pos - (p.raw + (p.playing ? (at - p.at) / 1000 : 0)); this.gaps = [...this.gaps, gap].slice(-3);
    const l = this.gaps, steady = l.length > 1 && Math.abs(l.at(-1) - l.at(-2)) < .5, mean = (l.at(-1) + l.at(-2)) / 2; if (steady) this.fix = Math.abs(mean) > .6 ? mean : 0; return gap;
  }
}
