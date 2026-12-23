// Où en est vraiment la musique. Windows donne une position et l'heure de sa dernière mise à jour ; Spotify ne la
// rafraîchit pas toujours à la pause ou à la reprise, et la position calculée part alors en avance ou en retard.
// On corrige ces cas, puis on compare de temps en temps avec le compte Spotify, quand les paroles sont affichées.
export class SongClock {
  constructor() { this.reset(); }
  reset(key = '') { this.key = key; this.prev = null; this.hold = null; this.fix = 0; this.gaps = []; }
  // m : { title, artist, playing, pos, at, upd } ; renvoie la position corrigée au moment m.at
  read(m) {
    const key = `${m.title}|${m.artist}`; if (key !== this.key) this.reset(key);
    const p = this.prev, same = p && m.upd && p.upd === m.upd; if (!same) this.hold = null;
    if (same && p.playing !== m.playing) { // changement sans nouvelle position de Windows : on garde notre propre compte
      const half = (m.at - p.at) / 2000, here = p.raw + half; this.hold = m.playing ? { pos: p.raw, at: m.at - half * 1000 } : { pos: here };
    }
    const raw = this.hold ? this.hold.pos + (m.playing ? (m.at - this.hold.at) / 1000 : 0) : m.pos;
    this.jumped = !p || Math.abs(raw - (p.raw + (p.playing ? (m.at - p.at) / 1000 : 0))) > 1.2 || p.playing !== m.playing; // nouveau titre, avance, pause : à revérifier
    if (this.jumped) { this.fix = 0; this.gaps = []; } this.prev = { playing: m.playing, at: m.at, upd: m.upd, raw };
    return Math.max(0, raw + this.fix);
  }
  // Position donnée par le compte Spotify à l'instant « at ». Un petit écart est normal ; un grand, vu deux fois, est une vraie erreur.
  check(pos, at) {
    const p = this.prev; if (!p) return null; const gap = pos - (p.raw + (p.playing ? (at - p.at) / 1000 : 0)); this.gaps = [...this.gaps, gap].slice(-3);
    const l = this.gaps, steady = l.length > 1 && Math.abs(l.at(-1) - l.at(-2)) < .5, mean = (l.at(-1) + l.at(-2)) / 2; if (steady) this.fix = Math.abs(mean) > .6 ? mean : 0; return gap;
  }
}
